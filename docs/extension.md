# Extension navigateur

Extension Chrome / Edge (Manifest V3, Chrome 116 minimum), workspace
`extension/`. Elle lit le coffre sans jamais le modifier. À ce stade elle
déverrouille et verrouille le coffre ; la recherche, la copie et le remplissage
ne sont pas encore là, et elle n'est pas publiée.

## Trois contextes

| Contexte | Fichiers | Rôle |
|---|---|---|
| Popup | `src/popup/` | Interface React. Ne garde rien : Chrome le détruit dès qu'il perd le focus |
| Document offscreen | `src/offscreen/` | Session, dérivation de clé, appels à l'API et coffre déchiffré, **en mémoire uniquement** |
| Service worker | `src/background/` | Stockage, création du document offscreen, verrouillage de l'ordinateur. Sans état : Chrome l'arrête à volonté |

Ils échangent par messages (`src/shared/messages.ts`). Seules les pages et le
service worker de l'extension sont écoutés : un script injecté dans un site
porte le même identifiant d'extension, mais il est ignoré. Le popup ne reçoit
que l'état du coffre (`VaultStatus`), jamais de clé ni de jeton.

`crypto.ts` et `vault-format.ts` sont importés depuis `frontend/src/lib` : le
site et l'extension partagent exactement le même chiffrement.

## Verrouillage

- à la demande, depuis le popup ;
- après 10 minutes sans ouvrir l'extension (`IDLE_LOCK_MS`), à l'heure réelle :
  une mise en veille compte ;
- quand l'ordinateur se verrouille (`chrome.idle`) ;
- à la fermeture du navigateur, qui efface la mémoire.

Verrouiller efface aussitôt le coffre et les jetons, puis ferme la session côté
serveur. Hors ligne, la session reste ouverte côté serveur (24 h au plus) ; la
connexion suivante au même compte la remplace.

Révoquer la session de l'extension depuis la page Sessions invalide ses jetons,
mais ne verrouille pas encore un coffre déjà déverrouillé.

## Données sur le disque

`chrome.storage.local` contient l'email du dernier compte (pour préremplir le
formulaire) et l'id de sa session, qui ne donne aucun accès. Ni mot de passe, ni
clé, ni jeton, ni contenu du coffre.

## Permissions

`storage`, `offscreen`, `idle`, et l'accès au seul domaine d'Aegis. Cet accès
permet d'appeler l'API sans ouvrir de CORS côté serveur. Un test
(`test/manifest.test.ts`) échoue si une permission est ajoutée. La CSP
n'autorise que le code de l'extension et les connexions vers Aegis.

## Construire et essayer

```bash
npm run build:extension
```

Puis, dans `chrome://extensions` : activer le mode développeur, « Charger
l'extension non empaquetée », choisir `extension/dist`. Ce build parle à la
production ; pour un backend local, `AEGIS_ORIGIN` change l'adresse (HTTPS exigé
hors `localhost`) :

```bash
AEGIS_ORIGIN=http://localhost:3000 npm run build:extension
```

Vercel ne construit que le site : un déploiement ne met pas l'extension à jour.
