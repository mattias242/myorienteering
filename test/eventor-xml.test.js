import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tolkaResultatListList, tolkaEventlista } from '../lib/eventor-xml.js';

const xml = readFileSync(new URL('./fixtures/resultat-person.xml', import.meta.url), 'utf8');

test('plockar ut varje tävling som ett eget lopp', () => {
  const lopp = tolkaResultatListList(xml);
  assert.equal(lopp.length, 2);
  assert.equal(lopp[0].event.namn, 'SAIS-trampen, medel');
  assert.equal(lopp[0].event.id, 53946);
  assert.equal(lopp[0].race.id, 55773);
  assert.equal(lopp[0].race.datum, '2026-03-22');
  assert.equal(lopp[0].event.arrangör, 'Stångenäs AIS');
});

test('en klass med alla som sprungit den', () => {
  const [första] = tolkaResultatListList(xml);
  assert.equal(första.klasser.length, 1);
  const klass = första.klasser[0];
  assert.equal(klass.namn, 'Blå 3,0');
  assert.equal(klass.id, 661116);
  assert.equal(klass.resultat.length, 3);
});

test('resultat med tider i sekunder', () => {
  const klass = tolkaResultatListList(xml)[0].klasser[0];
  const mattias = klass.resultat.find((r) => r.person.id === 121051);
  assert.equal(mattias.person.namn, 'Mattias Testsson');
  assert.equal(mattias.person.organisation, 'Stenungsunds OK');
  assert.equal(mattias.tidSek, 1763);
  assert.equal(mattias.placering, 3);
  assert.equal(mattias.status, 'OK');
  assert.equal(mattias.starttid, '2026-03-22T10:59:11');
});

test('sträcktider är kumulativa sekunder i ordning', () => {
  const klass = tolkaResultatListList(xml)[0].klasser[0];
  const mattias = klass.resultat.find((r) => r.person.id === 121051);
  assert.deepEqual(
    mattias.splits.map((s) => [s.ordning, s.kontrollkod, s.kumulativSek]),
    [
      [1, 71, 58],
      [2, 103, 212],
      [3, 101, 338],
    ],
  );
});

test('felstämpling behåller sina giltiga tider och markeras', () => {
  // KRAV-8: en löpare som felstämplat har oftast rimliga tider ändå.
  const klass = tolkaResultatListList(xml)[0].klasser[0];
  const karin = klass.resultat.find((r) => r.person.id === 200002);
  assert.equal(karin.status, 'MisPunch');
  assert.equal(karin.godkänd, false);
  assert.equal(karin.splits[0].kumulativSek, 65);
  assert.equal(karin.splits[1].kumulativSek, null, 'saknad stämpling har ingen tid');
  assert.equal(karin.splits[1].status, 'Missing');
  assert.equal(karin.splits[2].kumulativSek, 370);
});

test('godkända resultat känns igen', () => {
  const klass = tolkaResultatListList(xml)[0].klasser[0];
  assert.equal(klass.resultat.find((r) => r.person.id === 200001).godkänd, true);
});

test('tomt svar ger tom lista, inte fel', () => {
  const tomt = '<?xml version="1.0"?><ResultListList />';
  assert.deepEqual(tolkaResultatListList(tomt), []);
});

test('klarar även ResultList som rot', () => {
  // /results/person svarar med ResultListList, /results/event med en bar ResultList.
  // Hela klassen kommer bara från den senare, och det är den analysen behöver.
  const enskild = xml
    .replace(/<\?xml[^>]*\?>/, '')
    .replace(/<ResultListList[^>]*>/, '')
    .replace('</ResultListList>', '')
    .trim();
  const första = enskild.slice(0, enskild.indexOf('</ResultList>') + '</ResultList>'.length);
  const lopp = tolkaResultatListList(`<?xml version="1.0"?>${första}`);
  assert.equal(lopp.length, 1);
  assert.equal(lopp[0].klasser[0].resultat.length, 3);
});

// --- Etappnummer ------------------------------------------------------------

test('en endagarstävling är etapp 1', () => {
  const [första] = tolkaResultatListList(xml);
  assert.equal(första.race.nummer, 1);
});

test('etappnumret är etappens plats i EventRace-listan, inte ett löpnummer', () => {
  // Slås upp på EventRaceId. Skulle vi räkna arrayindex vore svaret alltid 1,
  // och en flerdagarstävling skulle tyst länka till fel etapp i Livelox.
  const flerEtapper = `<ResultListList><ResultList><Event>
      <EventId>50594</EventId><Name>O-Ringen</Name>
      <StartDate><Date>2026-07-20</Date></StartDate>
      <EventRace><EventRaceId>52351</EventRaceId><RaceDate><Date>2026-07-20</Date></RaceDate></EventRace>
      <EventRace><EventRaceId>52352</EventRaceId><RaceDate><Date>2026-07-21</Date></RaceDate></EventRace>
      <EventRace><EventRaceId>52353</EventRaceId><RaceDate><Date>2026-07-22</Date></RaceDate></EventRace>
    </Event>
    <ClassResult><EventClass><EventClassId>675890</EventClassId><Name>H45</Name></EventClass>
      <PersonResult>
        <Person><PersonName><Given>Test</Given><Family>Testsson</Family></PersonName><PersonId>1</PersonId></Person>
        <Result><Time>30:00</Time><ResultPosition>1</ResultPosition><CompetitorStatus value="OK"/></Result>
      </PersonResult>
    </ClassResult></ResultList></ResultListList>`;
  const [lopp] = tolkaResultatListList(flerEtapper);
  assert.equal(lopp.race.id, 52351);
  assert.equal(lopp.race.nummer, 1);
});

// --- Distans (sprint/medel/lång) --------------------------------------------
// Eventor sätter attributet raceDistance bara när loppet är Long, men
// WRSInfo/Distance finns på varje EventRace — även på en klubbtävling.
// Därför läses distansen därifrån.

test('distansen läses ur WRSInfo, inte ur raceDistance-attributet', () => {
  // Eventor sätter raceDistance="Long" bara på långdistanser och utelämnar det
  // annars. WRSInfo/Distance finns på båda, så bara den ger ett svar för medel.
  const medWrs = `<ResultListList><ResultList><Event>
      <EventId>1</EventId><Name>Medeldistansen</Name>
      <StartDate><Date>2026-05-01</Date></StartDate>
      <EventRace><EventRaceId>2</EventRaceId><RaceDate><Date>2026-05-01</Date></RaceDate>
        <WRSInfo><EventRaceId>2</EventRaceId><Distance>Middle</Distance></WRSInfo></EventRace>
    </Event>
    <ClassResult><EventClass><EventClassId>3</EventClassId><Name>H45</Name></EventClass>
      <PersonResult>
        <Person><PersonName><Given>A</Given><Family>B</Family></PersonName><PersonId>1</PersonId></Person>
        <Result><Time>30:00</Time><CompetitorStatus value="OK"/></Result>
      </PersonResult>
    </ClassResult></ResultList></ResultListList>`;
  assert.equal(tolkaResultatListList(medWrs)[0].race.distans, 'Middle');
});

test('fixturen utan WRSInfo ger null — distansen gissas aldrig', () => {
  assert.equal(tolkaResultatListList(xml)[0].race.distans, null);
});

test('saknas WRSInfo blir distansen null, aldrig en gissning', () => {
  const utan = `<ResultListList><ResultList><Event>
      <EventId>1</EventId><Name>Klubbträning</Name>
      <StartDate><Date>2026-05-01</Date></StartDate>
      <EventRace><EventRaceId>2</EventRaceId><RaceDate><Date>2026-05-01</Date></RaceDate></EventRace>
    </Event>
    <ClassResult><EventClass><EventClassId>3</EventClassId><Name>H45</Name></EventClass>
      <PersonResult>
        <Person><PersonName><Given>A</Given><Family>B</Family></PersonName><PersonId>1</PersonId></Person>
        <Result><Time>30:00</Time><CompetitorStatus value="OK"/></Result>
      </PersonResult>
    </ClassResult></ResultList></ResultListList>`;
  assert.equal(tolkaResultatListList(utan)[0].race.distans, null);
});

test('tolkaEventlista ger distans per etapp ur en EventList', () => {
  const lista = `<EventList>
    <Event><EventId>10</EventId><Name>Sprinten</Name>
      <EventRace><EventRaceId>101</EventRaceId>
        <WRSInfo><EventRaceId>101</EventRaceId><Distance>Sprint</Distance></WRSInfo></EventRace>
    </Event>
    <Event><EventId>11</EventId><Name>Tvådagars</Name>
      <EventRace><EventRaceId>111</EventRaceId>
        <WRSInfo><EventRaceId>111</EventRaceId><Distance>Middle</Distance></WRSInfo></EventRace>
      <EventRace><EventRaceId>112</EventRaceId>
        <WRSInfo><EventRaceId>112</EventRaceId><Distance>Long</Distance></WRSInfo></EventRace>
    </Event>
  </EventList>`;
  assert.deepEqual(tolkaEventlista(lista), [
    { raceId: 101, distans: 'Sprint' },
    { raceId: 111, distans: 'Middle' },
    { raceId: 112, distans: 'Long' },
  ]);
});

test('tolkaEventlista hoppar över etapper utan distans', () => {
  const lista = `<EventList><Event><EventId>10</EventId>
    <EventRace><EventRaceId>101</EventRaceId></EventRace></Event></EventList>`;
  assert.deepEqual(tolkaEventlista(lista), []);
});
