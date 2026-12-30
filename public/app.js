// Quiz 31 – Oberfläche für Spieler (index.html) und Spielleitung (leitung.html).
const HOST = window.ROLE === 'host';
const KEY = HOST ? 'quiz31_leitung' : 'quiz31_spieler';
const app = document.getElementById('app');
const layer = document.createElement('div'); layer.id = 'layer'; document.body.appendChild(layer);   // Fenster über der Seite
const fx = document.createElement('div'); fx.id = 'fx'; document.body.appendChild(fx);               // Konfetti
document.documentElement.className = HOST ? 'host' : 'player';

let token = localStorage.getItem(KEY) || '';
let S = null;            // letzter Stand vom Server
let lastKey = '';
let info = null;         // Adresse und QR-Code (nur Leitung)
let order = [];          // Reihenfolge-Aufgabe: bisher angetippte Elemente
let spoken = '';
let celebrated = '';
let speechOn = localStorage.getItem('quiz31_vorlesen') !== 'aus';
let es = null;
// Was nur dieses Gerät betrifft: Spalte sichtbar, gewähltes Quiz, offene Fenster.
const ui = { side: localStorage.getItem('quiz31_spalte') !== 'zu', quiz: null, voice: false, ask: null };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n || 0).toLocaleString('de-DE');
const ABC = ['A', 'B', 'C', 'D', 'E', 'F'];
const GOLD = '#f2b632', CREAM = '#fff6df', NIGHT = '#101a3a';

const ICONS = {
  panel: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  vol: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/>',
  swap: '<path d="M7 4 3 8l4 4"/><path d="M3 8h14"/><path d="m17 12 4 4-4 4"/><path d="M21 16H7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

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
    if (S.role === 'none' && token) { token = ''; localStorage.removeItem(KEY); }
    render();
  };
}

// ---------- Bilder zur Frage ----------
// Scherenschnitt in Nachtblau vor einer goldenen Sonne. Ein Bild zeigt das Thema der Frage, nie die Antwort.
// Gesucht wird nur im Text der Frage. Passt kein Motiv, gibt es kein Bild.
const HILL = '<path d="M0 190Q80 160 150 178T300 165V220H0Z" stroke="none"/>';
const SEA = '<path d="M0 184q19-14 38 0t38 0 38 0 38 0 38 0 38 0 38 0 38 0V220H0Z" stroke="none"/>';
const cf = `fill="${CREAM}" stroke="none"`, cs = `fill="none" stroke="${CREAM}"`;
const PICS = [
  [/Goliat/, 'ein kleiner Hirte vor einem Riesen', HILL, 1, `<path d="M180 70H220L214 126H186Z"/><rect x="186" y="122" width="11" height="52" rx="2" stroke="none"/><rect x="203" y="122" width="11" height="50" rx="2" stroke="none"/><circle cx="200" cy="55" r="11" stroke="none"/><path d="M188 53Q200 33 212 53Z"/><path d="M200 40Q213 28 217 44" fill="none" stroke-width="4"/><path d="M218 78L233 102" fill="none" stroke-width="9"/><path d="M233 22V174" fill="none" stroke-width="3.5"/><path d="M233 6L227 24H239Z"/><circle cx="175" cy="102" r="18" stroke="none"/><circle cx="70" cy="141" r="6.5" stroke="none"/><path d="M64 149H76L79 170H61Z"/><path d="M66 170V184M74 170V184" fill="none" stroke-width="3.5"/><path d="M76 153L86 150" fill="none" stroke-width="3.5"/><path d="M88 185L85 130Q84 120 91 120Q97 121 95 128" fill="none" stroke-width="2.6"/><circle cx="175" cy="102" r="10" ${cs} stroke-width="2"/>`],
  [/Arche|Sintflut/, 'ein Schiff mit einem Haus auf dem Wasser', SEA, 1, `<path d="M118 150H292L272 186H138Z"/><rect x="160" y="118" width="90" height="34" stroke="none"/><path d="M148 120L205 90L262 120Z"/><rect x="197" y="127" width="16" height="15" ${cf}/>`],
  [/Zeit liegt|Jahre alt|älteste/, 'eine Sanduhr', HILL, 1, null],
  [/Pfingsten|feurig|Sturmwind/, 'eine Flamme', HILL, 1, `<path d="M205 36Q252 90 240 132Q232 170 205 174Q176 170 170 132Q166 100 190 82Q190 104 202 108Q213 80 205 36Z"/><path d="M205 118Q223 138 214 155Q205 166 196 155Q189 140 205 118Z" ${cf}/>`],
  [/geboren|Morgenland/, 'ein Stern über einem Stall', HILL, 0, `<path d="M205 6L214 52L260 61L214 70L205 116L196 70L150 61L196 52Z" fill="${GOLD}" stroke="none"/><path d="M142 150L205 120L268 150Z"/><rect x="156" y="148" width="9" height="32" stroke="none"/><rect x="245" y="148" width="9" height="30" stroke="none"/>`],
  [/5000/, 'ein Korb', HILL, 1, `<path d="M150 122H260L246 178H164Z"/><path d="M166 122a39 39 0 0 1 78 0" fill="none" stroke-width="7"/><path d="M158 142H252M163 160H247" ${cs} stroke-width="3"/>`],
  [/Fische|Netz/, 'ein Fisch über dem Wasser', SEA, 1, `<path d="M138 110Q195 60 252 110Q195 160 138 110Z"/><path d="M248 110L288 82V138Z"/><circle cx="168" cy="104" r="5" ${cf}/>`],
  [/Silberst/, 'drei Stapel Münzen', HILL, 1, `<rect x="150" y="130" width="44" height="48" rx="5" stroke="none"/><rect x="200" y="104" width="44" height="72" rx="5" stroke="none"/><rect x="250" y="142" width="42" height="32" rx="5" stroke="none"/><path d="M150 142H194M150 154H194M150 166H194M200 116H244M200 128H244M200 140H244M200 152H244M200 164H244M250 153H292M250 164H292" ${cs} stroke-width="2.5"/>`],
  [/Tempel|Simson/, 'ein Tempel mit Säulen', HILL, 1, `<path d="M138 102L205 62L272 102Z"/><rect x="146" y="102" width="118" height="12" stroke="none"/><rect x="152" y="114" width="14" height="58" stroke="none"/><rect x="184" y="114" width="14" height="58" stroke="none"/><rect x="216" y="114" width="14" height="58" stroke="none"/><rect x="248" y="114" width="14" height="58" stroke="none"/><rect x="140" y="168" width="130" height="12" stroke="none"/>`],
  [/Mose|Gebote/, 'zwei Tafeln aus Stein', HILL, 1, `<path d="M150 178V96a26 26 0 0 1 52 0V178Z"/><path d="M208 176V96a26 26 0 0 1 52 0V176Z"/><path d="M162 104H190M162 120H190M162 136H190M162 152H190M220 104H248M220 120H248M220 136H248M220 152H248" ${cs} stroke-width="3.5"/>`],
  [/Eden/, 'ein Baum', HILL, 1, `<rect x="197" y="120" width="16" height="58" stroke="none"/><circle cx="205" cy="84" r="42" stroke="none"/><circle cx="170" cy="106" r="25" stroke="none"/><circle cx="240" cy="106" r="25" stroke="none"/>`],
  [/Wüste|Weg Israels/, 'eine Palme in der Wüste', HILL, 1, `<path d="M0 204Q60 150 132 188Z" stroke="none"/><path d="M228 178Q221 132 232 96" fill="none" stroke-width="9"/><path d="M232 96Q200 68 174 92M232 96Q264 66 290 88M232 96Q214 58 188 58M232 96Q252 56 278 60M232 96Q232 64 238 48" fill="none" stroke-width="8"/>`],
  [/Stadt|Mauern/, 'eine Stadtmauer mit Türmen', HILL, 1, `<rect x="120" y="122" width="170" height="56" stroke="none"/><rect x="118" y="94" width="38" height="84" stroke="none"/><rect x="254" y="94" width="38" height="82" stroke="none"/><path d="M114 96V80H126V88H132V80H144V88H150V80H160V96ZM250 96V80H262V88H268V80H280V88H286V80H296V96Z"/><path d="M156 124V110H170V124H184V110H198V124H212V110H226V124H240V110H254V124Z"/><path d="M193 178V152a12 12 0 0 1 24 0V178Z" ${cf}/>`],
  [/König/, 'eine Krone', HILL, 1, `<path d="M150 152V92L178 120L205 78L232 120L260 92V152Z"/><rect x="150" y="158" width="110" height="14" stroke="none"/><circle cx="150" cy="86" r="7" stroke="none"/><circle cx="205" cy="70" r="7" stroke="none"/><circle cx="260" cy="86" r="7" stroke="none"/>`],
  [/Jünger|Apostel/, 'ein Boot mit Segel', SEA, 1, `<path d="M130 160H272Q264 188 238 188H164Q138 188 130 160Z"/><path d="M200 58V160" fill="none" stroke-width="6"/><path d="M207 64L264 148H207Z"/><path d="M193 84L148 148H193Z"/>`],
  [/Meer|Jordan|Insel|Jona/, 'Wellen', SEA, 1, `<path d="M16 164q15-11 30 0t30 0 30 0M176 154q15-11 30 0t30 0 30 0" fill="none" stroke-width="5"/>`],
  [/Auferstehung|letzte Woche/, 'drei Kreuze auf einem Hügel', '<path d="M100 196Q205 116 300 196V220H100Z" stroke="none"/>', 1, `<path d="M205 62V160M184 88H226" fill="none" stroke-width="8"/><path d="M158 104V172M144 122H172M252 104V172M238 122H266" fill="none" stroke-width="6"/>`],
  [/Buch|Bücher|Kapitel|evangelium|Wo steht/, 'ein offenes Buch', HILL, 1, `<path d="M130 96Q170 84 203 100V174Q170 158 130 170Z"/><path d="M280 96Q240 84 207 100V174Q240 158 280 170Z"/><path d="M146 114Q170 108 190 116M146 130Q170 124 190 132M146 146Q170 140 190 148M264 114Q240 108 220 116M264 130Q240 124 220 132M264 146Q240 140 220 148" ${cs} stroke-width="3"/>`],
  [/Reihenfolge|zuerst|Jahre/, 'eine Sanduhr', HILL, 1, null],
];
const HOURGLASS = `<rect x="160" y="54" width="90" height="12" rx="4" stroke="none"/><rect x="160" y="166" width="90" height="12" rx="4" stroke="none"/><path d="M170 66H240Q240 100 212 116Q240 132 240 166H170Q170 132 198 116Q170 100 170 66Z"/><path d="M184 84H226Q220 100 205 108Q190 100 184 84Z" ${cf}/><path d="M182 160Q205 132 228 160Z" ${cf}/>`;
function picFor(q) {
  if (!q || q.typ === 'dreher') return '';   // Buchstabendreher: ein Bild würde das Buch verraten
  const p = PICS.find(x => x[0].test(q.frage));
  if (!p) return '';
  return `<svg class="pic" viewBox="0 0 300 220" role="img" aria-label="Zeichnung: ${esc(p[1])}">${p[3] ? `<circle cx="205" cy="96" r="64" fill="${GOLD}"/>` : ''}<g fill="${NIGHT}" stroke="${NIGHT}" stroke-linecap="round" stroke-linejoin="round">${p[2]}${p[4] || HOURGLASS}</g></svg>`;
}

// ---------- Vorlesen ----------
// Der Browser liest mit den Stimmen des Geräts. Gute Frauenstimmen stehen vorn, Roboter-Stimmen hinten.
const V_GOOD = /premium|enhanced|erweitert|natural|neural|online/i;
const V_WOMAN = /anna|petra|helena|katja|marlene|vicki|hedda|seraphina|amala|elke|gisela|klara|lena|louisa|maja|tanja|google deutsch/i;
const V_MAN = /markus|yannick|viktor|martin|stefan|conrad|killian|florian|hans|ralf|bernd|christoph|kasper|klaus/i;
const V_ROBOT = /eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|compact|espeak/i;
function voices() {
  if (!('speechSynthesis' in window)) return [];
  const score = v => (V_GOOD.test(v.name) ? 4 : 0) + (V_WOMAN.test(v.name) ? 3 : 0) - (V_MAN.test(v.name) ? 3 : 0) - (V_ROBOT.test(v.name) ? 6 : 0) + (v.lang === 'de-DE' ? 1 : 0);
  return speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith('de')).sort((a, b) => score(b) - score(a));
}
function voice() {
  const list = voices(), saved = localStorage.getItem('quiz31_stimme');
  return list.find(v => v.voiceURI === saved) || list[0] || null;
}
function speak(text, force) {
  if (!('speechSynthesis' in window) || (!speechOn && !force)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE'; u.rate = 0.95; u.pitch = 1.05;
  const v = voice(); if (v) { u.voice = v; u.lang = v.lang; }
  speechSynthesis.speak(u);
}

// ---------- Töne für die Sieger-Seite ----------
// Fanfare, Applaus und Pfiffe werden im Browser erzeugt. Es gibt keine Tondatei.
let audio = null;
function note(freq, t, dur, vol = 0.11) {
  const o = audio.createOscillator(), g = audio.createGain(), f = audio.createBiquadFilter();
  o.type = 'sawtooth'; o.frequency.value = freq; f.type = 'lowpass'; f.frequency.value = 2400;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.03);
  g.gain.setValueAtTime(vol, t + dur - 0.08); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(f); f.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur + 0.05);
}
function applause(t, seconds) {
  const sr = audio.sampleRate, len = Math.floor(sr * seconds), buf = audio.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let c = Math.floor(seconds * 70); c > 0; c--) {     // viele einzelne Klatscher
      const start = Math.floor(Math.random() * (len - sr * 0.1)), amp = 0.25 + Math.random() * 0.5, tau = sr * (0.004 + Math.random() * 0.008);
      for (let i = 0, n = Math.floor(tau * 6); i < n; i++) data[start + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / tau);
    }
  }
  const src = audio.createBufferSource(), bp = audio.createBiquadFilter(), g = audio.createGain();
  src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 0.6;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.55, t + 0.5);
  g.gain.setValueAtTime(0.55, t + seconds - 2.5); g.gain.linearRampToValueAtTime(0, t + seconds);
  src.connect(bp); bp.connect(g); g.connect(audio.destination); src.start(t);
}
function whistle(t) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(2600, t + 0.25); o.frequency.exponentialRampToValueAtTime(1800, t + 0.55);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.05); g.gain.linearRampToValueAtTime(0, t + 0.6);
  o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.65);
}
function cheer() {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime + 0.05;
  [[523, 0, 0.18], [659, 0.18, 0.18], [784, 0.36, 0.18], [1047, 0.54, 0.8], [784, 0.54, 0.8], [659, 0.54, 0.8]].forEach(([f, d, l]) => note(f, t + d, l));
  applause(t + 0.5, 9);
  [1.4, 2.9, 4.6].forEach(d => whistle(t + d));
}
// iPad und iPhone erlauben Sprache und Töne erst nach einem Fingertipp. Der erste Tipp schaltet beides frei.
let unlocked = false;
document.addEventListener('click', () => {
  if (HOST) { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { /* ohne Ton */ } }
  if (unlocked || !('speechSynthesis' in window)) return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
}, true);

function confetti(colors) {
  let h = '';
  for (let i = 0; i < 110; i++) {
    const r = Math.random;
    h += `<i style="--t:${(r() * 96).toFixed(0)}%;left:${(r() * 100).toFixed(1)}%;background:${colors[Math.floor(r() * colors.length)]};width:${(0.45 + r() * 0.4).toFixed(2)}rem;height:${(0.7 + r() * 0.7).toFixed(2)}rem;animation-duration:${(3.5 + r() * 4).toFixed(2)}s;animation-delay:-${(r() * 7).toFixed(2)}s;border-radius:${r() < 0.25 ? '50%' : '0'}"></i>`;
  }
  fx.innerHTML = h;
}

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
  else if (S.phase === 'ende') setTimeout(() => speak(finalText()), 1700);   // erst die Fanfare, dann die Stimme
}
function celebrate() {
  const id = S.phase === 'ende' && S.quiz ? S.quiz.id : '';
  if (id === celebrated) return;
  celebrated = id;
  if (!id) { fx.innerHTML = ''; return; }
  const w = winner(S.teams.map(t => t.score));
  confetti(w === null ? [S.teams[0].color, S.teams[1].color, GOLD, CREAM] : [S.teams[w].color, GOLD, GOLD, '#ffd978', CREAM]);
  if (HOST) cheer();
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
function roundTable() {
  const rows = (S.quiz ? S.quiz.runden : []).map((titel, r) => {
    const sc = S.roundScores[r];
    if (!sc) return '';
    const w = winner(sc);
    return `<tr><td>${r + 1}: ${esc(titel)}</td>${sc.map(p => `<td>${fmt(p)}</td>`).join('')}<td style="color:${w === null ? 'inherit' : S.teams[w].ink}">${w === null ? 'unentschieden' : esc(S.teams[w].name)}</td></tr>`;
  }).join('');
  return `<table class="rounds"><tr><th>Runde</th>${S.teams.map(t => `<th>${esc(t.name)}</th>`).join('')}<th>Sieger</th></tr>${rows}</table>`;
}
function winnerBox(w, win, tie, sub) {
  const t = w === null ? null : S.teams[w];
  return `<div class="winner" style="background:${t ? t.color : NIGHT}"><h2 class="big">${esc(t ? win(t) : tie)}</h2><p>${esc(sub)}</p></div>`;
}
function questionBody(q, solved) {
  let h = '';
  if (q.typ === 'dreher') h += `<div class="letters">${[...q.buchstaben].map(c => `<span>${esc(c)}</span>`).join('')}</div>`;
  if (q.typ === 'auswahl' || q.typ === 'wahrfalsch') {
    h += `<ol class="opts">${q.optionen.map((o, i) => `<li class="${solved && i === q.loesung ? 'right' : ''} ${solved && i !== q.loesung ? 'dim' : ''}">${q.typ === 'auswahl' ? `<b>${ABC[i]}</b>` : ''}<span>${esc(o)}</span>${solved && S.result ? `<u>${S.result.counts[i] || 0}</u>` : ''}</li>`).join('')}</ol>`;
  }
  if (q.typ === 'reihenfolge' && !solved) h += `<ol class="opts">${q.elemente.map(e => `<li><span>${esc(e.text)}</span></li>`).join('')}</ol>`;
  if (solved) {
    if (q.typ === 'reihenfolge') h += `<ol class="opts one">${q.loesung.map((e, i) => `<li class="right"><b>${i + 1}</b><span>${esc(e)}</span></li>`).join('')}</ol>`;
    else if (!['auswahl', 'wahrfalsch'].includes(q.typ)) h += `<div class="solution">${esc(solutionText(q))}</div>`;
    if (q.erklaerung) h += `<p class="explain">${esc(q.erklaerung)}</p>`;
    if (q.stelle) h += `<p class="ref">${esc(q.stelle)}</p>`;
  }
  return h;
}
const sizeOf = q => q.frage.length > 110 ? 'xlong' : q.frage.length > 60 ? 'long' : '';
const questionTitle = q => `${q.typ === 'wahrfalsch' ? '<p class="kind">Wahr oder falsch?</p>' : ''}<h2 class="big frage ${sizeOf(q)}">${esc(q.frage)}</h2>`;

// ---------- Spielleitung ----------
// Ruhendes Konfetti in der oberen Leiste. Einmal gewürfelt, damit es beim Neuzeichnen nicht springt.
const SPRINKLE = (() => {
  let s = '';
  for (let i = 0; i < 30; i++) {
    const r = Math.random, x = (r() * 1180).toFixed(0), y = (r() * 112).toFixed(0), c = [GOLD, GOLD, '#ffd978', CREAM][Math.floor(r() * 4)];
    s += r() < 0.7 ? `<rect x="${x}" y="${y}" width="9" height="4.5" fill="${c}" transform="rotate(${Math.floor(r() * 360)} ${x} ${y})"/>` : `<circle cx="${x}" cy="${y}" r="${(2 + r() * 2).toFixed(1)}" fill="${c}"/>`;
  }
  return `<svg class="sprinkle" viewBox="0 0 1180 112" preserveAspectRatio="none" aria-hidden="true">${s}</svg>`;
})();

function hostBar() {
  return `<header class="bar">
    <button class="tool" data-do="home">${ic('home')}<span>Startseite</span></button>
    <button class="tool" data-do="side">${ic('panel')}<span>Kandidaten ${ui.side ? 'ausblenden' : 'einblenden'}</span></button>
    <h1 class="title">Quiz 31<span>${S.quiz ? esc(S.quiz.titel) : 'Bibelquiz'}</span></h1>
    <div class="scope">
      <button class="tool" data-do="voice">${ic('vol')}<span>Stimme wählen</span></button>
      <button class="tool" data-do="reset">${ic('reset')}<span>Spiel zurücksetzen</span></button>
    </div>
  </header>`;
}
function hostTools() {
  if (S.phase === 'lobby') {
    return `<nav class="tools"><span class="lead">Quiz</span>${S.quizzes.map(z => `<button data-do="quiz" data-id="${esc(z.id)}" aria-selected="${z.id === ui.quiz}">${esc(z.titel)}</button>`).join('')}</nav>`;
  }
  const q = S.question, end = S.phase === 'ende';
  const tabs = S.quiz.runden.map((t, i) => `<span class="tab" aria-selected="${!end && q && q.runde === i}">Runde ${i + 1}: ${esc(t)}</span>`).join('');
  return `<nav class="tools">${tabs}${end ? '<span class="tab" aria-selected="true">Ergebnis</span>' : ''}<span class="grow"></span>${q && (S.phase === 'frage' || S.phase === 'aufloesung') ? `<span class="lead">Aufgabe ${q.nr} von ${q.von}</span>` : ''}</nav>`;
}
function hostPeople() {
  const lobby = S.phase === 'lobby';
  const done = new Set(S.answeredIds || []);
  const team = t => {
    const list = S.players.filter(p => p.team === t.id);
    return `<section class="team"><h3 style="background:${t.color}"><span>${esc(t.name)}</span><b>${lobby ? list.length : fmt(t.score) + ' Punkte'}</b></h3>
      <ul>${list.map(p => `<li class="${p.online ? '' : 'off'}"><span class="pn">${esc(p.name)}</span>${lobby
        ? `<button class="mini" data-do="move" data-id="${p.id}" data-team="${1 - t.id}" title="In die andere Gruppe" aria-label="${esc(p.name)} in die andere Gruppe">${ic('swap')}</button><button class="mini" data-do="kick" data-id="${p.id}" data-name="${esc(p.name)}" title="Entfernen" aria-label="${esc(p.name)} entfernen">${ic('x')}</button>`
        : S.phase === 'frage' ? (done.has(p.id) ? `<span class="tick">${ic('check')}</span>` : '<span class="wait">wartet</span>') : ''}</li>`).join('') || '<li class="empty">noch niemand</li>'}</ul></section>`;
  };
  return `<aside class="people"><h2>Kandidaten<span>${S.players.length}</span></h2>
    ${team(S.teams[0])}<hr>${team(S.teams[1])}
    ${lobby && S.players.length > 1 ? `<button class="tool mix" data-do="shuffle">${ic('shuffle')}<span>Gruppen neu mischen</span></button>` : ''}</aside>`;
}
function hostSheet() {
  const q = S.question;
  if (S.phase === 'lobby') {
    const z = S.quizzes.find(x => x.id === ui.quiz) || S.quizzes[0];
    const url = info ? info.joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
    const sub = z.untertitel ? z.untertitel.replace(/\.$/, '') + '. ' : '';
    return `<main class="sheet"><div class="join"><div class="qr">${info && info.qr ? info.qr : ''}</div>
        <div><h2 class="big">Scanne den Code und tippe deinen Namen ein.</h2><p class="url">${esc(url)}</p></div></div>
      <div class="pick"><div><h3>${esc(z.titel)}</h3><p>${esc(sub)}${z.runden.length} Runden mit je ${Math.round(z.anzahl / z.runden.length)} Aufgaben: ${esc(z.runden.join(', '))}</p></div>
        <button class="btn primary" data-do="start" data-id="${esc(z.id)}" ${S.players.length ? '' : 'disabled'}>Quiz starten</button></div>
      ${S.players.length ? '' : '<p class="note">Das Quiz startet erst, wenn ein Kandidat angemeldet ist.</p>'}</main>`;
  }
  if (S.phase === 'frage') {
    const pic = picFor(q);
    return `<main class="sheet ${pic ? 'haspic' : ''}">${pic}${questionTitle(q)}${questionBody(q, false)}
      <div class="actions"><span>${S.answered} von ${S.players.length} haben geantwortet</span><span class="grow"></span>
      <button class="btn ghost" data-do="repeat">${ic('vol')}<span>Frage vorlesen</span></button><button class="btn primary" data-do="reveal">Antwort auflösen</button></div></main>`;
  }
  if (S.phase === 'aufloesung') {
    const pic = picFor(q);
    const typed = (S.typed || []).map(a => `<span class="chip ${a.ok ? 'ok' : ''}" style="border-color:${a.team !== null ? S.teams[a.team].color : '#888'}">${esc(a.name)}: ${esc(a.value)}</span>`).join('');
    return `<main class="sheet ${pic ? 'haspic' : ''}">${pic}${questionTitle(q)}${questionBody(q, true)}
      ${typed ? `<div class="chips">${typed}</div>` : ''}
      <div class="actions"><span class="gain">${S.result.teams.map(r => `<span style="color:${S.teams[r.id].ink}">${esc(S.teams[r.id].name)}: ${r.right} von ${r.size} richtig, +${r.points} Punkte</span>`).join('')}</span><span class="grow"></span>
      <button class="btn primary" data-do="next">${q.nr >= q.von ? 'Runde auswerten' : 'Nächste Aufgabe'}</button></div></main>`;
  }
  if (S.phase === 'runde') {
    const r = q.runde, sc = S.roundScores[r], last = r + 1 >= S.quiz.runden.length;
    return `<main class="sheet">${winnerBox(winner(sc), t => `Runde ${r + 1} geht an ${t.name}`, `Runde ${r + 1} endet unentschieden`, `${fmt(sc[0])} zu ${fmt(sc[1])} Punkte in dieser Runde`)}${roundTable()}
      <div class="actions"><span class="grow"></span><button class="btn primary" data-do="next">${last ? 'Endergebnis zeigen' : 'Nächste Runde starten'}</button></div></main>`;
  }
  if (S.phase === 'ende') {
    const sc = S.teams.map(t => t.score);
    return `<main class="sheet">${winnerBox(winner(sc), t => `Gruppe ${t.name} gewinnt`, 'Unentschieden', `${fmt(sc[0])} zu ${fmt(sc[1])} Punkte`)}${roundTable()}
      <div class="actions"><span class="grow"></span><button class="btn primary" data-do="homenow">${ic('home')}<span>Zur Startseite</span></button></div></main>`;
  }
  return '<main class="sheet"></main>';
}
function renderHost() {
  if (S.role !== 'host') {
    return `<div class="gate"><div class="sheet"><h1 class="big">Quiz 31</h1><p>Tippe die PIN der Spielleitung ein.</p>
      <input id="pin" inputmode="numeric" placeholder="PIN" autocomplete="off"><button class="btn primary wide" data-do="login">Als Leitung anmelden</button>
      <p class="switch">Du willst mitspielen? <a href="/">Zur Seite für Kandidaten</a></p></div></div>`;
  }
  if (!S.quizzes.some(z => z.id === ui.quiz)) ui.quiz = S.quizzes[0] ? S.quizzes[0].id : null;
  return `<div class="ui ${ui.side ? '' : 'noside'}">${SPRINKLE}${hostBar()}${hostTools()}<div class="work">${ui.side ? hostPeople() : ''}${hostSheet()}</div></div>`;
}

// Fenster über der Seite: Rückfrage oder Stimme. Sie werden getrennt gezeichnet, damit ein neuer Spielstand sie nicht schließt.
function renderLayer() {
  if (ui.ask) {
    layer.innerHTML = `<div class="shade"><div class="modal" role="dialog" aria-modal="true"><h2>${esc(ui.ask.title)}</h2><p>${esc(ui.ask.text)}</p>
      <div class="actions"><span class="grow"></span><button class="btn ghost" data-do="askno">Abbrechen</button><button class="btn primary" data-do="askyes">${esc(ui.ask.yes)}</button></div></div></div>`;
  } else if (ui.voice) {
    const list = voices(), cur = voice();
    layer.innerHTML = `<div class="shade clear" data-do="voiceclose"></div><div class="pop" role="dialog" aria-label="Stimme">
      <label class="prow"><span>Fragen vorlesen</span><input type="checkbox" id="von" ${speechOn ? 'checked' : ''}></label>
      <label class="plabel" for="vsel">Stimme</label>
      ${list.length ? `<select id="vsel">${list.map(v => `<option value="${esc(v.voiceURI)}" ${cur && v.voiceURI === cur.voiceURI ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : '<p class="hint">Dieses Gerät hat keine deutsche Stimme.</p>'}
      <button class="btn primary" data-do="probe">Probe hören</button>
      <p class="hint">Bessere Stimmen lädst du am iPad unter Einstellungen, Bedienungshilfen, Gesprochene Inhalte, Stimmen, Deutsch. Lade dort eine Stimme mit „erweitert“ oder „Premium“.</p>
      <button class="btn ghost" data-do="voiceclose">Fenster schließen</button></div>`;
  } else layer.innerHTML = '';
}

// ---------- Spieler ----------
function renderPlayer() {
  if (S.role !== 'player') {
    return `<div class="gate"><div class="sheet"><h1 class="big">Quiz 31</h1><p>Wie heißt du?</p>
      <input id="name" maxlength="20" placeholder="Dein Name" autocomplete="off"><button class="btn primary wide" data-do="join">Jetzt mitspielen</button>
      <p class="switch">Tippe hier nur deinen Namen ein, keine PIN.<br>Du leitest das Spiel? <a href="/leitung">Zur Anmeldung der Leitung</a></p></div></div>`;
  }
  const team = S.teams[S.me.team] || null;
  const scores = `<div class="scores">${S.teams.map(t => `<div style="background:${t.color}"><span>${esc(t.name)}</span><b>${fmt(t.score)}</b></div>`).join('')}</div>`;
  const head = `<div class="phead" style="background:${team ? team.color : NIGHT}"><b>${esc(S.me.name)}</b><span>${team ? 'Gruppe ' + esc(team.name) : ''}</span></div>`;
  const page = inner => `<div class="pui">${head}<div class="pbody">${inner}</div></div>`;
  if (S.phase === 'lobby' || !team) return page(`<h2 class="big">Hallo ${esc(S.me.name)}</h2><p>${team ? `Du spielst in der Gruppe ${esc(team.name)}.` : ''} Das Quiz startet gleich.</p>`);
  const q = S.question;
  if (S.phase === 'frage') {
    if (S.myAnswer !== null) return page(`<h2 class="big">Antwort gespeichert</h2><p>Warte auf die Auflösung.</p>`);
    let input = '';
    if (q.typ === 'auswahl' || q.typ === 'wahrfalsch') input = `<div class="popts">${q.optionen.map((o, i) => `<button data-do="answer" data-v="${i}">${q.typ === 'auswahl' ? `<b>${ABC[i]}</b>` : ''}<span>${esc(o)}</span></button>`).join('')}</div>`;
    else if (q.typ === 'schaetzen') input = `<input id="ans" type="number" inputmode="decimal" placeholder="Zahl${q.einheit ? ' (' + esc(q.einheit) + ')' : ''}"><button class="btn primary wide" data-do="send">Antwort abschicken</button>`;
    else if (q.typ === 'reihenfolge') input = `<p>Tippe die Karten in der richtigen Reihenfolge an.</p><div id="order"></div><button class="btn ghost wide" data-do="orderreset">Von vorn beginnen</button><button class="btn primary wide" data-do="ordersend">Antwort abschicken</button>`;
    else input = `<input id="ans" autocomplete="off" autocapitalize="words" placeholder="${q.typ === 'dreher' ? 'Name des Buches' : 'Deine Antwort'}"><button class="btn primary wide" data-do="send">Antwort abschicken</button>`;
    return page(`<span class="count">Runde ${q.runde + 1}, Aufgabe ${q.nr} von ${q.von}</span>${questionTitle(q)}
      ${q.typ === 'dreher' ? `<div class="letters">${[...q.buchstaben].map(c => `<span>${esc(c)}</span>`).join('')}</div>` : ''}${input}`);   // Vorgelesen wird nur am Gerät der Leitung
  }
  if (S.phase === 'aufloesung') {
    const r = S.myResult;
    const verdict = !r ? 'Keine Antwort' : r.quality === 1 ? 'Richtig' : r.quality > 0 ? 'Fast richtig' : 'Leider falsch';
    return page(`<h2 class="big ${r && r.quality === 1 ? 'good' : ''}">${verdict}</h2>
      <p>Richtig ist:</p><p class="solution">${esc(solutionText(q))}</p>${q.erklaerung ? `<p>${esc(q.erklaerung)}</p>` : ''}${q.stelle ? `<p class="ref">${esc(q.stelle)}</p>` : ''}${scores}`);
  }
  if (S.phase === 'runde') { const r = q.runde, sc = S.roundScores[r]; return page(`${winnerBox(winner(sc), t => `Runde ${r + 1} geht an ${t.name}`, `Runde ${r + 1} endet unentschieden`, `${fmt(sc[0])} zu ${fmt(sc[1])} Punkte`)}${scores}`); }
  if (S.phase === 'ende') { const sc = S.teams.map(t => t.score); return page(`${winnerBox(winner(sc), t => `Gruppe ${t.name} gewinnt`, 'Unentschieden', `${fmt(sc[0])} zu ${fmt(sc[1])} Punkte`)}${roundTable()}`); }
  return page('');
}

function drawOrder() {
  const el = document.getElementById('order');
  if (!el || !S.question || S.question.typ !== 'reihenfolge') return;
  el.innerHTML = S.question.elemente.map(e => {
    const pos = order.indexOf(e.id);
    return `<button class="ordercard ${pos >= 0 ? 'picked' : ''}" data-do="pick" data-id="${e.id}"><b>${pos >= 0 ? pos + 1 : ''}</b><span>${esc(e.text)}</span></button>`;
  }).join('');
}

function render() {
  if (!S) return;
  // Dunklere Töne von Rot und Blau für Schrift auf hellem Papier.
  S.teams.forEach((t, i) => { t.ink = ['#c21a2e', '#1f55c8'][i] || t.color; });
  const { now, playerCount, ...rest } = S;
  // Nur neu zeichnen, wenn sich etwas Sichtbares ändert. Sonst geht getippter Text verloren.
  const loggedIn = S.role === (HOST ? 'host' : 'player');
  const key = !loggedIn ? 'anmeldung'
    : JSON.stringify(HOST ? { ...rest, side: ui.side, quiz: ui.quiz, info: !!info } : { p: S.phase, i: S.index, me: S.me, a: S.myAnswer, t: S.teams.map(t => t.score), q: S.question && S.question.frage });
  if (key !== lastKey) {
    lastKey = key;
    if (S.phase !== 'frage') order = [];
    app.innerHTML = HOST ? renderHost() : renderPlayer();
    drawOrder();
  }
  if (!loggedIn && (ui.ask || ui.voice)) { ui.ask = null; ui.voice = false; renderLayer(); }
  autoSpeak();
  celebrate();
}
const redraw = () => { lastKey = ''; render(); };

document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-do]');
  if (!b) return;
  const d = b.dataset;
  const ask = (title, text, yes, run) => { ui.ask = { title, text, yes, run }; ui.voice = false; renderLayer(); };
  try {
    switch (d.do) {
      case 'login': token = (await post('/api/host', { pin: document.getElementById('pin').value.trim() })).token; localStorage.setItem(KEY, token); lastKey = ''; connect(); break;
      case 'join': token = (await post('/api/join', { name: document.getElementById('name').value })).token; localStorage.setItem(KEY, token); lastKey = ''; connect(); break;
      case 'side': ui.side = !ui.side; localStorage.setItem('quiz31_spalte', ui.side ? 'auf' : 'zu'); redraw(); break;
      case 'quiz': ui.quiz = d.id; redraw(); break;
      case 'voice': ui.voice = !ui.voice; renderLayer(); break;
      case 'voiceclose': ui.voice = false; renderLayer(); break;
      case 'probe': speak('Hallo, ich lese die Fragen vor. Wie viele Tiere waren auf der Arche Noah?', true); break;
      case 'repeat': speak(questionText(S.question), true); break;
      case 'home':
        if (S.phase === 'lobby') toast('Du bist schon auf der Startseite.');
        else ask('Quiz beenden?', 'Du gehst zur Startseite. Die Punkte dieses Spiels gehen verloren. Die Kandidaten bleiben angemeldet.', 'Quiz beenden', () => act('home'));
        break;
      case 'homenow': act('home'); break;
      case 'reset': ask('Spiel zurücksetzen?', 'Das Quiz endet, die Punkte gehen verloren und alle Kandidaten werden abgemeldet. Sie müssen sich danach neu anmelden.', 'Alles zurücksetzen', () => act('reset')); break;
      case 'askno': ui.ask = null; renderLayer(); break;
      case 'askyes': { const run = ui.ask && ui.ask.run; ui.ask = null; renderLayer(); if (run) run(); break; }
      case 'shuffle': act('shuffle'); break;
      case 'move': act('move', { playerId: Number(d.id), team: Number(d.team) }); break;
      case 'kick': ask('Kandidat entfernen?', `${d.name} wird abgemeldet.`, 'Entfernen', () => act('kick', { playerId: Number(d.id) })); break;
      case 'start': act('start', { quizId: d.id }); break;
      case 'reveal': act('reveal'); break;
      case 'next': act('next'); break;
      case 'answer': act('answer', { value: Number(d.v) }); break;
      case 'send': { const v = document.getElementById('ans').value.trim(); if (!v) return toast('Bitte zuerst etwas eintippen.'); act('answer', { value: v }); break; }
      case 'pick': { const id = Number(d.id); if (!order.includes(id)) order.push(id); drawOrder(); break; }
      case 'orderreset': order = []; drawOrder(); break;
      case 'ordersend': if (order.length < S.question.elemente.length) return toast('Bitte zuerst alle Karten antippen.'); act('answer', { value: order }); break;
    }
  } catch (e) { toast(e.message); }
});
document.addEventListener('change', ev => {
  if (ev.target.id === 'von') { speechOn = ev.target.checked; localStorage.setItem('quiz31_vorlesen', speechOn ? 'an' : 'aus'); if (!speechOn && 'speechSynthesis' in window) speechSynthesis.cancel(); }
  if (ev.target.id === 'vsel') { localStorage.setItem('quiz31_stimme', ev.target.value); speak('Das ist die gewählte Stimme.', true); }
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && (ui.ask || ui.voice)) { ui.ask = null; ui.voice = false; renderLayer(); return; }
  if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
  const btn = app.querySelector('[data-do="login"],[data-do="join"],[data-do="send"]');
  if (btn) btn.click();
});

// Alle 4 Minuten ein kurzer Aufruf. So schläft ein Gratis-Server im Internet während des Spiels nicht ein.
setInterval(() => { fetch('/api/ping').catch(() => {}); }, 4 * 60000);
if (HOST) fetch('/api/info').then(r => r.json()).then(j => { info = j; redraw(); });
if ('speechSynthesis' in window) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => { if (ui.voice) renderLayer(); }; }
connect();
