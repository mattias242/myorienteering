import { Given, When, Then, Before, After } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { öppnaDb } from '../../lib/db.js';
import { createApp } from '../../server.js';
import { analyseraKlass } from '../../lib/analys.js';
import { anpassaModell, utveckling } from '../../lib/modell.js';
import { tolkaResultatListList } from '../../lib/eventor-xml.js';
import { tolkaIofResultList } from '../../lib/iof.js';
import { synkaProfil } from '../../lib/synk.js';
import { skapaEventor } from '../../lib/eventor.js';

const FIXTUR = new URL('../../test/fixtures/', import.meta.url);
const MEOS_FIL = new URL('../../../meos-receipt/resultat_export.xml', import.meta.url);

Before(function () {
  this.db = öppnaDb(':memory:');
  this.svar = null;
  this.analys = null;
});

After(function () {
  this.server?.close();
  this.db?.stäng();
});

/**
 * Hämtar och kastar med kroppen i felmeddelandet.
 *
 * En bar `assert.equal(svar.status, 200)` säger bara "401 !== 200" och lämnar en
 * att gissa vem som svarade. Kroppen säger det direkt.
 */
async function hämtaJson(url) {
  const svar = await fetch(url);
  if (svar.status !== 200) {
    const text = await svar.text().catch(() => '(kunde inte läsas)');
    throw new Error(`${url} svarade ${svar.status}: ${text.slice(0, 300)}`);
  }
  return svar.json();
}

/** Startar servern på port 0, som i meos-receipt — varje scenario får sin egen. */
async function startaServer(värld) {
  if (värld.server) return värld.bas;
  const app = createApp({
    db: värld.db,
    eventor: värld.eventor ?? null,
    organisationId: värld.organisationId ?? null,
    nu: värld.nu ?? (() => new Date()),
  });
  // Bind uttryckligen till 127.0.0.1, inte till alla gränssnitt. Maskinen kan ha
  // andra processer på specifika 127.0.0.1-portar i det efemära intervallet, och en
  // mer specifik bindning vinner — då gick testets anrop dit i stället och kom
  // tillbaka som 401 från något helt annat. Nu krockar bindningen högljutt i stället.
  värld.server = app.listen(0, '127.0.0.1');
  // Med uttrycklig värd blir bindningen asynkron, och address() är null tills
  // 'listening' kommit. Utan väntan kraschar varje scenario på null.port.
  await new Promise((klar, fel) => {
    värld.server.once('listening', klar);
    värld.server.once('error', fel);
  });
  värld.bas = `http://127.0.0.1:${värld.server.address().port}`;
  return värld.bas;
}

// --- Spegling ---------------------------------------------------------------

Given('en tom spegel', function () {
  assert.equal(this.db.antalResultat(), 0);
});

Given('en profil för {string} med Eventor-person-id {int}', function (namn, id) {
  this.db.sparaProfil(id, namn);
  this.profil = { namn, id };
});

Given('att Eventor svarar med fixturen {string}', function (fil) {
  const xml = readFileSync(new URL(fil, FIXTUR), 'utf8');
  // En attrapp som svarar med fixturen oavsett vilken sökväg som frågas.
  this.eventor = skapaEventor({
    nyckel: 'attrapp',
    db: this.db,
    hämta: async () => ({ ok: true, status: 200, text: async () => xml }),
  });
});

Given('att jag redan synkat resultat för {string}', async function (namn) {
  await synkaProfil(this.db, this.eventor, this.profil.id, { från: '2026-01-01', till: '2026-12-31' });
});

When('jag synkar resultat för {string}', async function (namn) {
  this.synkUtfall = await synkaProfil(this.db, this.eventor, this.profil.id, {
    från: '2026-01-01',
    till: '2026-12-31',
  });
});

When('jag synkar resultat för {string} igen', async function (namn) {
  this.synkUtfall = await synkaProfil(this.db, this.eventor, this.profil.id, {
    från: '2026-01-01',
    till: '2026-12-31',
  });
});

Then('finns {int} resultat lagrade för {string}', function (antal, namn) {
  assert.equal(this.db.resultatFörPerson(this.profil.id).length, antal);
});

Then('resultatet från {string} har {int} sträcktider', function (eventNamn, antal) {
  const lopp = this.db.resultatFörPerson(this.profil.id).find((r) => r.eventNamn === eventNamn);
  assert.ok(lopp, `hittade inget resultat från ${eventNamn}`);
  const klass = this.db.klassResultat(lopp.raceId, lopp.klassId);
  const mitt = klass.find((r) => r.person.id === this.profil.id);
  assert.equal(mitt.splits.length, antal);
});

Then('sträcktiderna är lagrade som kumulativa sekunder', function () {
  const lopp = this.db.resultatFörPerson(this.profil.id)[0];
  const klass = this.db.klassResultat(lopp.raceId, lopp.klassId);
  const mitt = klass.find((r) => r.person.id === this.profil.id);
  const tider = mitt.splits.map((s) => s.kumulativSek).filter((t) => t !== null);
  assert.ok(tider.length > 1);
  assert.ok(
    tider.every((t, i) => i === 0 || t >= tider[i - 1]),
    'kumulativa tider ska växa',
  );
});

Given('en IOF XML-fil från en klubbträning', function () {
  if (!existsSync(MEOS_FIL)) return 'pending';
  this.iofXml = readFileSync(MEOS_FIL, 'utf8');
  return undefined;
});

When('jag importerar filen till spegeln', function () {
  if (!this.iofXml) return 'pending';
  for (const lopp of tolkaIofResultList(this.iofXml)) this.db.sparaLopp(lopp, 'fil');
  return undefined;
});

Then('finns resultaten lagrade med källan {string}', function (källa) {
  if (!this.iofXml) return 'pending';
  const rad = this.db.rå.prepare('SELECT COUNT(*) AS n FROM resultat WHERE källa = ?').get(källa);
  assert.ok(rad.n > 0, `inga resultat med källan ${källa}`);
  return undefined;
});

Then('tävlingen syns bland de senaste resultaten', function () {
  if (!this.iofXml) return 'pending';
  const person = this.db.rå.prepare('SELECT person_id FROM resultat LIMIT 1').get();
  const lopp = this.db.resultatFörPerson(person.person_id);
  assert.ok(lopp.length > 0);
  assert.ok(lopp[0].eventNamn);
  return undefined;
});

// --- Bomanalys --------------------------------------------------------------

function löpare(id, namn, sträckor) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: summa };
  });
  return { person: { id, namn }, tidSek: summa, godkänd: true, status: 'OK', splits };
}

const JÄMN = [100, 200, 150, 300, 250];

Given('en klass med {int} löpare som springer jämnt', function (antal) {
  this.bana = [...JÄMN];
  this.klass = Array.from({ length: antal }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [...this.bana]));
});

Given('en klass med {int} löpare', function (antal) {
  this.bana = [100, 200];
  this.klass = Array.from({ length: antal }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [100 + i * 5, 200 + i * 10]));
});

Given('att {string} tappar {int} sekunder på sträcka {int}', function (namn, sekunder, sträcka) {
  const sträckor = [...this.bana];
  sträckor[sträcka - 1] += sekunder;
  this.klass = [löpare(1, namn, sträckor), ...this.klass.slice(1)];
  this.mittNamn = namn;
});

When('klassen analyseras med trösklarna {int} sekunder och {int} procent', function (sek, procent) {
  this.analys = analyseraKlass(this.klass, { tröskelSek: sek, tröskelProcent: procent });
});

function minLöpare(värld) {
  return värld.analys.löpare.find((l) => l.namn === värld.mittNamn);
}

Then('är sträcka {int} markerad som bom för {string}', function (sträcka, namn) {
  assert.equal(minLöpare(this).sträckor[sträcka - 1].ärBom, true);
});

Then('är sträcka {int} inte markerad som bom för {string}', function (sträcka, namn) {
  assert.equal(minLöpare(this).sträckor[sträcka - 1].ärBom, false);
});

Then('tidsförlusten är mellan {int} och {int} sekunder', function (låg, hög) {
  const förlust = minLöpare(this).tidsförlustSek;
  assert.ok(förlust > låg && förlust < hög, `tidsförlusten ${förlust} ligger utanför ${låg}–${hög}`);
});

Then('ingen annan sträcka är markerad som bom för {string}', function (namn) {
  assert.equal(minLöpare(this).antalBommar, 1);
});

Then('är {string} felfria tid kortare än hans faktiska tid', function (namn) {
  const l = minLöpare(this);
  assert.ok(l.felfriTidSek < l.tidSek);
});

Then('skillnaden motsvarar hans sammanlagda tidsförlust', function () {
  const l = minLöpare(this);
  assert.equal(l.tidSek - l.felfriTidSek, l.tidsförlustSek);
});

Then('saknas bomanalys med motiveringen {string}', function (motivering) {
  assert.equal(this.analys.tillräckligtUnderlag, false);
  assert.equal(this.analys.motivering, motivering);
});

// --- Tävlingsvyn via API:t --------------------------------------------------

/**
 * En speglad klass med Mattias som profil. Etapp och källa varierar mellan
 * scenarierna — därav parametrarna i stället för tre kopior av blocket.
 */
function speglaKlass(värld, { klassNamn, eventNamn, nummer = 1, källa = 'eventor' }) {
  const klass = Array.from({ length: 8 }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [...JÄMN]));
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 95, 300, 250]);
  värld.db.sparaLopp(
    {
      event: { id: 900, namn: eventNamn, arrangör: null, ändrad: null },
      race: { id: 900, namn: '', datum: '2026-05-01', nummer },
      klasser: [{ id: 1, namn: klassNamn, resultat: klass }],
    },
    källa,
  );
  värld.db.sparaProfil(1, 'Mattias');
  värld.mittNamn = 'Mattias';
}

Given('speglade resultat för klassen {string} på {string}', function (klassNamn, eventNamn) {
  speglaKlass(this, { klassNamn, eventNamn });
});

Given('speglade resultat för klassen {string} på {string} som etapp {int}', function (klassNamn, eventNamn, nummer) {
  speglaKlass(this, { klassNamn, eventNamn, nummer });
});

Given('speglade resultat för klassen {string} på {string} med källan {string}', function (klassNamn, eventNamn, källa) {
  speglaKlass(this, { klassNamn, eventNamn, källa });
});

When('jag hämtar analysen för klassen via API:t', async function () {
  const bas = await startaServer(this);
  const svar = await fetch(`${bas}/api/tavling/900/klass/1/analys`);
  assert.equal(svar.status, 200);
  this.svar = await svar.json();
});

Then('har {string} rosa markering på sina bomsträckor', function (namn) {
  const l = this.svar.löpare.find((x) => x.namn === namn);
  assert.ok(l.sträckor.some((s) => s.ärBom), 'ingen sträcka markerad som bom');
});

Then('sträckans snabbaste löpare har gul markering', function () {
  // Gul markering ritas för placering 1 på sträckan; API:t ska leverera placeringen.
  assert.ok(this.svar.löpare.some((l) => l.sträckor.some((s) => s.placering === 1)));
});

Then('felfri tid visas för varje löpare', function () {
  assert.ok(this.svar.löpare.every((l) => typeof l.felfriTidSek === 'number'));
});

Then('pekar Eventor-länken på tävlingen, etappen och klassen', function () {
  const u = new URL(this.svar.länkar.eventor);
  assert.equal(u.origin + u.pathname, 'https://eventor.orientering.se/Events/ResultList');
  assert.equal(u.searchParams.get('eventId'), '900');
  assert.equal(u.searchParams.get('eventRaceId'), '900');
  assert.equal(u.searchParams.get('eventClassId'), '1');
});

Then('pekar Livelox-länken på klassen med etappnummer {int}', function (nummer) {
  const u = new URL(this.svar.länkar.livelox);
  assert.equal(u.origin + u.pathname, 'https://www.livelox.com/Viewer');
  // Suffixet måste vara samma på båda parametrarna, annars visar Livelox fel etapp.
  assert.equal(u.searchParams.get('eventExternalIdentifier'), `0:900-${nummer}`);
  assert.equal(u.searchParams.get('classExternalId'), `1-${nummer}`);
});

Then('saknas externa länkar helt', function () {
  assert.equal(this.svar.länkar, null);
});

When('jag hämtar mina stafetter via API:t', async function () {
  const bas = await startaServer(this);
  this.svar = await (await fetch(`${bas}/api/stafetter?profil=200003`)).json();
});

When('jag hämtar stafetten via API:t', async function () {
  const bas = await startaServer(this);
  this.svar = await (await fetch(`${bas}/api/stafett/42345/klass/612345`)).json();
});

Then('listas {int} stafett', function (antal) {
  assert.equal(this.svar.stafetter.length, antal);
});

Then('listas mina båda sträckor {int} och {int}', function (a, b) {
  assert.deepEqual(
    this.svar.stafetter[0].minaSträckor.map((s) => s.stafettsträcka),
    [a, b],
  );
});

Then('visas {int} lag', function (antal) {
  assert.equal(this.svar.lag.length, antal);
});

Then('bär laget {string} fyra sträckor i ordning', function (lagNamn) {
  const lag = this.svar.lag.find((l) => l.namn === lagNamn);
  assert.ok(lag, `hittade inte ${lagNamn}`);
  assert.deepEqual(
    lag.sträckor.map((s) => s.stafettsträcka),
    [1, 2, 3, 4],
  );
});

Then('saknar det felstämplade laget totaltid', function () {
  const utan = this.svar.lag.find((l) => l.status !== 'OK');
  assert.ok(utan, 'fixturen ska ha ett lag som inte fullföljde');
  assert.equal(utan.tidSek, null);
});

// --- Klubbvyn (KRAV-25) -----------------------------------------------------

function klubblopp(eventId, datum, deltagare) {
  return {
    event: { id: eventId, namn: `Tävling ${eventId}`, arrangör: null, ändrad: null },
    race: { id: eventId, namn: '', datum, distans: 'Middle' },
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

Given('speglade klubblopp 2024, 2025 och 2026', function () {
  this.db.sparaLopp(klubblopp(1, '2024-05-01', [10, 11, 12]), 'eventor');
  this.db.sparaLopp(klubblopp(2, '2025-05-01', [10, 11]), 'eventor');
  this.db.sparaLopp(klubblopp(3, '2026-05-01', [10, 13]), 'eventor');
  for (const [id, år, kön] of [[10, 1980, 'M'], [11, 2012, 'F'], [12, 1955, 'M'], [13, 1980, 'F']]) {
    this.db.sparaMedlemsuppgifter(id, { födelseår: år, kön });
  }
  this.organisationId = 361;
});

Given('en medlem utan känt födelseår', function () {
  this.db.sparaLopp(klubblopp(4, '2026-06-01', [99]), 'eventor');
});

When('jag hämtar klubbstatistiken via API:t', async function () {
  const bas = await startaServer(this);
  this.svar = await hämtaJson(`${bas}/api/klubb`);
});

Then('var {int} medlemmar aktiva {int}', function (antal, år) {
  const rad = this.svar.aktivaPerÅr.find((r) => r.år === år);
  assert.ok(rad, `inget utfall för ${år}`);
  assert.equal(rad.antal, antal);
});

Then('redovisas {int} medlem utan födelseår separat', function (antal) {
  assert.equal(this.svar.utanFödelseår, antal);
});

// --- Medlemskap (KRAV-26) ---------------------------------------------------

/** Namnen speglar klubblopp-fixturen: löpare 10-13 heter "Löpare N". */
function medlemsrad(id, år, typ = 'Vuxen') {
  return {
    namn: `Löpare ${id}`,
    nyckel: `löpare ${id}`,
    födelseår: år,
    kön: 'M',
    medlemstyp: typ,
    personId: id,
  };
}

Given('en medlemsförteckning som saknar en av löparna', function () {
  // 10 och 11 betalar, 12 och 13 gör det inte.
  this.db.ersättMedlemskap([medlemsrad(10, 1980), medlemsrad(11, 2012, 'Ungdom')]);
});

Given('en medlemsförteckning med en medlem utan person i spegeln', function () {
  this.db.ersättMedlemskap([
    medlemsrad(10, 1980),
    medlemsrad(11, 2012, 'Ungdom'),
    medlemsrad(12, 1955),
    { namn: 'Aldrig Tävlat', nyckel: 'aldrig tävlat', födelseår: 1990, kön: 'K', medlemstyp: 'Vuxen', personId: null },
  ]);
});

Then('räknas {int} medlemmar', function (antal) {
  assert.equal(this.svar.antalMedlemmar, antal);
});

Then('redovisas {int} medlem som aldrig tävlat', function (antal) {
  assert.equal(this.svar.aldrigTävlat, antal);
});

// --- Stafett (KRAV-23, KRAV-24) ---------------------------------------------

Then('finns laget {string} med {int} sträckor', function (lagNamn, antal) {
  const lag = this.db.lagResultat(42345, 612345).find((l) => l.namn === lagNamn);
  assert.ok(lag, `hittade inte laget ${lagNamn}`);
  assert.equal(lag.sträckor.length, antal);
});

Then('lagets tid är summan av sträckorna, inte sista sträckans', function () {
  // Eventor skriver sista sträckans tid i <TeamResult><Time>. Fällan är verifierad
  // skarpt: 45:55 stod där medan laget sprang 2:21:38.
  const lag = this.db.lagResultat(42345, 612345).find((l) => l.namn === 'Stenungsunds OK 1');
  const summa = lag.sträckor.reduce((a, s) => a + (s.tidSek ?? 0), 0);
  assert.equal(lag.tidSek, summa);
  assert.notEqual(lag.tidSek, lag.sträckor.at(-1).tidSek);
});

Then('har {string} sprungit stafettsträckorna {int} och {int}', function (namn, a, b) {
  const lag = this.db.lagResultat(42345, 612345).find((l) => l.namn === 'Stenungsunds OK 1');
  const mina = lag.sträckor.filter((s) => s.person.namn.startsWith(namn));
  assert.deepEqual(
    mina.map((s) => s.stafettsträcka),
    [a, b],
  );
});

Then('saknar stafettklassen underlag för bomanalys', function () {
  // Stafettbanor är gafflade och får aldrig in i analyseraKlass (KRAV-24).
  assert.deepEqual(this.db.klassResultat(42345, 612345), []);
});

// --- Konkurrentval (KRAV-22) ------------------------------------------------

Given('två speglade sprintlopp där {string} är snabbare men bommar', function (namn) {
  const jämn = [100, 200, 150, 300, 250];
  for (const [raceId, datum] of [[901, '2026-05-01'], [902, '2026-06-01']]) {
    const klass = Array.from({ length: 7 }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [...jämn]));
    klass.unshift(löpare(1, 'Mattias', [...jämn]));
    // Snabbare på varje sträcka utom en, där hen tappar två minuter.
    klass.push(löpare(2, namn, [90, 180, 135 + 120, 270, 225]));
    this.db.sparaLopp(
      {
        event: { id: raceId, namn: `Sprinten ${raceId}`, arrangör: null, ändrad: null },
        race: { id: raceId, namn: '', datum, distans: 'Sprint' },
        klasser: [{ id: 1, namn: 'H45', resultat: klass }],
      },
      'eventor',
    );
  }
  this.nu = () => new Date('2026-06-15T12:00:00Z');
});

When('jag hämtar konkurrenterna via API:t', async function () {
  const bas = await startaServer(this);
  this.svar = await (await fetch(`${bas}/api/foljer?profil=1`)).json();
});

When('jag hämtar konkurrenterna för distansen {string}', async function (distans) {
  const bas = await startaServer(this);
  this.svar = await (await fetch(`${bas}/api/foljer?profil=1&distans=${distans}`)).json();
});

Then('har {string} negativ grundfart', function (namn) {
  const b = this.svar.bubblor.find((x) => x.namn === namn);
  assert.ok(b, `ingen bubbla för ${namn} i ${JSON.stringify(this.svar.bubblor)}`);
  assert.ok(b.grundfartSek < 0, `grundfart ${b.grundfartSek} skulle vara negativ`);
});

Then('har {string} en bomtid över noll', function (namn) {
  assert.ok(this.svar.bubblor.find((x) => x.namn === namn).bomtidSek > 0);
});

Then('finns inga bubblor', function () {
  assert.deepEqual(this.svar.bubblor, []);
});

When('jag hämtar min utveckling för distansen {string}', async function (distans) {
  const bas = await startaServer(this);
  this.svar = await (await fetch(`${bas}/api/person/1/trend?distans=${distans}`)).json();
});

Then('bygger trenden på {int} lopp', function (antal) {
  assert.equal(this.svar.trend.length, antal);
});

// --- Startsidan -------------------------------------------------------------

/** Som synkaAnmälningar gör: skal-event, skal-race med datumet, och anmälan. */
function anmäl(värld, eventNamn, datum) {
  const eventId = 61000;
  värld.db.rå.prepare('INSERT INTO event (id, namn) VALUES (?, ?)').run(eventId, eventNamn);
  värld.db.rå.prepare('INSERT INTO person (id, namn) VALUES (?, ?)').run(1, 'Vilgot');
  if (datum) {
    värld.db.rå
      .prepare('INSERT INTO race (id, event_id, namn, datum) VALUES (?, ?, ?, ?)')
      .run(eventId, eventId, '', datum);
  }
  värld.db.sparaAnmälan(eventId, 1, null);
}

Given('en anmälan till {string} den {string}', function (eventNamn, datum) {
  anmäl(this, eventNamn, datum);
});

Given('en anmälan till {string} utan känt datum', function (eventNamn) {
  anmäl(this, eventNamn, null);
});

When('jag hämtar startsidan den {string}', async function (datum) {
  this.nu = () => new Date(`${datum}T12:00:00Z`);
  const bas = await startaServer(this);
  const svar = await fetch(`${bas}/api/dashboard?profil=1`);
  assert.equal(svar.status, 200);
  this.svar = await svar.json();
});

Then('visas {string} bland kommande tävlingar', function (eventNamn) {
  assert.ok(
    this.svar.kommande.some((k) => k.eventNamn === eventNamn),
    `hittade inte ${eventNamn} i ${JSON.stringify(this.svar.kommande)}`,
  );
});

Then('visas inga kommande tävlingar', function () {
  assert.deepEqual(this.svar.kommande, []);
});

// --- Eventor-parsning som stödsteg -----------------------------------------

Given('ett Eventor-svar i fixturen {string}', function (fil) {
  this.lopp = tolkaResultatListList(readFileSync(new URL(fil, FIXTUR), 'utf8'));
});

// --- Utveckling över tid (KRAV-17, KRAV-18, KRAV-19) ------------------------

const BANA_UTV = [120, 240, 180, 300, 210, 150];
/** Åtta löpare med spridda nivåer. Index 0 är "Mattias" och har person-id 1. */
const NIVÅER = [1.0, 1.05, 1.1, 0.95, 1.15, 0.9, 1.2, 1.02];
const ANTAL_LOPP = 6;

function byggLopp(nyckel, datum, nivåer, { banfaktor = 1, bom = null } = {}) {
  const resultat = nivåer.map((f, i) => {
    const tider = BANA_UTV.map((t) => Math.round(t * banfaktor * f));
    if (bom && bom.löpare === i) tider[bom.sträcka] += bom.sek;
    return löpare(i + 1, i === 0 ? 'Mattias' : `Löpare ${i + 1}`, tider);
  });
  return { nyckel, datum, resultat };
}

/** Ett lopp i månaden, januari och framåt. */
const loppdatum = (i) => `2026-${String(i + 1).padStart(2, '0')}-01`;

Given('sex lopp under ett halvår där alla löpare utom {string} håller samma nivå', function (namn) {
  this.mittNamn = namn;
  this.mittId = 1;
  this.nivåAv = () => NIVÅER[0];
  this.extraAv = () => ({});
  this.loppserie = null;
});

Given('att {string} förbättras jämnt med {int} procent över serien', function (namn, procent) {
  const steg = procent / 100 / (ANTAL_LOPP - 1);
  this.nivåAv = (i) => NIVÅER[0] * (1 - steg * i);
});

Given('att banorna i andra halvan är hälften så tidskrävande', function () {
  this.extraAv = (i) => (i >= ANTAL_LOPP / 2 ? { banfaktor: 0.5 } : {});
});

Given('att {string} bommar grovt på en sträcka i ett av loppen', function (namn) {
  this.extraAv = (i) => (i === 3 ? { bom: { löpare: 0, sträcka: 2, sek: 600 } } : {});
});

Given('ett enda lopp med {int} löpare', function (antal) {
  this.loppserie = [byggLopp('r0|k1', loppdatum(0), NIVÅER.slice(0, antal))];
});

When('modellen anpassas', function () {
  const serie =
    this.loppserie ??
    Array.from({ length: ANTAL_LOPP }, (_, i) => {
      const nivåer = [...NIVÅER];
      nivåer[0] = this.nivåAv(i);
      return byggLopp(`r${i}|k1`, loppdatum(i), nivåer, this.extraAv(i));
    });
  this.modell = anpassaModell(serie);
});

/** Formen i ett givet lopp för en person. Lägre form = snabbare. */
function formI(modell, personId, nyckel) {
  return modell.form.find((f) => f.personId === personId && f.loppNyckel === nyckel)?.form;
}

const FÖRSTA = 'r0|k1';
const SISTA = `r${ANTAL_LOPP - 1}|k1`;

Then('visar trenden att {string} blivit snabbare', function (namn) {
  const u = utveckling(this.modell, this.mittId);
  assert.equal(u.motivering, null, `ingen trend gick att räkna: ${u.motivering}`);
  assert.equal(u.snabbare, true, `förväntade förbättring, fick ${u.förändringProcent} %`);
  assert.equal(u.säkerRiktning, true, 'en jämn förbättring ska ge en fastställd riktning');
  assert.ok(u.förändringProcent > 5, `förbättringen för liten: ${u.förändringProcent} %`);
});

Then('de övriga löparnas förmåga är i stort sett oförändrad', function () {
  for (const id of [2, 3, 4, 5, 6, 7, 8]) {
    const d = formI(this.modell, id, SISTA) - formI(this.modell, id, FÖRSTA);
    assert.ok(Math.abs(d) < 0.03, `löpare ${id} drev ${d}`);
  }
});

Then('är {string} förmåga i stort sett oförändrad', function (namn) {
  const d = formI(this.modell, this.mittId, SISTA) - formI(this.modell, this.mittId, FÖRSTA);
  assert.ok(Math.abs(d) < 0.05, `förmågan drev ${d}`);
});

Then('de senare banornas skattade svårighet är lägre än de tidigares', function () {
  const summa = (nyckel) =>
    this.modell.sträckor.filter((s) => s.loppNyckel === nyckel).reduce((a, s) => a + s.delta, 0);
  assert.ok(summa(SISTA) < summa(FÖRSTA), 'de lättare banorna borde ha lägre skattad svårighet');
});

Then('saknas förmågeskattning med motiveringen {string}', function (motivering) {
  assert.equal(this.modell.tillräckligtUnderlag, false);
  assert.equal(this.modell.motivering, motivering);
});
