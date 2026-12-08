// Copie de vraies données de prod vers la base locale.
// La prod est seulement LUE (--remote + get). Tout ce qui est écrit est --local.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('../worker/', import.meta.url));
const wrangler = fileURLToPath(new URL('../worker/node_modules/wrangler/bin/wrangler.js', import.meta.url));
const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: '8992e95ce231b61440a08ac1763f2c4d' };
const run = (...args) => execFileSync(process.execPath, [wrangler, ...args], {
  cwd: worker, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
});
const read = key => {
  const out = run('kv', 'key', 'get', key, '--binding=KV', '--remote', '--text');
  return JSON.parse(out.slice(out.search(/[[{]/)));
};

console.log('Lecture du dictionnaire et des mots secrets…');
const wordlist = read('wordlist');
const secrets = read('secrets');
const categories = read('secret_categories');

// 20 mots secrets au hasard suffisent pour jouer en local
const picked = [...secrets].sort(() => Math.random() - 0.5).slice(0, 20);
const entries = [
  { key: 'wordlist', value: JSON.stringify(wordlist) },
  { key: 'secrets', value: JSON.stringify(picked) },
  { key: 'secret_categories', value: JSON.stringify(categories) },
];
for (const [i, word] of picked.entries()) {
  console.log(`Voisins ${i + 1}/${picked.length}…`);
  entries.push({ key: `neighbors:${word}`, value: JSON.stringify(read(`neighbors:${word}`)) });
}

const dir = new URL('../worker/.wrangler/dev-data/', import.meta.url);
mkdirSync(dir, { recursive: true });
const file = fileURLToPath(new URL('kv-real.json', dir));
writeFileSync(file, JSON.stringify(entries));
run('kv', 'bulk', 'put', file, '--binding=KV', '--local');

// Oublie le mot du jour local, pour en tirer un parmi les vrais
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
run('kv', 'key', 'delete', `daily:${today}`, '--binding=KV', '--local');

console.log(`Terminé : ${wordlist.length} mots. Relancez le serveur de l'API.`);
