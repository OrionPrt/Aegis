import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../shared/errors";
import { createApiClient } from "./api-client";

const api = createApiClient("https://aegis.test");

function stubFetch(status: number, body: unknown) {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof stubFetch>): unknown {
    return JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("createApiClient", () => {
    const session = { accessToken: "access", refreshToken: "refresh", sessionId: "s1" };

    test("logs in as the extension and replaces its previous session", async () => {
        const fetchMock = stubFetch(200, { ...session, expiresAt: 1 });
        await expect(api.login({ email: "a@b.fr", authKeyHex: "ff", previousSessionId: "old" })).resolves.toEqual(session);
        expect(fetchMock.mock.calls[0][0]).toBe("https://aegis.test/api/auth/login");
        expect(sentBody(fetchMock)).toEqual({ email: "a@b.fr", authKeyHex: "ff", client: "extension", previousSessionId: "old" });
    });

    test("sends no previousSessionId when there is none", async () => {
        const fetchMock = stubFetch(200, session);
        await api.login({ email: "a@b.fr", authKeyHex: "ff", previousSessionId: null });
        expect(sentBody(fetchMock)).not.toHaveProperty("previousSessionId");
    });

    test("never sends the website cookie nor follows a redirect", async () => {
        const fetchMock = stubFetch(200, { vault: null, version: 0 });
        await expect(api.fetchVault("access")).resolves.toBeNull();
        expect(fetchMock.mock.calls[0][1]).toMatchObject({
            credentials: "omit", redirect: "error", headers: { Authorization: "Bearer access" },
        });
    });

    test("encodes the email in the salt request", async () => {
        const fetchMock = stubFetch(200, { saltBase64: "c2Vs", kdfVersion: 1 });
        await expect(api.fetchSalt("a+b@c.fr")).resolves.toEqual({ saltBase64: "c2Vs", kdfVersion: 1 });
        expect(fetchMock.mock.calls[0][0]).toBe("https://aegis.test/api/auth/salt?email=a%2Bb%40c.fr");
    });

    test("exchanges the refresh token in the body, like the server expects from the extension", async () => {
        const fetchMock = stubFetch(200, { accessToken: "a2", refreshToken: "r2", expiresAt: 1, email: "a@b.fr" });
        await expect(api.refresh("r1")).resolves.toEqual({ accessToken: "a2", refreshToken: "r2" });
        expect(fetchMock.mock.calls[0][0]).toBe("https://aegis.test/api/auth/refresh");
        expect(sentBody(fetchMock)).toEqual({ refreshToken: "r1" });
    });

    test("shows the server message when a request is refused", async () => {
        stubFetch(401, { message: "Identifiants incorrects." });
        await expect(api.fetchSalt("a@b.fr")).rejects.toEqual(new ApiError("Identifiants incorrects.", 401));
    });

    test.each([[200, []], [200, { accessToken: "access" }], [502, "<html>"]])(
        "rejects an unexpected response (%s %j)", async (status, body) => {
            stubFetch(status, body);
            await expect(api.login({ email: "a@b.fr", authKeyHex: "ff", previousSessionId: null }))
                .rejects.toThrow("Réponse inattendue d'Aegis");
        });

    test("explains that Aegis cannot be reached", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
        await expect(api.logout("refresh")).rejects.toThrow("Impossible de joindre Aegis");
    });
});
