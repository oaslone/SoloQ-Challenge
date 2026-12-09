# Classement automatique – SoloQ Challenge

Toutes les heures, un robot GitHub lit la page OP.GG de chaque participant et met à jour une page web de classement. C'est gratuit et ça ne demande aucune clé Riot.

## Installation (environ 10 minutes, une seule fois)

1. **Crée un compte GitHub** sur github.com, si tu n'en as pas déjà un.
2. **Crée un dépôt public** : bouton **New repository**, nom `soloq-challenge`, option **Public**, puis **Create repository**.
3. **Envoie les fichiers** : clique sur **uploading an existing file** et fais glisser **tout le contenu du dossier dézippé**, y compris le dossier `.github`, puis **Commit changes**.
   - Sur Mac, le dossier `.github` est caché. Pour l'afficher dans le Finder, fais `Cmd + Maj + .`.
   - Si `.github` ne passe pas : **Add file → Create new file**, tape le nom `.github/workflows/update.yml` et colle le contenu du fichier.
4. **Autorise le robot à écrire** : **Settings → Actions → General → Workflow permissions**, coche **Read and write permissions** et clique sur **Save**.
5. **Publie la page** : **Settings → Pages**, puis **Source : Deploy from a branch**, branche **main**, dossier **/ (root)**, et **Save**. Au bout d'une minute ou deux, l'adresse s'affiche : `https://<ton-pseudo>.github.io/soloq-challenge/`. C'est le lien à partager aux participants.
6. **Premier test** : onglet **Actions → Mise à jour du classement → Run workflow**. Quand l'exécution est verte, recharge la page. Si elle est rouge, ouvre-la et regarde les lignes `ERREUR`.

Ensuite, tout tourne tout seul, toutes les heures.

## Gérer le challenge

Pour modifier un fichier, ouvre-le sur GitHub, clique sur le crayon, fais la modification, puis **Commit changes**.

**`participants.json`** : la liste des joueurs. Ajoute une ligne par joueur.
```json
{ "nom": "Karim", "riotId": "Pseudo#TAG", "rangSaisonPrecedente": "IRON", "penalites": 0 }
```
- `rangSaisonPrecedente` donne droit au bonus : `IRON` (+800) ou `BRONZE` (+400). Pour les autres rangs, écris `SILVER`, `GOLD`, etc. Ces joueurs n'ont pas de bonus.
- `penalites` est le nombre de dépassements de quota **validés par les organisateurs**. Chacun retire 50 PC.

**`config.json`** : dates (`debut` et `fin` au format AAAA-MM-JJ), serveur, quotas, montant des bonus, droit d'inscription, nombre minimum de parties.

## Bon à savoir

- **Le compteur de parties du jour est indicatif.** Il compare le nombre total de parties d'une heure sur l'autre. Si OP.GG tarde à se mettre à jour, une partie peut être comptée le jour suivant. Chaque alerte « dépassement à vérifier » doit donc être contrôlée dans l'historique OP.GG du joueur avant de mettre une pénalité.
- **Si un joueur change de Riot ID**, il faut changer `riotId` dans `participants.json`. Sinon, son profil ne sera plus lu.
- **Fraîcheur des données** : le robot demande à OP.GG de rafraîchir chaque profil via le service officiel d'OP.GG, avant de lire la page. Si un rang semble en retard, le joueur peut cliquer sur « Mettre à jour » sur son OP.GG.
- **Après la date de fin**, le classement se fige automatiquement.
- **Le robot ne fait pas foi** : OP.GG peut modifier ses pages, et le robot peut alors cesser de lire un profil (l'erreur s'affiche en rouge sur la page). Le classement final est toujours vérifié à la main sur OP.GG.
