// Klubbens egen medlemsförteckning (KRAV-26).
//
// Tre källor sa tre olika saker om samma klubb: spegeln 206, Eventors
// medlemslista 189, den betalande förteckningen 186. Bara den sista vet vem som
// är medlem — spegelns organisation_id sätts från ett resultat och revideras
// aldrig, och Eventors lista visar vad klubben registrerat, inte vad någon betalar.
//
// Ren kärna utan IO: CSV-tolkningen sker i verktyget, det här är räknandet.

/**
 * Gemener och normaliserade mellanrum — men NFC, aldrig NFKD. Sönderdelad
 * normalisering skiljer inte Öberg från Oberg när diakriterna sedan faller bort,
 * och det är två personer.
 */
export function normaliseraNamn(namn) {
  return (namn ?? '').normalize('NFC').trim().toLowerCase().split(/\s+/).join(' ');
}

// IOF:s koder, som resten av systemet använder: M och F. Medlemssystemet skriver
// "Man"/"Kvinna" i klartext, och en egen K-kod hade tyst gett noll kvinnor i
// åldersfördelningen — klubb.js jämför mot 'F'.
const KÖN = { man: 'M', kvinna: 'F', m: 'M', f: 'F' };

/**
 * Plockar de fem fält vi behöver ur medlemssystemets rader och slänger resten.
 * Exporten bär e-post, telefon, adress och målsmansuppgifter till minderårigas
 * vårdnadshavare. Inget av det behövs, och det som aldrig lagras kan aldrig läcka.
 *
 * @param {Array<Record<string, string>>} rader råa CSV-rader
 * @param {{nu?: Date}} val
 */
export function tolkaMedlemsrader(rader, { nu = new Date() } = {}) {
  const idag = nu.toISOString().slice(0, 10);
  const ut = [];
  for (const r of rader) {
    // "Slutat" bär ett slutdatum, inte en flagga. Ett datum i framtiden är ett
    // medlemskap som löper — den som slutar vid årsskiftet är medlem till dess.
    const slutat = (r.Slutat ?? '').trim().slice(0, 10);
    if (slutat && slutat < idag) continue;

    const namn = `${(r.Förnamn ?? '').trim()} ${(r.Efternamn ?? '').trim()}`.trim();
    if (!namn) continue;
    const år = Number((r.Födelsedatum ?? '').trim().slice(0, 4));

    ut.push({
      namn,
      nyckel: normaliseraNamn(namn),
      födelseår: Number.isFinite(år) && år > 1900 ? år : null,
      kön: KÖN[(r.Kön ?? '').trim().toLowerCase()] ?? null,
      medlemstyp: (r.Medlemstyp ?? '').trim() || null,
    });
  }
  return ut;
}

/**
 * Kopplar medlemsrader till personer i spegeln på namn **plus** födelseår.
 *
 * Gissar aldrig. Två pojkar födda 2007 hette Hugo i samma klubb och bara den ena
 * är medlem — namn ensamt hade tagit fel person. Rätt namn men fel år är en annan
 * människa tills någon sagt annat, och den som inte matchar redovisas för hand.
 *
 * @param {Array<{namn: string, nyckel: string, födelseår: number|null}>} medlemmar
 * @param {Array<{personId: number, namn: string, födelseår: number|null}>} personer
 */
export function matcha(medlemmar, personer) {
  const per = new Map();
  for (const p of personer) {
    if (!p.födelseår) continue;
    const k = `${normaliseraNamn(p.namn)}|${p.födelseår}`;
    // Är namn+år tvetydigt redan i spegeln kan ingen matchning avgöra vem som
    // avses. Då lämnas båda åt handpåläggning i stället för att den första vinner.
    per.set(k, per.has(k) ? null : p.personId);
  }

  const träffar = [];
  const omatchade = [];
  const tagna = new Set();
  for (const m of medlemmar) {
    const personId = m.födelseår ? per.get(`${m.nyckel}|${m.födelseår}`) : undefined;
    if (personId && !tagna.has(personId)) {
      tagna.add(personId);
      träffar.push({ ...m, personId });
    } else {
      omatchade.push({ ...m, personId: null });
    }
  }
  return { träffar, omatchade };
}

/**
 * Slår ihop flera exporter till en förteckning.
 *
 * Behövs eftersom importen **ersätter** hela tabellen: en ensam kompletteringsfil
 * hade raderat alla som stod i den första. Hedersmedlemmar föll ur den ursprungliga
 * exporten på just det viset.
 *
 * Första förekomsten vinner vid dubblett — nyckeln är namn plus födelseår, densamma
 * som tabellens, så en kvarlämnad dubblett hade fällt importen på en nyckelkrock.
 *
 * @param {Array<Array<{nyckel: string, födelseår: number|null}>>} listor
 */
export function slåIhop(listor) {
  const sedda = new Set();
  const ut = [];
  for (const lista of listor) {
    for (const r of lista) {
      const k = `${r.nyckel}|${r.födelseår ?? ''}`;
      if (sedda.has(k)) continue;
      sedda.add(k);
      ut.push(r);
    }
  }
  return ut;
}
