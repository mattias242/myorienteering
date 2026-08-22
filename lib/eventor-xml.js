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
  isArray: (namn) =>
    ['ResultList', 'ClassResult', 'PersonResult', 'TeamResult', 'TeamMemberResult', 'SplitTime', 'EventRace'].includes(
      namn,
    ),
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
export /**
 * Ett lag och dess sträckor (KRAV-23).
 *
 * Varje `<TeamMemberResult>` plattas ut till samma form som ett individuellt
 * resultat, plus lagnamn och stafettsträcka. Då kan lagsträckor lagras i samma
 * tabell och bära sina sträcktider — men de får ALDRIG blandas in i
 * `analyseraKlass`, eftersom banorna är gafflade (KRAV-24).
 *
 * Två fällor:
 *  - `<TeamResult><Time>` är inte lagets totaltid utan sista sträckans. Mätt på 219
 *    lag i två DM-stafetter stämde det i 216 av dem, och det var aldrig summan.
 *    Eventors eget format har ingen publicerad DTD eller XSD; i IOF XML 3.0, som
 *    Eventor lämnar på /results/event/iofxml, finns inget `<Time>` på `TeamResult`
 *    alls — lagets tid ligger i `OverallResult` på sista sträckan. Vi läser samma
 *    sak här. Korsvalidering mot IOF 3.0 för samma tävling: 47 av 50 jämförbara lag
 *    lika, och de tre avvikelserna var lag med omstart eller felstämpling.
 *  - Organisationen på laget är inte medlemmarnas. Kombinationslag över
 *    klubbgränser är vanliga, och då är lagets klubbfält missvisande — därför
 *    ärvs medlemmens egen organisation, och laget identifieras på sitt namn.
 */
function tolkaLagResultat(tr) {
  const namn = typeof tr.TeamName === 'string' ? tr.TeamName : (tr.TeamName?.['#text'] ?? '');
  if (!namn) return null;

  // Lagnamnet ensamt duger inte som identitet: verifierat skarpt fanns "Eds SK 1"
  // två gånger i samma klass, ett med status OK och ett som inte startade.
  // Nummerlappen skiljer dem, och den fanns på alla 55 lag i det materialet.
  const bibnummer = tr.BibNumber === undefined || tr.BibNumber === null ? null : String(tr.BibNumber);
  const nyckel = bibnummer ? `${namn}#${bibnummer}` : namn;

  const start = tillKlockslag(tr.StartTime?.Date, tr.StartTime?.Clock);
  const mål = tillKlockslag(tr.FinishTime?.Date, tr.FinishTime?.Clock);
  const status = tr.TeamStatus?.['@value'] ?? null;

  const sträckor = lista(tr.TeamMemberResult)
    .map((tm) => {
      const stafettsträcka = heltal(tm.Leg);
      if (stafettsträcka === null) return null;
      const medlemsstatus = tm.CompetitorStatus?.['@value'] ?? null;
      const efter = tm.OverallResult ?? {};
      return {
        person: {
          id: heltal(tm.Person?.PersonId),
          namn: namnAv(tm.Person),
          organisationId: heltal(tm.Organisation?.OrganisationId),
          organisation: tm.Organisation?.Name ?? null,
        },
        tidSek: tillSekunder(tm.Time),
        // Placeringen är på stafettsträckan, inte i klassen — Eventor räknar ut den.
        placering: heltal(tm.Position?.['#text'] ?? tm.Position),
        status: medlemsstatus,
        godkänd: GODKÄND.has(medlemsstatus),
        starttid: tillKlockslag(tm.StartTime?.Date, tm.StartTime?.Clock),
        måltid: tillKlockslag(tm.FinishTime?.Date, tm.FinishTime?.Clock),
        bricka: heltal(tm.CCardId),
        splits: tolkaSplits(tm),
        lagNamn: namn,
        lagNyckel: nyckel,
        stafettsträcka,
        // 25manna har flera löpare på samma sträcknummer samtidigt. LegOrder säger
        // vilken av de parallella banorna det var — utan den går sträcka 3 inte att
        // jämföra mellan lag, eftersom "sträcka 3" då är flera olika banor.
        stafettsträckaOrdning: heltal(tm.LegOrder) ?? 1,
        lagtidEfterSek: tillSekunder(efter.Time),
        lagplaceringEfter: heltal(efter.ResultPosition),
      };
    })
    .filter(Boolean);

  // Lagets tid är den ackumulerade tid Eventor själv publicerar efter sista
  // sträckan. Väggklockan (mål minus start) duger inte: vid omstart hoppar den
  // över gapet, och för ett felstämplat lag hittar den på en tid som inte finns.
  const sista = sträckor.filter((s) => s.lagtidEfterSek !== null).at(-1);
  const godkäntLag = GODKÄND.has(status);
  const totalt = godkäntLag ? (sista?.lagtidEfterSek ?? sekunderMellan(start, mål)) : null;
  return {
    lag: {
      namn,
      nyckel,
      bibnummer,
      organisationId: heltal(tr.Organisation?.OrganisationId),
      tidSek: totalt,
      placering: heltal(tr.ResultPosition) || null,
      status,
    },
    sträckor,
  };
}

/** Sekunder mellan två klockslag på formen `2023-09-24T10:00:00`. Null om något saknas. */
function sekunderMellan(från, till) {
  if (!från || !till) return null;
  const ms = Date.parse(till) - Date.parse(från);
  return Number.isFinite(ms) ? Math.round(ms / 1000) : null;
}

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
          const individuella = lista(cr.PersonResult).map(tolkaPersonResultat).filter(Boolean);
          const lagen = lista(cr.TeamResult).map(tolkaLagResultat).filter(Boolean);
          return {
            id: heltal(ek.EventClassId),
            namn: ek.Name ?? ek.ClassShortName ?? '',
            resultat: [...individuella, ...lagen.flatMap((l) => l.sträckor)],
            lag: lagen.map((l) => l.lag),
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
