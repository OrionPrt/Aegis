import { describe, expect, test } from "vitest";
import type { VaultEntryExtended } from "../../../frontend/src/pages/vault/types";
import { listLogins, readCredentials, readField } from "./logins";

const base = { createdAt: 1, updatedAt: 1 };
// Secret et instant du vecteur de test de la RFC 6238 (SHA-1).
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const RFC_TIME_MS = 59_000;

const entries: VaultEntryExtended[] = [
    { ...base, id: "1", category: "login", label: "GitHub", username: "octo", password: "SECRET-PASSWORD", url: "https://github.com", tags: ["dev"], notes: "SECRET-NOTE", totpSecret: RFC_SECRET, totpDigits: 8 },
    { ...base, id: "2", category: "card", label: "Visa", cardNumber: "4111111111111111" },
    { ...base, id: "3", category: "note", label: "Note", notes: "SECRET-NOTE" },
    { ...base, id: "4", category: "login", label: "Vide" },
    { ...base, id: "5", category: "login", label: "2FA cassée", totpSecret: "1!" },
];
const vault = { entries, folders: [] };

describe("listLogins", () => {
    test("lists logins only, in the vault's order, without any secret", () => {
        const logins = listLogins(vault);
        expect(logins.map((l) => l.label)).toEqual(["GitHub", "Vide", "2FA cassée"]);
        expect(logins[0]).toEqual({
            id: "1", label: "GitHub", username: "octo", url: "https://github.com", tags: ["dev"], hasPassword: true, hasTotp: true,
        });
        expect(JSON.stringify(logins)).not.toMatch(/SECRET|GEZDG|4111/);
    });
});

describe("readCredentials", () => {
    test("gives the username and password of the page's login, and nothing else", () => {
        expect(readCredentials(vault, "1", "https://github.com/login")).toEqual({ username: "octo", password: "SECRET-PASSWORD" });
    });

    test.each([
        ["another site", "1", "https://evil.example/", "pas enregistrée pour ce site"],
        ["the HTTP version of the site", "1", "http://github.com/", "pas enregistrée pour ce site"],
        ["a login without an address", "4", "https://github.com/", "pas enregistrée pour ce site"],
        ["a deleted login", "gone", "https://github.com/", "n'existe plus"],
        ["a card", "2", "https://github.com/", "n'existe plus"],
    ])("refuses %s", (_name, id, pageUrl, message) => {
        expect(() => readCredentials(vault, id, pageUrl)).toThrow(message);
    });
});

describe("readField", () => {
    test.each([["username", "octo"], ["password", "SECRET-PASSWORD"], ["totp", "94287082"]] as const)(
        "reads the %s", async (field, value) => {
            await expect(readField(vault, "1", field, RFC_TIME_MS)).resolves.toBe(value);
        });

    test.each([
        ["an empty field", "4", "password", "vide"],
        ["a login without 2FA", "4", "totp", "vide"],
        ["an unreadable 2FA key", "5", "totp", "Clé 2FA illisible"],
        ["a deleted login", "gone", "password", "n'existe plus"],
        ["a card", "2", "username", "n'existe plus"],
    ] as const)("refuses %s", async (_name, id, field, message) => {
        await expect(readField(vault, id, field, 0)).rejects.toThrow(message);
    });
});
