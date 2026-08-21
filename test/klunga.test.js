import { test } from 'node:test';
import assert from 'node:assert/strict';
import { klunganalys, hängIndex } from '../lib/klunga.js';

/** Bygger en löpare med absolut starttid och sträcktider. */
function löpare(id, namn, startKlockslag, sträckor) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: summa };
  });
  return {
    person: { id, namn },
    tidSek: summa,
    godkänd: true,
    status: 'OK',
    starttid: `2026-05-01T${startKlockslag}`,
    splits,
  };
}

// --- Den momentana funktionen -----------------------------------------------

test('inom sju sekunder räknas som full hängning', () => {
  assert.equal(hängIndex(0), 100);
  assert.equal(hängIndex(3), 100);
  assert.equal(hängIndex(7), 100);
});

test('mellan sju och tjugo sekunder faller den linjärt till noll', () => {
  assert.equal(hängIndex(13.5), 50);
  assert.equal(hängIndex(20), 0);
  assert.ok(Math.abs(hängIndex(10) - 76.9) < 0.2);
});

test('bortom tjugo sekunder finns ingen klunga', () => {
  assert.equal(hängIndex(21), 0);
  assert.equal(hängIndex(300), 0);
});

test('negativt försprång betyder att man är bakom, inte framför', () => {
  assert.equal(hängIndex(-3), 0);
});

// --- Klunganalysen ----------------------------------------------------------

test('två löpare tätt ihop hela sträckan delar lika', () => {
  // Exakt samtidiga stämplingar: ingen drar den andre, båda gör halva jobbet.
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:00', [300, 300]),
  ];
  const a = klunganalys(klass);
  const A = a.löpare.find((l) => l.personId === 1);
  const B = a.löpare.find((l) => l.personId === 2);

  assert.equal(A.dragIndex, 50);
  assert.equal(A.hängIndex, 50);
  assert.equal(B.dragIndex, 50);
  assert.equal(B.hängIndex, 50);
});

test('den som ligger strax före drar, den bakom hänger', () => {
  // A stämplar tre sekunder före B hela vägen.
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:03', [300, 300]),
  ];
  const a = klunganalys(klass);
  const A = a.löpare.find((l) => l.personId === 1);
  const B = a.löpare.find((l) => l.personId === 2);

  assert.equal(A.dragIndex, 100, 'A drar hela sträckan');
  assert.equal(A.hängIndex, 0);
  assert.equal(B.hängIndex, 100, 'B hänger hela sträckan');
  assert.equal(B.dragIndex, 0);
});

test('trettio sekunder isär är ingen klunga', () => {
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:30', [300, 300]),
  ];
  const a = klunganalys(klass);
  for (const l of a.löpare) {
    assert.equal(l.dragIndex, 0);
    assert.equal(l.hängIndex, 0);
    assert.equal(l.klungIndex, 0);
  }
});

test('halvvägs in i fönstret ger halvt index', () => {
  // 13,5 sekunder isär hela sträckan — mitt på den linjära rampen.
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:13.5', [300, 300]),
  ];
  const a = klunganalys(klass);
  const A = a.löpare.find((l) => l.personId === 1);
  assert.ok(Math.abs(A.dragIndex - 50) < 1, `dragindex ${A.dragIndex} ska vara ~50`);
});

test('den som själv hänger på någon räknas inte som dragare', () => {
  // Tåg: A först, B tre sekunder efter, C tre sekunder efter B.
  // B drar visserligen C, men gör inte jobbet — A gör det.
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:03', [300, 300]),
    löpare(3, 'C', '10:00:06', [300, 300]),
  ];
  const a = klunganalys(klass);
  const B = a.löpare.find((l) => l.personId === 2);

  assert.equal(B.dragIndex, 0, 'B hänger själv och får inget dragindex');
  assert.equal(B.hängIndex, 100);
  const A = a.löpare.find((l) => l.personId === 1);
  assert.equal(A.dragIndex, 100, 'A leder tåget och drar');
});

test('klungindex är drag plus häng och överstiger aldrig hundra', () => {
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:00', [300, 300]),
    löpare(3, 'C', '10:00:02', [300, 300]),
  ];
  const a = klunganalys(klass);
  for (const l of a.löpare) {
    assert.ok(l.klungIndex <= 100, `${l.namn} har klungindex ${l.klungIndex}`);
    assert.ok(Math.abs(l.klungIndex - Math.min(100, l.dragIndex + l.hängIndex)) < 0.01);
  }
});

test('löpare utan starttid kan inte klunganalyseras', () => {
  const utan = löpare(1, 'A', '10:00:00', [300, 300]);
  utan.starttid = null;
  const klass = [utan, löpare(2, 'B', '10:00:00', [300, 300])];
  const a = klunganalys(klass);
  assert.equal(a.löpare.find((l) => l.personId === 1).mätbar, false);
  assert.ok(a.antalUtanStarttid >= 1);
});

test('per sträcka syns vem man sprang med', () => {
  const klass = [
    löpare(1, 'A', '10:00:00', [300, 300]),
    löpare(2, 'B', '10:00:03', [300, 300]),
  ];
  const a = klunganalys(klass);
  const B = a.löpare.find((l) => l.personId === 2);
  const första = B.sträckor[0];
  assert.equal(första.hängIndex, 100);
  assert.equal(första.sällskap[0].namn, 'A', 'A är den han hängde på');
});

test('tom klass kraschar inte', () => {
  const a = klunganalys([]);
  assert.deepEqual(a.löpare, []);
});
