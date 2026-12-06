# ASVP Stator — memoire projet

App Flask de stats de match de volley : elle remplace l'Excel rempli apres
chaque match. Saisie des actions set par set, bilan de chaque joueur, stats de
match et de saison, classement FFVolley, pages de match a venir (consignes,
compo, infos pratiques).

## Lancer

```bash
.venv\Scripts\activate             # Windows
flask --app stator run             # http://127.0.0.1:5000
pytest
```

La base se cree au premier lancement dans `instance/`.

## Deux equipes, deux bases — ne jamais les melanger

- ASVP (masculine) : `/` et `instance/stator.db`
- Equipe feminine 4x4 du coach : `/f4/` et `instance/stator-f4.db`

Le 4x4 a sa compo en losange a quatre (sans libero), ses postes et textes au
feminin, son theme `web/css/team-f4.css`, et **aucune donnee reprise
d'Internet** (ni classement FFVolley ni logos adverses). Nom et logo sont
provisoires : `stator/teams.py` et `web/img/logo-f4.svg`.

Seul le profil coach passe d'une equipe a l'autre. Il se cree sur le serveur
avec `python -m stator.coach`.

## Structure

- `stator/models.py` — base ; `api.py` + `services.py` — API consommee par la page
- `stator/teams.py` — equipes servies ; `coach.py` — profil coach
- `stator/ffvb.py`, `stator/sporteasy.py` — lancees par GitHub Actions, pas par le serveur
- `web/` — la page : `index.html`, `js/`, `img/`, et `referentiel.json` (gestes, resultats, definitions)

## Deux contraintes d'hebergement a garder en tete

- PythonAnywhere gratuit ne peut pas joindre le site de la federation : c'est
  **GitHub Actions** qui lit FFVolley et SportEasy puis pousse vers l'app
  (`.github/workflows/`). Ne pas tenter un appel sortant depuis le serveur.
- Les joueurs n'ont pas de mot de passe : l'app est faite pour un reseau de
  confiance. Avant toute ouverture sur Internet : mot de passe d'equipe + HTTPS.

## Mise en ligne

`bash deploy/mise-a-jour.sh`. Le fichier `VERSION` sert a verifier la version
en ligne : le mettre a jour avec les changements, et ajouter en meme temps une
entree en tete de `web/js/news.js` (page Nouveautes, lue par les joueurs : texte
simple, sans jargon ; `date` et `time` = jour et heure du commit de la version). Tout est detaille dans
`DEPLOIEMENT.md` (175 lignes) : installation, sauvegardes, Actions.

## Fin de session

Lancer `/recap` avant de fermer : il est relu automatiquement au prochain
demarrage (hook SessionStart). Pas besoin de `claude --resume`.
