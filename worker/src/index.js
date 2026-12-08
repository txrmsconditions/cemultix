import { RoomDO } from './room.js';
export { RoomDO };

// ── Vocab cache ───────────────────────────────────────────────
let vocabSet = null;
let secretCategoryMap = null;
async function getVocab(env) {
  if (!vocabSet) {
    const list = await env.KV.get('wordlist', 'json') || [];
    vocabSet = new Set(list);
  }
  return vocabSet;
}

async function getSecretCategory(env, word) {
  if (!word) return null;
  if (!secretCategoryMap) {
    secretCategoryMap = await env.KV.get('secret_categories', 'json') || {};
  }
  return secretCategoryMap[word] || null;
}

// ── CORS ──────────────────────────────────────────────────────
function cors(req, res) {
  const origin = req.headers.get('Origin') || '';
  const allowed = [
    'https://cemultix.games',
    'https://www.cemultix.games',
    'https://cemultix.pages.dev',
    'http://localhost:3000',
    'http://localhost:8787',
    'http://127.0.0.1:5500',
  ];
  const allowedOrigin = allowed.includes(origin) ? origin : allowed[0];
  const h = new Headers(res.headers);
  h.set('Access-Control-Allow-Origin', allowedOrigin);
  h.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  h.set('Access-Control-Allow-Headers', 'Content-Type');
  h.set('Access-Control-Allow-Credentials', 'true');
  h.set('Access-Control-Max-Age', '86400');
  h.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, headers: h });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readBody(req) {
  try {
    const body = await req.json();
    if (body && typeof body === 'object') return body;
  } catch {}
  throw new HttpError(400, 'Requête invalide');
}

// ── Rate limit (un compteur par type d'action) ────────────────
// Cloudflare's native per-account Rate Limiting bindings (see wrangler.toml):
// durable across isolates and Cloudflare locations, unlike an in-memory Map,
// which reset on every cold start and gave no real cap under real traffic.
async function rateLimit(binding, ip) {
  if (!binding) return; // local dev without the binding configured
  const { success } = await binding.limit({ key: ip });
  if (!success) throw new HttpError(429, 'Trop de requêtes, patientez un peu');
}

// ── Identifiant anonyme du joueur solo ────────────────────────
function sessionId(req, body) {
  const fromBody = typeof body.sid === 'string' && /^[a-f0-9-]{16,64}$/.test(body.sid) ? body.sid : null;
  const fromCookie = req.headers.get('Cookie')?.match(/cemSess=([a-f0-9-]+)/)?.[1];
  return fromBody || fromCookie || crypto.randomUUID();
}

// ── Date Paris ────────────────────────────────────────────────
function parisDate(ms = Date.now()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date(ms));
}
function dayBefore(date) {
  return new Date(Date.parse(`${date}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
}

// ── Mots ─────────────────────────────────────────────────────
async function getSecrets(env) {
  const list = await env.KV.get('secrets', 'json') || [];
  if (!list.length) throw new Error('Secrets vide — upload tes données KV');
  return list;
}

async function getRandomWord(env) {
  const list = await getSecrets(env);
  return list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
}

// Même mot pour tous, même si deux requêtes créent le mot du jour en même temps.
// ADMIN_KEY sert de sel : la liste des mots est publique, pas le tirage.
async function pickDailyWord(env, date) {
  if (!env.ADMIN_KEY) return getRandomWord(env);
  const list = await getSecrets(env);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.ADMIN_KEY}:${date}`));
  return list[new DataView(hash).getUint32(0) % list.length];
}

async function getDailyWord(env) {
  const date = parisDate();
  const key = `daily:${date}`;
  let d = await env.KV.get(key, 'json');
  if (!d) {
    const word = await pickDailyWord(env, date);
    const n = parseInt(await env.KV.get('word:counter') || '0') + 1;
    await env.KV.put('word:counter', String(n));
    d = { word, date, number: n };
    await env.KV.put(key, JSON.stringify(d), { expirationTtl: 172800 });
  }
  return d;
}

// ── Validation ────────────────────────────────────────────────
async function validateWord(env, raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'Paramètres manquants');
  let word = raw.toLowerCase().trim().normalize('NFC');
  if (!/^[a-zàâäéèêëîïôùûüÿœæç-]{2,40}$/.test(word))
    throw new HttpError(422, 'Mot invalide (lettres uniquement, 2-40 caractères)');
  const vocab = await getVocab(env);
  if (vocab.size > 0 && !vocab.has(word)) {
    const plain = word.replace(/œ/g, 'oe').replace(/æ/g, 'ae');
    if (!vocab.has(plain)) throw new HttpError(422, `"${word}" n'est pas dans le dictionnaire`);
    word = plain;
  }
  return word;
}

// ── Proximité ─────────────────────────────────────────────────
// Comme Cémantix : le mot secret vaut 1000 ‰, les 999 mots les plus proches
// vont de 999 à 1 ‰. Au-delà, on ne donne que la place dans la liste.
// `proximity` ne sert qu'à trier : elle décroît toujours avec l'éloignement.
async function getNeighbors(env, secret) {
  return await env.KV.get(`neighbors:${secret}`, 'json') || [];
}

function score(word, secret, neighbors) {
  if (word === secret) return { found: true, permille: 1000, place: 1, rank: 1, proximity: 1 };
  const idx = neighbors.indexOf(word);
  if (idx === -1) return { found: false, permille: null, place: null, rank: null, proximity: 0 };
  const place = idx + 2;
  if (place <= 1000) {
    const permille = 1001 - place;
    return { found: false, permille, place, rank: place, proximity: permille / 1000 };
  }
  const total = neighbors.length + 2;
  return { found: false, permille: null, place, rank: null, proximity: +((total - place) / total / 1000).toFixed(7) };
}

const closestWords = neighbors => neighbors.slice(0, 20);

// ── D1 scores ─────────────────────────────────────────────────
// Le classement est l'ordre d'arrivée, indépendant du nombre d'essais.
async function saveScore(env, sid, username, word, tries, date) {
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO scores (session_id, username, word, tries, date)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(sid, username, word, tries, date).run();
    const r = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM scores
       WHERE date=?1 AND id <= (SELECT id FROM scores WHERE session_id=?2 AND date=?1)`
    ).bind(date, sid).first();
    return r?.c || null;
  } catch (e) {
    console.error('D1 error:', e);
    return null;
  }
}

async function countSolvers(env, date) {
  try {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS c FROM scores WHERE date=?`).bind(date).first();
    return r?.c || 0;
  } catch { return 0; }
}

// ── Statistiques ──────────────────────────────────────────────
async function count(env, event) {
  try {
    await env.DB.prepare(
      `INSERT INTO stats (date, event, n) VALUES (?, ?, 1)
       ON CONFLICT(date, event) DO UPDATE SET n = n + 1`
    ).bind(parisDate(), event).run();
  } catch (e) {
    console.error('Stats:', e);
  }
}

// ── Sanitize ────────────────────────────────────────────────
function sanitize(str) {
  return String(str || '').replace(/[<>"'&]/g, '').trim().slice(0, 20);
}

function requireName(body) {
  const username = sanitize(body.username);
  if (!username) throw new HttpError(400, 'Pseudo requis');
  return username;
}

// ── Room DO ───────────────────────────────────────────────────
function roomFetch(env, code, path, body) {
  const stub = env.ROOM_DO.get(env.ROOM_DO.idFromName(code));
  return stub.fetch(new Request(`http://do${path}`, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

async function relay(response) {
  return json(await response.json(), response.status);
}

function newRoomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)))
    .map(b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
}

// ── Main ─────────────────────────────────────────────────────
export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }));
    const url = new URL(req.url);
    const ip  = req.headers.get('CF-Connecting-IP') || 'local';
    let res;
    try { res = await route(req, env, url, ip); }
    catch (e) {
      if (e instanceof HttpError) res = json({ error: e.message }, e.status);
      else { console.error(e); res = json({ error: 'Erreur interne' }, 500); }
    }
    return cors(req, res);
  },
};

async function route(req, env, url, ip) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/health') return json({ ok: true, date: parisDate() });

  if (p === '/api/daily' && m === 'GET') {
    const d = await getDailyWord(env);
    await count(env, 'solo_open');
    const previous = await env.KV.get(`daily:${dayBefore(d.date)}`, 'json');
    return json({
      wordNumber: d.number,
      date: d.date,
      solvers: await countSolvers(env, d.date),
      yesterday: previous?.word || null,
    });
  }

  if (p === '/api/hint/solo' && m === 'GET') {
    const d = await getDailyWord(env);
    const category = await getSecretCategory(env, d.word);
    return json({ category: category || 'Catégorie inconnue', date: d.date, wordNumber: d.number });
  }

  // POST /api/guess — solo, mot du jour
  if (p === '/api/guess' && m === 'POST') {
    await rateLimit(env.GUESS_RL, ip);
    const body = await readBody(req);
    const word = await validateWord(env, body.word);
    const daily = await getDailyWord(env);
    const neighbors = await getNeighbors(env, daily.word);
    const result = { ...score(word, daily.word, neighbors), word, date: daily.date, wordNumber: daily.number };

    if (result.found) {
      const tries = Math.min(10000, Math.max(1, Math.floor(Number(body.tries)) || 1));
      const username = sanitize(body.username) || 'Joueur';
      result.globalRank = await saveScore(env, sessionId(req, body), username, daily.word, tries, daily.date);
      result.closest = closestWords(neighbors);
      await count(env, 'solo_win');
    }
    return json(result);
  }

  // POST /api/room
  if (p === '/api/room' && m === 'POST') {
    await rateLimit(env.ROOM_CREATE_RL, ip);
    const body = await readBody(req);
    requireName(body);
    const mode = body.mode === 'coop' ? 'coop' : 'race';
    const maxPlayers = [2, 4, 6, 8].includes(body.maxPlayers) ? body.maxPlayers : 4;
    const secret = await getRandomWord(env);
    const secretCategory = await getSecretCategory(env, secret);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await roomFetch(env, code, '/init', {
        code, maxPlayers, mode, secret, secretCategory,
        showOtherWords: mode === 'coop' || !!body.showOtherWords,
      });
      if (r.status === 409) continue;
      if (r.ok) await count(env, `room_create_${mode}`);
      return json({ roomCode: code, ...(await r.json()) });
    }
    throw new HttpError(503, 'Impossible de créer la salle, réessayez');
  }

  const roomM = p.match(/^\/api\/room\/([A-Z0-9]{4,8})\/(join|heartbeat|state|guess|hint\/propose)$/);
  if (roomM) {
    const [, code, action] = roomM;

    if (action === 'state' && m === 'GET') {
      const query = new URLSearchParams({
        since: url.searchParams.get('since') || '0',
        user: sanitize(url.searchParams.get('user')),
      });
      return relay(await roomFetch(env, code, `/state?${query}`));
    }

    if (m === 'POST') {
      if (action === 'join') await rateLimit(env.JOIN_RL, ip);
      if (action === 'guess') await rateLimit(env.GUESS_RL, ip);
      const body = await readBody(req);
      const username = requireName(body);

      if (action !== 'guess') {
        const pid = /^[a-f0-9-]{16,64}$/.test(body.pid) ? body.pid : undefined;
        const r = await roomFetch(env, code, `/${action}`, { username, pid });
        if (action === 'join' && r.ok) await count(env, 'room_join');
        return relay(r);
      }

      const pid = /^[a-f0-9-]{16,64}$/.test(body.pid) ? body.pid : undefined;
      const word = await validateWord(env, body.word);
      const secretR = await roomFetch(env, code, '/secret');
      if (!secretR.ok) throw new HttpError(404, 'Salle introuvable');
      const { secret, finished } = await secretR.json();
      if (finished) throw new HttpError(409, 'Partie terminée');
      const neighbors = await getNeighbors(env, secret);
      const result = { ...score(word, secret, neighbors), word };
      const saved = await roomFetch(env, code, '/guess', {
        word, username, pid, ...result,
        closest: result.found ? closestWords(neighbors) : undefined,
      });
      if (!saved.ok) return relay(saved);
      const { duplicate } = await saved.json();
      if (result.found) await count(env, 'room_win');
      return json({ ...result, duplicate });
    }
  }

  if (p === '/api/leaderboard' && m === 'GET') {
    const date = url.searchParams.get('date') || parisDate();
    try {
      const rows = await env.DB.prepare(
        `SELECT username, tries, solved_at FROM scores WHERE date=? ORDER BY id ASC LIMIT 20`
      ).bind(date).all();
      return json({ date, scores: rows.results });
    } catch { return json({ date, scores: [] }); }
  }

  // GET /admin/room/:code — voir le mot secret d'une salle (protégé par clé)
  const adminM = p.match(/^\/admin\/room\/([A-Z0-9]{4,8})$/);
  if (adminM && m === 'GET') {
    const key = url.searchParams.get('key');
    if (!key || key !== env.ADMIN_KEY) return json({ error: 'Non autorisé' }, 401);
    const r = await roomFetch(env, adminM[1], '/secret');
    if (!r.ok) return json({ error: 'Salle introuvable' }, 404);
    const { secret } = await r.json();
    return json({ roomCode: adminM[1], secret });
  }

  // GET /admin/daily — voir le mot du jour (protégé par clé)
  if (p === '/admin/daily' && m === 'GET') {
    const key = url.searchParams.get('key');
    if (!key || key !== env.ADMIN_KEY) return json({ error: 'Non autorisé' }, 401);
    const d = await getDailyWord(env);
    return json({ word: d.word, date: d.date, number: d.number });
  }

  return json({ error: 'Route introuvable' }, 404);
}
