import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { tolkaIofResultList } from '../lib/iof.js';
import { öppnaDb } from '../lib/db.js';

// Skarp MeOS-export från en klubbträning. Filen ligger i grannprojektet och är
// den sortens lopp som aldrig når Eventor (KRAV-4).
const MEOS_FIL = new URL('../../meos-receipt/resultat_export.xml', import.meta.url);

test('tolkar en MeOS-export', { skip: !existsSync(MEOS_FIL) && 'meos-receipt saknas' }, () => {
  const lopp = tolkaIofResultList(readFileSync(MEOS_FIL, 'utf8'));
  assert.equal(lopp.length, 1);
  assert.equal(lopp[0].event.namn, 'Sommarträning 13/8 + UOK KM');
  assert.equal(lopp[0].race.datum, '2026-08-13');
  assert.ok(lopp[0].klasser.length >= 5, 'flera klasser');

  const vit = lopp[0].klasser.find((k) => k.namn.startsWith('Vit'));
  const edda = vit.resultat.find((r) => r.person.namn === 'Edda Hansen');
  assert.equal(edda.tidSek, 2317);
  assert.equal(edda.placering, 1);
  assert.equal(edda.godkänd, true);
  assert.equal(edda.person.organisation, 'Uddevalla OK');
});

test('Additional-stämplingar räknas inte som sträckor på banan', { skip: !existsSync(MEOS_FIL) && 'meos-receipt saknas' }, () => {
  // Edda har två Additional-stämplingar (kontroll 63 och 67) utöver banans sju.
  const lopp = tolkaIofResultList(readFileSync(MEOS_FIL, 'utf8'));
  const vit = lopp[0].klasser.find((k) => k.namn.startsWith('Vit'));
  const edda = vit.resultat.find((r) => r.person.namn === 'Edda Hansen');
  assert.equal(edda.splits.length, 7);
  assert.deepEqual(
    edda.splits.map((s) => s.kontrollkod),
    [61, 62, 63, 71, 67, 92, 70],
  );
});

test('Missing-stämpling ger ingen tid', { skip: !existsSync(MEOS_FIL) && 'meos-receipt saknas' }, () => {
  const lopp = tolkaIofResultList(readFileSync(MEOS_FIL, 'utf8'));
  const gul = lopp[0].klasser.find((k) => k.namn === 'Gul 2,5 SOK SOL');
  const anna = gul.resultat.find((r) => r.person.namn === 'Anna Höglund Engström');
  assert.equal(anna.godkänd, false);
  assert.equal(anna.status, 'MissingPunch');
  const saknade = anna.splits.filter((s) => s.status === 'Missing');
  assert.ok(saknade.length > 0);
  assert.ok(saknade.every((s) => s.kumulativSek === null));
});

test('en importerad fil hamnar i spegeln med källan fil', { skip: !existsSync(MEOS_FIL) && 'meos-receipt saknas' }, () => {
  const db = öppnaDb(':memory:');
  const lopp = tolkaIofResultList(readFileSync(MEOS_FIL, 'utf8'));
  for (const l of lopp) db.sparaLopp(l, 'fil');

  const resultat = db.resultatFörPerson(232376); // Edda Hansen
  assert.equal(resultat.length, 1);
  assert.equal(resultat[0].källa, 'fil');
  assert.equal(resultat[0].eventNamn, 'Sommarträning 13/8 + UOK KM');
  db.stäng();
});

test('tom eller okänd fil ger tom lista', () => {
  assert.deepEqual(tolkaIofResultList('<?xml version="1.0"?><Nonsens />'), []);
});
