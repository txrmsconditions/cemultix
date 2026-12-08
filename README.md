# Cémultix

**Cémultix** est un jeu de proximité sémantique en français, inspiré de [Cémantix](https://cemantix.certitudes.org) et jouable à plusieurs. Entièrement vibe-codé, toujours en bêta.

🎮 **[cemultix.games](https://cemultix.games)**

---

## Modes de jeu

| Mode | Description |
|---|---|
| 🧘 Solo | Un mot secret par jour, commun à tous |
| ⚡ Course | Mot aléatoire par salle, le premier à trouver gagne |
| 🤝 Coopératif | Propositions partagées entre tous les joueurs |

## Score

Les 1000 mots les plus proches du mot secret ont une progression de 1 à 1000 ‰.

| Progression | |
|---|---|
| 1000 ‰ | 🥳 trouvé |
| 999 ‰ | 😱 |
| 990 à 998 ‰ | 🔥 |
| 900 à 989 ‰ | 🥵 |
| 1 à 899 ‰ | 😎 |
| hors du top 1000 (avec le rang) | 🥶 |
| absent de la liste des voisins | 🧊 |

- Solo : le classement du jour suit l'ordre d'arrivée, pas le nombre d'essais.
- Une fois le mot trouvé, les 20 mots les plus proches sont affichés.
- Indice (catégorie du mot) après 1 min 30 ; en salle, plus de 2/3 des joueurs doivent voter oui.

Contrairement à Cémantix, il n'y a pas encore de température en °C.

## Stack

- **Site** : un seul fichier HTML/CSS/JS, Cloudflare Pages
- **API** : Cloudflare Workers
- **Salles** : Cloudflare Durable Objects (le navigateur interroge toutes les 1,5 s)
- **Données** : Cloudflare KV (mots et voisins) et D1 (scores solo)
- **Modèle** : frWac de [Jean-Philippe Fauconnier](https://fauconnier.github.io/#data), traité à l'avance

## Structure

```
frontend/        index.html (toute l'interface), favicon.png, _headers
worker/          src/index.js (API), src/room.js (salles), wrangler.toml, schema.sql
pipeline/        pipeline.py (calcul des voisins), secrets.txt (mots secrets)
dev/             fausses données et serveur pour jouer en local
```

## Lancer en local

Avec Node.js 22 ou plus :

```bash
npm --prefix worker install
npm --prefix worker run seed     # une seule fois, mot secret : maison
npm --prefix worker run dev      # API, port 8787
node dev/serve.mjs               # site, port 3000 (dans un second terminal)
```

La mise en prod, la génération des données et les problèmes courants sont décrits dans [GUIDE.txt](GUIDE.txt).

## Héberger sa propre copie

1. Créer les ressources, depuis `worker/` :
   ```bash
   npx wrangler login
   npx wrangler kv namespace create KV
   npx wrangler d1 create cemantix-db
   ```
2. Reporter les deux identifiants dans `worker/wrangler.toml`.
3. Créer la table : `npx wrangler d1 execute cemantix-db --remote --file=schema.sql`
4. Générer et envoyer les données (voir [GUIDE.txt](GUIDE.txt)).
5. Ajouter la clé admin : `npx wrangler secret put ADMIN_KEY`
6. Remplacer l'adresse de l'API dans `frontend/index.html` et les origines autorisées dans `worker/src/index.js`.
7. Déployer : `npx wrangler deploy`, puis `npx wrangler pages deploy ../frontend --project-name VOTRE_PROJET`
8. Dans `.github/workflows/deploy.yml`, mettre votre identifiant de compte et votre nom de projet.

Si un fichier de voisins est trop gros pour wrangler, le découper :

```python
import json
from pathlib import Path
data = json.loads(Path('kv_data/bulk/bulk_0.json').read_text())
for i in range(0, len(data), 500):
    Path(f'kv_data/bulk/chunk_{i//500}.json').write_text(json.dumps(data[i:i+500]))
```

Envoyer ensuite les `chunk_*.json` et non `bulk_0.json`.

## API

| Route | Rôle |
|---|---|
| `GET /health` | état |
| `GET /api/daily` | numéro du jour, nombre de joueurs ayant trouvé, mot d'hier |
| `POST /api/guess` | essai solo |
| `GET /api/hint/solo` | catégorie du mot du jour |
| `GET /api/leaderboard` | 20 premiers du jour |
| `POST /api/room` | créer une salle |
| `POST /api/room/:code/join` | rejoindre ou revenir |
| `POST /api/room/:code/heartbeat` | signaler sa présence |
| `GET /api/room/:code/state` | nouveautés de la salle |
| `POST /api/room/:code/guess` | essai en salle |
| `POST /api/room/:code/hint/propose` | proposer ou voter un indice |
| `GET /admin/daily?key=…`, `GET /admin/room/:code?key=…` | mot secret (clé admin) |

## Inspiré de

- [Cémantix](https://cemantix.certitudes.org) par enigmatix
- [Semantle](https://semantle.com) par David Turner

*Cémultix est une implémentation indépendante. Aucun code de ces projets n'a été réutilisé.*

## Licence

AGPL-3.0, voir [LICENSE](LICENSE)
