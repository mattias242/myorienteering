import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseraNamn, tolkaMedlemsrader, matcha, slåIhop } from '../lib/medlemskap.js';

test('namn normaliseras utan att tappa svenska tecken', () => {
  assert.equal(normaliseraNamn('  Åsa   Öberg '), 'åsa öberg');
  assert.equal(normaliseraNamn('Anneli Brander Nilsson'), 'anneli brander nilsson');
  // Ö och O är olika personer — normaliseringen får aldrig slå ihop dem.
  assert.notEqual(normaliseraNamn('Öberg'), normaliseraNamn('Oberg'));
});

test('rader tolkas till namn, födelseår, kön och medlemstyp', () => {
  const rader = tolkaMedlemsrader([
    { Förnamn: 'Hugo', Efternamn: 'Erixon', Födelsedatum: '2007-04-02', Kön: 'Man', Medlemstyp: 'Familjemedlem' },
  ]);
  assert.deepEqual(rader, [
    { namn: 'Hugo Erixon', nyckel: 'hugo erixon', födelseår: 2007, kön: 'M', medlemstyp: 'Familjemedlem' },
  ]);
});

test('kvinna kodas som F, inte K — resten av systemet jämför mot IOF:s koder', () => {
  const [rad] = tolkaMedlemsrader([
    { Förnamn: 'Anna', Efternamn: 'Ek', Födelsedatum: '1990-01-01', Kön: 'Kvinna', Medlemstyp: 'Vuxen' },
  ]);
  assert.equal(rad.kön, 'F');
});

test('kontaktuppgifter läses aldrig in (KRAV-26)', () => {
  const [rad] = tolkaMedlemsrader([
    {
      Förnamn: 'Test', Efternamn: 'Testsson', Födelsedatum: '2010-01-01', Kön: 'Kvinna',
      Medlemstyp: 'Ungdom', 'E-postadress': 'x@y.z', 'Telefon 1': '0700000000',
      'Adress 1': 'Gatan 1', 'Målsman 1, E-post': 'mamma@y.z',
    },
  ]);
  assert.deepEqual(Object.keys(rad).sort(), ['födelseår', 'kön', 'medlemstyp', 'namn', 'nyckel']);
  assert.equal(JSON.stringify(rad).includes('@'), false);
});

test('den som slutat betala tas inte med', () => {
  const rader = tolkaMedlemsrader([
    { Förnamn: 'Kvar', Efternamn: 'Kvarsson', Födelsedatum: '1980-01-01', Kön: 'Man', Medlemstyp: 'Vuxen', Slutat: '' },
    { Förnamn: 'Slut', Efternamn: 'Slutsson', Födelsedatum: '1980-01-01', Kön: 'Man', Medlemstyp: 'Vuxen', Slutat: '2025-06-30 00:00:00' },
  ], { nu: new Date('2026-08-23') });
  assert.deepEqual(rader.map((r) => r.namn), ['Kvar Kvarsson']);
});

test('slutdatum i framtiden betyder fortfarande medlem', () => {
  const rader = tolkaMedlemsrader([
    { Förnamn: 'Kvar', Efternamn: 'Kvarsson', Födelsedatum: '1980-01-01', Kön: 'Man', Medlemstyp: 'Vuxen', Slutat: '2026-12-31 23:59:59' },
  ], { nu: new Date('2026-08-23') });
  assert.equal(rader.length, 1);
});

test('matchning kräver både namn och födelseår', () => {
  const personer = [
    { personId: 197128, namn: 'Hugo Wahlberg', födelseår: 2007 },
    { personId: 300000, namn: 'Hugo Erixon', födelseår: 2007 },
  ];
  const { träffar, omatchade } = matcha(
    [{ namn: 'Hugo Erixon', nyckel: 'hugo erixon', födelseår: 2007, kön: 'M', medlemstyp: 'Familjemedlem' }],
    personer,
  );
  assert.equal(träffar.length, 1);
  assert.equal(träffar[0].personId, 300000, 'rätt Hugo — namnet ensamt hade räckt till fel person');
  assert.equal(omatchade.length, 0);
});

test('den utan motsvarighet i spegeln gissas inte in', () => {
  const { träffar, omatchade } = matcha(
    [{ namn: 'Aldrig Tävlat', nyckel: 'aldrig tävlat', födelseår: 1990, kön: 'K', medlemstyp: 'Vuxen' }],
    [{ personId: 1, namn: 'Någon Annan', födelseår: 1990 }],
  );
  assert.equal(träffar.length, 0);
  assert.equal(omatchade.length, 1);
  assert.equal(omatchade[0].namn, 'Aldrig Tävlat');
});

test('rätt namn men fel år matchar inte', () => {
  const { träffar, omatchade } = matcha(
    [{ namn: 'Anna Ek', nyckel: 'anna ek', födelseår: 1990, kön: 'K', medlemstyp: 'Vuxen' }],
    [{ personId: 1, namn: 'Anna Ek', födelseår: 1991 }],
  );
  assert.equal(träffar.length, 0, 'ett års skillnad är en annan person tills någon sagt annat');
  assert.equal(omatchade.length, 1);
});

test('samma person matchas inte till två medlemsrader', () => {
  const { träffar } = matcha(
    [
      { namn: 'Anna Ek', nyckel: 'anna ek', födelseår: 1990, kön: 'K', medlemstyp: 'Vuxen' },
      { namn: 'Anna Ek', nyckel: 'anna ek', födelseår: 1990, kön: 'K', medlemstyp: 'Familjemedlem' },
    ],
    [{ personId: 1, namn: 'Anna Ek', födelseår: 1990 }],
  );
  assert.equal(träffar.length, 1);
});

test('flera exporter slås ihop till en förteckning', () => {
  // Hedersmedlemmar föll ur den första exporten. Kommer de som en egen fil måste
  // båda gälla — importen ersätter hela tabellen, så en ensam kompletteringsfil
  // hade raderat de andra 186.
  const vanliga = tolkaMedlemsrader([
    { Förnamn: 'Anna', Efternamn: 'Ek', Födelsedatum: '1990-01-01', Kön: 'Kvinna', Medlemstyp: 'Vuxen' },
  ]);
  const heders = tolkaMedlemsrader([
    { Förnamn: 'Bertil', Efternamn: 'Ek', Födelsedatum: '1945-01-01', Kön: 'Man', Medlemstyp: 'Hedersmedlem' },
  ]);
  const alla = slåIhop([vanliga, heders]);
  assert.equal(alla.length, 2);
  assert.deepEqual(alla.map((r) => r.medlemstyp).sort(), ['Hedersmedlem', 'Vuxen']);
});

test('samma person i två exporter blir en rad', () => {
  // Tabellens nyckel är namn plus födelseår. En dubblett hade fällt hela importen
  // på en nyckelkrock i stället för att bara vara ofarlig.
  const a = tolkaMedlemsrader([
    { Förnamn: 'Anna', Efternamn: 'Ek', Födelsedatum: '1990-01-01', Kön: 'Kvinna', Medlemstyp: 'Vuxen' },
  ]);
  const b = tolkaMedlemsrader([
    { Förnamn: 'Anna', Efternamn: 'Ek', Födelsedatum: '1990-01-01', Kön: 'Kvinna', Medlemstyp: 'Hedersmedlem' },
  ]);
  const alla = slåIhop([a, b]);
  assert.equal(alla.length, 1);
  assert.equal(alla[0].medlemstyp, 'Vuxen', 'första förekomsten vinner');
});

test('samma namn men olika födelseår är två personer', () => {
  const a = tolkaMedlemsrader([
    { Förnamn: 'Hugo', Efternamn: 'Ek', Födelsedatum: '2007-01-01', Kön: 'Man', Medlemstyp: 'Vuxen' },
  ]);
  const b = tolkaMedlemsrader([
    { Förnamn: 'Hugo', Efternamn: 'Ek', Födelsedatum: '1975-01-01', Kön: 'Man', Medlemstyp: 'Hedersmedlem' },
  ]);
  assert.equal(slåIhop([a, b]).length, 2);
});
