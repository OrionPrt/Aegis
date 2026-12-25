import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installFakeChrome } from "../../test/fake-chrome";
import { ensureOffscreen, forgetSession, listen, loadAccount, saveAccount } from "../shared/messages";

let fake: ReturnType<typeof installFakeChrome>;

beforeEach(async () => {
    fake = installFakeChrome();
    vi.resetModules();
    await import("./service-worker");
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("service worker", () => {
    test("creates a single offscreen document, even when asked twice at once", async () => {
        await Promise.all([ensureOffscreen(), ensureOffscreen()]);
        await ensureOffscreen();
        expect(fake.createDocument).toHaveBeenCalledTimes(1);
    });

    test("remembers the account, and nothing else", async () => {
        await expect(loadAccount()).resolves.toBeNull();
        await saveAccount({ email: "me@example.com", sessionId: "s1", refreshToken: "secret" } as never);
        expect(fake.stored).toEqual({ account: { email: "me@example.com", sessionId: "s1" } });
    });

    test("forgets a closed session but keeps the email", async () => {
        await saveAccount({ email: "me@example.com", sessionId: "s1" });
        await forgetSession("s1");
        await expect(loadAccount()).resolves.toEqual({ email: "me@example.com", sessionId: null });
    });

    test("does not forget a more recent session", async () => {
        await saveAccount({ email: "me@example.com", sessionId: "s2" });
        await forgetSession("s1");
        await expect(loadAccount()).resolves.toEqual({ email: "me@example.com", sessionId: "s2" });
    });

    test("ignores a stored account it cannot read", async () => {
        fake.stored.account = { email: 42 };
        await expect(loadAccount()).resolves.toBeNull();
    });

    test("locks the vault when the computer is locked, not when it is merely idle", async () => {
        const vault = vi.fn(() => ({ state: "locked" }));
        listen("offscreen", vault);
        await ensureOffscreen();
        fake.emitIdleState("idle");
        fake.emitIdleState("active");
        await new Promise((resolve) => setTimeout(resolve));
        expect(vault).not.toHaveBeenCalled();
        fake.emitIdleState("locked");
        await vi.waitFor(() => expect(vault).toHaveBeenCalledWith(expect.objectContaining({ type: "lock" })));
    });
});
