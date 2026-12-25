/**
 * Session et coffre déchiffré, en mémoire uniquement, dans le document
 * offscreen : ils survivent à la fermeture du popup et à l'arrêt du service
 * worker, jamais à celle du navigateur.
 */

import { decryptVault, deriveKeys, type DerivedKeys } from "../../../frontend/src/lib/crypto";
import { EMPTY_VAULT, type VaultData } from "../../../frontend/src/lib/vault-format";
import { UserFacingError } from "../shared/errors";
import type { RememberedAccount, VaultStatus } from "../shared/status";
import type { ApiClient, ExtensionSession, SaltResponse } from "./api-client";

/** Sans utiliser l'extension pendant ce délai : verrouillage (comme le site). */
export const IDLE_LOCK_MS = 10 * 60_000;

/** chrome.storage n'existe pas dans un document offscreen : voir main.ts. */
export interface AccountStore {
    load(): Promise<RememberedAccount | null>;
    save(account: RememberedAccount): Promise<void>;
    /** N'oublie que cette session : une plus récente a pu la remplacer. */
    forgetSession(sessionId: string): Promise<void>;
}

export interface VaultSessionDeps {
    api: ApiClient;
    store: AccountStore;
    now: () => number;
    onChange: (status: VaultStatus) => void;
}

export interface VaultSession {
    /** Lire l'état compte comme une utilisation : le popup le fait en s'ouvrant. */
    status(): VaultStatus;
    unlock(email: string, password: string): Promise<VaultStatus>;
    lock(): Promise<VaultStatus>;
    lockIfIdle(): void;
}

type State =
    | { kind: "locked" }
    | { kind: "unlocking" }
    | { kind: "unlocked"; email: string; session: ExtensionSession; vault: VaultData };

const LOCKED: State = { kind: "locked" };

function describe(state: State): VaultStatus {
    if (state.kind !== "unlocked") return { state: state.kind };
    return { state: "unlocked", email: state.email, entryCount: state.vault.entries.length };
}

async function deriveAccountKeys(password: string, email: string, salt: SaltResponse): Promise<DerivedKeys> {
    try {
        return await deriveKeys(password, email, salt.saltBase64, salt.kdfVersion);
    } catch (cause) {
        throw new UserFacingError("Ce compte demande une version plus récente. Mettez l'extension à jour.", { cause });
    }
}

export function createVaultSession({ api, store, now, onChange }: VaultSessionDeps): VaultSession {
    let state: State = LOCKED;
    let lastUsedAt = now();

    function setState(next: State): void {
        state = next;
        onChange(describe(next));
    }

    /** Ferme la session côté serveur. Un échec ne retient pas le verrouillage. */
    async function closeSession(session: ExtensionSession): Promise<void> {
        try {
            await api.logout(session.refreshToken);
            await store.forgetSession(session.sessionId);
        } catch (err) {
            // L'id reste mémorisé : la prochaine connexion remplacera la session.
            console.warn("[aegis] Session non fermée côté serveur.", err);
        }
    }

    async function lock(): Promise<VaultStatus> {
        const previous = state;
        if (previous.kind !== "locked") setState(LOCKED);
        if (previous.kind === "unlocked") await closeSession(previous.session);
        return describe(state);
    }

    function lockIfIdle(): void {
        const elapsed = now() - lastUsedAt;
        // Négatif : l'horloge a été reculée, le délai n'est plus mesurable.
        const idle = elapsed >= IDLE_LOCK_MS || elapsed < 0;
        if (state.kind === "unlocked" && idle) void lock();
    }

    async function openVault(session: ExtensionSession, keys: DerivedKeys): Promise<VaultData> {
        const payload = await api.fetchVault(session.accessToken);
        if (!payload) return EMPTY_VAULT;
        try {
            return await decryptVault(payload, keys.masterKey);
        } catch (cause) {
            throw new UserFacingError("Coffre illisible. Mettez l'extension à jour, ou ouvrez Aegis sur le site.", { cause });
        }
    }

    async function unlock(rawEmail: string, password: string): Promise<VaultStatus> {
        lockIfIdle();
        if (state.kind === "unlocking") throw new UserFacingError("Déverrouillage déjà en cours.");
        if (state.kind === "unlocked") throw new UserFacingError("Le coffre est déjà déverrouillé.");

        // L'objet identifie cette tentative : un verrouillage le remplace.
        const attempt: State = { kind: "unlocking" };
        setState(attempt);
        const isCurrent = (): boolean => state === attempt;
        const checkNotCancelled = (): void => {
            if (!isCurrent()) throw new UserFacingError("Déverrouillage annulé.");
        };

        const email = rawEmail.trim().toLowerCase();
        let session: ExtensionSession | null = null;
        try {
            const keys = await deriveAccountKeys(password, email, await api.fetchSalt(email));
            const previousSessionId = (await store.load())?.sessionId ?? null;
            checkNotCancelled();
            session = await api.login({ email, authKeyHex: keys.authKeyHex, previousSessionId });
            checkNotCancelled();
            await store.save({ email, sessionId: session.sessionId });
            const vault = await openVault(session, keys);
            checkNotCancelled();

            lastUsedAt = now();
            setState({ kind: "unlocked", email, session, vault });
            return describe(state);
        } catch (err) {
            if (isCurrent()) setState(LOCKED);
            if (session) await closeSession(session);
            throw err;
        }
    }

    return {
        status() {
            lockIfIdle();
            lastUsedAt = now();
            return describe(state);
        },
        unlock,
        lock,
        lockIfIdle,
    };
}
