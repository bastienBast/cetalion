# Mettre Cetalion en ligne, à 0 €

| Service | Rôle | Limite gratuite |
| --- | --- | --- |
| [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | Le site | Pages et fichiers illimités, 3 000 minutes de construction par mois |
| [Supabase](https://supabase.com/pricing) | Les comptes et les données | 2 projets, 500 Mo chacun, sans sauvegarde automatique, pause après 7 jours sans activité |
| [GitHub](https://github.com/pricing) | Le code et la copie hebdomadaire | Suffisant pour une copie par semaine |

Aucune de ces étapes ne demande de carte bancaire.

## 1. Mettre le site en ligne

1. Dans GitHub, [réglages du dépôt](https://github.com/bastienBast/cetalion/settings) : à **Default branch**, choisis `main`.
2. Dans Cloudflare, ouvre [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages), puis **Create application** et **GitHub**.
3. Autorise Cloudflare à lire le dépôt `cetalion` seulement, puis choisis-le.
4. Vérifie ces réglages, puis clique sur **Save and Deploy** :

   | Réglage | Valeur |
   | --- | --- |
   | Nom du projet | `cetalion` (obligatoire : c'est le nom écrit dans `wrangler.jsonc`) |
   | Branche de production | `main` |
   | Commande de construction | `npm run build` |
   | Commande de déploiement | `npx wrangler deploy` |

Le site s'ouvre à une adresse en `.workers.dev` et à [cetalion-formation.fr](https://cetalion-formation.fr). Il utilise la vraie base. Les aperçus des branches et `npm run dev` gardent la base de test : **n'y entre aucun vrai nom ni aucune vraie note**.

Chaque jour, il envoie aussi une requête aux deux bases pour éviter la mise en pause. Un échec apparaît dans Cloudflare, dans les journaux du projet `cetalion`.

## 2. La vraie base

La vraie base est le projet Supabase `cetalion`, à Paris, séparé de `cetalion-test`. Son adresse est dans `.env.en-ligne`, que Cloudflare lit seulement pour construire `main`.

**À chaque nouvelle migration ou fonction**, applique le changement aux deux projets, sinon le site en ligne ne correspond plus à sa base.

Pour repartir d'une base neuve :

1. Crée le projet, applique `supabase/migrations` et déploie les fonctions.
2. Dans Supabase, **Authentication > Sign In / Providers** : désactive **Allow new users to sign up**. Laisse la connexion par e-mail activée, car l'application l'utilise.
3. Dans **Authentication > Users**, crée l'utilisateur `admin@comptes.cetalion.invalid` avec ton mot de passe et **Auto Confirm User** coché. Puis, dans l'éditeur SQL :

   ```sql
   insert into public.profiles (id, login, full_name, is_admin, must_change_password)
   select id, 'admin', 'TON NOM', true, false from auth.users where email = 'admin@comptes.cetalion.invalid';
   ```

   L'identifiant de connexion est alors `admin`.
4. Pour les mails, suis la liste « Pour une nouvelle base » du [README](../README.md#les-mails-aux-étudiants).
5. Mets sa nouvelle adresse et sa clé publiable dans `.env.en-ligne` et dans la liste `DATABASES` de `wrangler.jsonc`.

### Revenir en arrière

Dans Cloudflare, projet `cetalion`, onglet **Deployments** : choisis la version précédente, puis **Rollback**. Aucune base n'est modifiée. La prochaine fusion dans `main` remet le site à jour : si le problème vient du code, annule d'abord la pull request.

## 3. Sauvegarder chaque semaine

La copie contient les noms, les notes et les comptes. Elle va donc dans un dépôt **privé** séparé.

1. Crée un dépôt privé, par exemple `cetalion-sauvegardes`.
2. Copie-y [`sauvegarde/sauvegarde.yml`](../sauvegarde/sauvegarde.yml), sous le nom `.github/workflows/sauvegarde.yml`.
3. Dans Supabase, bouton **Connect**, copie l'adresse **Session pooler** et remplace `[YOUR-PASSWORD]` par le mot de passe de la base.
4. Dans le dépôt privé, **Settings > Secrets and variables > Actions** : crée le secret `DATABASE_URL` avec cette adresse.
5. Dans l'onglet **Actions**, lance **Sauvegarde** une première fois.

La copie part ensuite chaque dimanche. Elle se télécharge depuis l'onglet **Actions** et s'efface après 90 jours, pour ne pas garder sans fin les données d'anciens étudiants.

### Restaurer une copie

La base doit déjà avoir ses tables (étape 2, point 1). **Tout son contenu est remplacé par la copie.** Avec [Docker](https://www.docker.com/products/docker-desktop/), depuis un dossier qui contient `cetalion.sql` et `restaurer.sql` :

```
docker run --rm -v ".:/copie" -w /copie postgres:17 psql "ADRESSE_DE_LA_BASE" -v copie=cetalion.sql -f restaurer.sql
```

Les identifiants et les mots de passe des comptes sont restaurés aussi.
