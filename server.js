// Quiz 31 – Server. Ein Prozess, kein Datenbank-Server: der Spielstand liegt im Speicher.
// Start: node server.js   (Port 3131, Spielleiter-PIN steht in der Konsole)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

let QRCode = null;
try { QRCode = require('qrcode'); } catch { /* ohne QR-Code geht es auch */ }

const PORT = Number(process.env.QUIZ_PORT || process.env.PORT || 3131);   // PORT setzen Hosting-Dienste
const PIN = String(process.env.QUIZ_PIN || crypto.randomInt(1000, 10000));
const PUBLIC = path.join(__dirname, 'public');
const QUIZ_DIR = path.join(__dirname, 'quizze');
const TEAM_NAMES = ['Rot', 'Blau'];
const TEAM_COLORS = ['#e0283c', '#2f6fed'];

// Vergleich getippter Antworten: Groß/Klein, Umlaute, Leerzeichen und Satzzeichen zählen nicht.
function norm(s) {
  return String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
}

function scramble(word) {
  const letters = [...word.toUpperCase()];
  for (let tries = 0; tries < 20; tries++) {
    for (let i = letters.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [letters[i], letters[j]] = [letters[j], letters[i]];
    }
    if (letters.join('') !== word.toUpperCase()) break;
  }
  return letters.join('');
}

// Eine Quiz-Datei hat "runden"; hier wird daraus eine flache Liste mit Rundennummer je Frage.
function loadQuizzes() {
  return fs.readdirSync(QUIZ_DIR).filter(f => f.endsWith('.json')).sort().map(f => {
    const q = JSON.parse(fs.readFileSync(path.join(QUIZ_DIR, f), 'utf8'));
    q.id = f.replace(/\.json$/, '');
    q.fragen = [];
    q.runden.forEach((r, ri) => r.fragen.forEach((fr, fi) => {
      const item = { ...fr, runde: ri, nr: fi + 1, von: r.fragen.length };
      if (item.typ === 'dreher') {
        item.frage = item.frage || 'Welches Buch der Bibel ist das?';
        item.loesung = [item.wort, ...(item.auch || [])];
      }
      if (item.typ === 'text' && !Array.isArray(item.loesung)) item.loesung = [item.loesung];
      if (item.typ === 'wahrfalsch' && typeof item.loesung === 'boolean') item.loesung = item.loesung ? 0 : 1;
      if (item.typ === 'reihenfolge') {
        do { item.mischung = item.elemente.map((_, i) => i).sort(() => Math.random() - 0.5); }
        while (item.mischung.every((v, i) => v === i));   // nie schon in der richtigen Reihenfolge zeigen
      }
      q.fragen.push(item);
    }));
    return q;
  });
}
const quizzes = loadQuizzes();

// ---------- Spielstand ----------
const state = {
  phase: 'lobby',        // lobby (Startseite) | frage | gesperrt (Antworten eingeloggt) | aufloesung | runde | ende
  roundScores: [],       // roundScores[runde][team] = Punkte
  players: new Map(),    // token -> {id, name, team, online, score}
  teams: [],             // {id, name, color, score}
  quizId: null,
  index: -1,             // Nummer der aktuellen Frage
  answers: new Map(),    // playerId -> {value, ms}
  startedAt: 0,
  result: null,          // Auswertung der aktuellen Frage
};
const hostTokens = new Set();
const streams = new Map(); // token -> Set(res)
let nextPlayerId = 1;
let pinFails = [];   // Zeitpunkte falscher PIN-Eingaben
let pinLock = 0;     // bis wann die Anmeldung der Leitung gesperrt ist

const quiz = () => quizzes.find(q => q.id === state.quizId) || null;
const question = () => (quiz() && state.index >= 0 ? quiz().fragen[state.index] : null);
const playerList = () => [...state.players.values()];

// Die Gruppen Rot und Blau gibt es von Anfang an. Wer sich anmeldet, kommt in die kleinere Gruppe.
function initTeams() {
  state.teams = TEAM_NAMES.map((name, i) => ({ id: i, name, color: TEAM_COLORS[i], score: 0 }));
}
initTeams();

function shuffleTeams() {
  const list = playerList();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  list.forEach((p, i) => { p.team = i % state.teams.length; });
}

// Zurück zur Startseite: Das Quiz endet, die Punkte sind weg, die Kandidaten bleiben.
function goHome() {
  state.phase = 'lobby'; state.quizId = null; state.index = -1; state.result = null; state.roundScores = [];
  state.answers = new Map();
  state.teams.forEach(t => { t.score = 0; });
  playerList().forEach(p => { p.score = 0; });
}

function smallestTeam() {
  const counts = state.teams.map(t => playerList().filter(p => p.team === t.id).length);
  return counts.indexOf(Math.min(...counts));
}

// Eine Frage hat keine Zeit. Die Leitung loggt die Antworten ein und löst danach auf. Nichts geschieht von selbst.
function startQuestion(index) {
  state.index = index;
  state.answers = new Map();
  state.result = null;
  state.phase = 'frage';
  state.startedAt = Date.now();
  const q = question();
  if (q.typ === 'dreher') q.buchstaben = scramble(q.wort);
}

// Punkte: jede Frage ist für ein Team bis zu 100 Punkte wert (Anteil richtiger Antworten),
// damit kleine und große Teams gleiche Chancen haben. Tempo zählt nicht.
function reveal() {
  const q = question();
  if (!q || (state.phase !== 'frage' && state.phase !== 'gesperrt')) return;
  const perPlayer = new Map();
  let target = null;
  if (q.typ === 'schaetzen') {
    target = q.loesung;
    const diffs = [...state.answers.values()].map(a => Math.abs(Number(a.value) - target));
    const best = diffs.length ? Math.min(...diffs) : null;
    for (const [pid, a] of state.answers) {
      const d = Math.abs(Number(a.value) - target);
      const tol = Math.max(q.toleranz || 0, 0);
      let quality = 0;
      if (d === 0) quality = 1;
      else if (d <= tol) quality = 0.8;
      else if (d === best) quality = 0.6;
      else if (d <= tol * 3) quality = 0.3;
      perPlayer.set(pid, { quality, ms: a.ms });
    }
  } else if (q.typ === 'reihenfolge') {
    for (const [pid, a] of state.answers) {
      const order = Array.isArray(a.value) ? a.value : [];
      const hits = q.elemente.filter((_, i) => order[i] === i).length;
      perPlayer.set(pid, { quality: hits === q.elemente.length ? 1 : hits / q.elemente.length / 2, ms: a.ms });
    }
  } else if (q.typ === 'text' || q.typ === 'dreher') {
    const ok = q.loesung.map(norm);
    for (const [pid, a] of state.answers) {
      perPlayer.set(pid, { quality: ok.includes(norm(a.value)) ? 1 : 0, ms: a.ms });
    }
  } else {
    for (const [pid, a] of state.answers) {
      perPlayer.set(pid, { quality: Number(a.value) === q.loesung ? 1 : 0, ms: a.ms });
    }
  }
  const teamResults = state.teams.map(t => {
    const members = playerList().filter(p => p.team === t.id);
    if (!members.length) return { id: t.id, points: 0, right: 0, answered: 0, size: 0 };
    let sum = 0, right = 0, answered = 0;
    for (const m of members) {
      const r = perPlayer.get(m.id);
      if (!r) continue;
      answered++;
      sum += r.quality;
      if (r.quality === 1) { right++; m.score += 1; }
    }
    const points = Math.round((sum / members.length) * 100);
    t.score += points;
    if (!state.roundScores[q.runde]) state.roundScores[q.runde] = state.teams.map(() => 0);
    state.roundScores[q.runde][t.id] += points;
    return { id: t.id, points, right, answered, size: members.length };
  });
  const counts = {};
  if (q.typ === 'auswahl' || q.typ === 'wahrfalsch') {
    for (const a of state.answers.values()) counts[a.value] = (counts[a.value] || 0) + 1;
  }
  state.result = { teams: teamResults, counts, perPlayer: Object.fromEntries(perPlayer) };
  state.phase = 'aufloesung';
}

// ---------- Sicht je Rolle ----------
function publicQuestion(q, withSolution) {
  if (!q) return null;
  const out = { typ: q.typ, frage: q.frage, runde: q.runde, nr: q.nr, von: q.von, rundeTitel: quiz().runden[q.runde].titel };
  if (q.typ === 'auswahl') out.optionen = q.optionen;
  if (q.typ === 'dreher') out.buchstaben = q.buchstaben;
  if (q.typ === 'wahrfalsch') out.optionen = ['Wahr', 'Falsch'];
  if (q.typ === 'schaetzen') out.einheit = q.einheit || '';
  if (q.typ === 'reihenfolge') out.elemente = q.mischung.map(i => ({ id: i, text: q.elemente[i] }));
  if (withSolution) {
    out.loesung = q.typ === 'reihenfolge' ? q.elemente : Array.isArray(q.loesung) ? q.loesung[0] : q.loesung;
    out.erklaerung = q.erklaerung || '';
    out.stelle = q.stelle || '';
  }
  return out;
}

function view(token) {
  const isHost = hostTokens.has(token);
  const me = state.players.get(token) || null;
  const q = question();
  const solved = state.phase === 'aufloesung' || state.phase === 'runde' || state.phase === 'ende';
  const v = {
    phase: state.phase,
    role: isHost ? 'host' : me ? 'player' : 'none',
    now: Date.now(),
    teams: state.teams.map(t => ({ ...t, members: playerList().filter(p => p.team === t.id).map(p => p.name) })),
    playerCount: state.players.size,
    quiz: quiz() ? { id: quiz().id, titel: quiz().titel, anzahl: quiz().fragen.length, runden: quiz().runden.map(r => r.titel) } : null,
    roundScores: state.roundScores,
    index: state.index,
    startedAt: state.startedAt,
    answered: state.answers.size,
    question: state.phase === 'lobby' ? null : publicQuestion(q, solved),
    result: solved && state.result ? { teams: state.result.teams, counts: state.result.counts } : null,
  };
  if (isHost) {
    v.players = playerList().map(p => ({ id: p.id, name: p.name, team: p.team, online: p.online, score: p.score }));
    v.quizzes = quizzes.map(z => ({ id: z.id, titel: z.titel, untertitel: z.untertitel || '', anzahl: z.fragen.length, runden: z.runden.map(r => r.titel) }));
    // Wer hat was geantwortet? Sichtbar erst, wenn die Antworten eingeloggt sind.
    v.given = (q && (state.phase === 'gesperrt' || state.phase === 'aufloesung'))
      ? playerList().filter(p => state.answers.has(p.id)).map(p => {
          const a = state.answers.get(p.id);
          const r = state.phase === 'aufloesung' && state.result ? state.result.perPlayer[p.id] : null;
          return { id: p.id, name: p.name, team: p.team, value: typeof a.value === 'string' ? a.value.slice(0, 30) : a.value, quality: r ? r.quality : null };
        }) : [];
    v.answeredIds = [...state.answers.keys()];
  }
  if (me) {
    v.me = { id: me.id, name: me.name, team: me.team, score: me.score };
    const a = state.answers.get(me.id);
    v.myAnswer = a ? a.value : null;
    v.myResult = solved && state.result ? (state.result.perPlayer[me.id] || null) : null;
  }
  return v;
}

function broadcast() {
  for (const [token, set] of streams) {
    const data = `data: ${JSON.stringify(view(token))}\n\n`;
    for (const res of set) res.write(data);
  }
}

// ---------- Aktionen ----------
function hostAction(a) {
  switch (a.type) {
    case 'shuffle': if (state.phase === 'lobby') shuffleTeams(); break;
    case 'move': {
      const p = playerList().find(x => x.id === a.playerId);
      if (p && state.teams[a.team]) p.team = a.team;
      break;
    }
    case 'kick': {
      for (const [tok, p] of state.players) if (p.id === a.playerId) state.players.delete(tok);
      break;
    }
    case 'start': {
      if (!quizzes.find(z => z.id === a.quizId)) return 'Dieses Quiz gibt es nicht';
      if (!state.players.size) return 'Es ist noch niemand angemeldet';
      goHome();
      state.quizId = a.quizId;
      startQuestion(0);
      break;
    }
    case 'lock': if (state.phase === 'frage') state.phase = 'gesperrt'; break;   // Antworten einloggen
    case 'reveal': reveal(); break;
    case 'next': {
      // Nach der letzten Frage einer Runde kommt zuerst der Rundensieger, dann die nächste Runde.
      if (!quiz() || state.phase === 'frage' || state.phase === 'gesperrt') break;
      const fragen = quiz().fragen;
      const last = state.index + 1 >= fragen.length;
      const roundEnds = last || fragen[state.index + 1].runde !== fragen[state.index].runde;
      if (state.phase === 'aufloesung' && roundEnds) state.phase = 'runde';
      else if (last) state.phase = 'ende';
      else startQuestion(state.index + 1);
      break;
    }
    case 'home': goHome(); break;                       // Startseite, Kandidaten bleiben
    case 'reset': goHome(); state.players.clear(); break; // alles neu, alle Kandidaten abgemeldet
    default: return 'Unbekannte Aktion';
  }
  return null;
}

function playerAnswer(p, value) {
  const q = question();
  if (state.phase === 'gesperrt') return 'Die Antworten sind schon eingeloggt';
  if (state.phase !== 'frage' || !q) return 'Gerade läuft keine Frage';
  if (state.answers.has(p.id)) return 'Antwort ist schon abgegeben';
  if (q.typ === 'schaetzen' && !Number.isFinite(Number(value))) return 'Bitte eine Zahl eingeben';
  state.answers.set(p.id, { value, ms: Date.now() - state.startedAt });
  return null;
}

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 20000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
  });
}

function addresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  // übliche Heimnetz-Adressen zuerst
  return out.sort((a, b) => Number(b.startsWith('192.168.')) - Number(a.startsWith('192.168.')));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (p === '/api/events') {
    const token = url.searchParams.get('token') || '';
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    if (!streams.has(token)) streams.set(token, new Set());
    streams.get(token).add(res);
    const pl = state.players.get(token);
    if (pl) { pl.online = true; broadcast(); } else res.write(`data: ${JSON.stringify(view(token))}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => {
      clearInterval(ping);
      const set = streams.get(token);
      if (set) { set.delete(res); if (!set.size) streams.delete(token); }
      const pl2 = state.players.get(token);
      if (pl2 && !streams.has(token)) { pl2.online = false; broadcast(); }
    });
    return;
  }

  if (p === '/api/info') {
    const host = req.headers.host || `localhost:${PORT}`;
    const isLocal = /^(localhost|127\.)/.test(host);
    const ip = addresses()[0];
    const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];   // hinter einem Hosting-Dienst: https
    const joinUrl = `${proto}://${isLocal && ip ? `${ip}:${PORT}` : host}/`;
    let qr = '';
    if (QRCode) { try { qr = await QRCode.toString(joinUrl, { type: 'svg', margin: 1 }); } catch { qr = ''; } }
    return send(res, 200, { joinUrl, qr });
  }

  if (req.method === 'POST' && p === '/api/join') {
    const body = await readBody(req);
    const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (name.length < 2) return send(res, 400, { error: 'Der Name braucht mindestens 2 Zeichen.' });
    if (playerList().some(x => x.name.toLowerCase() === name.toLowerCase())) return send(res, 400, { error: 'Dieser Name ist schon vergeben.' });
    const token = crypto.randomBytes(16).toString('hex');
    const pl = { id: nextPlayerId++, name, team: null, online: false, score: 0 };
    if (state.teams.length) pl.team = smallestTeam();   // wer später kommt, geht ins kleinste Team
    state.players.set(token, pl);
    broadcast();
    return send(res, 200, { token });
  }

  // Hält einen Gratis-Server im Internet wach: Die Seiten rufen das alle paar Minuten auf.
  if (p === '/api/ping') return send(res, 200, { ok: true });

  if (req.method === 'POST' && p === '/api/host') {
    const body = await readBody(req);
    // Schutz gegen Ausprobieren der PIN: nach 5 falschen Versuchen 1 Minute Pause für alle.
    const now = Date.now();
    if (now < pinLock) return send(res, 429, { error: 'Zu viele falsche Versuche. Bitte 1 Minute warten.' });
    if (String(body.pin || '') !== PIN) {
      pinFails = pinFails.filter(t => now - t < 5 * 60000);
      pinFails.push(now);
      if (pinFails.length >= 5) { pinLock = now + 60000; pinFails = []; }
      return send(res, 403, { error: 'Die PIN ist falsch.' });
    }
    pinFails = [];
    const token = crypto.randomBytes(16).toString('hex');
    hostTokens.add(token);
    return send(res, 200, { token });
  }

  if (req.method === 'POST' && p === '/api/action') {
    const body = await readBody(req);
    let error = null;
    if (hostTokens.has(body.token)) error = hostAction(body);
    else if (state.players.has(body.token) && body.type === 'answer') error = playerAnswer(state.players.get(body.token), body.value);
    else error = 'Nicht angemeldet';
    if (error) return send(res, 400, { error });
    broadcast();
    return send(res, 200, { ok: true });
  }

  // statische Dateien
  let file = p === '/' ? '/index.html' : p === '/leitung' ? '/leitung.html' : p;
  file = path.normalize(path.join(PUBLIC, file));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Quiz 31 läuft.');
  console.log(process.env.QUIZ_PIN ? '  Spielleiter-PIN: fest eingestellt (QUIZ_PIN)' : `  Spielleiter-PIN: ${PIN}`);
  for (const ip of addresses()) console.log(`  Spieler:  http://${ip}:${PORT}/      Spielleiter: http://${ip}:${PORT}/leitung`);
  console.log(`  Auf diesem PC: http://localhost:${PORT}/leitung`);
  console.log(`  ${quizzes.length} Quiz geladen: ${quizzes.map(q => `${q.titel} (${q.fragen.length})`).join(', ')}`);
});
