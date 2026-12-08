// Fausses données pour jouer en local. Mot secret : maison.
// Les proximités sont inventées à la main ; elles ne viennent pas du modèle.
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const words = s => s.trim().split(/\s+/);

// place de départ dans la liste des voisins → mots placés à partir de là
const zones = {
  0: 'demeure logement habitation',                                            // 999 ‰ et plus
  4: 'villa pavillon appartement bâtisse chaumière',                           // 🔥
  15: 'toit cuisine salon chambre jardin grenier cave garage façade porte fenêtre', // 🥵
  120: 'famille voisin village immeuble mur escalier cheminée meuble terrain loyer', // 😎 haut
  500: 'ville rue quartier travaux architecte brique bois pierre clé lit table chaise', // 😎
  900: 'campagne enfant parent vacances chien chat école mairie',               // 😎 bas
  1500: 'voiture route arbre fleur soleil travail argent repas',                // 🥶
  5000: 'mer montagne musique livre sport ordinateur nuage cheval',             // 🥶 loin
};
// connus du dictionnaire mais sans rapport : 🧊
const unrelated = words('molécule atome galaxie volcan requin violon algèbre dentiste pingouin');

const letters = 'abcdefghij';
const filler = i => 'zz' + String(i).padStart(5, '0').split('').map(d => letters[+d]).join('');
const neighbors = Array.from({ length: 10000 }, (_, i) => filler(i));
for (const [start, list] of Object.entries(zones)) {
  words(list).forEach((w, i) => { neighbors[+start + i] = w; });
}

const out = new URL('../worker/.wrangler/dev-data/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('kv.json', out), JSON.stringify([
  { key: 'secrets', value: JSON.stringify(['maison']) },
  { key: 'secret_categories', value: JSON.stringify({ maison: 'maison & architecture' }) },
  { key: 'wordlist', value: JSON.stringify(['maison', ...neighbors, ...unrelated]) },
  { key: 'neighbors:maison', value: JSON.stringify(neighbors) },
]));
console.log('Données écrites dans', fileURLToPath(out));
