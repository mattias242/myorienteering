// Eventor-klient. All trafik mot Eventor går genom den här filen, loggas i spegeln
// och respekterar cachetider (KRAV-1) — nyckeln kan stängas av vid för stor trafik.
import { tolkaResultatListList, tolkaEventlista } from './eventor-xml.js';

const BAS = 'https://eventor.orientering.se/api';

/**
 * @param {object} val
 * @param {number} [val.pausMs] minsta tid mellan två anrop. Utan den skjuter
 *   klienten så fort loopen orkar — en synk gick igenom 88 profiler på sekunder
 *   mot en tjänst som just rest sig ur ett femtimmarsavbrott.
 * @param {number} [val.maxFel] antal serverfel i rad innan klienten slutar anropa.
 *   En tjänst som kastar 500 på varje anrop mår inte bättre av fler.
 */
export function skapaEventor({ nyckel, db = null, hämta = fetch, bas = BAS, pausMs = 0, maxFel = 0 }) {
  if (!nyckel) throw new Error('Eventor-nyckel saknas');

  let sisteAnrop = 0;
  let felIRad = 0;

  const vila = (ms) => new Promise((r) => setTimeout(r, ms));

  async function anrop(sökväg) {
    if (maxFel > 0 && felIRad >= maxFel) {
      throw new Error(`Eventor: för många fel i rad (${felIRad}), avbryter i stället för att fortsätta anropa`);
    }

    // Mät från föregående anrops *start*: svarstiden räknas in i pausen, så en
    // trög tjänst får inte dubbelt straff av att vi väntar lika länge till.
    if (pausMs > 0) {
      const kvar = pausMs - (Date.now() - sisteAnrop);
      if (kvar > 0) await vila(kvar);
    }
    sisteAnrop = Date.now();

    const start = Date.now();
    const svar = await hämta(`${bas}${sökväg}`, { headers: { ApiKey: nyckel } });
    const text = await svar.text();
    db?.loggaApi('eventor', sökväg.split('?')[0], svar.status, Date.now() - start);
    if (!svar.ok) {
      // Bara serverfel räknas. En 404 är ett svar om att något inte finns, inte
      // ett tecken på att tjänsten mår dåligt, och ska inte fälla brytaren.
      if (svar.status >= 500) felIRad += 1;
      throw new Error(`Eventor svarade ${svar.status} på ${sökväg.split('?')[0]}`);
    }
    felIRad = 0;
    return text;
  }

  return {
    /** Vilken organisation nyckeln tillhör — bra självdiagnostik vid uppstart. */
    async organisation() {
      const xml = await anrop('/organisation/apiKey');
      return {
        id: Number(xml.match(/<OrganisationId>(\d+)<\/OrganisationId>/)?.[1] ?? 0) || null,
        namn: xml.match(/<Name>([^<]*)<\/Name>/)?.[1] ?? null,
      };
    },

    /** Klubbens medlemmar. Hämtas som mest en gång per dygn enligt Eventors villkor. */
    async medlemmar(organisationId) {
      const xml = await anrop(`/persons/organisations/${organisationId}`);
      return [...xml.matchAll(/<Person\b[\s\S]*?<\/Person>/g)]
        .map((m) => m[0])
        .map((p) => ({
          id: Number(p.match(/<PersonId>(\d+)<\/PersonId>/)?.[1] ?? 0) || null,
          förnamn: p.match(/<Given[^>]*>([^<]*)<\/Given>/)?.[1] ?? '',
          efternamn: p.match(/<Family>([^<]*)<\/Family>/)?.[1] ?? '',
          // Eventor lämnar bara året — datumet är alltid satt till 01-01.
          // Lagras enbart för den egna klubbens medlemmar (KRAV-25).
          födelseår: Number(p.match(/<BirthDate>\s*<Date>(\d{4})/)?.[1]) || null,
          kön: p.match(/<Person[^>]*\bsex="([MF])"/)?.[1] ?? null,
        }))
        .filter((p) => p.id)
        .map((p) => ({ ...p, namn: `${p.förnamn} ${p.efternamn}`.trim() }));
    },

    /** Personens egna resultat i intervallet. Ger vilka lopp hen sprungit, inte hela klassen. */
    async resultatFörPerson(personId, från, till) {
      const xml = await anrop(
        `/results/person?personId=${personId}&fromDate=${från}&toDate=${till}&includeSplitTimes=true`,
      );
      return tolkaResultatListList(xml);
    },

    /** Hela tävlingens resultat — det underlag analysen behöver för 25 %-referensen. */
    async resultatFörEvent(eventId) {
      const xml = await anrop(`/results/event?eventId=${eventId}&includeSplitTimes=true`);
      return tolkaResultatListList(xml);
    },

    /**
     * Klubbens anmälningar i ett datumintervall.
     * Båda datumen krävs — utan toEventDate svarar Eventor 400 (verifierat i M0).
     */
    async anmälningar(organisationId, från, till) {
      const xml = await anrop(
        `/entries?organisationIds=${organisationId}&fromEventDate=${från}&toEventDate=${till}` +
          `&includePersonElement=true&includeEventElement=true`,
      );
      return tolkaAnmälningar(xml);
    },

    /**
     * Tävlingskalendern i ett datumintervall — bär distansen (sprint/medel/lång)
     * per etapp i WRSInfo. Ett anrop täcker hela intervallet för hela landet,
     * vilket är enda anledningen till att distansen är billig att fylla på:
     * via /results/event hade det blivit ett anrop per tävling.
     * @returns {{raceId:number, distans:string}[]}
     */
    async etappdistanser(från, till) {
      const xml = await anrop(`/events?fromDate=${från}&toDate=${till}`);
      return tolkaEventlista(xml);
    },
  };
}

/** Plockar ut anmälningar ur EntryList: vem, vilken tävling, vilken klass. */
export function tolkaAnmälningar(xml) {
  return [...xml.matchAll(/<Entry\b[\s\S]*?<\/Entry>/g)]
    .map((m) => m[0])
    .map((e) => {
      const personId = Number(e.match(/<PersonId>(\d+)<\/PersonId>/)?.[1] ?? 0) || null;
      const given = e.match(/<Given[^>]*>([^<]*)<\/Given>/)?.[1] ?? '';
      const family = e.match(/<Family>([^<]*)<\/Family>/)?.[1] ?? '';
      const eventId = Number(e.match(/<EventId>(\d+)<\/EventId>/)?.[1] ?? 0) || null;
      const eventNamn = e.match(/<Event\b[\s\S]*?<Name>([^<]*)<\/Name>/)?.[1] ?? null;
      const datum = e.match(/<StartDate>\s*<Date>([^<]*)<\/Date>/)?.[1] ?? null;
      const klass = e.match(/<EventClass\b[\s\S]*?<Name>([^<]*)<\/Name>/)?.[1] ?? null;
      return { personId, namn: `${given} ${family}`.trim(), eventId, eventNamn, datum, klassNamn: klass };
    })
    .filter((a) => a.personId && a.eventId);
}
