import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildTestApp, uniqueEmail, fakeAuthKeyHex, getCookie, registerVerified } from "../helpers.js";
import { prisma } from "../../src/server/lib/prisma.js";

interface ExtensionLogin { accessToken: string; refreshToken: string; sessionId: string; }

describe("browser extension sessions", () => {
    let app: FastifyInstance;
    const emails: string[] = [];

    beforeAll(async () => {
        app = await buildTestApp();
    });

    afterAll(async () => {
        await app.close();
    });

    afterEach(async () => {
        if (emails.length) await prisma.user.deleteMany({ where: { email: { in: emails } } });
        emails.length = 0;
    });

    /** Compte vérifié, déjà connecté sur le site. */
    async function newAccount(prefix: string) {
        const email = uniqueEmail(prefix);
        emails.push(email);
        const authKeyHex = fakeAuthKeyHex(prefix);
        const res = await registerVerified(app, email, authKeyHex);
        return { email, authKeyHex, token: res.json().accessToken as string, cookie: getCookie(res, "aegis_rt")! };
    }

    function loginExtension(
        account: { email: string; authKeyHex: string },
        extra: { previousSessionId?: string; cookie?: string } = {},
    ) {
        return app.inject({
            method:  "POST",
            url:     "/api/auth/login",
            payload: {
                email: account.email, authKeyHex: account.authKeyHex, client: "extension",
                ...(extra.previousSessionId ? { previousSessionId: extra.previousSessionId } : {}),
            },
            ...(extra.cookie ? { cookies: { aegis_rt: extra.cookie } } : {}),
        });
    }

    function getVault(token: string) {
        return app.inject({ method: "GET", url: "/api/vault", headers: { authorization: `Bearer ${token}` } });
    }

    function refreshWithBody(refreshToken: unknown, cookie?: string) {
        return app.inject({
            method: "POST", url: "/api/auth/refresh", payload: { refreshToken },
            ...(cookie ? { cookies: { aegis_rt: cookie } } : {}),
        });
    }

    function refreshWithCookie(cookie: string) {
        return app.inject({ method: "POST", url: "/api/auth/refresh", cookies: { aegis_rt: cookie } });
    }

    describe("login", () => {
        it("returns the refresh token in the body and sets no cookie", async () => {
            const res = await loginExtension(await newAccount("ext-login"));

            expect(res.statusCode).toBe(200);
            expect(res.cookies).toHaveLength(0);
            const body = res.json() as ExtensionLogin;
            expect(body.refreshToken).toMatch(/^[0-9a-f]{32}\./);
            expect((await getVault(body.accessToken)).statusCode).toBe(200);
        });

        it("never returns the refresh token to the website", async () => {
            const account = await newAccount("ext-web-login");

            const res = await app.inject({
                method: "POST", url: "/api/auth/login",
                payload: { email: account.email, authKeyHex: account.authKeyHex },
            });

            expect(res.json()).not.toHaveProperty("refreshToken");
            expect(getCookie(res, "aegis_rt")).toBeDefined();
        });

        it("leaves the website session open, even when the browser sends its cookie", async () => {
            const account = await newAccount("ext-coexist");

            await loginExtension(account, { cookie: account.cookie });

            expect((await getVault(account.token)).statusCode).toBe(200);
        });

        it("replaces the previous extension session it names", async () => {
            const account = await newAccount("ext-replace");
            const first = (await loginExtension(account)).json() as ExtensionLogin;

            const second = (await loginExtension(account, { previousSessionId: first.sessionId })).json() as ExtensionLogin;

            expect((await getVault(first.accessToken)).statusCode).toBe(401);
            expect((await getVault(second.accessToken)).statusCode).toBe(200);
        });

        it("does not revoke a website session named as the previous one", async () => {
            const account = await newAccount("ext-replace-web");
            const web = await prisma.session.findFirstOrThrow({ where: { user: { email: account.email } } });

            await loginExtension(account, { previousSessionId: web.id });

            expect((await getVault(account.token)).statusCode).toBe(200);
        });

        it("does not revoke the extension session of another account", async () => {
            const victim = (await loginExtension(await newAccount("ext-victim"))).json() as ExtensionLogin;

            await loginExtension(await newAccount("ext-other"), { previousSessionId: victim.sessionId });

            expect((await getVault(victim.accessToken)).statusCode).toBe(200);
        });

        it("rejects an unknown client", async () => {
            const account = await newAccount("ext-unknown");

            const res = await app.inject({
                method: "POST", url: "/api/auth/login",
                payload: { email: account.email, authKeyHex: account.authKeyHex, client: "mobile" },
            });

            expect(res.statusCode).toBe(400);
        });
    });

    describe("refresh", () => {
        it("rotates the token sent in the body and sets no cookie", async () => {
            const { refreshToken } = (await loginExtension(await newAccount("ext-refresh"))).json() as ExtensionLogin;

            const res = await refreshWithBody(refreshToken);

            expect(res.statusCode).toBe(200);
            expect(res.cookies).toHaveLength(0);
            expect(res.json().refreshToken).not.toBe(refreshToken);
            expect((await refreshWithBody(res.json().refreshToken)).statusCode).toBe(200);
        });

        it("refuses a website cookie value sent in the body", async () => {
            const account = await newAccount("ext-cookie-in-body");

            expect((await refreshWithBody(account.cookie)).statusCode).toBe(401);
            expect((await refreshWithCookie(account.cookie)).statusCode).toBe(200);
        });

        it("refuses an extension token sent as a cookie", async () => {
            const { refreshToken } = (await loginExtension(await newAccount("ext-body-in-cookie"))).json() as ExtensionLogin;

            expect((await refreshWithCookie(refreshToken)).statusCode).toBe(401);
        });

        it("does not fall back to the cookie, nor clear it, when the body token is refused", async () => {
            const account = await newAccount("ext-no-fallback");

            const invalid = await refreshWithBody("0".repeat(32) + ".invalid", account.cookie);
            const malformed = await refreshWithBody(42, account.cookie);

            expect(invalid.statusCode).toBe(401);
            expect(malformed.statusCode).toBe(400);
            expect([...invalid.cookies, ...malformed.cookies]).toHaveLength(0);
        });

        it("revokes the session when an old token is replayed after the grace period", async () => {
            const account = await newAccount("ext-replay");
            const { refreshToken, sessionId } = (await loginExtension(account)).json() as ExtensionLogin;
            const rotated = (await refreshWithBody(refreshToken)).json() as ExtensionLogin;
            await prisma.session.update({ where: { id: sessionId }, data: { rotatedAt: new Date(Date.now() - 5 * 60_000) } });

            expect((await refreshWithBody(refreshToken)).statusCode).toBe(401);

            expect((await refreshWithBody(rotated.refreshToken)).statusCode).toBe(401);
        });
    });

    it("only lets the extension read the vault", async () => {
        const account = await newAccount("ext-read-only");
        const { accessToken } = (await loginExtension(account)).json() as ExtensionLogin;
        const request = (token: string, method: "GET" | "PUT" | "POST" | "DELETE", url: string) =>
            app.inject({
                method, url, headers: { authorization: `Bearer ${token}` },
                ...(method === "GET" ? {} : { payload: {} }),
            });
        const web = await prisma.session.findFirstOrThrow({ where: { client: "WEB", user: { email: account.email } } });

        expect((await getVault(accessToken)).statusCode).toBe(200);
        for (const [method, url] of [
            ["PUT", "/api/vault"], ["DELETE", "/api/vault"], ["POST", "/api/auth/change-password"],
            ["GET", "/api/sessions"], ["DELETE", "/api/sessions"], ["DELETE", `/api/sessions/${web.id}`], ["GET", "/api/sessions/audit"],
        ] as const) {
            expect([method, url, (await request(accessToken, method, url)).statusCode]).toEqual([method, url, 403]);
        }
        expect((await getVault(account.token)).statusCode).toBe(200);
    });

    it("logs out only the extension, leaving the website session and its cookie", async () => {
        const account = await newAccount("ext-logout");
        const extension = (await loginExtension(account)).json() as ExtensionLogin;

        const res = await app.inject({
            method: "POST", url: "/api/auth/logout",
            payload: { refreshToken: extension.refreshToken }, cookies: { aegis_rt: account.cookie },
        });

        expect(res.statusCode).toBe(200);
        expect(res.cookies).toHaveLength(0);
        expect((await getVault(extension.accessToken)).statusCode).toBe(401);
        expect((await getVault(account.token)).statusCode).toBe(200);
    });

    it("tells website and extension sessions apart in the session list", async () => {
        const account = await newAccount("ext-list");
        await loginExtension(account);

        const res = await app.inject({
            method: "GET", url: "/api/sessions", headers: { authorization: `Bearer ${account.token}` },
        });

        const sessions = res.json().sessions as Array<{ client: string; isCurrent: boolean }>;
        expect(sessions.find((s) => s.isCurrent)?.client).toBe("WEB");
        expect(sessions.find((s) => !s.isCurrent)?.client).toBe("EXTENSION");
    });
});
