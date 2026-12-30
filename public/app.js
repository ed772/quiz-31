// Quiz 31 – Oberfläche für Spieler (index.html) und Spielleitung (leitung.html).
const HOST = window.ROLE === 'host';
const KEY = HOST ? 'quiz31_leitung' : 'quiz31_spieler';
const app = document.getElementById('app');
let token = localStorage.getItem(KEY) || '';
let S = null;            // letzter Stand vom Server
let offset = 0;          // Uhr des Servers minus Uhr dieses Geräts
let lastKey = '';
let info = null;         // Adresse und QR-Code (nur Leitung)
let order = [];          // Reihenfolge-Aufgabe: bisher angetippte Elemente
let spoken = '';
let speechOn = localStorage.getItem('quiz31_vorlesen') !== 'aus';
let es = null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ABC = ['A', 'B', 'C', 'D', 'E', 'F'];

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Das hat nicht geklappt.');
  return j;
}
const act = (type, extra = {}) => post('/api/action', { token, type, ...extra }).catch(e => toast(e.message));

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function connect() {
  if (es) es.close();
  es = new EventSource('/api/events?token=' + encodeURIComponent(token));
  es.onmessage = ev => {
    S = JSON.parse(ev.data);
    offset = S.now - Date.now();
    if (S.role === 'none' && token) { token = ''; localStorage.removeItem(KEY); }
    render();
  };
}

// ---------- Vorlesen ----------
function voice() {
  const v = speechSynthesis.getVoices().filter(x => x.lang && x.lang.toLowerCase().startsWith('de'));
  return v.find(x => /anna|petra|katja|google/i.test(x.name)) || v[0] || null;
}
function speak(text, force) {
  if (!('speechSynthesis' in window) || (!speechOn && !force)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE'; u.rate = 0.92;
  const v = voice(); if (v) u.voice = v;
  speechSynthesis.speak(u);
}
// iPad und iPhone erlauben Sprache erst nach einem Fingertipp. Der erste Tipp schaltet sie frei.
let unlocked = false;
document.addEventListener('click', () => {
  if (unlocked || !('speechSynthesis' in window)) return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
}, true);

function questionText(q) {
  let t = q.frage;
  if (q.typ === 'auswahl') t += ' ' + q.optionen.map((o, i) => `${ABC[i]}: ${o}.`).join(' ');
  if (q.typ === 'wahrfalsch') t = 'Wahr oder falsch? ' + t;
  if (q.typ === 'dreher') t += ' Die Buchstaben sind: ' + [...q.buchstaben].join(', ') + '.';
  if (q.typ === 'reihenfolge') t += ' ' + q.elemente.map(e => e.text).join('. ') + '.';
  return t;
}
function solutionText(q) {
  if (q.typ === 'auswahl' || q.typ === 'wahrfalsch') return q.optionen[q.loesung];
  if (q.typ === 'reihenfolge') return q.loesung.join(' → ');
  if (q.typ === 'schaetzen') return `${q.loesung} ${q.einheit || ''}`.trim();
  return String(q.loesung);
}
function autoSpeak() {
  if (!HOST || !S || !S.question) return;
  const id = `${S.quiz && S.quiz.id}/${S.index}/${S.phase}`;
  if (id === spoken) return;
  spoken = id;
  if (S.phase === 'frage') speak(questionText(S.question));
  else if (S.phase === 'aufloesung') speak(`Die richtige Antwort ist: ${solutionText(S.question)}. ${S.question.erklaerung || ''}`);
  else if (S.phase === 'runde') speak(roundWinnerText(S.question.runde));
  else if (S.phase === 'ende') speak(finalText());
}

// ---------- Auswertung ----------
function winner(scores) {
  if (!scores || scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}
function roundWinnerText(r) {
  const w = winner(S.roundScores[r]);
  return w === null ? `Runde ${r + 1} endet unentschieden.` : `Runde ${r + 1} gewinnt die Gruppe ${S.teams[w].name}.`;
}
function finalText() {
  const w = winner(S.teams.map(t => t.score));
  return w === null ? 'Das Spiel endet unentschieden.' : `Gesamtsieger ist die Gruppe ${S.teams[w].name}. Herzlichen Glückwunsch!`;
}
const teamTag = t => `<span class="tag" style="background:${t.color}">${esc(t.name)}</span>`;

function scoreBar() {
  if (!S.teams.length) return '';
  return `<div class="scores">${S.teams.map(t => `<div class="score" style="background:${t.color}"><span>${esc(t.name)}</span><b>${t.score}</b></div>`).join('')}</div>`;
}
function roundTable() {
  const rows = (S.quiz ? S.quiz.runden : []).map((titel, r) => {
    const sc = S.roundScores[r];
    if (!sc) return '';
    const w = winner(sc);
    return `<tr><td>Runde ${r + 1}: ${esc(titel)}</td>${sc.map((p, i) => `<td class="${w === i ? 'win' : ''}">${p}</td>`).join('')}</tr>`;
  }).join('');
  return `<table class="rounds"><tr><th></th>${S.teams.map(t => `<th style="color:${t.color}">${esc(t.name)}</th>`).join('')}</tr>${rows}
    <tr class="sum"><td>Gesamt</td>${S.teams.map(t => `<td>${t.score}</td>`).join('')}</tr></table>`;
}
function winnerBox(title, w, sub) {
  const t = w === null ? null : S.teams[w];
  return `<div class="winner" style="background:${t ? t.color : '#555'}"><small>${esc(title)}</small><b>${t ? 'Gruppe ' + esc(t.name) : 'Unentschieden'}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
}
function questionHead(q) {
  return `<div class="qhead">Runde ${q.runde + 1}: ${esc(q.rundeTitel)} · Aufgabe ${q.nr} von ${q.von}</div>`;
}
function questionBody(q, solved) {
  let h = `<h1 class="frage">${q.typ === 'wahrfalsch' ? '<em>Wahr oder falsch?</em> ' : ''}${esc(q.frage)}</h1>`;
  if (q.typ === 'dreher') h += `<div class="letters">${[...q.buchstaben].map(c => `<span>${esc(c)}</span>`).join('')}</div>`;
  if (q.typ === 'auswahl' || q.typ === 'wahrfalsch') {
    h += `<div class="opts">${q.optionen.map((o, i) => `<div class="opt ${solved && i === q.loesung ? 'right' : ''} ${solved && i !== q.loesung ? 'dim' : ''}"><i>${ABC[i]}</i>${esc(o)}${solved && S.result ? `<u>${S.result.counts[i] || 0}</u>` : ''}</div>`).join('')}</div>`;
  }
  if (q.typ === 'reihenfolge' && !solved) h += `<div class="opts">${q.elemente.map(e => `<div class="opt">${esc(e.text)}</div>`).join('')}</div>`;
  if (solved) {
    if (!['auswahl', 'wahrfalsch'].includes(q.typ)) h += `<div class="solution">${esc(solutionText(q))}</div>`;
    if (q.erklaerung) h += `<p class="explain">${esc(q.erklaerung)}</p>`;
    if (q.stelle) h += `<p class="ref">${esc(q.stelle)}</p>`;
  }
  return h;
}

// ---------- Spielleitung ----------
function renderHost() {
  if (S.role !== 'host') {
    return `<div class="card center"><h1>Quiz 31 · Spielleitung</h1><p>Bitte die PIN der Spielleitung eintippen.</p>
      <input id="pin" inputmode="numeric" placeholder="PIN" autocomplete="off"><button data-do="login">Anmelden</button>
      <p class="switch">Du willst mitspielen? <a href="/">Zur Seite für Spieler</a></p></div>`;
  }
  const speechBtn = `<button class="ghost" data-do="speech">${speechOn ? '🔊 Vorlesen ist an' : '🔇 Vorlesen ist aus'}</button>`;
  if (S.phase === 'lobby') {
    return `<div class="lobby"><div><h1>Quiz 31</h1><p class="big">Öffne diese Adresse auf deinem Handy:</p>
      <p class="url">${esc(info ? info.joinUrl : '')}</p>
      <p>${S.players.length} Spieler sind angemeldet. Tippe auf einen Namen, um ihn zu entfernen.</p>
      <div class="names">${S.players.map(p => `<span class="name kick ${p.online ? '' : 'off'}" data-do="kick" data-id="${p.id}" data-name="${esc(p.name)}">${esc(p.name)} ×</span>`).join('')}</div>
      <button data-do="teams" ${S.players.length ? '' : 'disabled'}>Gruppen Rot und Blau bilden</button> ${speechBtn}</div>
      <div class="qr">${info && info.qr ? info.qr : ''}</div></div>`;
  }
  if (S.phase === 'teams') {
    return `<h1>Gruppen</h1><p>Tippe auf einen Namen. Dann wechselt die Person die Gruppe.</p>
      <div class="teamcols">${S.teams.map(t => `<div class="teamcol" style="border-color:${t.color}"><h2 style="background:${t.color}">Gruppe ${esc(t.name)}</h2>
        ${S.players.filter(p => p.team === t.id).map(p => `<span class="name ${p.online ? '' : 'off'}" data-do="move" data-id="${p.id}" data-team="${1 - t.id}">${esc(p.name)}</span>`).join('') || '<i>leer</i>'}</div>`).join('')}</div>
      <p><button class="ghost" data-do="teams">Neu mischen</button> ${speechBtn}</p>
      <h1>Welches Quiz?</h1><div class="quizzes">${S.quizzes.map(z => `<button class="quiz" data-do="start" data-id="${esc(z.id)}"><b>${esc(z.titel)}</b><span>${esc(z.untertitel)}</span><small>${z.anzahl} Aufgaben</small></button>`).join('')}</div>
      <p class="url small">Adresse für Spieler: ${esc(info ? info.joinUrl : '')}</p>`;
  }
  const q = S.question;
  if (S.phase === 'frage') {
    return `${scoreBar()}${questionHead(q)}${questionBody(q, false)}
      <div class="timer"><div id="bar"></div></div>
      <div class="hostbar"><span>${S.answered} von ${S.players.filter(p => p.team !== null).length} Antworten</span>
      <button class="ghost" data-do="repeat">🔊 Nochmal vorlesen</button><button data-do="reveal">Auflösen</button></div>`;
  }
  if (S.phase === 'aufloesung') {
    const typed = (S.typed || []).map(a => `<span class="name ${a.ok ? 'ok' : 'bad'}" style="border-color:${a.team !== null ? S.teams[a.team].color : '#888'}">${esc(a.name)}: ${esc(a.value)}</span>`).join('');
    return `${scoreBar()}${questionHead(q)}${questionBody(q, true)}
      <div class="gain">${S.result.teams.map(r => `<div style="color:${S.teams[r.id].color}">Gruppe ${esc(S.teams[r.id].name)}: ${r.right} von ${r.size} richtig · <b>+${r.points}</b></div>`).join('')}</div>
      <div class="names">${typed}</div>
      <div class="hostbar"><span></span><button data-do="next">Weiter</button></div>`;
  }
  if (S.phase === 'runde') {
    const r = q.runde, sc = S.roundScores[r];
    const lastRound = r + 1 >= S.quiz.runden.length;
    return `${scoreBar()}${winnerBox(`Runde ${r + 1}: ${S.quiz.runden[r]}`, winner(sc), `${sc[0]} zu ${sc[1]} Punkte in dieser Runde`)}${roundTable()}
      <div class="hostbar"><span></span><button data-do="next">${lastRound ? 'Zum Endergebnis' : 'Nächste Runde starten'}</button></div>`;
  }
  if (S.phase === 'ende') {
    return `${winnerBox('Gesamtsieger · ' + S.quiz.titel, winner(S.teams.map(t => t.score)), S.teams.map(t => t.score).join(' zu ') + ' Punkte')}${roundTable()}
      <div class="hostbar"><button class="ghost" data-do="reset">Alles neu (Spieler abmelden)</button><button data-do="again">Anderes Quiz spielen</button></div>`;
  }
  return '';
}

// ---------- Spieler ----------
function renderPlayer() {
  if (S.role !== 'player') {
    return `<div class="card center"><h1>Quiz 31</h1><p>Wie heißt du?</p>
      <input id="name" maxlength="20" placeholder="Dein Name" autocomplete="off"><button data-do="join">Mitmachen</button>
      <p class="switch">Hier nur den Namen eintippen, keine PIN.<br>Du leitest das Spiel? <a href="/leitung">Zur Anmeldung der Spielleitung</a></p></div>`;
  }
  const team = S.me.team !== null && S.teams[S.me.team] ? S.teams[S.me.team] : null;
  const head = `<div class="phead" style="background:${team ? team.color : '#444'}">${esc(S.me.name)}${team ? ' · Gruppe ' + esc(team.name) : ''}</div>`;
  if (S.phase === 'lobby' || !team) return `${head}<div class="card center"><h1>Hallo ${esc(S.me.name)}!</h1><p>Du bist angemeldet. Warte, bis die Gruppen gebildet sind.</p></div>`;
  if (S.phase === 'teams') return `${head}<div class="card center"><p>Du spielst in der</p><h1 style="color:${team.color}">Gruppe ${esc(team.name)}</h1><p>Das Quiz startet gleich.</p></div>`;
  const q = S.question;
  if (S.phase === 'frage') {
    if (S.myAnswer !== null) return `${head}<div class="card center"><h1>✓</h1><p>Deine Antwort ist gespeichert.</p><p>Warte auf die Auflösung.</p></div>`;
    let input = '';
    if (q.typ === 'auswahl' || q.typ === 'wahrfalsch') input = `<div class="popts">${q.optionen.map((o, i) => `<button data-do="answer" data-v="${i}"><i>${q.typ === 'auswahl' ? ABC[i] : ''}</i>${esc(o)}</button>`).join('')}</div>`;
    else if (q.typ === 'schaetzen') input = `<input id="ans" type="number" inputmode="decimal" placeholder="Zahl${q.einheit ? ' (' + esc(q.einheit) + ')' : ''}"><button data-do="send">Abschicken</button>`;
    else if (q.typ === 'reihenfolge') input = `<p>Tippe die Karten in der richtigen Reihenfolge an.</p><div id="order"></div><button class="ghost" data-do="orderreset">Von vorn</button><button data-do="ordersend">Abschicken</button>`;
    else input = `<input id="ans" autocomplete="off" autocapitalize="words" placeholder="${q.typ === 'dreher' ? 'Name des Buches' : 'Deine Antwort'}"><button data-do="send">Abschicken</button>`;
    return `${head}<div class="card">${questionHead(q)}<h2>${q.typ === 'wahrfalsch' ? '<em>Wahr oder falsch?</em> ' : ''}${esc(q.frage)}</h2>
      ${q.typ === 'dreher' ? `<div class="letters">${[...q.buchstaben].map(c => `<span>${esc(c)}</span>`).join('')}</div>` : ''}
      <div class="timer"><div id="bar"></div></div>${input}
      <button class="ghost" data-do="repeat">🔊 Vorlesen</button></div>`;
  }
  if (S.phase === 'aufloesung') {
    const r = S.myResult;
    const verdict = !r ? 'Keine Antwort' : r.quality === 1 ? 'Richtig!' : r.quality > 0 ? 'Fast richtig' : 'Leider falsch';
    return `${head}<div class="card center"><h1 class="${r && r.quality === 1 ? 'good' : 'badtxt'}">${verdict}</h1>
      <p>Richtig ist:</p><h2>${esc(solutionText(q))}</h2>${q.erklaerung ? `<p>${esc(q.erklaerung)}</p>` : ''}${q.stelle ? `<p class="ref">${esc(q.stelle)}</p>` : ''}${scoreBar()}</div>`;
  }
  if (S.phase === 'runde') { const r = q.runde; return `${head}${winnerBox(`Runde ${r + 1}`, winner(S.roundScores[r]), '')}${scoreBar()}`; }
  if (S.phase === 'ende') return `${head}${winnerBox('Gesamtsieger', winner(S.teams.map(t => t.score)), '')}${roundTable()}`;
  return head;
}

function drawOrder() {
  const el = document.getElementById('order');
  if (!el || !S.question || S.question.typ !== 'reihenfolge') return;
  el.innerHTML = S.question.elemente.map(e => {
    const pos = order.indexOf(e.id);
    return `<button class="ordercard ${pos >= 0 ? 'picked' : ''}" data-do="pick" data-id="${e.id}"><i>${pos >= 0 ? pos + 1 : ''}</i>${esc(e.text)}</button>`;
  }).join('');
}

function render() {
  if (!S) return;
  const { now, answered, playerCount, ...rest } = S;
  // Nur neu zeichnen, wenn sich etwas Sichtbares ändert. Sonst geht getippter Text verloren.
  const loggedIn = S.role === (HOST ? 'host' : 'player');
  const key = !loggedIn ? 'anmeldung'
    : JSON.stringify(HOST ? { ...rest, answered } : { p: S.phase, i: S.index, me: S.me, a: S.myAnswer, t: S.teams.map(t => t.score), q: S.question && S.question.frage });
  if (key === lastKey) return;
  lastKey = key;
  if (S.phase !== 'frage') order = [];
  app.innerHTML = HOST ? renderHost() : renderPlayer();
  app.className = HOST ? 'host' : 'player';
  drawOrder();
  tick();
  autoSpeak();
}

function tick() {
  const bar = document.getElementById('bar');
  if (!bar || !S || S.phase !== 'frage') return;
  const total = S.deadline - S.startedAt;
  const left = Math.max(0, S.deadline - (Date.now() + offset));
  bar.style.width = (left / total * 100) + '%';
  bar.className = left < 8000 ? 'low' : '';
}
setInterval(tick, 200);

app.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-do]');
  if (!b) return;
  const d = b.dataset;
  try {
    switch (d.do) {
      case 'login': token = (await post('/api/host', { pin: document.getElementById('pin').value.trim() })).token; localStorage.setItem(KEY, token); lastKey = ''; connect(); break;
      case 'join': token = (await post('/api/join', { name: document.getElementById('name').value })).token; localStorage.setItem(KEY, token); lastKey = ''; connect(); break;
      case 'speech': speechOn = !speechOn; localStorage.setItem('quiz31_vorlesen', speechOn ? 'an' : 'aus'); if (speechOn) speak('Vorlesen ist an.'); else speechSynthesis.cancel(); lastKey = ''; render(); break;
      case 'repeat': speak(questionText(S.question), true); break;
      case 'teams': act('teams'); break;
      case 'move': act('move', { playerId: Number(d.id), team: Number(d.team) }); break;
      case 'kick': if (confirm(`"${d.name}" entfernen?`)) act('kick', { playerId: Number(d.id) }); break;
      case 'start': act('start', { quizId: d.id }); break;
      case 'reveal': act('reveal'); break;
      case 'next': act('next'); break;
      case 'again': act('again'); break;
      case 'reset': if (confirm('Wirklich alles neu starten? Alle Spieler werden abgemeldet.')) act('reset'); break;
      case 'answer': act('answer', { value: Number(d.v) }); break;
      case 'send': { const v = document.getElementById('ans').value.trim(); if (!v) return toast('Bitte zuerst etwas eintippen.'); act('answer', { value: v }); break; }
      case 'pick': { const id = Number(d.id); if (!order.includes(id)) order.push(id); drawOrder(); break; }
      case 'orderreset': order = []; drawOrder(); break;
      case 'ordersend': if (order.length < S.question.elemente.length) return toast('Bitte zuerst alle Karten antippen.'); act('answer', { value: order }); break;
    }
  } catch (e) { toast(e.message); }
});
app.addEventListener('keydown', ev => {
  if (ev.key !== 'Enter') return;
  const btn = app.querySelector('[data-do="login"],[data-do="join"],[data-do="send"]');
  if (btn && ev.target.tagName === 'INPUT') btn.click();
});

// Alle 4 Minuten ein kurzer Aufruf. So schläft ein Gratis-Server im Internet während des Spiels nicht ein.
setInterval(() => { fetch('/api/ping').catch(() => {}); }, 4 * 60000);
if (HOST) fetch('/api/info').then(r => r.json()).then(j => { info = j; lastKey = ''; render(); });
if ('speechSynthesis' in window) speechSynthesis.getVoices();
connect();
