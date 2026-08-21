// Tolkar Eventors eget XML-format (inte IOF XML — det ligger i lib/iof.js).
// Formatet är verifierat mot skarpa svar från /results/person i M0-spiken.
import { XMLParser } from 'fast-xml-parser';
import { tillSekunder, tillKlockslag } from './tid.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (namn) => ['ResultList', 'ClassResult', 'PersonResult', 'SplitTime', 'EventRace'].includes(namn),
});

/**
 * EventList har `Event` som lista, till skillnad från ResultList där `Event` är ett
 * enda objekt. Samma isArray-regel kan därför inte gälla båda — därav två parsers.
 */
const eventlistParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (namn) => ['Event', 'EventRace'].includes(namn),
});

const lista = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const heltal = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

/** Eventors statuskoder som räknas som ett fullföljt, godkänt lopp. */
const GODKÄND = new Set(['OK', 'Finished']);

function namnAv(person) {
  const n = person?.PersonName;
  if (!n) return '';
  const given = typeof n.Given === 'object' ? n.Given?.['#text'] : n.Given;
  return [given, n.Family].filter(Boolean).join(' ').trim();
}

function tolkaSplits(result) {
  return lista(result?.SplitTime).map((s, i) => ({
    ordning: heltal(s['@sequence']) ?? i + 1,
    kontrollkod: heltal(s.ControlCode),
    kumulativSek: tillSekunder(s.Time),
    status: s['@status'] ?? null,
  }));
}

function tolkaPersonResultat(pr) {
  const result = pr.Result;
  if (!result) return null;
  const status = result.CompetitorStatus?.['@value'] ?? null;
  return {
    person: {
      id: heltal(pr.Person?.PersonId),
      namn: namnAv(pr.Person),
      organisationId: heltal(pr.Organisation?.OrganisationId),
      organisation: pr.Organisation?.Name ?? null,
    },
    tidSek: tillSekunder(result.Time),
    placering: heltal(result.ResultPosition),
    status,
    godkänd: GODKÄND.has(status),
    starttid: tillKlockslag(result.StartTime?.Date, result.StartTime?.Clock),
    måltid: tillKlockslag(result.FinishTime?.Date, result.FinishTime?.Clock),
    bricka: heltal(result.CCardId),
    splits: tolkaSplits(result),
  };
}

/**
 * Tolkar ett ResultListList-svar till en lista av lopp.
 * Varje lopp: { event, race, klasser: [{ id, namn, resultat: [...] }] }
 */
export function tolkaResultatListList(xml) {
  const dokument = parser.parse(xml);
  // /results/person svarar med ResultListList, /results/event med en bar ResultList.
  const resultatlistor = dokument?.ResultListList
    ? lista(dokument.ResultListList.ResultList)
    : lista(dokument?.ResultList);
  if (resultatlistor.length === 0) return [];

  return resultatlistor
    .map((rl) => {
      const ev = rl.Event;
      if (!ev) return null;
      const etapper = lista(ev.EventRace);
      const race = etapper[0] ?? {};
      const datum = race.RaceDate?.Date ?? ev.StartDate?.Date ?? null;
      const raceId = heltal(race.EventRaceId) ?? heltal(ev.EventId);
      // Eventor sätter attributet raceDistance bara för Long, men WRSInfo/Distance
      // finns på varje etapp — även på klubbtävlingar. Saknas den blir det null.
      const distans = distansAv(race);
      // Etappens ordningsnummer i tävlingen, 1-baserat — Livelox behöver det som
      // suffix (KRAV-21). Slås upp på EventRaceId och inte på arrayindex, så att
      // numret blir rätt den dag klasserna grupperas per ClassRaceInfo/EventRaceId.
      const nummer = Math.max(1, etapper.findIndex((r) => heltal(r.EventRaceId) === raceId) + 1);

      const klasser = lista(rl.ClassResult)
        .map((cr) => {
          const ek = cr.EventClass ?? {};
          const resultat = lista(cr.PersonResult).map(tolkaPersonResultat).filter(Boolean);
          return {
            id: heltal(ek.EventClassId),
            namn: ek.Name ?? ek.ClassShortName ?? '',
            resultat,
          };
        })
        .filter((k) => k.resultat.length > 0);

      return {
        event: {
          id: heltal(ev.EventId),
          namn: ev.Name ?? '',
          arrangör: ev.Organiser?.Organisation?.Name ?? null,
          klassificering: heltal(ev.EventClassificationId),
          ändrad: tillKlockslag(ev.ModifyDate?.Date, ev.ModifyDate?.Clock),
        },
        race: {
          id: raceId,
          namn: typeof race.Name === 'string' ? race.Name : '',
          datum,
          nummer,
          distans,
        },
        klasser,
      };
    })
    .filter(Boolean);
}

/** Sprint, Middle eller Long — Eventors egna värden, oöversatta som statuskoderna. */
const DISTANSER = new Set(['Sprint', 'Middle', 'Long']);

function distansAv(race) {
  const värde = race?.WRSInfo?.Distance;
  return typeof värde === 'string' && DISTANSER.has(värde) ? värde : null;
}

/**
 * Distansen per etapp ur en EventList (`GET /events`).
 *
 * Ett anrop täcker ett helt datumintervall, vilket är hela poängen: att fråga
 * /results/event en gång per tävling för att få veta om det var en sprint vore
 * hundratals anrop för en uppgift som ryms i ett tiotal.
 *
 * Etapper utan distans utelämnas — de ska lämnas orörda i spegeln, inte nollas.
 * @returns {{raceId:number, distans:string}[]}
 */
export function tolkaEventlista(xml) {
  const dokument = eventlistParser.parse(xml);
  return lista(dokument?.EventList?.Event)
    .flatMap((ev) => lista(ev.EventRace))
    .map((race) => ({ raceId: heltal(race.EventRaceId), distans: distansAv(race) }))
    .filter((r) => r.raceId !== null && r.distans !== null);
}
