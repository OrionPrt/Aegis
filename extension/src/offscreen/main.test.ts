import { afterEach, expect, test, vi } from "vitest";
import { installFakeChrome } from "../../test/fake-chrome";
import { deriveKeys, encryptVault, generateSalt } from "../../../frontend/src/lib/crypto";
import { askVault, listen } from "../shared/messages";
import { IDLE_LOCK_MS } from "./vault-session";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test("the offscreen document locks by itself, without any popup being opened", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    installFakeChrome();
    listen("background", () => null);
    const saltBase64 = generateSalt();
    const { masterKey } = await deriveKeys("secret", "me@example.com", saltBase64);
    const vault = await encryptVault({ entries: [], folders: [] }, masterKey);
    const responses: Record<string, unknown> = {
        "/api/auth/salt":   { saltBase64, kdfVersion: 1 },
        "/api/auth/login":  { accessToken: "access", refreshToken: "refresh", sessionId: "s1" },
        "/api/vault":       { vault },
        "/api/auth/logout": { message: "ok" },
    };
    const fetchMock = vi.fn(async (url: string) => Response.json(responses[new URL(url).pathname]));
    vi.stubGlobal("fetch", fetchMock);
    const loggedOut = () => fetchMock.mock.calls.some(([url]) => url === "https://aegis.test/api/auth/logout");

    await import("./main");
    await expect(askVault({ type: "unlock", email: "me@example.com", password: "secret" }))
        .resolves.toMatchObject({ state: "unlocked" });

    vi.advanceTimersByTime(IDLE_LOCK_MS - 60_000);
    expect(loggedOut()).toBe(false);
    vi.advanceTimersByTime(2 * 60_000);
    expect(loggedOut()).toBe(true);
});
