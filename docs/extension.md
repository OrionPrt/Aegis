# Extension navigateur

Extension Chrome / Edge (Manifest V3, Chrome 116 minimum), workspace
`extension/`. Elle lit le coffre sans jamais le modifier : elle liste les
connexions (ni cartes ni notes), les recherche, copie l'identifiant, le mot de
passe ou le code 2FA, et remplit la page ouverte. Publication :
[extension-store.md](./extension-store.md).

## Trois contextes

| Contexte | Fichiers | Rôle |
|---|---|---|
| Popup | `src/popup/` | Interface React. Ne garde rien : Chrome le détruit dès qu'il perd le focus |
| Document offscreen | `src/offscreen/` | Session, dérivation de clé, appels à l'API et coffre déchiffré, **en mémoire uniquement** |
| Service worker | `src/background/` | Stockage, création du document offscreen, remplissage des pages, verrouillage de l'ordinateur. Sans état : Chrome l'arrête à volonté |

Ils échangent par messages (`src/shared/messages.ts`). Seules les pages et le
service worker de l'extension sont écoutés : un script injecté dans un site
porte le même identifiant d'extension, mais il est ignoré. Le popup ne reçoit
que l'état du coffre (`VaultStatus`) : nom, identifiant, adresse et tags des
connexions, jamais de mot de passe, de clé ni de jeton.

`crypto.ts`, `vault-format.ts`, `totp.ts` et `url.ts` sont importés depuis
`frontend/src/lib` : le site et l'extension partagent exactement le même code.

## Copie

Le popup demande la copie d'un champ par l'id de la connexion ; le document
offscreen écrit lui-même dans le presse-papiers (`src/offscreen/clipboard.ts`),
donc le mot de passe ne passe pas par le popup. Il vide le presse-papiers 30 s
plus tard, même si le popup est fermé. Quitter le navigateur, recharger ou mettre
à jour l'extension avant ce délai annule l'effacement. L'effacement se fait à
l'aveugle : une valeur copiée ailleurs entre-temps est effacée aussi. Vérifier
demanderait la permission de lire tout ce que l'utilisateur copie.

## Remplissage

Les connexions du site ouvert apparaissent en premier, avec un bouton
« Remplir ». Rien n'est jamais rempli sans ce clic, et le formulaire n'est
jamais envoyé.

**Quelles connexions** (`src/shared/site-match.ts`) : même domaine enregistrable
d'après la Public Suffix List (`tldts`, embarquée), l'hôte exact en premier.
`accounts.google.com` et `mail.google.com` vont ensemble ; `alice.github.io` et
`bob.github.io`, non. Sans domaine public (IP, `localhost`, réseau local),
l'hôte et le port doivent être identiques. Une connexion enregistrée en HTTPS
n'est pas proposée sur une page HTTP. Sans adresse enregistrée, une connexion
n'est proposée nulle part : il reste la copie.

**Déroulement** (`src/background/fill-page.ts`) :

1. le service worker lit l'adresse et l'identifiant du document dans la page
   elle-même, sans se fier au popup ;
2. le document offscreen ne donne l'identifiant et le mot de passe que si cette
   adresse correspond à la connexion ;
3. le service worker les écrit dans ce document précis : si l'onglet a changé de
   page entre-temps, Chrome refuse.

Le popup ne voit pas passer le mot de passe. La page ne reçoit que ce qui est
écrit dans ses champs.

**Quels champs** (`src/background/fill-form.ts`) : champs visibles et modifiables
de la page principale, composants web compris ; les champs leurres hors de
l'écran ou de taille nulle sont écartés. Les champs de nouveau mot de passe, de
code à usage unique ou de carte signalés par le site (`autocomplete`) sont
laissés vides. Une page que le site isole de lui-même (CSP `sandbox`) n'est pas
remplie. Une connexion en deux étapes se remplit en deux clics.

Limites : les formulaires placés dans une iframe ne sont pas remplis, ni le code
2FA (à copier). Le choix du champ reste une heuristique ; sur un site atypique,
la copie prend le relais. Une page d'inscription qui ne signale pas ses champs
peut recevoir le mot de passe enregistré.

## Synchronisation

Ouvrir le popup affiche aussitôt le coffre déjà en mémoire, puis le relit sur le
serveur. Si le jeton d'accès a expiré, il est renouvelé une fois. Hors ligne, la
liste reste utilisable avec un message d'erreur.

## Verrouillage

- à la demande, depuis le popup ;
- après 10 minutes sans ouvrir l'extension, copier ni remplir (`IDLE_LOCK_MS`), à l'heure
  réelle : une mise en veille compte ;
- quand l'ordinateur se verrouille (`chrome.idle`) ;
- à l'ouverture suivante du popup, si sa session a été révoquée depuis la page
  Sessions ou si le mot de passe maître a changé ;
- à la fermeture du navigateur, qui efface la mémoire.

Verrouiller efface aussitôt le coffre et les jetons, puis ferme la session côté
serveur. Hors ligne, la session reste ouverte côté serveur (24 h au plus) ; la
connexion suivante au même compte la remplace.

Révoquer la session invalide ses jetons aussitôt, mais le coffre déjà déchiffré
reste en mémoire jusqu'à l'ouverture suivante du popup ou au verrouillage
automatique.

## Données sur le disque

`chrome.storage.local` contient l'email du dernier compte (pour préremplir le
formulaire) et l'id de sa session, qui ne donne aucun accès. Ni mot de passe, ni
clé, ni jeton, ni contenu du coffre.

## Permissions

`storage`, `offscreen`, `idle`, `clipboardWrite`, `activeTab`, `scripting`, et
l'accès au seul domaine d'Aegis. `activeTab` ouvre à l'extension l'onglet où
l'utilisateur clique sur son icône, jusqu'à ce qu'il change de site : elle ne
voit aucune autre page. L'accès au domaine d'Aegis permet
d'appeler l'API sans ouvrir de CORS côté serveur. Un test
(`test/manifest.test.ts`) échoue si une permission est ajoutée. La CSP n'autorise que le code de l'extension et les connexions vers Aegis.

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
