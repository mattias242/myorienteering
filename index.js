// Enda stället som läser miljövariabler och binder en port.
import 'dotenv/config';
import { createApp } from './server.js';
import { öppnaDb } from './lib/db.js';
import { skapaEventor } from './lib/eventor.js';

const port = Number(process.env.PORT ?? 3457);
const värd = process.env.HOST ?? '0.0.0.0';
const dataDir = process.env.DATA_DIR ?? './data';
const nyckel = process.env.EVENTOR_API_KEY;

const db = öppnaDb(`${dataDir}/myorienteering.db`);
const eventor = nyckel ? skapaEventor({ nyckel, db }) : null;

// Profiler kan sättas i miljön: MYO_PROFILER="121051:Mattias,197128:Hugo"
for (const post of (process.env.MYO_PROFILER ?? '').split(',').filter(Boolean)) {
  const [id, namn] = post.split(':');
  if (id && namn) db.sparaProfil(Number(id.trim()), namn.trim());
}

let organisationId = Number(process.env.EVENTOR_ORGANISATION ?? 0) || null;
if (eventor && !organisationId) {
  try {
    const org = await eventor.organisation();
    organisationId = org.id;
    console.log(`Eventor-nyckeln tillhör ${org.namn} (organisation ${org.id})`);
  } catch (fel) {
    console.warn(`Kunde inte slå upp organisationen: ${fel.message}`);
  }
}

const app = createApp({ db, eventor, organisationId });

const server = app.listen(port, värd, () => {
  const { port: p } = server.address();
  console.log(`MyOrienteering lyssnar på http://${värd}:${p}`);
  console.log(`Profiler: ${db.profiler().map((x) => x.namn).join(', ') || '(inga — lägg till i MYO_PROFILER)'}`);
  console.log(`Speglade resultat: ${db.antalResultat()}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => {
      db.stäng();
      process.exit(0);
    });
  });
}
