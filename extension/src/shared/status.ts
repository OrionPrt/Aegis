/** Connexion telle que le popup la liste : de quoi la reconnaître, aucun secret. */
export interface LoginSummary {
    id: string;
    label: string;
    username: string;
    url: string;
    tags: string[];
    hasPassword: boolean;
    hasTotp: boolean;
}

/** Ce que le popup peut faire copier ; la valeur elle-même ne lui parvient pas. */
export type CopyableField = "username" | "password" | "totp";

/** Ce qui est écrit dans la page. Un champ absent du coffre est vide. */
export interface Credentials {
    username: string;
    password: string;
}

/** État du coffre tel que le popup le voit : jamais de clé, de jeton ni de secret. */
export type VaultStatus =
    | { state: "locked" }
    | { state: "unlocking" }
    | { state: "unlocked"; email: string; logins: LoginSummary[] };

/**
 * Compte et session de la dernière connexion, seules données gardées sur
 * disque. `sessionId` ne donne aucun accès : le serveur s'en sert pour
 * remplacer une session restée ouverte (navigateur fermé, réponse perdue). Il
 * est gardé même après une déconnexion réussie : nommer une session disparue
 * est sans effet.
 */
export interface RememberedAccount {
    email: string;
    sessionId: string;
}
