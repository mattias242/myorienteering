import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anpassaModell, utveckling, MIN_STRÄCKOR } from '../lib/modell.js';

/** En löpare med givna sträcktider (ej kumulativa). `null` = saknad stämpling. */
function löpare(id, namn, sträckor) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t ?? 0;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: t === null ? null : summa };
  });
  return { person: { id, namn }, tidSek: summa, status: 'OK', godkänd: true, splits };
}

/** Banan är densamma i alla lopp; varje löpare har en egen faktor mot den. */
const BANA = [120, 240, 180, 300, 210, 150];

/**
 * Bygger ett lopp där löpare `i` springer banan × faktor(i).
 * `banfaktor` skalar hela banan — så att "lättare bana" går att skilja från "bättre löpare".
 */
function lopp(nyckel, datum, faktorer, { banfaktor = 1, bom = null } = {}) {
  const resultat = faktorer.map((f, i) => {
    const tider = BANA.map((t) => Math.round(t * banfaktor * f));
    if (bom && bom.löpare === i) tider[bom.sträcka] += bom.sek;
    return löpare(i + 1, `Löpare ${i + 1}`, tider);
  });
  return { nyckel, datum, resultat };
}

/** Åtta löpare med jämnt spridda nivåer, "Mattias" är index 0. */
const FAKTORER = [1.0, 1.05, 1.1, 0.95, 1.15, 0.9, 1.2, 1.02];

function treLopp(sista = {}) {
  return [
    lopp('r1|k1', '2026-04-01', FAKTORER),
    lopp('r2|k1', '2026-05-01', FAKTORER),
    lopp('r3|k1', '2026-06-01', sista.faktorer ?? FAKTORER, sista),
  ];
}

const förmågaFör = (m, id) => m.löpare.find((l) => l.personId === id)?.alfa;
const formFör = (m, id, nyckel) =>
  m.form.find((f) => f.personId === id && f.loppNyckel === nyckel)?.form;

test('en löpare på samma nivå i alla lopp får en stabil förmåga', () => {
  const m = anpassaModell(treLopp());
  assert.equal(m.tillräckligtUnderlag, true);
  const f1 = formFör(m, 1, 'r1|k1');
  const f3 = formFör(m, 1, 'r3|k1');
  assert.ok(Math.abs(f3 - f1) < 0.02, `formen driver: ${f1} → ${f3}`);
});

test('en löpare som blir 10 procent snabbare syns som förbättrad', () => {
  const snabbare = [...FAKTORER];
  snabbare[0] = FAKTORER[0] * 0.9;
  const m = anpassaModell(treLopp({ faktorer: snabbare }));

  const före = formFör(m, 1, 'r1|k1');
  const efter = formFör(m, 1, 'r3|k1');
  // Lägre form = snabbare. 10 % snabbare ≈ log(0,9) ≈ −0,105.
  assert.ok(efter < före, `förväntade förbättring, fick ${före} → ${efter}`);
  assert.ok(Math.abs(efter - före + 0.105) < 0.04, `fel storlek: ${efter - före}`);
});

test('de andra löparna påverkas inte när en förbättras', () => {
  const snabbare = [...FAKTORER];
  snabbare[0] = FAKTORER[0] * 0.9;
  const m = anpassaModell(treLopp({ faktorer: snabbare }));
  for (const id of [2, 3, 4, 5]) {
    const d = formFör(m, id, 'r3|k1') - formFör(m, id, 'r1|k1');
    assert.ok(Math.abs(d) < 0.03, `löpare ${id} drev ${d}`);
  }
});

test('en lättare bana räknas som lättare bana, inte som förbättring (KRAV-17)', () => {
  const m = anpassaModell(treLopp({ banfaktor: 0.5 }));

  const före = formFör(m, 1, 'r1|k1');
  const efter = formFör(m, 1, 'r3|k1');
  assert.ok(Math.abs(efter - före) < 0.03, `banan lurade förmågan: ${före} → ${efter}`);

  const svår1 = m.sträckor.filter((s) => s.loppNyckel === 'r1|k1').reduce((a, s) => a + s.delta, 0);
  const svår3 = m.sträckor.filter((s) => s.loppNyckel === 'r3|k1').reduce((a, s) => a + s.delta, 0);
  assert.ok(svår3 < svår1, 'den lättare banan borde ha lägre skattad svårighet');
});

test('sträckans skattade svårighet följer hur tidskrävande den är (KRAV-18)', () => {
  const m = anpassaModell(treLopp());
  const s = m.sträckor.filter((x) => x.loppNyckel === 'r1|k1');
  // BANA = [120, 240, 180, 300, 210, 150] → sträcka 2 (240) svårare än sträcka 1 (120).
  const d = (i) => s.find((x) => x.nyckel === `${i === 0 ? 'S' : 99 + i}>${100 + i}`).delta;
  assert.ok(d(1) > d(0), 'en dubbelt så lång sträcka ska ha högre delta');
  assert.ok(Math.abs(d(1) - d(0) - Math.log(2)) < 0.05, 'skillnaden ska vara ungefär log(2)');
});

test('en grov bom drar inte ned förmågeskattningen', () => {
  const m = anpassaModell(treLopp({ bom: { löpare: 0, sträcka: 2, sek: 600 } }));
  const före = formFör(m, 1, 'r1|k1');
  const efter = formFör(m, 1, 'r3|k1');
  assert.ok(Math.abs(efter - före) < 0.05, `bommen läckte in i formen: ${före} → ${efter}`);
});

test('för litet underlag ger ingen skattning (KRAV-19)', () => {
  const m = anpassaModell([lopp('r1|k1', '2026-04-01', [1.0, 1.1])]);
  assert.equal(m.tillräckligtUnderlag, false);
  assert.equal(m.motivering, 'för litet underlag');
});

test('en löpare med för få mätbara sträckor får ingen form', () => {
  const kort = {
    nyckel: 'r9|k1',
    datum: '2026-07-01',
    resultat: [
      ...FAKTORER.map((f, i) => löpare(i + 1, `L${i + 1}`, BANA.map((t) => Math.round(t * f)))),
      löpare(99, 'Avbröt', [120, null, null, null, null, null]),
    ],
  };
  const m = anpassaModell([kort, lopp('r1|k1', '2026-04-01', FAKTORER)]);
  assert.ok(MIN_STRÄCKOR >= 3);
  assert.equal(formFör(m, 99, 'r9|k1'), undefined);
});

test('utveckling redovisas i procent med riktning', () => {
  const snabbare = [...FAKTORER];
  snabbare[0] = FAKTORER[0] * 0.9;
  const m = anpassaModell(treLopp({ faktorer: snabbare }));
  const u = utveckling(m, 1);

  assert.equal(u.punkter.length, 3);
  assert.ok(u.punkter[0].datum < u.punkter[2].datum, 'punkterna ska ligga i tidsordning');
  assert.ok(u.förändringProcent > 6 && u.förändringProcent < 14, `fick ${u.förändringProcent}`);
  assert.equal(u.snabbare, true);
});

test('utveckling för en okänd person är tom, inte ett påhitt', () => {
  const m = anpassaModell(treLopp());
  const u = utveckling(m, 4242);
  assert.deepEqual(u.punkter, []);
  assert.equal(u.förändringProcent, null);
});
