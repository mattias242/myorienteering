import { test } from 'node:test';
import assert from 'node:assert/strict';
import { öppnaDb } from '../lib/db.js';
import { klubbstatistik } from '../lib/klubb.js';

const NU = new Date('2026-08-22');

function lopp(eventId, raceId, datum, distans, deltagare) {
  return {
    event: { id: eventId, namn: `Tävling ${eventId}` },
    race: { id: raceId, namn: '', datum, distans },
    klasser: [
      {
        id: 1,
        namn: 'H45',
        lag: [],
        resultat: deltagare.map((id) => ({
          person: { id, namn: `Löpare ${id}`, organisationId: 361, organisation: 'Stenungsunds OK' },
          tidSek: 1800, status: 'OK', godkänd: true, splits: [],
        })),
      },
    ],
  };
}

function dbMedKlubb() {
  const db = öppnaDb(':memory:');
  db.sparaLopp(lopp(1, 1, '2024-05-01', 'Sprint', [10, 11, 12]), 'eventor');
  db.sparaLopp(lopp(2, 2, '2025-05-01', 'Middle', [10, 11]), 'eventor');
  db.sparaLopp(lopp(3, 3, '2026-05-01', 'Long', [10, 13]), 'eventor');
  db.sparaMedlemsuppgifter(10, { födelseår: 1980, kön: 'M' });
  db.sparaMedlemsuppgifter(11, { födelseår: 2012, kön: 'F' });
  db.sparaMedlemsuppgifter(12, { födelseår: 1955, kön: 'M' });
  db.sparaMedlemsuppgifter(13, { födelseår: 1980, kön: 'F' });
  return db;
}

test('aktiva medlemmar räknas per år', () => {
  const db = dbMedKlubb();
  const k = klubbstatistik(db, 361, { nu: NU });
  assert.deepEqual(k.aktivaPerÅr, [
    { år: 2024, antal: 3 },
    { år: 2025, antal: 2 },
    { år: 2026, antal: 2 },
  ]);
  db.stäng();
});

test('åldersfördelningen räknas på året personen fyller', () => {
  const db = dbMedKlubb();
  const k = klubbstatistik(db, 361, { nu: NU });
  const grupp = (namn) => k.åldrar.find((g) => g.grupp === namn);
  assert.equal(grupp('-16').kvinnor, 1, 'född 2012 fyller 14 år 2026');
  assert.equal(grupp('35-49').män, 1, 'född 1980 fyller 46');
  assert.equal(grupp('35-49').kvinnor, 1);
  assert.equal(grupp('65-').män, 1, 'född 1955 fyller 71');
  db.stäng();
});

test('den utan känt födelseår hamnar inte i en påhittad grupp', () => {
  const db = dbMedKlubb();
  db.sparaLopp(lopp(4, 4, '2026-06-01', 'Middle', [99]), 'eventor');
  const k = klubbstatistik(db, 361, { nu: NU });
  assert.equal(k.utanFödelseår, 1);
  assert.equal(
    k.åldrar.reduce((a, g) => a + g.män + g.kvinnor, 0),
    4,
    'bara de fyra med känt år räknas',
  );
  db.stäng();
});

test('nya och slutade pekas ut', () => {
  const db = dbMedKlubb();
  const k = klubbstatistik(db, 361, { nu: NU });
  assert.deepEqual(k.nya.map((p) => p.personId), [13], 'löpare 13 sprang sitt första lopp i år');
  assert.deepEqual(k.slutade.map((p) => p.personId).sort(), [11, 12], 'inte synts på tolv månader');
  db.stäng();
});

test('vad klubben springer räknas per distans', () => {
  const db = dbMedKlubb();
  const k = klubbstatistik(db, 361, { nu: NU });
  assert.deepEqual(k.distanser, [
    { distans: 'Sprint', starter: 3 },
    { distans: 'Middle', starter: 2 },
    { distans: 'Long', starter: 2 },
  ]);
  db.stäng();
});
