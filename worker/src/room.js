const IDLE_MS = 20 * 60 * 1000;        // salle supprimée après 20 min sans activité
const AFTER_WIN_MS = 15 * 60 * 1000;
const PLAYER_TIMEOUT_MS = 20 * 1000;   // joueur retiré s'il ne répond plus
const HINT_DELAY_MS = 90 * 1000;
const SAVE_EVERY_MS = 60 * 1000;       // les heartbeats n'écrivent pas à chaque fois

export class RoomDO {
  constructor(state) {
    this.state = state;
    this.room = null;
    this.savedAt = 0;
    this.alarmAt = 0;
  }

  async load() {
    if (!this.room) this.room = await this.state.storage.get('room') || null;
    return this.room;
  }

  async save() {
    this.savedAt = Date.now();
    await this.state.storage.put('room', this.room);
  }

  async alarm() {
    await this.state.storage.deleteAll();
    this.room = null;
    this.alarmAt = 0;
  }

  // Chaque setAlarm coûte une écriture : on ne le déplace que s'il bouge vraiment.
  async scheduleCleanup(delayMs) {
    const at = Date.now() + delayMs;
    if (Math.abs(at - this.alarmAt) < SAVE_EVERY_MS) return;
    this.alarmAt = at;
    await this.state.storage.setAlarm(at);
  }

  player(username) {
    return this.room.players.find(p => p.username === username);
  }

  // A username alone isn't proof of identity — visible usernames let anyone
  // claim to be another player. Require the tab id they joined with too.
  ownsName(username, pid) {
    return !!username && this.room.members[username] === pid;
  }

  isFull() {
    return this.room.players.length >= this.room.maxPlayers;
  }

  // Retire les absents. Renvoie true si la liste a changé.
  prunePlayers() {
    const before = this.room.players.length;
    this.room.players = this.room.players.filter(
      p => Date.now() - p.lastSeen < PLAYER_TIMEOUT_MS
    );
    return this.room.players.length !== before;
  }

  // Le nombre d'essais vient de l'historique : il survit à une déconnexion.
  playerList() {
    return this.room.players.map(({ username }) => {
      const mine = this.room.guesses.filter(g => g.player === username);
      return { username, tries: mine.length, found: mine.some(g => g.found) };
    });
  }

  requiredHintVotes(totalPlayers) {
    // Plus de 2/3 des joueurs doivent voter oui.
    return Math.floor((Math.max(1, totalPlayers) * 2) / 3) + 1;
  }

  // Seuls les votes des joueurs encore présents comptent.
  activeVotes() {
    const votes = this.room.hint.proposal?.votesYes || [];
    return votes.filter(name => this.player(name));
  }

  hintStatusFor(viewer = '') {
    const { hint } = this.room;
    const availableAt = this.room.createdAt + HINT_DELAY_MS;
    const status = {
      availableAt,
      secondsRemaining: Math.max(0, Math.ceil((availableAt - Date.now()) / 1000)),
      revealed: !!hint.revealed,
      category: hint.revealed ? (this.room.secretCategory || null) : null,
      proposal: null,
    };
    if (hint.proposal && !hint.revealed) {
      const totalPlayers = Math.max(1, this.room.players.length);
      const votes = this.activeVotes();
      status.proposal = {
        proposer: hint.proposal.proposer,
        yesVotes: votes.length,
        totalPlayers,
        needed: this.requiredHintVotes(totalPlayers),
        userVoted: !!viewer && votes.includes(viewer),
      };
    }
    return status;
  }

  evaluateHintVotes() {
    const { hint } = this.room;
    if (hint.revealed || !hint.proposal) return false;
    if (this.activeVotes().length < this.requiredHintVotes(this.room.players.length)) return false;
    hint.revealed = true;
    hint.proposal = null;
    return true;
  }

  summary(viewer = '') {
    return {
      mode: this.room.mode,
      showOtherWords: this.room.showOtherWords,
      gameStartedAt: this.room.createdAt,
      hint: this.hintStatusFor(viewer),
      players: this.playerList(),
      serverTs: Date.now(),
    };
  }

  // En course, les mots des autres sont masqués mais leur chaleur reste visible.
  guessFor(g, viewer) {
    const visible = this.room.showOtherWords || g.player === viewer || this.room.finished;
    return {
      word: visible ? g.word : null,
      wordLength: g.word.length,
      hidden: !visible,
      player: g.player,
      permille: g.permille,
      place: g.place,
      rank: g.rank,
      proximity: g.proximity,
      found: g.found,
      ts: g.ts,
    };
  }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    const body = req.method === 'POST' ? await req.json() : {};

    if (p === '/init') {
      if (await this.load()) return ok({ error: 'Code déjà utilisé' }, 409);
      this.room = {
        code: body.code, mode: body.mode, maxPlayers: body.maxPlayers,
        showOtherWords: !!body.showOtherWords,
        secret: body.secret, secretCategory: body.secretCategory || null,
        players: [], guesses: [],
        winner: null, finished: false, winnerEvent: null,
        hint: { revealed: false, proposal: null },
        createdAt: Date.now(),
      };
      await this.save();
      await this.scheduleCleanup(IDLE_MS);
      return ok(this.summary());
    }

    if (!await this.load()) return ok({ error: 'Salle introuvable' }, 404);
    const now = Date.now();
    const { username, pid } = body;
    // pseudo → identifiant d'onglet, pour reconnaître un joueur qui recharge la page
    this.room.members ||= {};

    if (p === '/join') {
      const returning = !!pid && this.room.members[username] === pid;
      if (this.room.finished && !returning) return ok({ error: 'Partie terminée' }, 403);
      this.prunePlayers();
      let pl = this.player(username);
      if (pl && !returning) return ok({ error: 'Pseudo déjà pris dans cette salle' }, 409);
      if (!pl) {
        if (this.isFull()) return ok({ error: 'Salle pleine' }, 403);
        pl = { username };
        this.room.players.push(pl);
        this.room.members[username] = pid;
      }
      pl.lastSeen = now;
      await this.save();
      await this.scheduleCleanup(IDLE_MS);
      return ok({
        ...this.summary(username),
        guesses: this.room.mode === 'coop' ? this.room.guesses.map(g => this.guessFor(g, username)) : [],
      });
    }

    if (p === '/heartbeat') {
      let changed = this.prunePlayers();
      let pl = this.player(username);
      if (pl) {
        if (!this.ownsName(username, pid)) return ok({ error: 'Pseudo déjà pris dans cette salle' }, 403);
      } else {
        if (this.isFull()) return ok({ error: 'Salle pleine' }, 403);
        pl = { username };
        this.room.players.push(pl);
        this.room.members[username] = pid;
        changed = true;
      }
      pl.lastSeen = now;
      if (this.evaluateHintVotes()) changed = true;
      if (changed || now - this.savedAt > SAVE_EVERY_MS) await this.save();
      await this.scheduleCleanup(IDLE_MS);
      return ok({ ok: true });
    }

    if (p === '/state') {
      const pruned = this.prunePlayers();
      const revealed = this.evaluateHintVotes();
      if (pruned || revealed) await this.save();
      const since = parseInt(url.searchParams.get('since')) || 0;
      const viewer = url.searchParams.get('user') || '';
      const winnerEvent = this.room.winnerEvent?.ts > since ? this.room.winnerEvent : null;
      return ok({
        ...this.summary(viewer),
        guesses: this.room.guesses.filter(g => g.ts > since).map(g => this.guessFor(g, viewer)),
        winner: this.room.winner,
        winnerEvent,
        finished: this.room.finished,
      });
    }

    if (p === '/hint/propose') {
      const availableAt = this.room.createdAt + HINT_DELAY_MS;
      if (now < availableAt) {
        return ok({
          error: 'Indice disponible après 1m30',
          secondsRemaining: Math.ceil((availableAt - now) / 1000),
        }, 403);
      }
      this.prunePlayers();
      if (!this.ownsName(username, pid)) return ok({ error: 'Vous n\'êtes pas dans cette salle' }, 403);
      const { hint } = this.room;
      if (!hint.revealed) {
        hint.proposal ||= { proposer: username, votesYes: [] };
        if (!hint.proposal.votesYes.includes(username)) hint.proposal.votesYes.push(username);
        this.evaluateHintVotes();
        await this.save();
        await this.scheduleCleanup(IDLE_MS);
      }
      return ok({ ok: true, revealed: hint.revealed, hint: this.hintStatusFor(username), serverTs: now });
    }

    if (p === '/secret') {
      return ok({ secret: this.room.secret, finished: this.room.finished });
    }

    if (p === '/guess') {
      if (this.room.finished) return ok({ error: 'Partie terminée' }, 409);
      if (!this.ownsName(username, pid)) return ok({ error: 'Vous n\'êtes pas dans cette salle' }, 403);
      const { word, permille, place, rank, proximity, found, closest } = body;
      // En coop la liste est commune ; en course chacun a la sienne.
      const duplicate = this.room.guesses.some(
        g => g.word === word && (this.room.mode === 'coop' || g.player === username)
      );
      if (duplicate) return ok({ ok: true, duplicate: true });

      // ts strictement croissant, pour que `since` ne saute aucun essai
      const ts = Math.max(now, (this.room.guesses.at(-1)?.ts || 0) + 1);
      this.room.guesses.push({ word, player: username, permille, place, rank, proximity, found, ts });
      if (this.room.guesses.length > 1000) this.room.guesses = this.room.guesses.slice(-1000);

      if (found && !this.room.winner) {
        this.room.winner = username;
        this.room.finished = this.room.mode === 'race';
        this.room.winnerEvent = {
          ts,
          winner: username,
          word,
          closest,
          durationMs: Math.max(0, now - this.room.createdAt),
          totalGuesses: this.room.guesses.length,
          mode: this.room.mode,
        };
      }
      await this.save();
      await this.scheduleCleanup(this.room.finished ? AFTER_WIN_MS : IDLE_MS);
      return ok({ ok: true, duplicate: false });
    }

    return ok({ error: 'Route DO inconnue' }, 404);
  }
}

function ok(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}
