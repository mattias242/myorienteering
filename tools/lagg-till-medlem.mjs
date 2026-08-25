// Betar av klubbens medlemmar en i taget och gör dem till profiler om de har
// sprungit de senaste fem åren (KRAV-1: en medlem per körning håller nere trafiken).
//
//   node tools/lagg-till-medlem.mjs --namn "Anna Andersson"
//   node tools/lagg-till-medlem.mjs --id 123456
//   node tools/lagg-till-medlem.mjs             # nästa obehandlade medlem
//   node tools/lagg-till-medlem.mjs --tills-aktiv   # kör tills en aktiv medlem lagts till
//   node tools/lagg-till-medlem.mjs --status    # hur långt vi kommit
//   node tools/lagg-till-medlem.mjs --bara-lista   # uppdatera medlemslistan och sluta
//
// Medlemmar utan lopp kostar ett enda anrop och innebär inget beslut, så --tills-aktiv
// betar av dem direkt och stannar när den hittat någon som faktiskt sprungit.
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';
import { skapaEventor } from '../lib/eventor.js';
import { synkaProfil } from '../lib/synk.js';

// Takten mot Eventor styrs ur miljön (KRAV-1). MYO_EVENTOR_PAUS_MS sätter minsta
// tid mellan anrop, MYO_EVENTOR_MAXFEL hur många serverfel i rad som får passera
// innan klienten ger upp. Noll betyder av.
const takt = {
  pausMs: Number(process.env.MYO_EVENTOR_PAUS_MS ?? 0) || 0,
  maxFel: Number(process.env.MYO_EVENTOR_MAXFEL ?? 0) || 0,
};

const ORG = Number(process.env.EVENTOR_ORGANISATION ?? 361);
const ÅR_BAKÅT = 5;

const argv = process.argv.slice(2);
const flagga = (namn) => {
  const i = argv.indexOf(`--${namn}`);
  return i >= 0 ? argv[i + 1] : null;
};
const finns = (namn) => argv.includes(`--${namn}`);

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const eventor = skapaEventor({ nyckel: process.env.EVENTOR_API_KEY, db, ...takt });

const idag = new Date().toISOString().slice(0, 10);
const från = `${new Date().getFullYear() - ÅR_BAKÅT}-${idag.slice(5)}`;

/**
 * Medlemslistan hämtas som mest en gång per dygn och lagras lokalt.
 * `--tvinga-lista` hämtar ändå — behövs när ett nytt fält tillkommit på medlemmarna,
 * eftersom dygnsspärren annars gör att det står tomt till i morgon.
 */
async function medlemmar() {
  const senast = db.synkCursor('eventor', 'medlemslista');
  const lokala = db.rå
    .prepare('SELECT id, namn FROM person WHERE organisation_id = ? ORDER BY namn')
    .all(ORG);

  if (senast === idag && lokala.length > 0 && !finns('tvinga-lista')) return lokala;

  const färska = await eventor.medlemmar(ORG);
  const skriv = db.rå.prepare(
    'INSERT INTO person (id, namn, organisation_id) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn, organisation_id = excluded.organisation_id',
  );
  db.rå.exec('BEGIN');
  for (const m of färska) {
    skriv.run(m.id, m.namn, ORG);
    // Födelseår och kön lagras bara här, för den egna klubbens medlemmar (KRAV-25).
    // Resultatspeglingen ser samma uppgifter för 30 000 främmande löpare och rör dem inte.
    db.sparaMedlemsuppgifter(m.id, { födelseår: m.födelseår, kön: m.kön });
  }
  db.rå.exec('COMMIT');
  db.sättSynkCursor('eventor', 'medlemslista', idag);

  return db.rå.prepare('SELECT id, namn FROM person WHERE organisation_id = ? ORDER BY namn').all(ORG);
}

const behandlad = (id) => db.synkCursor('medlem', String(id));
const markera = (id, utfall) => db.sättSynkCursor('medlem', String(id), utfall);

/**
 * Nästa obehandlade medlem, läst direkt ur spegeln.
 * Frågan måste ställas om varje varv: att spegla en tävling avslöjar ofta
 * klubbkamrater som inte stod på medlemslistan när genomgången började, och
 * en ögonblicksbild från start missar dem.
 */
const nästaObehandlad = () =>
  db.rå
    .prepare(
      `SELECT p.id, p.namn FROM person p
       WHERE p.organisation_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM synk_status s
           WHERE s.källa = 'medlem' AND s.nyckel = CAST(p.id AS TEXT)
         )
       ORDER BY p.namn LIMIT 1`,
    )
    .get(ORG) ?? null;

/** Gör en medlem till profil om hen har resultat inom fönstret. */
async function behandla(medlem) {
  process.stdout.write(`${medlem.namn} (${medlem.id}): `);

  let lopp;
  try {
    lopp = await eventor.resultatFörPerson(medlem.id, från, idag);
  } catch (fel) {
    console.log(`kunde inte hämta — ${fel.message}`);
    return { utfall: 'fel' };
  }

  // Bara lopp som faktiskt genomförts räknas som aktivitet; en anmälan utan start gör det inte.
  const genomförda = lopp.filter((l) =>
    l.klasser.some((k) => k.resultat.some((r) => r.person.id === medlem.id && r.tidSek)),
  );

  if (genomförda.length === 0) {
    markera(medlem.id, 'inaktiv');
    console.log(`inga lopp sedan ${från} — hoppas över`);
    return { utfall: 'inaktiv' };
  }

  db.sparaProfil(medlem.id, medlem.namn);
  const utfall = await synkaProfil(db, eventor, medlem.id, { från, till: idag });
  markera(medlem.id, 'aktiv');
  console.log(
    `${genomförda.length} lopp sedan ${från} → profil tillagd ` +
      `(${utfall.event} tävlingar hämtade, ${utfall.hoppade} redan speglade)`,
  );
  return { utfall: 'aktiv', lopp: genomförda.length };
}

const lista = await medlemmar();

// Namnet på en person skrivs över av medlemslistan, så en föråldrad lista kan bära
// fel namn på rätt person-id. Produktionen hade det: 64125 stod som en annan
// medlem än Eventor säger, vilket gav en falsk dubblett vid medlemsmatchningen.
if (finns('bara-lista')) {
  const utan = db.klubbensMedlemmar(ORG).filter((m) => !m.födelseår).length;
  console.log(`Medlemslistan uppdaterad: ${lista.length} personer i organisation ${ORG}.`);
  console.log(`${utan} saknar födelseår hos Eventor.`);
  db.stäng();
  process.exit(0);
}

if (finns('status')) {
  const alla = db.rå.prepare('SELECT id, namn FROM person WHERE organisation_id = ?').all(ORG);
  const klara = alla.filter((m) => behandlad(m.id));
  const aktiva = alla.filter((m) => behandlad(m.id) === 'aktiv');
  const fel = alla.filter((m) => behandlad(m.id) === 'fel');
  console.log(`${klara.length} av ${alla.length} medlemmar genomgångna.`);
  console.log(
    `${aktiva.length} aktiva profiler, ${klara.length - aktiva.length - fel.length} utan lopp sedan ${från}` +
      (fel.length ? `, ${fel.length} med fel` : '') + '.',
  );
  const kvar = nästaObehandlad();
  console.log(kvar ? `Nästa: ${kvar.namn}` : 'Alla medlemmar genomgångna.');
  db.stäng();
  process.exit(0);
}

let mål;
if (flagga('id')) {
  mål = lista.find((m) => m.id === Number(flagga('id')));
} else if (flagga('namn')) {
  const sökt = flagga('namn').toLowerCase();
  mål = lista.find((m) => m.namn.toLowerCase() === sökt) ?? lista.find((m) => m.namn.toLowerCase().includes(sökt));
} else {
  mål = nästaObehandlad();
}

if (!mål) {
  console.log('Ingen medlem att behandla — alla är genomgångna.');
  db.stäng();
  process.exit(0);
}

if (finns('alla') && !flagga('id') && !flagga('namn')) {
  // Hela listan i ett svep. Varje medlem behandlas och rapporteras för sig.
  let nästa = mål;
  let aktiva = 0;
  let inaktiva = 0;
  let fel = 0;
  while (nästa) {
    const { utfall } = await behandla(nästa);
    if (utfall === 'aktiv') aktiva += 1;
    else if (utfall === 'inaktiv') inaktiva += 1;
    else {
      fel += 1;
      // Markeras som 'fel' för att genomgången ska komma vidare. De tas inte om
      // automatiskt — kör om dem med --id när orsaken är utredd.
      markera(nästa.id, 'fel');
    }
    nästa = nästaObehandlad();
  }
  console.log(`\nGenomgången klar: ${aktiva} aktiva, ${inaktiva} utan lopp, ${fel} fel.`);
} else if (finns('tills-aktiv') && !flagga('id') && !flagga('namn')) {
  // Beta av dem utan lopp och stanna vid den första som faktiskt sprungit.
  let nästa = mål;
  while (nästa) {
    const { utfall } = await behandla(nästa);
    if (utfall === 'aktiv') break;
    nästa = nästaObehandlad();
  }
} else {
  await behandla(mål);
}

const kvar = lista.filter((m) => !behandlad(m.id)).length;
console.log(`Kvar: ${kvar} av ${lista.length} medlemmar. Spegeln har ${db.antalResultat()} resultat.`);
db.stäng();
