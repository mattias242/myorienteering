import { test } from 'node:test';
import assert from 'node:assert/strict';
import { öppnaDb } from '../lib/db.js';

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
  db.sparaProfil(121051, 'Mattias');
  db.sparaProfil(197128, 'Hugo');
  const profiler = db.profiler();
  assert.equal(profiler.length, 2);
  assert.deepEqual(
    profiler.map((p) => p.namn).sort(),
    ['Hugo', 'Mattias'],
  );
  assert.equal(profiler.find((p) => p.namn === 'Mattias').personId, 121051);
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
