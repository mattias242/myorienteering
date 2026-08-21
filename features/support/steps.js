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

/** Startar servern på port 0, som i meos-receipt — varje scenario får sin egen. */
function startaServer(värld) {
  if (värld.server) return värld.bas;
  const app = createApp({ db: värld.db, eventor: värld.eventor ?? null });
  värld.server = app.listen(0);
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

Given('speglade resultat för klassen {string} på {string}', function (klassNamn, eventNamn) {
  const klass = Array.from({ length: 8 }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [...JÄMN]));
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 95, 300, 250]);
  this.db.sparaLopp(
    {
      event: { id: 900, namn: eventNamn, arrangör: null, ändrad: null },
      race: { id: 900, namn: '', datum: '2026-05-01' },
      klasser: [{ id: 1, namn: klassNamn, resultat: klass }],
    },
    'eventor',
  );
  this.db.sparaProfil(1, 'Mattias');
  this.mittNamn = 'Mattias';
});

When('jag hämtar analysen för klassen via API:t', async function () {
  const bas = startaServer(this);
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

// --- Eventor-parsning som stödsteg -----------------------------------------

Given('ett Eventor-svar i fixturen {string}', function (fil) {
  this.lopp = tolkaResultatListList(readFileSync(new URL(fil, FIXTUR), 'utf8'));
});

// --- Utveckling över tid (KRAV-17, KRAV-18, KRAV-19) ------------------------

const BANA_UTV = [120, 240, 180, 300, 210, 150];
/** Åtta löpare med spridda nivåer. Index 0 är "Mattias" och har person-id 1. */
const NIVÅER = [1.0, 1.05, 1.1, 0.95, 1.15, 0.9, 1.2, 1.02];

function byggLopp(nyckel, datum, nivåer, { banfaktor = 1, bom = null } = {}) {
  const resultat = nivåer.map((f, i) => {
    const tider = BANA_UTV.map((t) => Math.round(t * banfaktor * f));
    if (bom && bom.löpare === i) tider[bom.sträcka] += bom.sek;
    return löpare(i + 1, i === 0 ? 'Mattias' : `Löpare ${i + 1}`, tider);
  });
  return { nyckel, datum, resultat };
}

Given('tre lopp där alla löpare utom {string} håller samma nivå', function (namn) {
  this.mittNamn = namn;
  this.mittId = 1;
  this.sista = {};
  this.loppserie = null;
});

Given('att {string} är {int} procent snabbare i det sista loppet', function (namn, procent) {
  const nivåer = [...NIVÅER];
  nivåer[0] = NIVÅER[0] * (1 - procent / 100);
  this.sista = { nivåer };
});

Given('att banan i det sista loppet är hälften så tidskrävande', function () {
  this.sista = { banfaktor: 0.5 };
});

Given('att {string} bommar grovt på en sträcka i det sista loppet', function (namn) {
  this.sista = { bom: { löpare: 0, sträcka: 2, sek: 600 } };
});

Given('ett enda lopp med {int} löpare', function (antal) {
  this.loppserie = [byggLopp('r1|k1', '2026-04-01', NIVÅER.slice(0, antal))];
});

When('modellen anpassas', function () {
  const serie = this.loppserie ?? [
    byggLopp('r1|k1', '2026-04-01', NIVÅER),
    byggLopp('r2|k1', '2026-05-01', NIVÅER),
    byggLopp('r3|k1', '2026-06-01', this.sista?.nivåer ?? NIVÅER, this.sista ?? {}),
  ];
  this.modell = anpassaModell(serie);
});

/** Formen i ett givet lopp för en person. Lägre form = snabbare. */
function formI(modell, personId, nyckel) {
  return modell.form.find((f) => f.personId === personId && f.loppNyckel === nyckel)?.form;
}

Then('har {string} förmåga förbättrats mellan första och sista loppet', function (namn) {
  const u = utveckling(this.modell, this.mittId);
  assert.ok(u.snabbare === true, `förväntade förbättring, fick ${u.förändringProcent} %`);
  assert.ok(u.förändringProcent > 5, `förbättringen för liten: ${u.förändringProcent} %`);
});

Then('de övriga löparnas förmåga är i stort sett oförändrad', function () {
  for (const id of [2, 3, 4, 5, 6, 7, 8]) {
    const d = formI(this.modell, id, 'r3|k1') - formI(this.modell, id, 'r1|k1');
    assert.ok(Math.abs(d) < 0.03, `löpare ${id} drev ${d}`);
  }
});

Then('är {string} förmåga i stort sett oförändrad', function (namn) {
  const d = formI(this.modell, this.mittId, 'r3|k1') - formI(this.modell, this.mittId, 'r1|k1');
  assert.ok(Math.abs(d) < 0.05, `förmågan drev ${d}`);
});

Then('den sista banans skattade svårighet är lägre än den förstas', function () {
  const summa = (nyckel) =>
    this.modell.sträckor.filter((s) => s.loppNyckel === nyckel).reduce((a, s) => a + s.delta, 0);
  assert.ok(summa('r3|k1') < summa('r1|k1'), 'den lättare banan borde ha lägre skattad svårighet');
});

Then('saknas förmågeskattning med motiveringen {string}', function (motivering) {
  assert.equal(this.modell.tillräckligtUnderlag, false);
  assert.equal(this.modell.motivering, motivering);
});
