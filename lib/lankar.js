// Länkar ut ur systemet — till Eventors resultatlista och till Livelox rutter.
//
// Att länka är inte att hämta: KRAV-1 förbjuder anrop mot Eventor när en användare
// klickar, och en <a href> är inget anrop. Ingen ikon, ingen favicon och ingen
// prefetch får hämtas därifrån.
//
// Ren strängbyggnad utan IO, som lib/tid.js. Formaten är verifierade skarpt —
// se KRAV-21 och AGENTS.md innan du rör dem.

export const EVENTOR_BAS = 'https://eventor.orientering.se';
export const LIVELOX_BAS = 'https://www.livelox.com';

/**
 * Id:n hamnar i en href, så bara heltal släpps igenom — allt annat blir null och
 * länken uteblir hellre än att bli en adress vi inte kan stå för.
 * @returns {number|null}
 */
function heltal(värde) {
  if (typeof värde === 'number') return Number.isInteger(värde) ? värde : null;
  if (typeof värde === 'string' && /^\d+$/.test(värde)) return Number(värde);
  return null;
}

/**
 * Klassens officiella resultatlista i Eventor.
 * @param {{eventId:*, raceId:*, klassId:*}} lopp
 * @returns {string|null}
 */
export function eventorResultatlista({ eventId, raceId, klassId }) {
  const e = heltal(eventId);
  const r = heltal(raceId);
  const k = heltal(klassId);
  if (e === null || r === null || k === null) return null;
  const fråga = new URLSearchParams({
    eventId: String(e),
    eventRaceId: String(r),
    eventClassId: String(k),
    overallResults: 'False',
  });
  return `${EVENTOR_BAS}/Events/ResultList?${fråga}`;
}

/**
 * Klassens rutter i Livelox.
 *
 * `raceNummer` är etappens ordningsnummer i tävlingen, 1-baserat, och måste vara
 * **samma suffix på båda parametrarna** — annars visar Livelox fel etapp utan att
 * klaga. Prefixet `0:` är Eventor-instansen.
 *
 * Länken är blind: Livelox svarar 400 om de inte känner klassen. Eventor bygger
 * sin egen Livelox-länk lika blint — de vet inte heller, och att fråga i förväg
 * vore ett anrop vid visning (KRAV-1).
 * @param {{eventId:*, klassId:*, raceNummer?:*}} lopp
 * @returns {string|null}
 */
export function liveloxKlass({ eventId, klassId, raceNummer = 1 }) {
  const e = heltal(eventId);
  const k = heltal(klassId);
  const n = heltal(raceNummer);
  if (e === null || k === null || n === null) return null;
  const fråga = new URLSearchParams({
    eventExternalIdentifier: `0:${e}-${n}`,
    classExternalId: `${k}-${n}`,
  });
  return `${LIVELOX_BAS}/Viewer?${fråga}`;
}

/**
 * Alla externa länkar för ett lopp, eller null när loppet inte hör hemma där.
 *
 * Bara källan `eventor` får länkar. Ett KM som lästs in ur en IOF-fil finns inte
 * hos dem, och lib/iof.js skriver dessutom in filens eventId i samma nummerrymd
 * som Eventors (KRAV-4) — länken skulle peka på någon annans tävling.
 * @param {{eventId:*, raceId:*, klassId:*, raceNummer?:*, källa:string}} lopp
 * @returns {{eventor:string, livelox:string}|null}
 */
export function externaLänkar(lopp) {
  if (!lopp || lopp.källa !== 'eventor') return null;
  const eventor = eventorResultatlista(lopp);
  const livelox = liveloxKlass(lopp);
  if (!eventor || !livelox) return null;
  return { eventor, livelox };
}
