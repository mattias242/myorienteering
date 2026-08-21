import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseraKlass } from '../lib/analys.js';

function löpare(id, namn, sträckor, extra = {}) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: summa };
  });
  return { person: { id, namn }, tidSek: summa, godkänd: true, status: 'OK', splits, ...extra };
}

const BANA = [100, 200, 150, 300, 250];
const jämnKlass = () => Array.from({ length: 8 }, (_, i) => löpare(i + 10, `L${i + 10}`, [...BANA]));

test('sträckans svårighet visar var flera bommade', () => {
  // Kontextualiserar den egna bommen: "du tappade, men det gjorde 5 av 8".
  const klass = jämnKlass();
  // Fem av åtta tappar 120 s på sträcka 3 — en kluring.
  for (let i = 0; i < 5; i++) klass[i] = löpare(i + 10, `L${i + 10}`, [100, 200, 150 + 120, 300, 250]);

  const analys = analyseraKlass(klass);
  const svår = analys.sträckor.find((s) => s.ordning === 3);
  const lätt = analys.sträckor.find((s) => s.ordning === 1);

  assert.ok(svår.antalBommar >= 4, `sträcka 3 ska ha flera bommar, hade ${svår.antalBommar}`);
  assert.equal(lätt.antalBommar, 0);
  assert.ok(svår.andelBommar > lätt.andelBommar);
});

test('varje sträcka får bästa tid och antal löpare i underlaget', () => {
  const analys = analyseraKlass(jämnKlass());
  for (const s of analys.sträckor) {
    assert.ok(s.bästaSek > 0);
    assert.equal(s.antalLöpare, 8);
    assert.ok(s.kod !== undefined);
  }
});

test('placeringsfördelning räknar sträckor per placeringsintervall', () => {
  const klass = [
    löpare(1, 'Jämn', [100, 100, 100, 100]),
    löpare(2, 'Snabb', [90, 90, 90, 90]),
    löpare(3, 'C', [110, 110, 110, 110]),
    löpare(4, 'D', [120, 120, 120, 120]),
  ];
  const analys = analyseraKlass(klass);
  const snabb = analys.löpare.find((l) => l.namn === 'Snabb');
  assert.equal(snabb.placeringsfördelning['1'], 4, 'snabbast på alla fyra sträckor');
  const d = analys.löpare.find((l) => l.namn === 'D');
  assert.equal(d.placeringsfördelning['4-6'], 4);
});

test('bästa och sämsta sträckor pekas ut per löpare', () => {
  const klass = jämnKlass();
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 200, 300, 250 - 60]);
  const analys = analyseraKlass(klass);
  const m = analys.löpare.find((l) => l.personId === 1);

  assert.equal(m.sämstaSträcka.ordning, 3, 'sträcka 3 är hans sämsta');
  assert.equal(m.bästaSträcka.ordning, 5, 'sträcka 5 är hans bästa');
});

test('tid efter ledaren följs genom loppet', () => {
  // Förloppet, inte bara slutresultatet: var i banan tappades tiden?
  const klass = jämnKlass();
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 120, 300, 250]);
  const analys = analyseraKlass(klass);
  const m = analys.löpare.find((l) => l.personId === 1);

  assert.equal(m.tidEfterLedare.length, m.sträckor.length);
  assert.equal(m.tidEfterLedare[0], 0, 'i nivå vid första kontrollen');
  assert.equal(m.tidEfterLedare[1], 0);
  assert.equal(m.tidEfterLedare[2], 120, 'tappet syns vid tredje kontrollen');
  assert.equal(m.tidEfterLedare.at(-1), 120, 'och ligger kvar till mål');
});

test('resultatlistan utan bommar visar hur det kunnat gå', () => {
  const klass = jämnKlass();
  // Mattias är snabbast i grunden men bommar bort ledningen.
  klass[0] = löpare(1, 'Mattias', [90, 190, 140 + 300, 290, 240]);
  const analys = analyseraKlass(klass);

  assert.equal(analys.utanBommar[0].personId, 1, 'felfritt hade han vunnit');
  const faktisk = [...analys.löpare].sort((a, b) => a.tidSek - b.tidSek);
  assert.notEqual(faktisk[0].personId, 1, 'men i verkligheten vann han inte');
  const m = analys.utanBommar.find((l) => l.personId === 1);
  assert.equal(m.placeringUtanBommar, 1);
});

test('tom klass ger tomma fördelningar utan att krascha', () => {
  const analys = analyseraKlass([]);
  assert.deepEqual(analys.sträckor, []);
  assert.deepEqual(analys.utanBommar, []);
});
