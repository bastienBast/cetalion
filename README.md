# Cetalion

Application partagée entre les étudiants et les formateurs. Elle gère les comptes, les notes, les bulletins, le planning et la présence.

| Rôle | Ce qu'il peut faire |
| --- | --- |
| Administrateur | Créer les classes, les matières et les comptes, importer et exporter les notes, corriger toutes les notes, publier les bulletins, gérer le planning, télécharger les feuilles de présence, suivre les paiements des OPCO |
| Formateur | Créer des évaluations, saisir et publier les notes de ses matières, écrire les appréciations, gérer tout le planning, faire signer la présence à ses séances |
| Étudiant | Voir ses notes publiées, ses moyennes, ses bulletins et le planning de sa classe, signer sa présence |

Ces droits sont contrôlés par la base de données elle-même, pas seulement par l'affichage.

> **Ce dépôt est public.** N'y mets jamais de vrai nom, de vraie note, de mot de passe ni de clé secrète. Les fichiers Excel et CSV sont ignorés par Git pour éviter un envoi par erreur.

## Lancer l'application depuis VS Code

### La première fois

1. Installe [Node.js](https://nodejs.org/fr/download), version 22 ou plus récente, puis redémarre VS Code.
2. Récupère le projet. Au choix :
   - avec Git : dans VS Code, `Ctrl+Maj+P` (`Cmd+Maj+P` sur Mac), puis **Git: Clone**, et colle `https://github.com/bastienBast/cetalion.git` ;
   - sans Git : sur GitHub, bouton vert **Code**, puis **Download ZIP**. Décompresse le fichier.
3. Dans VS Code, **Fichier > Ouvrir le dossier**, et choisis le dossier du projet (celui qui contient `package.json`).
4. Ouvre un terminal avec **Terminal > Nouveau terminal**, puis tape :

   ```
   npm install
   ```

### Chaque fois

```
npm run dev
```

L'application s'ouvre dans ton navigateur, à l'adresse <http://localhost:5173>. Pour l'arrêter, fais `Ctrl+C` dans le terminal.

Elle utilise la base de test en ligne, qui ne contient que des personnes fictives. Il faut donc une connexion internet. Les identifiants de test ne sont pas dans ce dépôt.

### En cas de problème

| Message | Solution |
| --- | --- |
| `npm` n'est pas reconnu | Node.js n'est pas installé, ou VS Code n'a pas été redémarré depuis. |
| « l'exécution de scripts est désactivée sur ce système » (Windows) | Dans le terminal, clique sur la flèche à côté du **+** et choisis **Command Prompt**. |
| `Could not read package.json` | Le dossier ouvert n'est pas le bon : ouvre celui qui contient `package.json`. |
| « La connexion a échoué » | Vérifie ta connexion. La base gratuite se met aussi en pause après une semaine sans activité : relance-la depuis [Supabase](https://supabase.com/dashboard). |

## Le planning

- **Étudiant** : « Mon planning » montre la semaine en cours et la suivante. Les flèches, « Aller au » et « Durée » (jusqu'à 12 semaines) donnent accès à toute autre période.
- **Administrateur et formateurs** : dans « Planning », le **+** d'un jour ajoute une séance, et un clic sur une séance la modifie. Tous les formateurs peuvent modifier toutes les séances.
- **Répéter** : chaque semaine ou une semaine sur deux, en décochant les vacances et les semaines en entreprise.
- **Annuler ou supprimer** : une séance annulée reste visible et barrée pour les étudiants, une séance supprimée disparaît.
- **Conflits** : l'application prévient si le formateur, la salle ou la classe est déjà pris, mais laisse enregistrer.

## Les mails aux étudiants

Un étudiant reçoit un mail quand une note ou un bulletin devient visible dans son espace. Le mail cite la matière, jamais la note.

- **Quand** : environ cinq minutes après la dernière saisie. Tout ce qui est arrivé entre-temps tient dans un seul mail, et une publication annulée dans ce délai n'est pas annoncée.
- **Une seule fois** : corriger ou republier une note n'envoie rien. Un bulletin rouvert puis republié est annoncé de nouveau.
- **Réglages** : **Administration > Mails** contient l'activation, l'expéditeur, un mail d'essai et l'adresse de chaque étudiant.
- **Adresses fictives** : rien n'est jamais envoyé à `example.com`, `example.org`, `example.net`, ni aux domaines en `.example`, `.test`, `.invalid` ou `.localhost`.
- **Expéditeur non validé dans Brevo** : rien ne part, la raison s'affiche dans l'onglet Mails et les annonces attendent.
- **En cas de panne ou de limite atteinte** (300 mails par jour avec l'offre gratuite de Brevo) : l'envoi reprend tout seul, pendant quatorze jours au plus.

Pour une nouvelle base, il faut une fois :

1. Déployer les fonctions : `npx supabase functions deploy send-mails reset-password opco-reminders`.
2. Enregistrer la clé API de Brevo dans les [secrets des fonctions Supabase](https://supabase.com/dashboard/project/_/functions/secrets), sous le nom `BREVO_API_KEY`. Elle ne va jamais dans ce dépôt.
3. Donner l'adresse du projet à la base, dans l'éditeur SQL de Supabase : `select vault.create_secret('https://IDENTIFIANT-DU-PROJET.supabase.co', 'project_url');`
4. Dans Brevo, valider l'expéditeur ou son domaine, puis remplir **Administration > Mails**.

Dans Brevo, laisse désactivé le blocage des adresses IP inconnues pour les clés API (**Settings > Security > Authorized IPs**) : les adresses de Supabase changent. Brevo l'active de lui-même après 30 jours sans nouvelle adresse.

## Les paiements des OPCO

Réservé à l'administrateur, dans le menu **OPCO**.

- **Dossiers** : un dossier par contrat, avec l'élève, l'OPCO, l'entreprise et le montant annuel. Les échéances d'un contrat d'apprentissage se calculent toutes seules, selon l'[article R. 6332-25 du Code du travail](https://code.travail.gouv.fr/code-du-travail/r6332-25) (contrats conclus depuis le 1er juillet 2025). Compare-les avec l'accord de prise en charge : elles restent modifiables.
- **Échéances** : « Marquer facturée », puis « Marquer payée ». Une facture non payée est en retard après 30 jours (réglable).
- **Relances** : un mail par OPCO regroupe ses factures en retard. L'aperçu s'affiche avant l'envoi, une fois par jour au plus.
- **Relances automatiques** : désactivées au départ. Une fois activées, elles partent du lundi au vendredi matin, tous les 15 jours et trois fois au plus par facture (réglable). « Ne pas relancer » les suspend pour un dossier.
- **Avant la première relance** : remplis l'adresse de réponse et celle de chaque OPCO. L'expéditeur est celui de **Administration > Mails**.
- **Supprimer un compte** : le dossier OPCO reste, avec le nom de l'élève.

## Les mots de passe

- **Changer le sien** : un clic sur son nom, en haut à droite, ouvre « Mon compte ». Il faut connaître son mot de passe actuel. Les autres appareils sont déconnectés.
- **Mot de passe oublié** : depuis la connexion, la personne donne son identifiant et reçoit un lien par mail. Il est valable une heure et ne sert qu'une fois. L'écran répond toujours la même chose, pour ne pas révéler quels identifiants existent.
- **Condition** : une adresse doit être enregistrée dans **Administration > Mails**, pour les formateurs et les administrateurs aussi. Sans adresse, l'administrateur réinitialise le mot de passe dans **Administration > Comptes**.
- **Limites** : trois liens par heure et par compte, cinquante par jour en tout.

## Les comptes

- **Modifier un compte** : dans « Administration > Comptes », le crayon permet de corriger le nom, l'identifiant, le rôle, la classe et l'adresse mail. Un nouvel identifiant garde le mot de passe. Les bulletins déjà publiés et les présences déjà signées gardent l'ancien nom. Un étudiant ne devient pas formateur : crée-lui un second compte.
- **Supprimer un compte** : dans « Administration > Comptes », la corbeille annonce ce qui est rattaché au compte. S'il n'y a rien, il est effacé. Sinon tu choisis : **fermer** (la personne ne peut plus se connecter, ses notes et ses bulletins restent) ou **supprimer définitivement**, en recopiant l'identifiant (ses notes, ses bulletins et leur historique sont perdus).
- **Rouvrir** : « Comptes fermés » permet de revenir en arrière. L'étudiant garde son mot de passe, il faut seulement lui redonner une classe et son adresse mail.
- **Changer un étudiant de classe** : choisis sa nouvelle classe dans la colonne « Rattachement ». Ses notes et ses bulletins restent dans l'ancienne classe, où il porte la mention « A quitté la classe ».
- **Renommer une classe** : dans « Administration > Classes et matières », choisis la classe puis « Modifier la classe » (nom et session). Les étudiants, les notes et le planning suivent. Les bulletins déjà publiés gardent l'ancien nom jusqu'à leur nouvelle publication. Un fichier Excel qui porte encore l'ancien nom recréerait l'ancienne classe.
- **Export** : le fichier Excel indique la classe de chaque note et la classe actuelle de l'étudiant. Il peut donc être réimporté tel quel.

## Présence signée

Chaque séance du planning peut avoir une feuille de présence.

1. **Le formateur** ouvre « Présence », choisit sa séance et clique sur « Ouvrir la signature ». Un code à six chiffres s'affiche.
2. **L'étudiant** ouvre « Ma présence » sur son téléphone, recopie le code et signe au doigt. Sans téléphone, il signe sur l'appareil du formateur avec « Signer ici ».
3. **Le formateur** note les absents, compte les présents, puis signe. La feuille ne change plus.
4. **L'administrateur** télécharge les feuilles signées en PDF, une par une ou pour toute la semaine.

- On ne signe que le jour de la séance, à partir de 30 minutes avant le début. La date et l'heure viennent du serveur.
- Les financeurs attendent une signature par demi-journée : une séance qui couvre le matin et l'après-midi est à partager en deux.
- Une séance qui a des réponses ne peut plus être déplacée, annulée ni supprimée depuis le planning. L'administrateur peut rouvrir ou supprimer sa feuille.
- C'est une signature électronique simple : compte personnel, code affiché en salle, horodatage et historique des gestes. Aucune position ni photo n'est enregistrée.

## Retrouver une note

- **Étudiant** : dans « Mes notes », choisis un semestre ou « Tous », et cherche une matière ou un contrôle. Les moyennes affichées portent toujours sur toutes les notes.
- **Formateur** : dans « Notes », après la classe, la matière et le semestre, cherche un étudiant par son nom ou son identifiant. Efface la recherche avant de coller une colonne d'Excel.

## Absences et dispenses

- **Absence** : coche « Abs. » à côté de la case, ou tape « abs ». L'étudiant voit « Absent », et la moyenne n'en tient pas compte. S'il n'a aucune note dans la matière, son bulletin indique « Absent » à la place de la moyenne.
- **Dispense** : coche « Disp. » à côté de la case, ou tape « disp » ou « x ». L'examen ne compte pas et n'apparaît pas chez l'étudiant. S'il est dispensé de tous les examens notés d'une matière, elle disparaît de son bulletin.
- **Excel** : la colonne « Note » accepte aussi « Absent », « Dispensé » et « x », à l'import comme à l'export.

## Supprimer

Une corbeille annonce toujours ce qui sera perdu, et demande de recopier un nom s'il y a quelque chose à perdre. Rien n'est récupérable ensuite : exporte d'abord les notes.

| Quoi | Où | Ce qui part avec |
| --- | --- | --- |
| Classe | Administration > Classes et matières, bouton « Supprimer la classe » | Ses matières, évaluations, notes, bulletins, séances et feuilles de présence. Les comptes des étudiants et les séances communes à une autre classe restent. |
| Matière d'une classe | La corbeille de la matière, dans la classe | Ses évaluations, notes et appréciations. Les bulletins publiés gardent leur copie. |
| Matière | « Toutes les matières », quand aucune classe n'est choisie | Ses séances et leurs feuilles de présence. Il faut d'abord la retirer des classes. |
| Compte | Administration > Comptes | Voir ci-dessus |
| Évaluation | Notes, un clic sur son titre | Ses notes |
| Séance | Planning, un clic sur la séance | Rien d'autre. Impossible si elle a une feuille de présence |
| Feuille de présence | Présence, un clic sur la séance (administrateur) | Ses signatures |

## Vérifier le code

```
npm run lint
npm test
npm run build
```

Les tests des droits d'accès et les parcours dans un navigateur demandent [Docker](https://www.docker.com/products/docker-desktop/), car ils utilisent une base locale :

```
npx supabase start
npm run test:db
```

Copie ensuite l'adresse et la clé publiable affichées dans un fichier `.env.local`, puis lance les parcours :

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=...
```

```
npx playwright install chromium
npm run test:e2e
```

Tous les comptes fictifs de la base locale ont le mot de passe `cetalion-local`. GitHub lance toutes ces vérifications à chaque pull request.

## Mettre en ligne et sauvegarder

Le guide pas à pas est dans [docs/mise-en-ligne.md](docs/mise-en-ligne.md). Une fois le site relié à Cloudflare, chaque fusion dans `main` le met à jour toute seule.

## Où se trouve quoi

| Dossier | Contenu |
| --- | --- |
| `src/admin`, `src/grades`, `src/student`, `src/auth` | Les écrans de chaque rôle et la connexion |
| `src/reports` | Les appréciations, les bulletins et leur mise en page PDF |
| `src/planning` | Le planning des étudiants et de l'équipe |
| `src/opco` | Les paiements des OPCO et leurs relances |
| `src/attendance` | La signature de la présence et la feuille d'émargement en PDF |
| `src/lib` | Le calcul des moyennes, la lecture des notes saisies et des fichiers importés |
| `worker` | La requête quotidienne qui évite la mise en pause de la base |
| `sauvegarde` | La copie hebdomadaire et la restauration |
| `supabase/migrations` | Les tables et les droits d'accès |
| `supabase/functions/manage-accounts` | La création, la fermeture et la suppression des comptes, les mots de passe provisoires |
| `supabase/functions/send-mails` | L'envoi des mails aux étudiants |
| `supabase/functions/reset-password` | Le lien de « Mot de passe oublié » |
| `supabase/seed.sql`, `supabase/seed-planning.sql` | Les données fictives |
