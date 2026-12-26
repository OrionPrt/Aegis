# Référence API

Base URL : `/api` (préfixe géré par `vercel.json` en prod, `http://localhost:3000/api`
en dev). Toutes les routes protégées attendent `Authorization: Bearer <accessToken>`
et le cookie `aegis_rt` est géré automatiquement par le navigateur
(`credentials: "include"`).

Codes d'erreur communs : `400` (payload invalide, Zod), `401` (non authentifié
ou identifiants incorrects), `404` (ressource introuvable), `429` (rate limit
global ou verrouillage de compte, avec header `Retry-After`).

## `/api/auth`

### `POST /api/auth/register`

Crée un compte **en attente de confirmation** et envoie un lien par email. Le
mot de passe maître ne transite jamais - seul `authKeyHex` (dérivé côté
client) est envoyé. N'ouvre aucune session.

```json
// Requête
{ "email": "a@b.com", "authKeyHex": "<64 hex>", "saltBase64": "<32 octets en base64>", "kdfVersion": 1 }

// Réponse 202 - identique que l'adresse soit libre, inscrite ou en attente
{ "message": "Si cette adresse peut être utilisée, un email de confirmation vient d'y être envoyé. …" }
```

### `POST /api/auth/verify-email`

```json
// Requête : le jeton du lien /verify-email?token=…
{ "token": "<base64url>" }

// Réponse 200
{ "message": "Adresse confirmée. Vous pouvez vous connecter." }
```
`400` si le lien est invalide, déjà utilisé ou expiré (24 h).

### `POST /api/auth/resend-verification`

```json
// Requête
{ "email": "a@b.com" }

// Réponse 202 - identique dans tous les cas
{ "message": "Si une inscription attend d'être confirmée pour cette adresse, un nouveau lien vient d'y être envoyé." }
```

### `GET /api/auth/salt?email=...`

Retourne le sel Argon2id de l'utilisateur et la version des paramètres Argon2
de son compte, ou un sel factice et la version actuelle si l'email n'existe pas
(anti-énumération). Toujours `200` pour un email valide.

```json
{ "saltBase64": "<base64>", "kdfVersion": 1 }
```

### `POST /api/auth/login`

```json
// Requête
{ "email": "a@b.com", "authKeyHex": "<64 hex>" }

// Réponse 200
{ "accessToken": "<jwt>", "expiresAt": 1234567890000 }
```
`401` si identifiants incorrects, `429` si l'adresse est verrouillée (qu'elle
ait un compte ou non), `403` avec `"code": "EMAIL_NOT_VERIFIED"` si le mot de
passe est bon mais l'adresse pas encore confirmée. Pose le cookie
`aegis_rt` (révoque d'abord toute session existante pour ce compte sur ce
même navigateur - voir [security-model.md](./security-model.md)).

**Extension navigateur** : avec `"client": "extension"`, la session est
indépendante de celle du site. Aucun cookie n'est lu ni posé, le refresh token
est renvoyé dans le corps.

```json
// Requête (previousSessionId optionnel : session d'extension à remplacer)
{ "email": "a@b.com", "authKeyHex": "<64 hex>", "client": "extension", "previousSessionId": "cmu..." }

// Réponse 200
{ "accessToken": "<jwt>", "expiresAt": 1234567890000, "refreshToken": "<token>", "sessionId": "cmu..." }
```

### `POST /api/auth/change-password` 🔒

```json
// Requête
{
  "currentAuthKeyHex": "<64 hex>",
  "newAuthKeyHex": "<64 hex>",
  "vault": { "ciphertext": "<base64>", "iv": "<16 chars base64>" },
  "baseVersion": 3
}

// Réponse 200
{ "message": "Mot de passe maître changé. Reconnectez-vous." }
```
`409` si le coffre a été modifié depuis `baseVersion` (version renvoyée par
`GET /api/vault`) : rien n'est changé, le client doit recharger le coffre.
Remplace `authKeyHash` + le vault en une opération atomique, révoque **toutes**
les sessions, efface le cookie. `401` si `currentAuthKeyHex` incorrect (compte
comme tentative échouée), `429` si verrouillé.

### `POST /api/auth/refresh`

Site : aucun body - utilise le cookie `aegis_rt`. Fait une rotation du refresh token.

```json
{ "accessToken": "<jwt>", "expiresAt": 1234567890000 }
```
`401` si le cookie est absent ou invalide (et l'efface le cas échéant).

Extension : `{ "refreshToken": "<token>" }`. La réponse contient en plus le
nouveau `refreshToken`. Dès qu'un body est envoyé, le cookie est ignoré : `400`
si le body est mal formé, `401` si le token est invalide.

### `POST /api/auth/logout`

Révoque la session correspondant au cookie `aegis_rt` et l'efface. Toujours
`200`, même sans cookie.

Extension : `{ "refreshToken": "<token>" }` révoque sa session sans toucher à
celle du site (`400` si le body est mal formé).

## `/api/vault`

Toutes les routes sont protégées (`requireAuth`, 🔒). Le serveur ne valide que
la forme du payload, jamais le contenu (opaque et chiffré).

### `GET /api/vault` 🔒

Seule route 🔒 ouverte aux sessions de l'extension ; les autres leur répondent 403.

```json
// Vault existant
{ "vault": { "ciphertext": "<base64>", "iv": "<base64>" }, "version": 3, "updatedAt": 1234567890000 }

// Premier accès après inscription (aucun vault sauvegardé)
{ "vault": null, "version": 0 }
```

### `PUT /api/vault` 🔒

Remplace intégralement le vault chiffré, à condition qu'il soit encore à la
version `baseVersion` dont part le client (champ requis, entier ≥ 0). Sinon
`409` avec la version actuelle (`{ "message", "version" }`) : un autre appareil
a sauvegardé entre-temps, ses changements ne sont pas écrasés. La réponse `200`
renvoie la nouvelle `version`.

```json
// Requête
{ "ciphertext": "<base64, max 4 Mio>", "iv": "<16 chars base64>" }

// Réponse 200
{ "message": "Vault sauvegardé." }
```

Un corps au-delà de la limite (`VAULT_BODY_LIMIT`, `lib/limits.ts`) est refusé
en `413` avec un message explicite. La limite reste sous les 4,5 Mo acceptés
par les fonctions Vercel, en requête comme en réponse.

### `DELETE /api/vault` 🔒

Supprime définitivement le compte et le vault - action irréversible. Exige une
re-preuve du mot de passe maître.

```json
// Requête
{ "authKeyHex": "<64 hex>" }

// Réponse 200
{ "message": "Compte et vault supprimés définitivement." }
```
`401` si mot de passe incorrect (compte comme tentative échouée, peut
déclencher un verrou), `429` si déjà verrouillé.

## `/api/sessions`

Toutes protégées (🔒).

### `GET /api/sessions` 🔒

Liste les sessions actives (non expirées) de l'utilisateur, avec un flag
`isCurrent` (la session dont l'id figure dans l'access token de la requête, `sid`).

```json
{
  "sessions": [
    {
      "id": "cmu...", "userAgent": "...", "ipAddress": "...",
      "lastUsedAt": "...", "createdAt": "...", "expiresAt": "...",
      "client": "WEB", "isCurrent": true
    }
  ]
}
```

`client` vaut `WEB` (site) ou `EXTENSION` (extension navigateur).

### `DELETE /api/sessions/:id` 🔒

Révoque une session précise appartenant à l'utilisateur. `404` si elle
n'existe pas ou appartient à quelqu'un d'autre.

### `DELETE /api/sessions` 🔒

Révoque toutes les sessions de l'utilisateur (déconnexion globale) et efface
le cookie courant.

### `GET /api/sessions/audit` 🔒

Historique paginé du journal d'audit de l'utilisateur.

Paramètres query : `limit` (défaut 50, max 100), `offset` (défaut 0).

```json
{
  "logs": [
    { "id": "...", "action": "LOGIN_SUCCESS", "ipAddress": "...", "userAgent": "...", "metadata": {}, "createdAt": "..." }
  ],
  "total": 42, "limit": 50, "offset": 0
}
```

Valeurs possibles de `action` : `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`,
`REGISTER`, `VAULT_READ`, `VAULT_WRITE`, `SESSION_REVOKED`,
`ACCOUNT_DELETED`, `ACCOUNT_DELETE_FAILED`, `PASSWORD_CHANGE_ATTEMPT`.

## Divers

### `GET /api/health`

Health check public, sans authentification.

```json
{ "status": "ok" }
```

### Rate limiting global

Toutes les routes (`preHandler` global dans `build-app.ts`) sont limitées à
100 requêtes/minute/IP via Upstash Redis (sliding window). `429` avec header
`Retry-After` en cas de dépassement - distinct du verrouillage de compte
(qui est par utilisateur, pas par IP).
