/** État du coffre tel que le popup le voit : jamais de clé, de jeton ni de secret. */
export type VaultStatus =
    | { state: "locked" }
    | { state: "unlocking" }
    | { state: "unlocked"; email: string; entryCount: number };

/**
 * Compte et session de la dernière connexion, seules données gardées sur
 * disque. `sessionId` ne donne aucun accès : le serveur s'en sert pour
 * remplacer une session que la fermeture du navigateur a laissée ouverte.
 */
export interface RememberedAccount {
    email: string;
    sessionId: string | null;
}
