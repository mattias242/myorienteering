// Klubbens sammansättning (KRAV-25) — styrelsens frågor, inte löparens.
//
// Ingen av dem går att svara på i en vy som utgår från en enskild person:
// återväxten syns först när åldrarna ställs bredvid varandra, och att någon
// slutat märks bara på att hen saknas.
//
// Ren kärna utan IO i övrigt: databasen skickas in, aggregeringen är räknandet.

/** Åldersgrupperna som orienterare faktiskt tänker i — ungdom, junior, senior, veteran. */
const GRUPPER = [
  { grupp: '-16', till: 16 },
  { grupp: '17-20', till: 20 },
  { grupp: '21-34', till: 34 },
  { grupp: '35-49', till: 49 },
  { grupp: '50-64', till: 64 },
  { grupp: '65-', till: Infinity },
];

const år = (datum) => Number(String(datum).slice(0, 4));

/**
 * @param {object} db öppnaDb-instansen
 * @param {number} organisationId klubben
 * @param {{nu?: Date, slutadEfterDagar?: number}} val
 */
export function klubbstatistik(db, organisationId, { nu = new Date(), slutadEfterDagar = 365 } = {}) {
  const starter = db.klubbensStarter(organisationId);

  // Finns en importerad medlemsförteckning är det den som avgör vem klubben
  // räknar (KRAV-26). Saknas den faller vi tillbaka på spegelns organisation_id,
  // som är det bästa vi har men räknar kvar den som bytt klubb för alltid.
  const betalande = db.betalandeMedlemmar?.() ?? [];
  const harFörteckning = betalande.length > 0;
  const medlemmar = harFörteckning ? betalande : db.klubbensMedlemmar(organisationId);

  // --- Aktiva per år: en medlem räknas en gång per år hen sprungit ---------
  const perÅr = new Map();
  for (const s of starter) {
    const a = år(s.datum);
    if (!Number.isFinite(a)) continue;
    if (!perÅr.has(a)) perÅr.set(a, new Set());
    perÅr.get(a).add(s.personId);
  }
  // Varje år spegeln känner får en rad, även de utan individuella starter: 2020 hade
  // bara en speglad tävling och den var en stafett, så året föll ur listan i stället
  // för att visa noll — och en lucka läses som att inget hände.
  const täckning = db.tävlingarPerÅr().filter((t) => Number.isFinite(t.år));
  // Tunt = långt under det bäst täckta året. Här är medianen fel verktyg, till
  // skillnad från överallt annars: frågan är inte vad ett typiskt år ser ut som utan
  // hur väl året är speglat jämfört med när speglingen är komplett. Är de flesta åren
  // tunna drar medianen ned gränsen de ska mätas mot, och då märks ingenting ut.
  const bästaÅret = täckning.length ? Math.max(...täckning.map((t) => t.tävlingar)) : 0;
  const aktivaPerÅr = täckning.map(({ år: a, tävlingar }) => ({
    år: a,
    antal: perÅr.get(a)?.size ?? 0,
    tävlingar,
    tunt: bästaÅret > 0 && tävlingar < bästaÅret * 0.4,
  }));

  // --- Åldersfördelning ----------------------------------------------------
  // Åldern är den man fyller i år, som orienteringens klasser räknar. Den utan
  // känt födelseår hamnar inte i en påhittad grupp utan redovisas för sig.
  const iÅr = nu.getFullYear();
  const sprungit = new Set(starter.map((s) => s.personId));
  // Med en förteckning vet vi födelseåret även för den som aldrig tävlat, och då
  // kan åldersfördelningen för första gången visa hela klubben i stället för bara
  // den tävlande delen. Utan förteckning vet vi bara om dem som synts i resultat.
  const räknas = harFörteckning ? medlemmar : medlemmar.filter((m) => sprungit.has(m.personId));
  const åldrar = GRUPPER.map((g) => ({ grupp: g.grupp, män: 0, kvinnor: 0 }));
  let utanFödelseår = 0;

  for (const m of räknas) {
    if (!m.födelseår) {
      utanFödelseår += 1;
      continue;
    }
    const ålder = iÅr - m.födelseår;
    const i = GRUPPER.findIndex((g) => ålder <= g.till);
    if (m.kön === 'F') åldrar[i].kvinnor += 1;
    else åldrar[i].män += 1;
  }

  // --- Nya och slutade -----------------------------------------------------
  const första = new Map();
  const senaste = new Map();
  for (const s of starter) {
    if (!första.has(s.personId) || s.datum < första.get(s.personId)) första.set(s.personId, s.datum);
    if (!senaste.has(s.personId) || s.datum > senaste.get(s.personId)) senaste.set(s.personId, s.datum);
  }
  const iKlubben = new Set(medlemmar.map((m) => m.personId).filter(Boolean));
  const namnFör = new Map(medlemmar.map((m) => [m.personId, m.namn]));
  const gräns = new Date(nu.getTime() - slutadEfterDagar * 86400000).toISOString().slice(0, 10);

  const nya = [...första.entries()]
    .filter(([personId]) => !harFörteckning || iKlubben.has(personId))
    .filter(([, datum]) => år(datum) === iÅr)
    .map(([personId, datum]) => ({ personId, namn: namnFör.get(personId) ?? null, förstaLoppet: datum }))
    .sort((a, b) => (a.förstaLoppet < b.förstaLoppet ? 1 : -1));

  const slutade = [...senaste.entries()]
    .filter(([personId]) => !harFörteckning || iKlubben.has(personId))
    .filter(([, datum]) => datum < gräns)
    .map(([personId, datum]) => ({ personId, namn: namnFör.get(personId) ?? null, sistaLoppet: datum }))
    .sort((a, b) => (a.sistaLoppet < b.sistaLoppet ? 1 : -1));

  // --- Vad klubben springer ------------------------------------------------
  // Ordningen är sprint, medel, lång — grenarnas egen, inte antalets. Lopp utan
  // känd distans (PreO, klubbträningar) redovisas sist och gissas inte in.
  const perDistans = new Map();
  for (const s of starter) perDistans.set(s.distans, (perDistans.get(s.distans) ?? 0) + 1);
  const distanser = ['Sprint', 'Middle', 'Long']
    .filter((d) => perDistans.has(d))
    .map((d) => ({ distans: d, starter: perDistans.get(d) }));
  const utanDistans = perDistans.get(null) ?? 0;

  return {
    organisationId,
    antalMedlemmar: medlemmar.length,
    antalMedStarter: harFörteckning ? medlemmar.filter((m) => sprungit.has(m.personId)).length : sprungit.size,
    harFörteckning,
    // Betalande som aldrig synts i ett resultat. Osynliga före förteckningen —
    // och sannolikt det tal styrelsen har mest nytta av.
    aldrigTävlat: harFörteckning ? medlemmar.filter((m) => !sprungit.has(m.personId)).length : null,
    aktivaPerÅr,
    åldrar,
    utanFödelseår,
    nya,
    slutade,
    distanser,
    utanDistans,
  };
}
