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

test('år med tunn spegel märks ut — annars läses täckning som tillväxt', () => {
  // Skarp data: 2019 hade 10 speglade race och 2021–2026 hade 45–111. Kurvan såg ut
  // som en fördubbling av klubben, men var en fördubbling av synken.
  const db = dbMedKlubb();
  // Ett år med många tävlingar bredvid de tunna.
  for (let i = 0; i < 12; i++) {
    db.sparaLopp(lopp(100 + i, 100 + i, `2025-06-${String(i + 1).padStart(2, '0')}`, 'Middle', [10, 11]), 'eventor');
  }
  const k = klubbstatistik(db, 361, { nu: NU });
  const år = (n) => k.aktivaPerÅr.find((r) => r.år === n);
  assert.equal(år(2024).tunt, true, '2024 har ett race mot 2025 års tretton');
  assert.equal(år(2025).tunt, false);
  assert.equal(år(2024).tävlingar, 1);
  db.stäng();
});

test('ett år utan starter försvinner inte utan visas som noll', () => {
  // 2020 hade bara en speglad tävling, och den var en stafett. Stafettsträckor
  // räknas inte som starter, så året föll ur listan i stället för att visa noll.
  const db = dbMedKlubb();
  db.sparaLopp(
    {
      event: { id: 900, namn: 'Bara stafett' },
      race: { id: 900, namn: '', datum: '2020-06-13', distans: null },
      klasser: [
        {
          id: 9, namn: 'H21',
          lag: [{ namn: 'Laget', nyckel: 'Laget', tidSek: 100, status: 'OK' }],
          resultat: [
            { person: { id: 10, namn: 'Löpare 10', organisationId: 361 }, tidSek: 50, status: 'OK',
              godkänd: true, lagNamn: 'Laget', lagNyckel: 'Laget', stafettsträcka: 1, splits: [] },
          ],
        },
      ],
    },
    'eventor',
  );
  const k = klubbstatistik(db, 361, { nu: NU });
  const år2020 = k.aktivaPerÅr.find((r) => r.år === 2020);
  assert.ok(år2020, '2020 ska finnas i listan');
  assert.equal(år2020.antal, 0, 'ingen individuell start');
  assert.equal(år2020.tävlingar, 1);
  db.stäng();
});

test('aktiva medlemmar räknas per år', () => {
  const db = dbMedKlubb();
  const k = klubbstatistik(db, 361, { nu: NU });
  assert.deepEqual(
    k.aktivaPerÅr.map((r) => [r.år, r.antal]),
    [
      [2024, 3],
      [2025, 2],
      [2026, 2],
    ],
  );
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
