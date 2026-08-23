import { test } from 'node:test';
import assert from 'node:assert/strict';
import { öppnaDb, säkerställKolumn, säkerställResultatnyckel, städaNegativaTider } from '../lib/db.js';
import { DatabaseSync } from 'node:sqlite';

const LOPP = {
  event: { id: 53946, namn: 'SAIS-trampen, medel', arrangör: 'Stångenäs AIS', ändrad: '2026-03-22T13:38:55' },
  race: { id: 55773, namn: '', datum: '2026-03-22' },
  klasser: [
    {
      id: 661116,
      namn: 'Blå 3,0',
      resultat: [
        {
          person: { id: 121051, namn: 'Mattias Testsson', organisationId: 361, organisation: 'Stenungsunds OK' },
          tidSek: 1763,
          placering: 3,
          status: 'OK',
          godkänd: true,
          starttid: '2026-03-22T10:59:11',
          splits: [
            { ordning: 1, kontrollkod: 71, kumulativSek: 58 },
            { ordning: 2, kontrollkod: 103, kumulativSek: 212 },
          ],
        },
        {
          person: { id: 200001, namn: 'Erik Snabbsson', organisationId: 415, organisation: 'Uddevalla OK' },
          tidSek: 1453,
          placering: 1,
          status: 'OK',
          godkänd: true,
          starttid: '2026-03-22T10:55:00',
          splits: [{ ordning: 1, kontrollkod: 71, kumulativSek: 50 }],
        },
      ],
    },
  ],
};

function nyDb() {
  return öppnaDb(':memory:');
}

test('sparar ett lopp med klasser, personer och sträcktider', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');

  assert.equal(db.antalResultat(), 2);
  const resultat = db.resultatFörPerson(121051);
  assert.equal(resultat.length, 1);
  assert.equal(resultat[0].eventNamn, 'SAIS-trampen, medel');
  assert.equal(resultat[0].klassNamn, 'Blå 3,0');
  assert.equal(resultat[0].tidSek, 1763);
  assert.equal(resultat[0].källa, 'eventor');
  db.stäng();
});

test('om-synk av samma data skapar inga dubbletter', () => {
  // KRAV-2: synken körs om varje gång någon trycker på knappen.
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  db.sparaLopp(LOPP, 'eventor');

  assert.equal(db.antalResultat(), 2);
  assert.equal(db.resultatFörPerson(121051).length, 1);
  db.stäng();
});

test('sträcktider lagras rått som kumulativa sekunder', () => {
  // KRAV-3: rådata är sanning och kan omtolkas när algoritmen ändras.
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');

  const klass = db.klassResultat(55773, 661116);
  const mattias = klass.find((r) => r.person.id === 121051);
  assert.deepEqual(
    mattias.splits.map((s) => s.kumulativSek),
    [58, 212],
  );
  db.stäng();
});

test('hela klassen kan läsas tillbaka i analysens form', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');

  const klass = db.klassResultat(55773, 661116);
  assert.equal(klass.length, 2);
  assert.equal(klass[0].godkänd, true);
  assert.ok(klass[0].person.namn);
  db.stäng();
});

test('uppdaterat resultat skriver över det gamla', () => {
  // Efter en tävling laddas resultat ofta upp i flera omgångar.
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');

  const rättat = structuredClone(LOPP);
  rättat.klasser[0].resultat[0].tidSek = 1700;
  rättat.klasser[0].resultat[0].placering = 2;
  db.sparaLopp(rättat, 'eventor');

  const resultat = db.resultatFörPerson(121051);
  assert.equal(resultat.length, 1);
  assert.equal(resultat[0].tidSek, 1700);
  assert.equal(resultat[0].placering, 2);
  db.stäng();
});

test('profiler kan läggas till och läsas', () => {
  const db = nyDb();
  db.sparaProfil(121051, 'Mattias Wahlberg');
  db.sparaProfil(999002, 'Andra Profilen');
  const profiler = db.profiler();
  assert.equal(profiler.length, 2);
  assert.deepEqual(
    profiler.map((p) => p.namn).sort(),
    ['Andra Profilen', 'Mattias Wahlberg'],
  );
  assert.equal(profiler.find((p) => p.namn === 'Mattias Wahlberg').personId, 121051);
  db.stäng();
});

test('en profil kan tas bort utan att röra personen', () => {
  // MYO_PROFILER lägger till vid varje start men tar aldrig bort. Utan det här
  // blir en profil som strukits ur miljön kvar i listan för alltid.
  const db = nyDb();
  db.sparaProfil(121051, 'Mattias Wahlberg');
  db.sparaProfil(999002, 'Andra Profilen');
  assert.equal(db.taBortProfil(999002), 1);
  assert.deepEqual(db.profiler().map((p) => p.namn), ['Mattias Wahlberg']);
  db.stäng();
});

test('ta bort en profil som inte finns är ofarligt', () => {
  const db = nyDb();
  assert.equal(db.taBortProfil(4711), 0);
  db.stäng();
});

test('följda konkurrenter kan läggas till och tas bort', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  db.sparaProfil(121051, 'Mattias');

  db.följ(121051, 200001, 'manuell');
  assert.equal(db.följda(121051).length, 1);
  assert.equal(db.följda(121051)[0].namn, 'Erik Snabbsson');

  db.följ(121051, 200001, 'manuell');
  assert.equal(db.följda(121051).length, 1, 'att följa två gånger ger inte två poster');

  db.avfölj(121051, 200001);
  assert.equal(db.följda(121051).length, 0);
  db.stäng();
});

test('synkstatus minns var synken stod', () => {
  const db = nyDb();
  assert.equal(db.synkCursor('eventor', 'resultat-121051'), null);
  db.sättSynkCursor('eventor', 'resultat-121051', '2026-08-21');
  assert.equal(db.synkCursor('eventor', 'resultat-121051'), '2026-08-21');
  db.stäng();
});

test('api-anrop loggas så vi själva kan se vår trafik', () => {
  // KRAV-1: Eventor loggar all trafik och kan stänga av nyckeln.
  const db = nyDb();
  db.loggaApi('eventor', '/results/person', 200, 133);
  db.loggaApi('eventor', '/entries', 400, 27);
  assert.equal(db.apiLogg().length, 2);
  assert.equal(db.apiLogg()[0].endpoint, '/entries');
  db.stäng();
});

// --- Modellens utfall (KRAV-17, KRAV-18) ------------------------------------

test('bara klasser där en profil sprungit tas med i modelleringen', () => {
  const db = nyDb();
  db.sparaLopp(LOPP);
  // Utan profil finns ingen anledning att modellera klassen alls.
  assert.equal(db.klasserAttModellera({ minLöpare: 2 }).length, 0);

  db.sparaProfil(121051, 'Mattias');
  const klasser = db.klasserAttModellera({ minLöpare: 2 });
  assert.equal(klasser.length, 1);
  assert.equal(klasser[0].nyckel, '55773|661116');
  assert.equal(klasser[0].datum, '2026-03-22');
  db.stäng();
});

test('en klass med för få löpare faller bort', () => {
  const db = nyDb();
  db.sparaLopp(LOPP);
  db.sparaProfil(121051, 'Mattias');
  assert.equal(db.klasserAttModellera({ minLöpare: 5 }).length, 0);
  db.stäng();
});

test('modellens utfall sparas och läses tillbaka i tidsordning', () => {
  const db = nyDb();
  db.sparaLopp(LOPP);
  db.sparaProfil(121051, 'Mattias');

  db.sparaModell(
    {
      form: [
        { personId: 121051, loppNyckel: '55773|661116', datum: '2026-03-22', form: 0.4, antalSträckor: 9, osäkerhet: 0.05 },
      ],
      löpare: [{ personId: 121051, alfa: 0.35, antalLopp: 4, osäkerhet: 0.02 }],
      sträckor: [{ loppNyckel: '55773|661116', nyckel: 'S>71', delta: 4.1, antal: 12 }],
    },
    { antalLopp: 1, lambda: 2, iterationer: 15, ms: 12 },
  );

  const kurva = db.förmågaFör(121051);
  assert.equal(kurva.length, 1);
  assert.equal(kurva[0].eventNamn, 'SAIS-trampen, medel');
  assert.equal(kurva[0].klassNamn, 'Blå 3,0');
  assert.equal(kurva[0].form, 0.4);
  // Nivån är formen med omvänt tecken, så att kurvan pekar uppåt när man blir bättre.
  assert.equal(kurva[0].nivå, -0.4);

  const körning = db.senasteModellKörning();
  assert.equal(körning.antal_löpare, 1);
  assert.equal(körning.antal_sträckor, 1);
  db.stäng();
});

test('en ny anpassning ersätter den förra i stället för att lägga till', () => {
  const db = nyDb();
  db.sparaLopp(LOPP);
  const modell = (form) => ({
    form: [{ personId: 121051, loppNyckel: '55773|661116', datum: '2026-03-22', form, antalSträckor: 9, osäkerhet: null }],
    löpare: [{ personId: 121051, alfa: form, antalLopp: 1, osäkerhet: null }],
    sträckor: [{ loppNyckel: '55773|661116', nyckel: 'S>71', delta: 4.1, antal: 12 }],
  });

  db.sparaModell(modell(0.4));
  db.sparaModell(modell(0.2));

  const kurva = db.förmågaFör(121051);
  assert.equal(kurva.length, 1, 'gamla punkter ska inte ligga kvar');
  assert.equal(kurva[0].form, 0.2);
  db.stäng();
});

test('förmåga för en person utan modellutfall är tom, inte ett påhitt', () => {
  const db = nyDb();
  assert.deepEqual(db.förmågaFör(999999), []);
  assert.equal(db.senasteModellKörning(), null);
  db.stäng();
});

// --- Gallring (KRAV-20) -----------------------------------------------------

/** En andra tävling som ingen profil sprungit — den ska bort vid gallring. */
const FRÄMMANDE = {
  event: { id: 60001, namn: 'Tävling vi inte var på', arrangör: 'Annan klubb', ändrad: null },
  race: { id: 60002, namn: '', datum: '2026-04-10' },
  klasser: [
    {
      id: 700001,
      namn: 'H21',
      resultat: [
        {
          person: { id: 300001, namn: 'Okänd Löpare', organisationId: 999, organisation: 'Främmande OK' },
          tidSek: 1800, placering: 1, status: 'OK', godkänd: true,
          splits: [{ ordning: 1, kontrollkod: 31, kumulativSek: 120 }],
        },
        {
          person: { id: 300002, namn: 'Annan Okänd', organisationId: 999, organisation: 'Främmande OK' },
          tidSek: 1900, placering: 2, status: 'OK', godkänd: true,
          splits: [{ ordning: 1, kontrollkod: 31, kumulativSek: 130 }],
        },
      ],
    },
  ],
};

function dbMedBåda() {
  const db = nyDb();
  db.sparaLopp(LOPP);
  db.sparaLopp(FRÄMMANDE);
  db.sparaProfil(121051, 'Mattias');
  return db;
}

test('gallring behåller klassen vi sprungit i sin helhet', () => {
  const db = dbMedBåda();
  const utfall = db.gallra({ torrkör: false });

  // Erik sprang samma klass som profilen och behövs som referens i analysen.
  assert.equal(db.klassResultat(55773, 661116).length, 2);
  assert.equal(db.klassResultat(60002, 700001).length, 0);
  assert.equal(utfall.resultat.borttagna, 2);
  db.stäng();
});

test('personer som inte förekommer någonstans efter gallringen försvinner', () => {
  const db = dbMedBåda();
  db.gallra({ torrkör: false });
  const kvar = db.rå.prepare('SELECT id FROM person ORDER BY id').all().map((r) => r.id);
  assert.deepEqual(kvar, [121051, 200001], 'bara profilen och hennes klasskamrat ska vara kvar');
  db.stäng();
});

test('splits följer med resultatet ut', () => {
  const db = dbMedBåda();
  const före = db.rå.prepare('SELECT COUNT(*) AS n FROM split').get().n;
  const utfall = db.gallra({ torrkör: false });
  const efter = db.rå.prepare('SELECT COUNT(*) AS n FROM split').get().n;
  assert.ok(efter < före);
  assert.equal(utfall.splits.borttagna, före - efter);
  db.stäng();
});

test('en profil raderas aldrig, ens utan resultat', () => {
  const db = dbMedBåda();
  db.sparaProfil(300001, 'Okänd Löpare'); // profil utan egna klasser i behåll
  db.gallra({ torrkör: false });
  const finns = db.rå.prepare('SELECT COUNT(*) AS n FROM person WHERE id = 300001').get().n;
  assert.equal(finns, 1);
  db.stäng();
});

test('en följd konkurrent raderas aldrig', () => {
  const db = dbMedBåda();
  db.följ(121051, 300002, 'manuell');
  db.gallra({ torrkör: false });
  const finns = db.rå.prepare('SELECT COUNT(*) AS n FROM person WHERE id = 300002').get().n;
  assert.equal(finns, 1, 'den vi följer måste gå att visa namnet på');
  db.stäng();
});

test('ett event med kommande anmälan behålls även utan resultat', () => {
  const db = dbMedBåda();
  db.sparaAnmälan(60001, 121051, 'H45');
  db.gallra({ torrkör: false });
  const finns = db.rå.prepare('SELECT COUNT(*) AS n FROM event WHERE id = 60001').get().n;
  assert.equal(finns, 1, 'vi är anmälda — tävlingen ska synas på startsidan');
  db.stäng();
});

test('racet för en tävling vi är anmälda till behålls — det bär datumet', () => {
  // synkaAnmälningar lägger ett skal-race med tävlingens startdatum. Raderas det
  // vet startsidan inte längre när tävlingen går, och en tävling som redan varit
  // blir liggande under "kommande" för alltid.
  const db = dbMedBåda();
  db.rå
    .prepare('INSERT INTO event (id, namn) VALUES (?, ?)')
    .run(61000, 'Älghandikappen');
  db.rå
    .prepare('INSERT INTO race (id, event_id, namn, datum) VALUES (?, ?, ?, ?)')
    .run(61000, 61000, '', '2026-08-20');
  db.sparaAnmälan(61000, 121051, null);

  db.gallra({ torrkör: false });

  const race = db.rå.prepare('SELECT datum FROM race WHERE id = 61000').get();
  assert.equal(race?.datum, '2026-08-20', 'datumet måste överleva gallringen');
  db.stäng();
});

test('race utan resultat och utan anmälan gallras fortfarande bort', () => {
  const db = dbMedBåda();
  db.rå.prepare('INSERT INTO event (id, namn) VALUES (?, ?)').run(62000, 'Ingen bryr sig');
  db.rå.prepare('INSERT INTO race (id, event_id, namn, datum) VALUES (?, ?, ?, ?)').run(62000, 62000, '', '2026-09-01');
  db.gallra({ torrkör: false });
  assert.equal(db.rå.prepare('SELECT COUNT(*) AS n FROM race WHERE id = 62000').get().n, 0);
  db.stäng();
});

// --- Kommande anmälningar ---------------------------------------------------

test('en anmälan till en tävling som redan gått är inte kommande', () => {
  const db = nyDb();
  db.sparaProfil(121051, 'Mattias');
  db.rå.prepare('INSERT INTO person (id, namn) VALUES (?, ?)').run(121051, 'Mattias');
  db.rå.prepare('INSERT INTO event (id, namn) VALUES (?, ?)').run(61000, 'Älghandikappen');
  db.rå
    .prepare('INSERT INTO race (id, event_id, namn, datum) VALUES (?, ?, ?, ?)')
    .run(61000, 61000, '', '2026-08-20');
  db.sparaAnmälan(61000, 121051, null);

  assert.deepEqual(db.kommandeAnmälningar(121051, '2026-08-21'), []);
  assert.equal(db.kommandeAnmälningar(121051, '2026-08-19').length, 1);
  db.stäng();
});

test('en anmälan utan känt datum redovisas inte som kommande', () => {
  // Utan datum går det inte att påstå att tävlingen ligger framåt. Hellre inget
  // än en tävling som varit — samma princip som en påhittad sträcktid.
  const db = nyDb();
  db.sparaProfil(121051, 'Mattias');
  db.rå.prepare('INSERT INTO person (id, namn) VALUES (?, ?)').run(121051, 'Mattias');
  db.rå.prepare('INSERT INTO event (id, namn) VALUES (?, ?)').run(63000, 'Tävling utan datum');
  db.sparaAnmälan(63000, 121051, null);

  assert.deepEqual(db.kommandeAnmälningar(121051, '2026-08-21'), []);
  db.stäng();
});

test('torrkörning rapporterar men rör ingenting', () => {
  const db = dbMedBåda();
  const före = db.antalResultat();
  const torr = db.gallra({ torrkör: true });
  assert.equal(db.antalResultat(), före, 'torrkörning får inte radera');
  assert.equal(torr.torrkör, true);

  const skarp = db.gallra({ torrkör: false });
  assert.equal(skarp.resultat.borttagna, torr.resultat.borttagna, 'samma siffror som torrkörningen lovade');
  assert.equal(skarp.personer.borttagna, torr.personer.borttagna);
  db.stäng();
});

test('modellens utfall för borttagna personer städas med', () => {
  const db = dbMedBåda();
  db.sparaModell({
    form: [{ personId: 300001, loppNyckel: '60002|700001', datum: '2026-04-10', form: 0.1, antalSträckor: 5, osäkerhet: null }],
    löpare: [{ personId: 300001, alfa: 0.1, antalLopp: 1, osäkerhet: null }],
    sträckor: [{ loppNyckel: '60002|700001', nyckel: 'S>31', delta: 4.8, antal: 2 }],
  });
  db.gallra({ torrkör: false });
  assert.equal(db.förmågaFör(300001).length, 0);
  assert.equal(db.rå.prepare('SELECT COUNT(*) AS n FROM formaga_person').get().n, 0);
  db.stäng();
});

test('gallring utan profiler vägrar i stället för att radera allt', () => {
  const db = nyDb();
  db.sparaLopp(LOPP);
  assert.throws(() => db.gallra({ torrkör: false }), /profil/i);
  assert.equal(db.antalResultat(), 2, 'inget får ha raderats');
  db.stäng();
});

// --- race.nummer ------------------------------------------------------------
// Etappnumret behövs för Livelox-länken (KRAV-21). Projektet har inga migrations,
// så kolumnen läggs till av öppnaDb() vid varje start.

test('race.nummer defaultar till 1 när loppet inte säger något annat', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  assert.equal(db.rå.prepare('SELECT nummer FROM race WHERE id = ?').get(55773).nummer, 1);
  db.stäng();
});

test('race.nummer sparas och skrivs över vid om-synk', () => {
  const db = nyDb();
  db.sparaLopp({ ...LOPP, race: { ...LOPP.race, nummer: 3 } }, 'eventor');
  assert.equal(db.rå.prepare('SELECT nummer FROM race WHERE id = ?').get(55773).nummer, 3);
  db.sparaLopp({ ...LOPP, race: { ...LOPP.race, nummer: 4 } }, 'eventor');
  assert.equal(db.rå.prepare('SELECT nummer FROM race WHERE id = ?').get(55773).nummer, 4);
  db.stäng();
});

test('säkerställKolumn lägger till en saknad kolumn och är en no-op andra gången', () => {
  // En handgjord tabell utan kolumnen — då provas migrationsvägen utan att någon
  // fil behöver skrivas, precis som en gammal databas ser ut vid uppgradering.
  const rå = new DatabaseSync(':memory:');
  rå.exec('CREATE TABLE gammal (id INTEGER PRIMARY KEY)');
  rå.prepare('INSERT INTO gammal (id) VALUES (?)').run(1);

  säkerställKolumn(rå, 'gammal', 'nummer', 'INTEGER NOT NULL DEFAULT 1');
  assert.equal(rå.prepare('SELECT nummer FROM gammal WHERE id = 1').get().nummer, 1);

  rå.prepare('UPDATE gammal SET nummer = 7 WHERE id = 1').run();
  säkerställKolumn(rå, 'gammal', 'nummer', 'INTEGER NOT NULL DEFAULT 1');
  assert.equal(rå.prepare('SELECT nummer FROM gammal WHERE id = 1').get().nummer, 7);

  rå.close();
});

// --- race.distans -----------------------------------------------------------

test('distansen sparas med loppet och defaultar till null', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  assert.equal(db.rå.prepare('SELECT distans FROM race WHERE id = ?').get(55773).distans, null);

  db.sparaLopp({ ...LOPP, race: { ...LOPP.race, distans: 'Sprint' } }, 'eventor');
  assert.equal(db.rå.prepare('SELECT distans FROM race WHERE id = ?').get(55773).distans, 'Sprint');
  db.stäng();
});

test('en om-synk utan distans nollar inte en distans vi redan känner', () => {
  // /results/person bär inte alltid WRSInfo. Att skriva över med null vore att
  // tappa uppgiften varje gång ett lopp synkas om.
  const db = nyDb();
  db.sparaLopp({ ...LOPP, race: { ...LOPP.race, distans: 'Long' } }, 'eventor');
  db.sparaLopp(LOPP, 'eventor');
  assert.equal(db.rå.prepare('SELECT distans FROM race WHERE id = ?').get(55773).distans, 'Long');
  db.stäng();
});

test('sättRaceDistans fyller på i efterhand och rör bara distansen', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  assert.equal(db.sättRaceDistans([{ raceId: 55773, distans: 'Middle' }, { raceId: 999, distans: 'Long' }]), 1);
  const rad = db.rå.prepare('SELECT distans, datum, nummer FROM race WHERE id = ?').get(55773);
  assert.deepEqual({ ...rad }, { distans: 'Middle', datum: '2026-03-22', nummer: 1 });
  db.stäng();
});

test('månader som saknar distans listas för backfill', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  db.sparaLopp({ ...LOPP, event: { ...LOPP.event, id: 70000 },
    race: { id: 70001, namn: '', datum: '2025-06-14', distans: 'Sprint' } }, 'eventor');
  assert.deepEqual(db.månaderUtanDistans(), ['2026-03']);
  db.stäng();
});

test('förmågaFör kan begränsas till en distans', () => {
  const db = nyDb();
  db.sparaLopp({ ...LOPP, race: { ...LOPP.race, distans: 'Sprint' } }, 'eventor');
  db.sparaLopp(
    { ...LOPP, event: { ...LOPP.event, id: 70000 },
      race: { id: 70001, namn: '', datum: '2026-04-01', distans: 'Long' } },
    'eventor',
  );
  const skriv = db.rå.prepare(
    'INSERT INTO formaga (person_id, race_id, klass_id, datum, form, antal_sträckor) VALUES (?, ?, ?, ?, ?, ?)',
  );
  skriv.run(121051, 55773, 661116, '2026-03-22', -0.1, 5);
  skriv.run(121051, 70001, 661116, '2026-04-01', -0.2, 5);

  assert.equal(db.förmågaFör(121051).length, 2);
  assert.deepEqual(db.förmågaFör(121051, { distans: 'Sprint' }).map((p) => p.raceId), [55773]);
  assert.deepEqual(db.förmågaFör(121051, { distans: 'Long' }).map((p) => p.raceId), [70001]);
  assert.deepEqual(db.förmågaFör(121051, { distans: 'Middle' }), []);
  db.stäng();
});

// --- Stafett (KRAV-23, KRAV-24) --------------------------------------------

/** Ett saxat fyrasträckorslag: samma löpare på sträcka 1 och 3. */
const STAFETT = {
  event: { id: 40180, namn: 'DM, stafett, Bohuslän-Dal', arrangör: null, ändrad: null },
  race: { id: 42345, namn: '', datum: '2023-09-24' },
  klasser: [
    {
      id: 612345,
      namn: 'H165',
      lag: [{ namn: 'Stenungsunds OK 1', organisationId: 361, tidSek: 5078, placering: 2, status: 'OK' }],
      resultat: [
        { person: { id: 200003, namn: 'Saxad Förstasson' }, tidSek: 1291, placering: 3, status: 'OK',
          godkänd: true, lagNamn: 'Stenungsunds OK 1', stafettsträcka: 1, stafettsträckaOrdning: 1, lagplaceringEfter: 3,
          lagtidEfterSek: 1291, splits: [{ ordning: 1, kontrollkod: 71, kumulativSek: 215 }] },
        { person: { id: 200004, namn: 'Andra Sträcksson' }, tidSek: 1509, placering: 5, status: 'OK',
          godkänd: true, lagNamn: 'Stenungsunds OK 1', stafettsträcka: 2, stafettsträckaOrdning: 1, lagplaceringEfter: 3,
          lagtidEfterSek: 2800, splits: [] },
        { person: { id: 200003, namn: 'Saxad Förstasson' }, tidSek: 1093, placering: 3, status: 'OK',
          godkänd: true, lagNamn: 'Stenungsunds OK 1', stafettsträcka: 3, stafettsträckaOrdning: 1, lagplaceringEfter: 3,
          lagtidEfterSek: 3893, splits: [] },
        { person: { id: 200004, namn: 'Andra Sträcksson' }, tidSek: 1185, placering: 3, status: 'OK',
          godkänd: true, lagNamn: 'Stenungsunds OK 1', stafettsträcka: 4, stafettsträckaOrdning: 1, lagplaceringEfter: 2,
          lagtidEfterSek: 5078, splits: [] },
      ],
    },
  ],
};

test('samma löpare på två stafettsträckor skriver inte över sig själv', () => {
  // Det gamla unikhetsvillkoret (race, klass, person) gjorde saxade lag omöjliga.
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  const mina = db.rå
    .prepare('SELECT stafettsträcka, tid_sek FROM resultat WHERE person_id = ? ORDER BY stafettsträcka')
    .all(200003);
  assert.deepEqual(
    mina.map((r) => [r.stafettsträcka, r.tid_sek]),
    [[1, 1291], [3, 1093]],
  );
  db.stäng();
});

test('laget sparas med namn, tid och placering', () => {
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  const lag = db.rå.prepare('SELECT * FROM lag WHERE race_id = ?').all(42345);
  assert.equal(lag.length, 1);
  assert.equal(lag[0].namn, 'Stenungsunds OK 1');
  assert.equal(lag[0].tid_sek, 5078);
  assert.equal(lag[0].placering, 2);
  db.stäng();
});

test('om-synk av en stafett skapar inga dubbletter (KRAV-2)', () => {
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  db.sparaLopp(STAFETT, 'eventor');
  assert.equal(db.rå.prepare('SELECT COUNT(*) AS n FROM resultat').get().n, 4);
  assert.equal(db.rå.prepare('SELECT COUNT(*) AS n FROM lag').get().n, 1);
  db.stäng();
});

test('klassResultat lämnar lagsträckor utanför — de får aldrig bomanalyseras', () => {
  // KRAV-24: stafettbanor är gafflade, och analyseraKlass förutsätter samma bana.
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  db.sparaLopp(STAFETT, 'eventor');
  assert.deepEqual(db.klassResultat(42345, 612345), []);
  assert.equal(db.klassResultat(55773, 661116).length, 2, 'individuella lopp rörs inte');
  db.stäng();
});

test('lagResultat ger lagets sträckor i ordning', () => {
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  const lag = db.lagResultat(42345, 612345);
  assert.equal(lag.length, 1);
  assert.equal(lag[0].namn, 'Stenungsunds OK 1');
  assert.deepEqual(
    lag[0].sträckor.map((s) => [s.stafettsträcka, s.person.namn]),
    [[1, 'Saxad Förstasson'], [2, 'Andra Sträcksson'], [3, 'Saxad Förstasson'], [4, 'Andra Sträcksson']],
  );
  db.stäng();
});

test('säkerställResultatnyckel bygger om det gamla villkoret och bevarar raderna', () => {
  // En databas från före stafettstödet: gammalt UNIQUE, inga lagkolumner.
  const rå = new DatabaseSync(':memory:');
  rå.exec(`CREATE TABLE resultat (
    id INTEGER PRIMARY KEY AUTOINCREMENT, race_id INTEGER NOT NULL, klass_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL, status TEXT, godkänd INTEGER NOT NULL DEFAULT 0,
    tid_sek INTEGER, placering INTEGER, starttid TEXT, måltid TEXT, källa TEXT NOT NULL,
    UNIQUE (race_id, klass_id, person_id))`);
  const i = rå.prepare('INSERT INTO resultat (race_id, klass_id, person_id, tid_sek, källa) VALUES (?, ?, ?, ?, ?)');
  i.run(1, 2, 3, 100, 'eventor');
  i.run(1, 2, 4, 200, 'eventor');

  säkerställResultatnyckel(rå);
  assert.equal(rå.prepare('SELECT COUNT(*) AS n FROM resultat').get().n, 2, 'raderna ska överleva');

  // Nu ska samma person kunna bära två stafettsträckor.
  const iNy = rå.prepare('INSERT INTO resultat (race_id, klass_id, person_id, tid_sek, källa, stafettsträcka) VALUES (?, ?, ?, ?, ?, ?)');
  iNy.run(9, 9, 5, 300, 'eventor', 1);
  iNy.run(9, 9, 5, 400, 'eventor', 3);
  assert.equal(rå.prepare('SELECT COUNT(*) AS n FROM resultat WHERE person_id = 5').get().n, 2);

  // Och en andra körning ska inte röra något.
  säkerställResultatnyckel(rå);
  assert.equal(rå.prepare('SELECT COUNT(*) AS n FROM resultat').get().n, 4);
  rå.close();
});

test('två lag med samma namn i samma klass skriver inte över varandra', () => {
  const db = nyDb();
  const medDubblett = {
    ...STAFETT,
    klasser: [
      {
        ...STAFETT.klasser[0],
        lag: [
          { ...STAFETT.klasser[0].lag[0], bibnummer: '12', nyckel: '12' },
          { namn: 'Stenungsunds OK 1', bibnummer: '14', nyckel: '14', organisationId: 361,
            tidSek: null, placering: null, status: 'DidNotStart' },
        ],
        resultat: STAFETT.klasser[0].resultat.map((r) => ({ ...r, lagNyckel: '12' })),
      },
    ],
  };
  db.sparaLopp(medDubblett, 'eventor');
  const lag = db.rå.prepare('SELECT namn, bibnummer, status FROM lag ORDER BY bibnummer').all();
  assert.equal(lag.length, 2, 'båda lagen ska finnas kvar');
  assert.deepEqual(lag.map((l) => l.bibnummer), ['12', '14']);
  db.stäng();
});

test('antalIKlassen räknar även lagsträckor — annars hämtas stafetten om för alltid', () => {
  // Synkens cachningskontroll frågar hur mycket av klassen som redan är speglad.
  // klassResultat filtrerar bort lagrader (KRAV-24), så den kan inte användas till
  // det: en speglad stafett hade sett tom ut och hämtats om vid varje synk (KRAV-1).
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  assert.equal(db.klassResultat(42345, 612345).length, 0, 'analysvägen ska vara tom');
  assert.equal(db.antalIKlassen(42345, 612345), 4, 'men klassen är speglad');

  db.sparaLopp(LOPP, 'eventor');
  assert.equal(db.antalIKlassen(55773, 661116), 2);
  assert.equal(db.antalIKlassen(1, 1), 0, 'okänd klass');
  db.stäng();
});

test('stafettsträckans ordning sparas — 25mannas parallella sträckor', () => {
  const db = nyDb();
  const parallellt = {
    ...STAFETT,
    klasser: [{
      ...STAFETT.klasser[0],
      resultat: [
        { person: { id: 200010, namn: 'En Trea' }, tidSek: 2110, status: 'OK', godkänd: true,
          lagNamn: 'Stenungsunds OK 1', lagNyckel: 'Stenungsunds OK 1', stafettsträcka: 3,
          stafettsträckaOrdning: 1, splits: [] },
        { person: { id: 200011, namn: 'Annan Trea' }, tidSek: 2415, status: 'OK', godkänd: true,
          lagNamn: 'Stenungsunds OK 1', lagNyckel: 'Stenungsunds OK 1', stafettsträcka: 3,
          stafettsträckaOrdning: 2, splits: [] },
      ],
    }],
  };
  db.sparaLopp(parallellt, 'eventor');
  const rader = db.rå
    .prepare('SELECT person_id, stafettsträcka, stafettsträcka_ordning FROM resultat ORDER BY stafettsträcka_ordning')
    .all();
  assert.equal(rader.length, 2, 'båda löparna på sträcka 3 ska finnas');
  assert.deepEqual(rader.map((r) => r.stafettsträcka_ordning), [1, 2]);
  db.stäng();
});

test('resultatFörPerson lämnar stafettsträckor utanför som standard', () => {
  // Stafetter har ingen vy än, och en lagsträcka i "Senaste lopp" landar i en tom
  // sträcktidstabell — den ser ut som en misslyckad analys, inte som en stafett.
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  db.sparaLopp(STAFETT, 'eventor');

  const utan = db.resultatFörPerson(200003);
  assert.deepEqual(utan, [], 'saxade löparen har bara stafettsträckor');
  assert.equal(db.resultatFörPerson(121051).length, 1, 'individuella lopp rörs inte');

  const med = db.resultatFörPerson(200003, { inkluderaLag: true });
  assert.equal(med.length, 2, 'stafettvyn kan be om dem');
  assert.deepEqual(med.map((r) => r.stafettsträcka).sort(), [1, 3]);
  db.stäng();
});

test('stafetterFörPerson ger löparens egna sträckor och lagets utfall', () => {
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');

  const mina = db.stafetterFörPerson(200003);
  assert.equal(mina.length, 1, 'en stafett');
  const s = mina[0];
  assert.equal(s.eventNamn, 'DM, stafett, Bohuslän-Dal');
  assert.equal(s.klassNamn, 'H165');
  assert.equal(s.datum, '2023-09-24');
  assert.equal(s.lag.namn, 'Stenungsunds OK 1');
  assert.equal(s.lag.tidSek, 5078);
  assert.equal(s.lag.placering, 2);
  assert.equal(s.antalLag, 1, 'ett lag i klassen');
  assert.deepEqual(
    s.minaSträckor.map((x) => [x.stafettsträcka, x.tidSek, x.placering]),
    [[1, 1291, 3], [3, 1093, 3]],
    'den saxade löparens båda sträckor, i ordning',
  );
  db.stäng();
});

test('stafetterFörPerson ger nyast först och rör inte individuella lopp', () => {
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  db.sparaLopp(STAFETT, 'eventor');
  db.sparaLopp(
    { ...STAFETT, event: { ...STAFETT.event, id: 50000, namn: 'Nyare stafett' },
      race: { id: 50000, namn: '', datum: '2025-09-01' } },
    'eventor',
  );
  assert.deepEqual(
    db.stafetterFörPerson(200003).map((s) => s.datum),
    ['2025-09-01', '2023-09-24'],
  );
  assert.deepEqual(db.stafetterFörPerson(121051), [], 'individuella lopp är inte stafetter');
  db.stäng();
});

test('negativa tider städas ur en spegel som redan hunnit spara dem', () => {
  // Rättningen i lib/tid.js gäller bara ny tolkning. Skarp spegel hade 236
  // kumulativa splits och 25 sluttider negativa sedan 2022 — de skulle annars
  // ligga kvar tills varje lopp synkats om.
  const db = nyDb();
  db.sparaLopp(LOPP, 'eventor');
  const id = db.rå.prepare('SELECT id FROM resultat LIMIT 1').get().id;
  db.rå.prepare('UPDATE resultat SET tid_sek = -4920 WHERE id = ?').run(id);
  db.rå.prepare('UPDATE split SET kumulativ_sek = -60 WHERE resultat_id = ? AND ordning = 1').run(id);
  db.stäng();

  const igen = öppnaDb(':memory:');
  igen.stäng();

  // Samma fil hade städats vid öppning; för :memory: prövar vi funktionen direkt.
  const db2 = nyDb();
  db2.sparaLopp(LOPP, 'eventor');
  const id2 = db2.rå.prepare('SELECT id FROM resultat LIMIT 1').get().id;
  db2.rå.prepare('UPDATE resultat SET tid_sek = -4920 WHERE id = ?').run(id2);
  db2.rå.prepare('UPDATE split SET kumulativ_sek = -60 WHERE resultat_id = ? AND ordning = 1').run(id2);

  assert.equal(städaNegativaTider(db2.rå), 2, 'en tid och en split');
  assert.equal(db2.rå.prepare('SELECT tid_sek FROM resultat WHERE id = ?').get(id2).tid_sek, null);
  assert.equal(
    db2.rå.prepare('SELECT kumulativ_sek FROM split WHERE resultat_id = ? AND ordning = 1').get(id2).kumulativ_sek,
    null,
  );
  assert.equal(städaNegativaTider(db2.rå), 0, 'andra körningen rör ingenting');
  db2.stäng();
});

test('växlingens placering och lagets ackumulerade tid sparas', () => {
  // Placeringskurvan genom loppet bygger på dem. De tolkades men skrevs aldrig.
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  const lag = db.lagResultat(42345, 612345)[0];
  assert.deepEqual(
    lag.sträckor.map((s) => s.lagplaceringEfter),
    [3, 3, 3, 2],
    'laget låg trea hela vägen och tog sig upp till andra på sista',
  );
  assert.equal(lag.sträckor.at(-1).lagtidEfterSek, 5078, 'ackumulerat efter sista växeln');
  db.stäng();
});

test('stafetter som saknar något av de nya fälten listas för backfill', () => {
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  assert.deepEqual(db.stafettEventUtanOrdning(), [], 'nyss sparad, allt ifyllt');
  db.rå.prepare('UPDATE resultat SET lagplacering_efter = NULL WHERE lag_id IS NOT NULL').run();
  assert.deepEqual(db.stafettEventUtanOrdning(), [40180], 'saknar växlingsplacering');
  db.stäng();
});

test('parallella sträckor kräver ingen egen växlingsplacering', () => {
  // Vid en växling med parallella sträckor definieras lagets placering en gång, inte
  // en gång per löpare. Eventor sätter den på den första. Skarp data: 894 av 895
  // saknade placeringar låg på ordning 2 eller 3.
  const db = nyDb();
  db.sparaLopp(
    {
      ...STAFETT,
      klasser: [{
        ...STAFETT.klasser[0],
        resultat: [
          { person: { id: 200010, namn: 'Första parallella' }, tidSek: 100, status: 'OK', godkänd: true,
            lagNamn: 'Stenungsunds OK 1', lagNyckel: 'Stenungsunds OK 1', stafettsträcka: 1,
            stafettsträckaOrdning: 1, lagplaceringEfter: 2, lagtidEfterSek: 100, splits: [] },
          { person: { id: 200011, namn: 'Andra parallella' }, tidSek: 110, status: 'OK', godkänd: true,
            lagNamn: 'Stenungsunds OK 1', lagNyckel: 'Stenungsunds OK 1', stafettsträcka: 1,
            stafettsträckaOrdning: 2, lagplaceringEfter: null, splits: [] },
        ],
      }],
    },
    'eventor',
  );
  assert.deepEqual(db.stafettEventUtanOrdning(), [], 'den parallella saknar placering med rätta');
  db.stäng();
});

test('ett lag som inte fullföljde gör inte tävlingen evigt ohämtad', () => {
  // Sträckor med status OK i ett felstämplat lag har ingen växlingsplacering, och
  // det är korrekt — ett diskat lag har ingen placering. Skarp data: 5 761 sådana
  // sträckor, som fick backfillen att lista 23 tävlingar som ofullständiga varje
  // gång, hur många gånger den än kördes.
  const db = nyDb();
  db.sparaLopp(STAFETT, 'eventor');
  db.rå.prepare("UPDATE lag SET status = 'MisPunch'").run();
  db.rå.prepare('UPDATE resultat SET lagplacering_efter = NULL WHERE lag_id IS NOT NULL').run();
  assert.deepEqual(db.stafettEventUtanOrdning(), [], 'laget fullföljde inte — inget att hämta');
  db.stäng();
});
