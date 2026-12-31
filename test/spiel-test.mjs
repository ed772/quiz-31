// Spielt alle Quiz einmal komplett durch (1 Leitung, 4 Spieler) und prüft den Ablauf.
// Aufruf: node test/spiel-test.mjs <PIN> [Adresse]   – der Server muss laufen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PIN = process.argv[2];
const BASE = process.argv[3] || 'http://localhost:3131';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'quizze');
let fehler = 0;
const check = (ok, text) => { if (!ok) { fehler++; console.log('  FEHLER:', text); } };

async function post(url, body) {
  const r = await fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: r.ok, ...(await r.json()) };
}
async function stand(token) {
  const ac = new AbortController();
  const r = await fetch(`${BASE}/api/events?token=${token}`, { signal: ac.signal });
  const reader = r.body.getReader();
  let text = '';
  while (!text.includes('\n\n') || !text.includes('data: ')) text += new TextDecoder().decode((await reader.read()).value);
  ac.abort();
  return JSON.parse(text.split('data: ')[1].split('\n\n')[0]);
}

const host = (await post('/api/host', { pin: PIN })).token;
check(host, 'Anmeldung der Leitung');
check(!(await post('/api/host', { pin: '0' })).ok, 'falsche PIN wird abgelehnt');
await post('/api/action', { token: host, type: 'reset' });
const spieler = [];
for (const name of ['Anna', 'Ben', 'Clara', 'David']) spieler.push((await post('/api/join', { name })).token);
check(!(await post('/api/join', { name: 'anna' })).ok, 'doppelter Name wird abgelehnt');
// Jeder Spieler hält eine Verbindung offen, wie ein Handy. Nur so gilt er als "online".
const offen = new AbortController();
const leitungen = [];
for (const t of spieler) {
  const r = await fetch(`${BASE}/api/events?token=${t}`, { signal: offen.signal });
  const reader = r.body.getReader();
  leitungen.push(r, reader);
  (async () => { try { while (!(await reader.read()).done); } catch { /* Ende des Tests */ } })();
}
await new Promise(r => setTimeout(r, 300));
// Die Gruppen gibt es von Anfang an. Wer sich anmeldet, kommt in die kleinere Gruppe.
let s = await stand(host);
check(s.phase === 'lobby' && s.teams.every(t => t.members.length === 2), 'Startseite: je 2 Spieler pro Gruppe gleich nach der Anmeldung');
check(s.deadline === undefined, 'es gibt keine Zeit pro Frage');
await post('/api/action', { token: host, type: 'shuffle' });
s = await stand(host);
check(s.teams.length === 2 && s.teams[0].name === 'Rot' && s.teams[1].name === 'Blau', 'Gruppen Rot und Blau');
check(s.teams.every(t => t.members.length === 2), 'je 2 Spieler pro Gruppe nach dem Mischen');
const teamOf = Object.fromEntries(s.players.map(p => [p.name, p.team]));

for (const datei of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const quiz = JSON.parse(fs.readFileSync(path.join(dir, datei), 'utf8'));
  const id = datei.replace('.json', '');
  console.log('Quiz:', quiz.titel);
  check(quiz.runden.length === 3 && quiz.runden.every(r => r.fragen.length === 10), '3 Runden mit je 10 Aufgaben');
  await post('/api/action', { token: host, type: 'start', quizId: id });
  const fragen = quiz.runden.flatMap(r => r.fragen);
  for (let i = 0; i < fragen.length; i++) {
    const f = fragen[i];
    s = await stand(spieler[0]);
    check(s.phase === 'frage' && s.index === i, `Frage ${i + 1} läuft (Phase ${s.phase}, Index ${s.index})`);
    check(s.question.loesung === undefined, `Frage ${i + 1}: Lösung ist vor der Auflösung nicht sichtbar`);
    if (f.typ === 'dreher') {
      const a = [...s.question.buchstaben].sort().join(''), b = [...f.wort.toUpperCase()].sort().join('');
      check(a === b && s.question.buchstaben !== f.wort.toUpperCase(), `Dreher ${f.wort}: Buchstaben stimmen (${s.question.buchstaben})`);
    }
    // Gruppe Rot antwortet richtig, Gruppe Blau falsch.
    let richtig, falsch;
    if (f.typ === 'auswahl') { richtig = f.loesung; falsch = (f.loesung + 1) % f.optionen.length; check(f.optionen.length === 4, 'vier Optionen'); }
    else if (f.typ === 'wahrfalsch') { richtig = f.loesung ? 0 : 1; falsch = 1 - richtig; }
    else if (f.typ === 'text') { richtig = ' ' + f.loesung[0].toUpperCase() + '! '; falsch = 'xyz'; }
    else if (f.typ === 'dreher') { richtig = f.wort.toLowerCase().replace('ü', 'ue').replace('ä', 'ae').replace('ö', 'oe'); falsch = 'xyz'; }
    else if (f.typ === 'schaetzen') { richtig = String(f.loesung); falsch = String(f.loesung * 5 + 100); }
    else if (f.typ === 'reihenfolge') { richtig = f.elemente.map((_, k) => k); falsch = [...richtig].reverse(); }
    const names = ['Anna', 'Ben', 'Clara', 'David'];
    for (let k = 0; k < 4; k++) {
      const r = await post('/api/action', { token: spieler[k], type: 'answer', value: teamOf[names[k]] === 0 ? richtig : falsch });
      check(r.ok, `Antwort von ${names[k]} bei Frage ${i + 1}: ${r.error || ''}`);
    }
    s = await stand(host);
    check(s.phase === 'frage' && s.answered === 4, `Frage ${i + 1}: Nach allen Antworten löst nichts von selbst auf`);
    await post('/api/action', { token: host, type: 'lock' });
    s = await stand(host);
    check(s.phase === 'gesperrt' && s.given.length === 4 && s.question.loesung === undefined, `Frage ${i + 1}: eingeloggt, Antworten sichtbar, Lösung noch nicht`);
    check(!(await post('/api/action', { token: spieler[0], type: 'answer', value: richtig })).ok, `Frage ${i + 1}: nach dem Einloggen keine Antwort mehr`);
    await post('/api/action', { token: host, type: 'reveal' });
    s = await stand(host);
    check(s.phase === 'aufloesung' && s.given.every(g => g.quality !== null), `Frage ${i + 1}: Auflösung nach dem Knopf der Leitung`);
    const rot = s.result.teams[0], blau = s.result.teams[1];
    check(rot.right === 2 && rot.points === 100, `Frage ${i + 1} (${f.typ}): Rot richtig, Punkte ${rot.points}`);
    check(blau.right === 0 && blau.points < 60, `Frage ${i + 1} (${f.typ}): Blau falsch, Punkte ${blau.points}`);
    await post('/api/action', { token: host, type: 'next' });
    if ((i + 1) % 10 === 0) {
      s = await stand(host);
      const runde = (i + 1) / 10 - 1;
      check(s.phase === 'runde', `Rundensieger nach Runde ${runde + 1}`);
      check(s.roundScores[runde][0] > s.roundScores[runde][1], `Runde ${runde + 1} gewinnt Rot`);
      await post('/api/action', { token: host, type: 'next' });
    }
  }
  s = await stand(host);
  check(s.phase === 'ende' && s.teams[0].score > s.teams[1].score, 'Endergebnis: Rot ist Gesamtsieger');
  console.log(`  Endstand Rot ${s.teams[0].score} : Blau ${s.teams[1].score}`);
  // Startseite: Das Quiz endet, die Punkte sind weg, die Kandidaten bleiben.
  await post('/api/action', { token: host, type: 'home' });
  s = await stand(host);
  check(s.phase === 'lobby' && s.players.length === 4 && s.teams.every(t => t.score === 0) && s.question === null, 'Startseite: Kandidaten bleiben, Punkte sind 0');
}
// Zurücksetzen: alle Kandidaten sind abgemeldet.
await post('/api/action', { token: host, type: 'reset' });
s = await stand(host);
check(s.phase === 'lobby' && s.players.length === 0, 'Zurücksetzen: keine Kandidaten mehr');
check((await stand(spieler[0])).role === 'none', 'Zurücksetzen: Handy ist abgemeldet');
offen.abort();
console.log(fehler ? `\n${fehler} FEHLER` : '\nAlles in Ordnung.');
process.exit(fehler ? 1 : 0);
