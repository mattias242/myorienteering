// Synkjobbet fyller spegeln. Aldrig anropat från en användarklickning (KRAV-1).
//
// Två steg per profil:
//   1. /results/person säger VILKA lopp personen sprungit.
//   2. /results/event hämtar HELA klassen för de loppen — analysen behöver
//      klasskamraternas tider för sin 25 %-referens.
import { readFile } from 'node:fs/promises';
import { tolkaIofResultList } from './iof.js';

const idagStr = (nu = new Date()) => nu.toISOString().slice(0, 10);

/**
 * Synkar en profils resultat, och hela klassen för varje lopp hen sprungit.
 * @returns {{lopp: number, event: number, hoppade: number}}
 */
export async function synkaProfil(db, eventor, personId, { från, till, nu = new Date() } = {}) {
  const start = från ?? `${new Date(nu).getFullYear() - 2}-01-01`;
  const slut = till ?? idagStr(nu);

  const mina = await eventor.resultatFörPerson(personId, start, slut);
  let hämtadeEvent = 0;
  let hoppade = 0;

  for (const lopp of mina) {
    // Har vi redan hela klassen speglad? Då räcker personens eget resultat.
    // antalIKlassen och inte klassResultat: den senare filtrerar bort lagsträckor,
    // så en speglad stafett hade sett tom ut och hämtats om varje gång (KRAV-1).
    const redan = db.antalIKlassen(lopp.race.id, lopp.klasser[0]?.id ?? -1);
    if (redan > 1) {
      hoppade += 1;
      continue;
    }
    try {
      const helt = await eventor.resultatFörEvent(lopp.event.id);
      for (const del of helt) db.sparaLopp(del, 'eventor');
      hämtadeEvent += 1;
    } catch {
      // Går hela tävlingen inte att hämta är personens eget resultat bättre än inget.
      db.sparaLopp(lopp, 'eventor');
    }
  }

  db.sättSynkCursor('eventor', `resultat-${personId}`, slut);
  return { lopp: mina.length, event: hämtadeEvent, hoppade };
}

/**
 * Bakåtsynk av enbart stafetter (KRAV-23).
 *
 * En rak bakåtsynk vore fel verktyg: gallringen (KRAV-20) har medvetet tagit bort
 * de klasser ingen profil sprungit — 266 581 resultat ner till 48 551 — och en
 * synk över samma år skulle hämta hem alltihop igen, kosta hundratals anrop och
 * sedan gallras bort på nytt. Ändamålet här är stafetthistoriken, så bara lopp
 * som faktiskt innehåller lag kostar ett `/results/event`.
 *
 * `hämtade` delas mellan profiler: en klubbstafett är samma tävling för alla som
 * sprang den, och ska hämtas en gång.
 *
 * @returns {{lopp: number, stafetter: number, hämtade: number}}
 */
export async function synkaStafetter(db, eventor, personId, { från, till, hämtade = new Set() } = {}) {
  const mina = await eventor.resultatFörPerson(personId, från, till);
  const medLag = mina.filter((lopp) => lopp.klasser.some((k) => (k.lag ?? []).length > 0));
  let nya = 0;

  for (const lopp of medLag) {
    if (hämtade.has(lopp.event.id)) continue;
    hämtade.add(lopp.event.id);
    // Redan speglad? Då har en tidigare körning eller en annan profil tagit den.
    if (db.antalIKlassen(lopp.race.id, lopp.klasser[0]?.id ?? -1) > 1) continue;
    try {
      const helt = await eventor.resultatFörEvent(lopp.event.id);
      for (const del of helt) db.sparaLopp(del, 'eventor');
      nya += 1;
    } catch {
      // Går hela tävlingen inte att hämta är personens egen sträcka bättre än inget.
      db.sparaLopp(lopp, 'eventor');
    }
  }

  return { lopp: mina.length, stafetter: nya, hämtade: hämtade.size };
}

/** Speglar klubbens kommande anmälningar (KRAV-10). */
export async function synkaAnmälningar(db, eventor, organisationId, { nu = new Date(), månader = 6 } = {}) {
  const från = idagStr(nu);
  const till = idagStr(new Date(new Date(nu).setMonth(nu.getMonth() + månader)));

  const anmälningar = await eventor.anmälningar(organisationId, från, till);
  for (const a of anmälningar) {
    // Tävlingen kan vara okänd i spegeln ännu — lägg den som skal så anmälan får en förälder.
    db.rå
      .prepare('INSERT INTO event (id, namn) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn')
      .run(a.eventId, a.eventNamn ?? `Tävling ${a.eventId}`);
    if (a.datum) {
      db.rå
        .prepare('INSERT INTO race (id, event_id, namn, datum) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET datum = excluded.datum')
        .run(a.eventId, a.eventId, '', a.datum);
    }
    db.rå
      .prepare('INSERT INTO person (id, namn) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn')
      .run(a.personId, a.namn);
    db.sparaAnmälan(a.eventId, a.personId, a.klassNamn);
  }

  db.sättSynkCursor('eventor', 'anmälningar', till);
  return { anmälningar: anmälningar.length };
}

/**
 * Importerar en lokal IOF XML-fil från MeOS eller OLA (KRAV-4).
 * Klubbträningar och KM når ofta aldrig Eventor, men är de lopp man springer flest av.
 */
export async function importeraIofFil(db, sökväg) {
  const xml = await readFile(sökväg, 'utf8');
  const lopp = tolkaIofResultList(xml);
  for (const del of lopp) db.sparaLopp(del, 'fil');
  return {
    event: lopp.length,
    resultat: lopp.reduce((a, l) => a + l.klasser.reduce((b, k) => b + k.resultat.length, 0), 0),
  };
}
