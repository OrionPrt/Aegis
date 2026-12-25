import { beforeEach, describe, expect, test, vi } from "vitest";
import { deriveKeys, encryptVault, generateSalt } from "../../../frontend/src/lib/crypto";
import type { VaultData } from "../../../frontend/src/lib/vault-format";
import { UserFacingError } from "../shared/errors";
import type { VaultStatus } from "../shared/status";
import type { ApiClient } from "./api-client";
import { createVaultSession, IDLE_LOCK_MS, type AccountStore } from "./vault-session";

const EMAIL = "me@example.com";
const PASSWORD = "MasterPassw0rd!";
const VAULT: VaultData = {
    entries: [{ id: "e1", label: "Banque", password: "SecretBanque", createdAt: 1, updatedAt: 1 }],
    folders: [],
};
const UNLOCKED: VaultStatus = { state: "unlocked", email: EMAIL, entryCount: 1 };

const saltBase64 = generateSalt();
const keys = await deriveKeys(PASSWORD, EMAIL, saltBase64);
const payload = await encryptVault(VAULT, keys.masterKey);

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function setup() {
    let now = 1_000_000;
    const api = {
        fetchSalt:  vi.fn<ApiClient["fetchSalt"]>(async () => ({ saltBase64, kdfVersion: 1 })),
        login:      vi.fn<ApiClient["login"]>(async () => ({ accessToken: "access", refreshToken: "refresh", sessionId: "s1" })),
        fetchVault: vi.fn<ApiClient["fetchVault"]>(async () => payload),
        logout:     vi.fn<ApiClient["logout"]>(async () => {}),
    };
    const store = {
        load:          vi.fn<AccountStore["load"]>(async () => null),
        save:          vi.fn<AccountStore["save"]>(async () => {}),
        forgetSession: vi.fn<AccountStore["forgetSession"]>(async () => {}),
    };
    const statuses: VaultStatus[] = [];
    const session = createVaultSession({ api, store, now: () => now, onChange: (status) => statuses.push(status) });
    return { session, api, store, statuses, advance: (ms: number) => { now += ms; } };
}

describe("createVaultSession", () => {
    beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });

    test("decrypts the vault with the master password, which never leaves the device", async () => {
        const { session, api, store, statuses } = setup();
        await expect(session.unlock(` ${EMAIL.toUpperCase()} `, PASSWORD)).resolves.toEqual(UNLOCKED);
        expect(api.login).toHaveBeenCalledWith({ email: EMAIL, authKeyHex: keys.authKeyHex, previousSessionId: null });
        expect(JSON.stringify([api.fetchSalt.mock.calls, api.login.mock.calls, api.fetchVault.mock.calls])).not.toContain(PASSWORD);
        expect(store.save).toHaveBeenCalledWith({ email: EMAIL, sessionId: "s1" });
        expect(statuses).toEqual([{ state: "unlocking" }, UNLOCKED]);
    });

    test("opens an account that has no vault yet", async () => {
        const { session, api } = setup();
        api.fetchVault.mockResolvedValue(null);
        await expect(session.unlock(EMAIL, PASSWORD)).resolves.toEqual({ ...UNLOCKED, entryCount: 0 });
    });

    test("replaces the session left open by the previous browser run", async () => {
        const { session, api, store } = setup();
        store.load.mockResolvedValue({ email: EMAIL, sessionId: "left-open" });
        await session.unlock(EMAIL, PASSWORD);
        expect(api.login.mock.calls[0][0].previousSessionId).toBe("left-open");
    });

    test("stays locked when the credentials are refused", async () => {
        const { session, api, store } = setup();
        api.login.mockRejectedValue(new UserFacingError("Identifiants incorrects."));
        await expect(session.unlock(EMAIL, PASSWORD)).rejects.toThrow("Identifiants incorrects.");
        expect(session.status()).toEqual({ state: "locked" });
        expect(store.save).not.toHaveBeenCalled();
        expect(api.logout).not.toHaveBeenCalled();
    });

    test("closes the new session when the vault cannot be read", async () => {
        const { session, api, store } = setup();
        api.fetchVault.mockResolvedValue({ ...payload, ciphertext: btoa("altered ciphertext, long enough") });
        await expect(session.unlock(EMAIL, PASSWORD)).rejects.toThrow("Coffre illisible");
        expect(session.status()).toEqual({ state: "locked" });
        expect(api.logout).toHaveBeenCalledWith("refresh");
        expect(store.forgetSession).toHaveBeenCalledWith("s1");
    });

    test("asks for an update when the account uses an unknown key derivation", async () => {
        const { session, api } = setup();
        api.fetchSalt.mockResolvedValue({ saltBase64, kdfVersion: 99 });
        await expect(session.unlock(EMAIL, PASSWORD)).rejects.toThrow("Mettez l'extension à jour");
        expect(api.login).not.toHaveBeenCalled();
    });

    test("refuses a second unlock while one is running", async () => {
        const { session, api } = setup();
        const first = session.unlock(EMAIL, PASSWORD);
        await expect(session.unlock(EMAIL, PASSWORD)).rejects.toThrow("déjà en cours");
        await first;
        expect(api.login).toHaveBeenCalledTimes(1);
    });

    test("locks at once, without waiting for the server", async () => {
        const { session, api, store, statuses } = setup();
        await session.unlock(EMAIL, PASSWORD);
        const logout = deferred<void>();
        api.logout.mockReturnValue(logout.promise);

        const locking = session.lock();
        expect(statuses.at(-1)).toEqual({ state: "locked" });
        expect(session.status()).toEqual({ state: "locked" });
        logout.resolve();
        await locking;
        expect(api.logout).toHaveBeenCalledWith("refresh");
        expect(store.forgetSession).toHaveBeenCalledWith("s1");
    });

    test("locks offline and keeps the session id, to replace it next time", async () => {
        const { session, api, store } = setup();
        await session.unlock(EMAIL, PASSWORD);
        api.logout.mockRejectedValue(new UserFacingError("Impossible de joindre Aegis."));
        await expect(session.lock()).resolves.toEqual({ state: "locked" });
        expect(store.forgetSession).not.toHaveBeenCalled();
    });

    test("locking during an unlock cancels it and closes its session", async () => {
        const { session, api } = setup();
        const vault = deferred<typeof payload>();
        api.fetchVault.mockReturnValue(vault.promise);
        const unlocking = session.unlock(EMAIL, PASSWORD);
        await vi.waitFor(() => expect(api.fetchVault).toHaveBeenCalled());

        await session.lock();
        vault.resolve(payload);
        await expect(unlocking).rejects.toThrow("annulé");
        expect(session.status()).toEqual({ state: "locked" });
        expect(api.logout).toHaveBeenCalledWith("refresh");
    });

    test("a cancelled unlock does not disturb the one that follows", async () => {
        const { session, api } = setup();
        const slow = deferred<typeof payload>();
        api.fetchVault.mockReturnValueOnce(slow.promise);
        const cancelled = session.unlock(EMAIL, PASSWORD);
        await vi.waitFor(() => expect(api.fetchVault).toHaveBeenCalled());
        await session.lock();

        await session.unlock(EMAIL, PASSWORD);
        slow.resolve(payload);
        await expect(cancelled).rejects.toThrow("annulé");
        expect(session.status()).toEqual(UNLOCKED);
    });

    test("locks after the idle delay, measured in real time", async () => {
        const { session, api, advance } = setup();
        await session.unlock(EMAIL, PASSWORD);
        advance(IDLE_LOCK_MS - 1);
        session.lockIfIdle();
        expect(api.logout).not.toHaveBeenCalled();
        advance(1);
        session.lockIfIdle();
        expect(api.logout).toHaveBeenCalledWith("refresh");
    });

    test("never answers unlocked after the delay, even if no timer ran (sleep)", async () => {
        const { session, advance } = setup();
        await session.unlock(EMAIL, PASSWORD);
        advance(IDLE_LOCK_MS);
        expect(session.status()).toEqual({ state: "locked" });
    });

    test("locks when the clock is set back, rather than waiting longer", async () => {
        const { session, advance } = setup();
        await session.unlock(EMAIL, PASSWORD);
        advance(-60 * 60_000);
        expect(session.status()).toEqual({ state: "locked" });
    });

    test("using the extension postpones the idle lock", async () => {
        const { session, advance } = setup();
        await session.unlock(EMAIL, PASSWORD);
        advance(IDLE_LOCK_MS - 1);
        expect(session.status()).toEqual(UNLOCKED);
        advance(IDLE_LOCK_MS - 1);
        expect(session.status()).toEqual(UNLOCKED);
    });
});
