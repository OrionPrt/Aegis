# Publier l'extension sur le Chrome Web Store

Le paquet, les textes et les images à fournir. La publication elle-même se fait
à la main, dans le [tableau de bord](https://chrome.google.com/webstore/devconsole).

## Construire le paquet

```bash
npm run package --workspace=extension
```

Produit `extension/aegis-extension.zip`, toujours construit pour la production.
Chaque envoi demande une `version` plus grande dans `extension/package.json`.

## Avant le premier envoi

1. Créer un compte développeur (frais uniques, email définitif : préférer une
   adresse dédiée) et vérifier l'email de contact.
2. Déployer le site : la page `/privacy` doit déjà décrire l'extension.
3. Relire la politique de confidentialité, encore marquée « premier jet ».

## Fiche

- **Nom** et **résumé** : repris du manifeste.
- **Catégorie** : Outils. **Langue** : français.
- **Icône** : `extension/public/icons/icon-128.png`.
- **Captures** (1280×800) : `extension/store/*.png`, dans l'ordre. Données fictives.
- **Site web** : `https://www.aegis-protect.fr`.
- **Règles de confidentialité** : `https://www.aegis-protect.fr/privacy`.

**Description**

> Retrouvez les mots de passe de votre coffre-fort Aegis sans quitter la page où vous en avez besoin.
>
> • Remplir : sur une page de connexion, Aegis propose les identifiants de ce site. Un clic les écrit dans la page, et c'est toujours vous qui validez.
> • Chercher : par nom, identifiant, adresse ou tag.
> • Copier : identifiant, mot de passe ou code 2FA. Le presse-papiers est vidé après 30 secondes.
> • Verrouiller : à la demande, après 10 minutes sans utiliser l'extension, ou quand l'ordinateur se verrouille.
>
> Chiffrement de bout en bout : votre coffre est déchiffré sur votre appareil, avec un mot de passe maître qui n'est jamais envoyé. Aegis ne peut pas lire son contenu.
>
> Pour proposer les bons identifiants, l'extension lit l'adresse de l'onglet ouvert, uniquement quand vous cliquez sur son icône. Cette adresse reste sur votre appareil.
>
> Un compte Aegis est nécessaire (https://www.aegis-protect.fr). L'extension lit votre coffre ; les ajouts et les modifications se font sur le site. Les formulaires intégrés dans un cadre (iframe) ne sont pas remplis.

## Onglet Confidentialité

**Objectif unique**

> Donner accès au coffre-fort de mots de passe Aegis de l'utilisateur dans le navigateur : trouver une connexion, la copier ou remplir la page de connexion ouverte.

**Justification des autorisations**

| Autorisation | Texte |
|---|---|
| `activeTab` | Lire l'adresse de l'onglet où l'utilisateur clique sur l'icône, pour proposer les connexions de ce site, et remplir cette page s'il clique sur « Remplir ». |
| `scripting` | Écrire l'identifiant et le mot de passe choisis dans les champs de connexion de la page, après le clic sur « Remplir ». |
| `storage` | Mémoriser l'email du dernier compte et l'identifiant de sa session. Aucun mot de passe, aucune clé. |
| `offscreen` | Garder le coffre déverrouillé en mémoire quand le popup se ferme, copier dans le presse-papiers et le vider après 30 secondes. |
| `idle` | Verrouiller le coffre quand l'ordinateur se verrouille. |
| `clipboardWrite` | Copier l'identifiant, le mot de passe ou le code 2FA choisi, puis vider le presse-papiers. |
| `https://www.aegis-protect.fr/*` | Appeler l'API d'Aegis pour ouvrir une session et récupérer le coffre chiffré. |

**Code distant** : non. Tout le code est dans le paquet, y compris le module
WebAssembly d'Argon2id.

**Données utilisées**, à cocher (les intitulés du formulaire peuvent différer) :

| Type | Pourquoi |
|---|---|
| Informations personnelles | Email du compte |
| Informations d'authentification | Coffre-fort, déchiffré sur l'appareil ; empreinte envoyée pour la connexion |
| Position | Seulement si l'intitulé cite l'adresse IP : elle est enregistrée à la connexion |
| Historique Web | L'adresse de l'onglet est lue au clic, sans être enregistrée ni envoyée. Le Store demande de déclarer aussi ce qui reste sur l'appareil |

Les trois engagements (pas de vente, pas d'usage sans rapport, pas d'usage pour
le crédit) sont respectés : voir la page `/privacy`.

## Instructions de test

Facultatif, mais l'extension ne montre rien sans compte. Créer un compte réservé
aux examinateurs, avec deux ou trois connexions fictives, et donner ses
identifiants dans le tableau de bord. Jamais dans ce dépôt.
Une connexion depuis un nouveau réseau envoie un email d'alerte à ce compte :
c'est normal.

## Distribution

Commencer en « Non répertoriée » : seules les personnes qui ont le lien peuvent
l'installer. Passer en « Publique » après quelques jours d'usage.
Le même paquet peut être envoyé sur le site des modules Microsoft Edge.
