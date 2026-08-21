// Gallrar spegeln till det vi har ett ändamål för (KRAV-20).
// Kör: node tools/gallra.mjs            # torrkörning, visar bara vad som skulle hända
//      node tools/gallra.mjs --skarpt   # raderar på riktigt
//
// Uppgiftsminimering enligt art. 5.1 c. De drygt 200 000 resultat som tillhör klasser
// ingen av oss sprungit kom med på köpet — Eventor kan bara leverera en hel tävling åt
// gången, inte en enskild klass. Vi har inget ändamål för dem.
//
// Torrkörning är standard med flit. Det här är den enda operationen i projektet som
// förstör data, och den går inte att ångra utan backup.
import 'dotenv/config';
import { öppnaDb } from '../lib/db.js';

const skarpt = process.argv.includes('--skarpt');
const sökväg = `${process.env.DATA_DIR ?? './data'}/myorienteering.db`;
const db = öppnaDb(sökväg);

const före = {
  resultat: db.rå.prepare('SELECT COUNT(*) AS n FROM resultat').get().n,
  split: db.rå.prepare('SELECT COUNT(*) AS n FROM split').get().n,
  person: db.rå.prepare('SELECT COUNT(*) AS n FROM person').get().n,
};

console.log(`Spegel: ${sökväg}`);
console.log(`Före:  ${före.resultat} resultat, ${före.split} splits, ${före.person} personer\n`);

const utfall = db.gallra({ torrkör: !skarpt });

const andel = (n, av) => (av > 0 ? ` (${((n / av) * 100).toFixed(1)} %)` : '');
console.log(`Behålls: ${utfall.behållnaKlasser} klasser där en profil sprungit.`);
console.log(`Bort:    ${utfall.resultat.borttagna} resultat${andel(utfall.resultat.borttagna, före.resultat)}`);
console.log(`         ${utfall.splits.borttagna} splits${andel(utfall.splits.borttagna, före.split)}`);
console.log(`         ${utfall.personer.borttagna} personer${andel(utfall.personer.borttagna, före.person)}`);

if (!skarpt) {
  console.log('\nTorrkörning — ingenting raderat. Kör om med --skarpt när du tagit backup.');
  db.stäng();
  process.exit(0);
}

const efter = {
  resultat: db.rå.prepare('SELECT COUNT(*) AS n FROM resultat').get().n,
  split: db.rå.prepare('SELECT COUNT(*) AS n FROM split').get().n,
  person: db.rå.prepare('SELECT COUNT(*) AS n FROM person').get().n,
};
console.log(`\nEfter: ${efter.resultat} resultat, ${efter.split} splits, ${efter.person} personer`);

// SQLite lämnar utrymmet i filen tills det vakuumeras. Poängen med gallringen är delvis
// att uppgifterna faktiskt ska vara borta, inte bara oåtkomliga.
process.stdout.write('Vakuumerar… ');
const t = Date.now();
db.rå.exec('VACUUM');
console.log(`${Date.now() - t} ms`);

console.log('\nKör om modellen: node tools/modellera.mjs');
db.stäng();
