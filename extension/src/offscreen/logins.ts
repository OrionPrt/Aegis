/** Lecture des connexions du coffre : ce qui est listé, copié, ou écrit dans une page. */

import type { VaultEntry } from "../../../frontend/src/lib/crypto";
import { generateTotpCode } from "../../../frontend/src/lib/totp";
import type { VaultData } from "../../../frontend/src/lib/vault-format";
import type { VaultEntryExtended } from "../../../frontend/src/pages/vault/types";
import { UserFacingError } from "../shared/errors";
import { matchSite } from "../shared/site-match";
import type { CopyableField, Credentials, LoginSummary } from "../shared/status";

function asLogin(entry: VaultEntry): VaultEntryExtended | null {
    const extended = entry as VaultEntryExtended;
    return extended.category === "login" ? extended : null;
}

/** Connexions du coffre, dans l'ordre choisi sur le site. Ni cartes ni notes. */
export function listLogins(vault: VaultData): LoginSummary[] {
    return vault.entries.flatMap((entry) => {
        const login = asLogin(entry);
        if (!login) return [];
        return [{
            id:          login.id,
            label:       login.label,
            username:    login.username ?? "",
            url:         login.url ?? "",
            tags:        login.tags ?? [],
            hasPassword: !!login.password,
            hasTotp:     !!login.totpSecret,
        }];
    });
}

async function totpCode(login: VaultEntryExtended, now: number): Promise<string | undefined> {
    if (!login.totpSecret) return undefined;
    try {
        return await generateTotpCode({
            secret:    login.totpSecret,
            algorithm: login.totpAlgorithm ?? "SHA-1",
            digits:    login.totpDigits ?? 6,
            period:    login.totpPeriod ?? 30,
        }, now);
    } catch (cause) {
        throw new UserFacingError("Clé 2FA illisible. Corrigez-la sur le site.", { cause });
    }
}

function findLogin(vault: VaultData, id: string): VaultEntryExtended {
    const entry = vault.entries.find((e) => e.id === id);
    const login = entry && asLogin(entry);
    if (!login) throw new UserFacingError("Cette connexion n'existe plus.");
    return login;
}

/** Le popup ne propose que les connexions du site ; la règle est imposée ici. */
export function readCredentials(vault: VaultData, id: string, pageUrl: string): Credentials {
    const { url = "", username = "", password = "" } = findLogin(vault, id);
    if (!matchSite(url, pageUrl)) throw new UserFacingError("Cette connexion n'est pas enregistrée pour ce site.");
    return { username, password };
}

export async function readField(vault: VaultData, id: string, field: CopyableField, now: number): Promise<string> {
    const login = findLogin(vault, id);
    const value = field === "totp" ? await totpCode(login, now) : login[field];
    if (!value) throw new UserFacingError("Ce champ est vide.");
    return value;
}
