// JSON-API och statiska filer. createApp lyssnar inte själv — det gör index.js,
// och testerna startar den på port 0. Samma mönster som meos-receipt.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { analyseraKlass } from './lib/analys.js';
import {
  föreslåKonkurrenter,
  headToHead,
  trend,
  insikter,
  placeringarÖverTid,
  konkurrentprofiler,
  analyseradeLopp,
} from './lib/konkurrenter.js';
import { utveckling } from './lib/modell.js';
import { klunganalys, tidVunnenPåHängning } from './lib/klunga.js';
import { klubbstatistik } from './lib/klubb.js';
import { synkaProfil, synkaAnmälningar } from './lib/synk.js';
import { externaLänkar } from './lib/lankar.js';

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));

export function createApp({ db, eventor = null, organisationId = null, nu = () => new Date() }) {
  const app = express();
  app.use(express.json());
  app.use(express.static(PUBLIC));

  const idag = () => nu().toISOString().slice(0, 10);

  /** Eventors egna värden, som statuskoderna. Okänt värde tolkas som "alla". */
  const DISTANSER = new Set(['Sprint', 'Middle', 'Long']);
  const giltigDistans = (v) => (DISTANSER.has(v) ? v : null);
  const filtreraDistans = (lopp, distans) => (distans ? lopp.filter((l) => l.distans === distans) : lopp);
  const klassResultatFör = (raceId, klassId) => db.klassResultat(raceId, klassId);

  /** Profilens lopp i den form konkurrentlogiken vill ha dem. */
  const minaLopp = (personId) =>
    db.resultatFörPerson(personId).map((r) => ({ ...r, personId }));

  const svara = (res, arbete) => {
    try {
      res.json(arbete());
    } catch (fel) {
      res.status(500).json({ fel: fel.message });
    }
  };

  app.get('/api/health', (req, res) => res.json({ ok: true, resultat: db.antalResultat() }));

  app.get('/api/profiler', (req, res) => svara(res, () => db.profiler()));

  app.post('/api/profiler', (req, res) => {
    const { personId, namn } = req.body ?? {};
    if (!personId || !namn) return res.status(400).json({ fel: 'personId och namn krävs' });
    db.sparaProfil(Number(personId), String(namn));
    res.json({ ok: true });
  });

  app.get('/api/dashboard', (req, res) =>
    svara(res, () => {
      const personId = Number(req.query.profil);
      if (!personId) return { fel: 'profil krävs' };

      const lopp = db.resultatFörPerson(personId);
      const senaste = lopp.slice(0, 8).map((l) => {
        const klass = klassResultatFör(l.raceId, l.klassId);
        const analys = analyseraKlass(klass);
        const jag = analys.löpare.find((x) => x.personId === personId);
        return {
          ...l,
          antalIKlassen: klass.length,
          tillräckligtUnderlag: analys.tillräckligtUnderlag,
          antalBommar: jag?.antalBommar ?? null,
          tidsförlustSek: jag?.tidsförlustSek ?? null,
          felfriTidSek: jag?.felfriTidSek ?? null,
        };
      });

      return {
        profil: db.profiler().find((p) => p.personId === personId) ?? { personId, namn: `Person ${personId}` },
        kommande: db.kommandeAnmälningar(personId, idag()),
        senaste,
        antalResultat: lopp.length,
        följda: db.följda(personId).length,
      };
    }),
  );

  app.get('/api/tavling/:raceId/klass/:klassId/analys', (req, res) =>
    svara(res, () => {
      const raceId = Number(req.params.raceId);
      const klassId = Number(req.params.klassId);
      const tröskelSek = Number(req.query.troskelSek ?? 20);
      const tröskelProcent = Number(req.query.troskelProcent ?? 20);

      const klass = klassResultatFör(raceId, klassId);
      const analys = analyseraKlass(klass, { tröskelSek, tröskelProcent });
      // eventId, etappnummer och källa används bara för att bygga de externa
      // länkarna (KRAV-21) och plockas därför ur meta innan resten skickas ut.
      const { eventId, raceNummer, källa, ...meta } =
        db
          .rå.prepare(
            `SELECT e.id AS eventId, e.namn AS eventNamn, ra.datum, ra.nummer AS raceNummer,
                    k.namn AS klassNamn,
                    (SELECT r.källa FROM resultat r
                      WHERE r.race_id = ra.id AND r.klass_id = k.id LIMIT 1) AS källa
             FROM race ra JOIN event e ON e.id = ra.event_id
             JOIN klass k ON k.event_id = e.id AND k.id = ?
             WHERE ra.id = ?`,
          )
          .get(klassId, raceId) ?? {};

      const profiler = db.profiler().map((p) => p.personId);
      const följda = new Set(profiler.flatMap((p) => db.följda(p).map((f) => f.personId)));

      // Klunganalysen kräver absoluta klockslag och är därför en egen körning.
      const klunga = klunganalys(klass);
      const referens = new Map(analys.sträckor.map((s) => [s.nyckel, s.medel25Sek]));
      const perPerson = new Map(klunga.löpare.map((l) => [l.personId, l]));

      // Tilldelade starttider ligger på hel minut. Är de flesta det bygger analysen
      // på antagandet att alla startade på sin tid, och det ska vyn kunna säga.
      const hela = klass.filter((r) => r.starttid?.endsWith(':00')).length;
      const medStarttid = klass.filter((r) => r.starttid).length;

      return {
        ...meta,
        raceId,
        klassId,
        länkar: externaLänkar({ eventId, raceId, klassId, raceNummer, källa }),
        ...analys,
        klunga: {
          antalMätbara: klunga.antalMätbara,
          antalUtanStarttid: klunga.antalUtanStarttid,
          tilldeladStart: medStarttid > 0 && hela / medStarttid > 0.8,
        },
        löpare: analys.löpare.map((l) => {
          const k = perPerson.get(l.personId);
          return {
            ...l,
            ärProfil: profiler.includes(l.personId),
            ärFöljd: följda.has(l.personId),
            dragIndex: k?.dragIndex ?? null,
            hängIndex: k?.hängIndex ?? null,
            klungIndex: k?.klungIndex ?? null,
            klungSträckor: k?.sträckor ?? [],
            tidVunnenPåHängning: k?.mätbar ? tidVunnenPåHängning(k, referens) : null,
          };
        }),
      };
    }),
  );

  app.get('/api/person/:id/trend', (req, res) =>
    svara(res, () => {
      const personId = Number(req.params.id);
      const distans = giltigDistans(req.query.distans);
      // En genomgång, tre svar. Tidigare gjorde varje funktion sin egen — samma
      // klassanalys tre gånger per lopp, och 1,3 sekunder för en profil med 153 lopp.
      const analyserade = analyseradeLopp(
        filtreraDistans(minaLopp(personId), distans),
        klassResultatFör,
        personId,
      );
      return {
        personId,
        distans,
        trend: trend(analyserade),
        insikter: insikter(analyserade),
        placeringar: placeringarÖverTid(analyserade),
      };
    }),
  );

  // Utvecklingen läses ur modellens sparade utfall, aldrig genom att anpassa på plats.
  // Anpassningen är ett batchjobb (tools/modellera.mjs) av samma skäl som synken är det.
  app.get('/api/person/:id/utveckling', (req, res) =>
    svara(res, () => {
      const personId = Number(req.params.id);
      // Modellen anpassas på alla lopp samtidigt — filtret väljer bara vilka av
      // dess punkter som visas, den räknas aldrig om per distans.
      const distans = giltigDistans(req.query.distans);
      const punkter = db.förmågaFör(personId, { distans });
      const u = utveckling({ form: punkter.map((p) => ({ ...p, personId })) }, personId);
      const körning = db.senasteModellKörning();
      return {
        personId,
        distans,
        ...u,
        // Punkterna bär tävlingens namn, som utveckling() inte känner till.
        punkter: u.punkter.map((p, i) => ({ ...p, eventNamn: punkter[i]?.eventNamn ?? null, klassNamn: punkter[i]?.klassNamn ?? null })),
        modellKörd: körning?.tidpunkt ?? null,
      };
    }),
  );

  app.get('/api/person/:id/headtohead/:motId', (req, res) =>
    svara(res, () => {
      const personId = Number(req.params.id);
      const lopp = filtreraDistans(minaLopp(personId), giltigDistans(req.query.distans));
      return headToHead(lopp, klassResultatFör, personId, Number(req.params.motId));
    }),
  );

  app.get('/api/foljer', (req, res) =>
    svara(res, () => {
      const personId = Number(req.query.profil);
      const distans = giltigDistans(req.query.distans);
      const lopp = filtreraDistans(minaLopp(personId), distans);
      const följda = db.följda(personId);
      const följdaId = new Set(följda.map((d) => d.personId));

      return {
        distans,
        antalLopp: lopp.length,
        följda,
        förslag: föreslåKonkurrenter(lopp, klassResultatFör, { nu: nu() }).filter(
          (f) => !följdaId.has(f.personId),
        ),
        // Bubblorna bär både följda och förslag: diagrammet ska visa var de man
        // redan följer ligger, annars går det inte att välja nästa med urskiljning.
        bubblor: konkurrentprofiler(lopp, klassResultatFör, personId, {
          nu: nu(),
          behåll: följdaId,
        }).map((b) => ({
          ...b,
          följd: följdaId.has(b.personId),
        })),
      };
    }),
  );

  app.post('/api/foljer', (req, res) => {
    const { profil, personId, källa } = req.body ?? {};
    if (!profil || !personId) return res.status(400).json({ fel: 'profil och personId krävs' });
    db.följ(Number(profil), Number(personId), källa ?? 'manuell');
    res.json({ ok: true });
  });

  app.delete('/api/foljer', (req, res) => {
    const { profil, personId } = req.body ?? {};
    if (!profil || !personId) return res.status(400).json({ fel: 'profil och personId krävs' });
    db.avfölj(Number(profil), Number(personId));
    res.json({ ok: true });
  });

  // --- Stafett (KRAV-23) ---------------------------------------------------
  // Egna routes och inte en flagga på tävlingsvyn: en stafett är ett lags resultat
  // där löparens del är en sträcka av flera, och den kan inte bomanalyseras
  // eftersom banorna är gafflade (KRAV-24). Att tränga in den i /api/tavling hade
  // krävt att varje mått där fick ett undantag.
  app.get('/api/stafetter', (req, res) =>
    svara(res, () => {
      const personId = Number(req.query.profil);
      if (!personId) return { fel: 'profil krävs' };
      return { personId, stafetter: db.stafetterFörPerson(personId) };
    }),
  );

  app.get('/api/stafett/:raceId/klass/:klassId', (req, res) =>
    svara(res, () => {
      const raceId = Number(req.params.raceId);
      const klassId = Number(req.params.klassId);
      const meta =
        db
          .rå.prepare(
            `SELECT e.id AS eventId, e.namn AS eventNamn, ra.datum, ra.nummer AS raceNummer,
                    k.namn AS klassNamn
               FROM race ra JOIN event e ON e.id = ra.event_id
               JOIN klass k ON k.event_id = e.id AND k.id = ?
              WHERE ra.id = ?`,
          )
          .get(klassId, raceId) ?? {};
      const { eventId, raceNummer, ...utan } = meta;
      return {
        ...utan,
        raceId,
        klassId,
        länkar: externaLänkar({ eventId, raceId, klassId, raceNummer, källa: 'eventor' }),
        lag: db.lagResultat(raceId, klassId),
      };
    }),
  );

  // Klubbens sammansättning (KRAV-25). Organisationen tas ur konfigurationen,
  // inte ur adressen: vyn handlar om den egna klubben, inte om vilken som helst.
  app.get('/api/klubb', (req, res) =>
    svara(res, () => {
      if (!organisationId) return { fel: 'ingen klubb konfigurerad' };
      return klubbstatistik(db, organisationId, { nu: nu() });
    }),
  );

  app.get('/api/synkstatus', (req, res) =>
    svara(res, () => ({ status: db.synkStatus(), senasteAnrop: db.apiLogg(10) })),
  );

  app.post('/api/synk', async (req, res) => {
    if (!eventor) return res.status(503).json({ fel: 'Eventor-klient saknas — sätt EVENTOR_API_KEY' });
    try {
      const profiler = db.profiler();
      const utfall = [];
      for (const p of profiler) {
        utfall.push({ namn: p.namn, ...(await synkaProfil(db, eventor, p.personId, { nu: nu() })) });
      }
      let anmälningar = null;
      if (organisationId) {
        anmälningar = await synkaAnmälningar(db, eventor, organisationId, { nu: nu() });
      }
      res.json({ ok: true, profiler: utfall, anmälningar });
    } catch (fel) {
      res.status(502).json({ fel: fel.message });
    }
  });

  return app;
}
