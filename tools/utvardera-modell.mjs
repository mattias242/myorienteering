// Mäter modellen mot dagens beräkning på undanhållen data (porten för KRAV-17).
// Kör: node tools/utvardera-modell.mjs [--andel 10] [--lambda 2]
//
// Testsviten bevisar att koden gör vad vi tror. Det här verktyget prövar om vi trott
// rätt saker — samma roll som tools/korsvalidera-winsplits.mjs har för bomanalysen.
//
// Båda metoderna anpassas på exakt samma träningsmängd och mäts på exakt samma
// undanhållna observationer, med samma uteslutningsregler. Det är inte en detalj:
// en in-sample-jämförelse gjord under planeringen gav 0,2594 och var värdelös, eftersom
// modellen har en parameter per ungefär åtta observationer.
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';
import { anpassaModell, LAMBDA, MIN_LÖPARE, MIN_STRÄCKOR } from '../lib/modell.js';
import { sträcktider } from '../lib/analys.js';

const argv = process.argv.slice(2);
const flagga = (namn) => {
  const i = argv.indexOf(`--${namn}`);
  return i >= 0 ? argv[i + 1] : null;
};

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const varN = Number(flagga('andel') ?? 10);
const lambda = Number(flagga('lambda') ?? LAMBDA);

/** Samma urval varje körning, så att två mätningar går att jämföra. */
let räknare = 0;
const undanhållen = () => räknare++ % varN === 0;

const klasser = db.klasserAttModellera();
console.log(`${klasser.length} klasser, varje ${varN}:e sträcka hålls undan.\n`);

const lopp = klasser.map((k) => ({
  nyckel: k.nyckel,
  datum: k.datum,
  resultat: db.klassResultat(k.raceId, k.klassId),
}));

// --- Härled sträckor en gång, och märk ut de undanhållna --------------------
const alla = [];
for (const l of lopp) {
  for (const r of l.resultat) {
    if (r.godkänd !== true || r.person?.id == null) continue;
    for (const s of sträcktider(r)) {
      if (!(s.tidSek > 0)) continue;
      alla.push({
        personId: r.person.id,
        loppNyckel: l.nyckel,
        nyckel: `${s.frånKod}>${s.kontrollkod}`,
        t: s.tidSek,
        undan: undanhållen(),
      });
    }
  }
}
const undanSet = new Set(
  alla.filter((o) => o.undan).map((o) => `${o.loppNyckel}|${o.personId}|${o.nyckel}`),
);
console.log(`${alla.length} sträckor, varav ${undanSet.size} undanhållna.`);

// --- Dagens beräkning, anpassad på enbart träningsmängden -------------------
// Referens per sträcka = medel av de 25 % snabbaste. Normalprestation = median av
// löparens prestationsindex. Förväntad tid = referens / normalprestation.
const träning = alla.filter((o) => !o.undan);
const perSträcka = new Map();
for (const o of träning) {
  const k = `${o.loppNyckel}|${o.nyckel}`;
  if (!perSträcka.has(k)) perSträcka.set(k, []);
  perSträcka.get(k).push(o.t);
}
const referens = new Map();
for (const [k, tider] of perSträcka) {
  if (tider.length < MIN_LÖPARE) continue;
  tider.sort((a, b) => a - b);
  const n = Math.max(1, Math.ceil(tider.length * 0.25));
  referens.set(k, tider.slice(0, n).reduce((a, b) => a + b, 0) / n);
}
const perLöpare = new Map();
for (const o of träning) {
  const ref = referens.get(`${o.loppNyckel}|${o.nyckel}`);
  if (!(ref > 0)) continue;
  const k = `${o.loppNyckel}|${o.personId}`;
  if (!perLöpare.has(k)) perLöpare.set(k, []);
  perLöpare.get(k).push(ref / o.t);
}
const normal = new Map();
for (const [k, pi] of perLöpare) {
  if (pi.length < MIN_STRÄCKOR) continue;
  pi.sort((a, b) => a - b);
  const m = pi.length >> 1;
  normal.set(k, pi.length % 2 ? pi[m] : (pi[m - 1] + pi[m]) / 2);
}

// --- Modellen, anpassad på samma träningsmängd -----------------------------
process.stdout.write('Anpassar modellen… ');
const t0 = Date.now();
const modell = anpassaModell(lopp, {
  lambda,
  undantag: (o) => undanSet.has(`${o.loppNyckel}|${o.personId}|${o.nyckel}`),
});
console.log(`${Date.now() - t0} ms`);
const gissning = new Map(
  modell.undanhållna.map((u) => [`${u.loppNyckel}|${u.personId}|${u.nyckel}`, u.gissning]),
);

// --- Mät båda på exakt samma observationer ---------------------------------
let seB = 0;
let seM = 0;
let n = 0;
let utanUnderlag = 0;
for (const o of alla) {
  if (!o.undan) continue;
  const id = `${o.loppNyckel}|${o.personId}|${o.nyckel}`;
  const ref = referens.get(`${o.loppNyckel}|${o.nyckel}`);
  const nrm = normal.get(`${o.loppNyckel}|${o.personId}`);
  const g = gissning.get(id);
  // Bara där båda metoderna har underlag. Annars mäter vi två olika saker.
  if (!(ref > 0) || !(nrm > 0) || g === null || g === undefined) {
    utanUnderlag++;
    continue;
  }
  const y = Math.log(o.t);
  const dB = y - Math.log(ref / nrm);
  const dM = y - g;
  seB += dB * dB;
  seM += dM * dM;
  n++;
}

const rmseB = Math.sqrt(seB / n);
const rmseM = Math.sqrt(seM / n);
const bättre = ((rmseB - rmseM) / rmseB) * 100;

console.log(`\nMätt på ${n} undanhållna sträckor (${utanUnderlag} saknade underlag i endera metoden).\n`);
console.log(`  Dagens beräkning   log-RMSE  ${rmseB.toFixed(4)}`);
console.log(`  Modellen (λ=${lambda})      log-RMSE  ${rmseM.toFixed(4)}`);
console.log(`\n  ${bättre >= 0 ? 'Modellen är' : 'Modellen är'} ${Math.abs(bättre).toFixed(1)} % ${bättre >= 0 ? 'bättre' : 'SÄMRE'}.`);

if (rmseM >= rmseB) {
  console.log('\nPorten är inte passerad — modellen slår inte den heuristik den ska ersätta.');
  db.stäng();
  process.exit(1);
}
console.log('\nPorten passerad.');
db.stäng();
