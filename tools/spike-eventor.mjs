// M0-spike: prövar antagandena i planen mot skarpa API:er innan arkitekturen låses.
// Huvudfrågan: fungerar /results/person med sträcktider, och för personer utanför egna klubben?
// Kör: node tools/spike-eventor.mjs
import 'dotenv/config';
import { writeFile, mkdir } from 'node:fs/promises';

const EVENTOR = 'https://eventor.orientering.se/api';
const WINSPLITS = 'http://obasen.orientering.se/winsplits/api';
const nyckel = process.env.EVENTOR_API_KEY;
const utkatalog = new URL('../data/spike/', import.meta.url);

if (!nyckel) {
  console.error('EVENTOR_API_KEY saknas i .env');
  process.exit(1);
}

async function eventor(sökväg) {
  const start = Date.now();
  const svar = await fetch(`${EVENTOR}${sökväg}`, { headers: { ApiKey: nyckel } });
  const text = await svar.text();
  console.log(`  ${svar.status} ${sökväg} (${text.length} tecken, ${Date.now() - start} ms)`);
  return { status: svar.status, text };
}

async function winsplits(sökväg) {
  const start = Date.now();
  const svar = await fetch(`${WINSPLITS}${sökväg}`);
  const text = await svar.text();
  console.log(`  ${svar.status} ${sökväg} (${text.length} tecken, ${Date.now() - start} ms)`);
  return { status: svar.status, text };
}

async function spara(namn, text) {
  await mkdir(utkatalog, { recursive: true });
  await writeFile(new URL(namn, utkatalog), text);
}

function plocka(text, tagg) {
  const träffar = [...text.matchAll(new RegExp(`<${tagg}[^>]*>([^<]*)</${tagg}>`, 'g'))];
  return träffar.map((t) => t[1]);
}

console.log('\n=== 1. Nyckelns organisation ===');
const org = await eventor('/organisation/apiKey');
await spara('organisation.xml', org.text);
const orgId = plocka(org.text, 'OrganisationId')[0] ?? plocka(org.text, 'Id')[0];
console.log(`  Organisation: ${plocka(org.text, 'Name')[0]} (id ${orgId})`);

console.log('\n=== 2. Klubbens medlemmar (för att hitta person-id) ===');
const medlemmar = await eventor(`/persons/organisations/${orgId}`);
await spara('medlemmar.xml', medlemmar.text);
const personBlock = [...medlemmar.text.matchAll(/<Person\b[\s\S]*?<\/Person>/g)].map((m) => m[0]);
console.log(`  ${personBlock.length} medlemmar`);
const wahlberg = personBlock.filter((p) => /Wahlberg/i.test(p));
for (const p of wahlberg) {
  const given = plocka(p, 'Given')[0];
  const family = plocka(p, 'Family')[0];
  const id = plocka(p, 'PersonId')[0];
  console.log(`  → ${given} ${family}: personId ${id}`);
}

// Person-id att testa med: i första hand Mattias, annars första medlemmen.
const mittId =
  plocka(wahlberg.find((p) => /Mattias/i.test(p)) ?? wahlberg[0] ?? personBlock[0] ?? '', 'PersonId')[0];
console.log(`  Testar vidare med personId ${mittId}`);

console.log('\n=== 3. HUVUDFRÅGAN: /results/person med sträcktider ===');
const mina = await eventor(
  `/results/person?personId=${mittId}&fromDate=2025-01-01&toDate=2026-08-21&includeSplitTimes=true`,
);
await spara('resultat-person.xml', mina.text);
const listor = [...mina.text.matchAll(/<ResultList\b/g)].length;
const splits = [...mina.text.matchAll(/<SplitTime\b/g)].length;
console.log(`  ${listor} resultatlistor, ${splits} sträcktider totalt`);
if (mina.status === 200 && listor === 0) console.log('  ⚠ Tomt svar — kontrollera person-id och datumintervall');

console.log('\n=== 4. Kommande anmälningar för klubben ===');
const idag = new Date().toISOString().slice(0, 10);
const anm = await eventor(
  `/entries?organisationIds=${orgId}&fromEventDate=${idag}&includePersonElement=true&includeEventElement=true`,
);
await spara('anmalningar.xml', anm.text);
console.log(`  ${[...anm.text.matchAll(/<Entry\b/g)].length} anmälningar framåt i tiden`);

console.log('\n=== 5. WinSplits: öppet API ===');
const wsEvents = await winsplits('/events?from=2026-08-01&to=2026-08-21&country=SWE');
await spara('winsplits-events.xml', wsEvents.text);
const wsIds = plocka(wsEvents.text, 'Id');
console.log(`  ${[...wsEvents.text.matchAll(/<Event\b/g)].length} tävlingar, eventor-referenser: ${
  [...wsEvents.text.matchAll(/eventor:/g)].length
}`);

if (wsIds.length) {
  const wsId = wsIds[0];
  const klasser = await winsplits(`/events/${wsId}/classes`);
  await spara('winsplits-klasser.xml', klasser.text);
  const klassId = plocka(klasser.text, 'Id')[0];
  if (klassId) {
    const res = await winsplits(`/events/${wsId}/classes/${klassId}/resultlist/xml`);
    await spara('winsplits-resultat.xml', res.text);
    console.log(`  Resultatlista klass ${klassId}: ${[...res.text.matchAll(/<SplitTime\b/g)].length} sträcktider`);
  }
}

console.log(`\nSvaren sparade i ${utkatalog.pathname}`);
