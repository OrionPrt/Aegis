/**
 * Appels à l'API d'Aegis. L'extension a sa propre session (voir
 * docs/security-model.md) : ses jetons passent dans le corps et l'en-tête
 * Authorization, le cookie du site n'est jamais joint.
 */

import type { EncryptedPayload } from "../../../frontend/src/lib/crypto";
import { ApiError, UserFacingError } from "../shared/errors";

const REQUEST_TIMEOUT_MS = 15_000;

export interface SaltResponse { saltBase64: string; kdfVersion: number; }

export interface LoginRequest {
    email: string;
    authKeyHex: string;
    previousSessionId: string | null;
}

export interface SessionTokens {
    accessToken: string;
    refreshToken: string;
}

export interface ExtensionSession extends SessionTokens {
    sessionId: string;
}

export interface ApiClient {
    fetchSalt(email: string): Promise<SaltResponse>;
    login(request: LoginRequest): Promise<ExtensionSession>;
    /** Échange le refresh token, à usage unique, contre une nouvelle paire. */
    refresh(refreshToken: string): Promise<SessionTokens>;
    /** null : le compte n'a encore rien enregistré. */
    fetchVault(accessToken: string): Promise<EncryptedPayload | null>;
    logout(refreshToken: string): Promise<void>;
}

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

const UNEXPECTED_RESPONSE_MESSAGE = "Réponse inattendue d'Aegis. Réessayez plus tard.";

function unexpectedResponse(): UserFacingError {
    return new UserFacingError(UNEXPECTED_RESPONSE_MESSAGE);
}

function text(body: Json, key: string): string {
    const value = body[key];
    if (typeof value !== "string" || !value) throw unexpectedResponse();
    return value;
}

export function createApiClient(origin: string): ApiClient {
    async function request(path: string, init: { body?: Json; accessToken?: string } = {}): Promise<Json> {
        let response: Response;
        try {
            response = await fetch(`${origin}/api${path}`, {
                method:  init.body ? "POST" : "GET",
                headers: {
                    ...(init.body ? { "Content-Type": "application/json" } : {}),
                    ...(init.accessToken ? { Authorization: `Bearer ${init.accessToken}` } : {}),
                },
                body:           init.body ? JSON.stringify(init.body) : undefined,
                credentials:    "omit",
                cache:          "no-store",
                redirect:       "error", // les jetons ne suivent aucune redirection
                referrerPolicy: "no-referrer",
                signal:         AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
        } catch (cause) {
            throw new UserFacingError("Impossible de joindre Aegis. Vérifiez votre connexion.", { cause });
        }

        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) {
            const message = isJson(body) && typeof body.message === "string" ? body.message : UNEXPECTED_RESPONSE_MESSAGE;
            throw new ApiError(message, response.status);
        }
        if (!isJson(body)) throw unexpectedResponse();
        return body;
    }

    return {
        async fetchSalt(email) {
            const body = await request(`/auth/salt?email=${encodeURIComponent(email)}`);
            if (typeof body.kdfVersion !== "number") throw unexpectedResponse();
            return { saltBase64: text(body, "saltBase64"), kdfVersion: body.kdfVersion };
        },

        async login({ email, authKeyHex, previousSessionId }) {
            const body = await request("/auth/login", {
                body: { email, authKeyHex, client: "extension", ...(previousSessionId ? { previousSessionId } : {}) },
            });
            return {
                accessToken:  text(body, "accessToken"),
                refreshToken: text(body, "refreshToken"),
                sessionId:    text(body, "sessionId"),
            };
        },

        async refresh(refreshToken) {
            const body = await request("/auth/refresh", { body: { refreshToken } });
            return { accessToken: text(body, "accessToken"), refreshToken: text(body, "refreshToken") };
        },

        async fetchVault(accessToken) {
            const { vault } = await request("/vault", { accessToken });
            if (vault === null) return null;
            if (!isJson(vault)) throw unexpectedResponse();
            return { ciphertext: text(vault, "ciphertext"), iv: text(vault, "iv") };
        },

        async logout(refreshToken) {
            await request("/auth/logout", { body: { refreshToken } });
        },
    };
}
