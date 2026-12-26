/**
 * Session et coffre déchiffré, en mémoire uniquement, dans le document
 * offscreen : ils survivent à la fermeture du popup et à l'arrêt du service
 * worker, jamais à celle du navigateur.
 */

import { decryptVault, deriveKeys, type DerivedKeys } from "../../../frontend/src/lib/crypto";
import { EMPTY_VAULT, type VaultData } from "../../../frontend/src/lib/vault-format";
import { ApiError, UserFacingError } from "../shared/errors";
import type { CopyableField, Credentials, RememberedAccount, VaultStatus } from "../shared/status";
import type { ApiClient, ExtensionSession, SaltResponse } from "./api-client";
import { listLogins, readCredentials, readField } from "./logins";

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
    /**
     * Relit le coffre sur le serveur. Verrouille si la session n'existe plus
     * (révoquée depuis le site, mot de passe changé) ; hors ligne, lève une
     * erreur et garde le coffre déjà lu.
     */
    sync(): Promise<VaultStatus>;
    /** Valeur à copier. La lire compte comme une utilisation. */
    read(loginId: string, field: CopyableField): Promise<string>;
    /** De quoi remplir cette page, si la connexion est la sienne. Compte comme une utilisation. */
    credentials(loginId: string, pageUrl: string): Promise<Credentials>;
    lock(): Promise<VaultStatus>;
    lockIfIdle(): void;
}

interface Unlocked {
    kind: "unlocked";
    email: string;
    session: ExtensionSession;
    keys: DerivedKeys;
    vault: VaultData;
}
type State = { kind: "locked" } | { kind: "unlocking" } | Unlocked;

const HTTP_UNAUTHORIZED = 401;

function isUnauthorized(err: unknown): boolean {
    return err instanceof ApiError && err.status === HTTP_UNAUTHORIZED;
}

const LOCKED: State = { kind: "locked" };

function describe(state: State): VaultStatus {
    if (state.kind !== "unlocked") return { state: state.kind };
    return { state: "unlocked", email: state.email, logins: listLogins(state.vault) };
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
            setState({ kind: "unlocked", email, session, keys, vault });
            return describe(state);
        } catch (err) {
            if (isCurrent()) setState(LOCKED);
            if (session) await closeSession(session);
            throw err;
        }
    }

    /** Le coffre ouvert par cette session, ou null s'il a été verrouillé depuis. */
    function opened(sessionId: string): Unlocked | null {
        return state.kind === "unlocked" && state.session.sessionId === sessionId ? state : null;
    }

    async function renewSession({ session }: Unlocked): Promise<ExtensionSession> {
        const renewed = { ...session, ...await api.refresh(session.refreshToken) };
        const current = opened(session.sessionId);
        if (!current) {
            // Verrouillé entre-temps, avec un jeton que l'échange a périmé.
            await closeSession(renewed);
            throw new UserFacingError("Le coffre est verrouillé.");
        }
        state = { ...current, session: renewed };
        return renewed;
    }

    async function fetchLatestVault(from: Unlocked): Promise<VaultData> {
        try {
            return await openVault(from.session, from.keys);
        } catch (err) {
            if (!isUnauthorized(err)) throw err;
        }
        // Jeton d'accès expiré (15 min), ou session révoquée : le refresh tranche.
        return openVault(await renewSession(from), from.keys);
    }

    async function performSync(): Promise<VaultStatus> {
        lockIfIdle();
        if (state.kind !== "unlocked") return describe(state);
        const { sessionId } = state.session;
        try {
            const vault = await fetchLatestVault(state);
            const current = opened(sessionId);
            if (current) setState({ ...current, vault });
            return describe(state);
        } catch (err) {
            if (!isUnauthorized(err) || !opened(sessionId)) throw err;
            // L'id reste mémorisé : après une réponse de renouvellement perdue,
            // la session existe encore, et la prochaine connexion la remplacera.
            setState(LOCKED);
            throw new UserFacingError("Votre session a été fermée. Déverrouillez à nouveau le coffre.");
        }
    }

    function openedVault(): VaultData {
        lockIfIdle();
        if (state.kind !== "unlocked") throw new UserFacingError("Le coffre est verrouillé.");
        lastUsedAt = now();
        return state.vault;
    }

    // Une seule à la fois : un refresh token ne s'échange qu'une fois.
    let syncing: Promise<VaultStatus> | null = null;

    return {
        sync() {
            syncing ??= performSync().finally(() => { syncing = null; });
            return syncing;
        },
        async read(loginId, field) {
            return readField(openedVault(), loginId, field, now());
        },
        async credentials(loginId, pageUrl) {
            return readCredentials(openedVault(), loginId, pageUrl);
        },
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
