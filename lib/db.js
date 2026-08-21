// Den lokala spegeln (KRAV-1). All visning läser härifrån — aldrig direkt mot Eventor.
// node:sqlite ingår i Node 22+, så projektet slipper native-beroenden.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS organisation (
  id INTEGER PRIMARY KEY,
  namn TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS person (
  id INTEGER PRIMARY KEY,
  namn TEXT NOT NULL,
  organisation_id INTEGER REFERENCES organisation(id)
);

CREATE TABLE IF NOT EXISTS profil (
  person_id INTEGER PRIMARY KEY,
  namn TEXT NOT NULL,
  skapad TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS event (
  id INTEGER PRIMARY KEY,
  namn TEXT NOT NULL,
  arrangör TEXT,
  ändrad TEXT
);

CREATE TABLE IF NOT EXISTS race (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES event(id),
  namn TEXT,
  datum TEXT,
  nummer INTEGER NOT NULL DEFAULT 1,
  distans TEXT
);

CREATE TABLE IF NOT EXISTS klass (
  id INTEGER NOT NULL,
  event_id INTEGER NOT NULL REFERENCES event(id),
  namn TEXT NOT NULL,
  PRIMARY KEY (id, event_id)
);

CREATE TABLE IF NOT EXISTS resultat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  race_id INTEGER NOT NULL REFERENCES race(id),
  klass_id INTEGER NOT NULL,
  person_id INTEGER NOT NULL REFERENCES person(id),
  status TEXT,
  godkänd INTEGER NOT NULL DEFAULT 0,
  tid_sek INTEGER,
  placering INTEGER,
  starttid TEXT,
  måltid TEXT,
  källa TEXT NOT NULL,
  UNIQUE (race_id, klass_id, person_id)
);

CREATE TABLE IF NOT EXISTS split (
  resultat_id INTEGER NOT NULL REFERENCES resultat(id) ON DELETE CASCADE,
  ordning INTEGER NOT NULL,
  kontrollkod INTEGER,
  kumulativ_sek INTEGER,
  status TEXT,
  PRIMARY KEY (resultat_id, ordning)
);

CREATE TABLE IF NOT EXISTS anmälan (
  event_id INTEGER NOT NULL REFERENCES event(id),
  person_id INTEGER NOT NULL REFERENCES person(id),
  klass_namn TEXT,
  hämtad_vid TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (event_id, person_id)
);

CREATE TABLE IF NOT EXISTS följer (
  profil_person_id INTEGER NOT NULL,
  följd_person_id INTEGER NOT NULL,
  källa TEXT NOT NULL,
  skapad TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profil_person_id, följd_person_id)
);

CREATE TABLE IF NOT EXISTS synk_status (
  källa TEXT NOT NULL,
  nyckel TEXT NOT NULL,
  cursor TEXT,
  senaste_synk TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (källa, nyckel)
);

CREATE TABLE IF NOT EXISTS api_logg (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tidpunkt TEXT NOT NULL DEFAULT (datetime('now')),
  källa TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  http_status INTEGER,
  ms INTEGER
);

CREATE TABLE IF NOT EXISTS formaga (
  person_id INTEGER NOT NULL REFERENCES person(id),
  race_id INTEGER NOT NULL,
  klass_id INTEGER NOT NULL,
  datum TEXT,
  form REAL NOT NULL,
  antal_sträckor INTEGER NOT NULL,
  osäkerhet REAL,
  PRIMARY KEY (person_id, race_id, klass_id)
);

CREATE TABLE IF NOT EXISTS formaga_person (
  person_id INTEGER PRIMARY KEY REFERENCES person(id),
  alfa REAL NOT NULL,
  antal_lopp INTEGER NOT NULL,
  osäkerhet REAL
);

CREATE TABLE IF NOT EXISTS strack_svarighet (
  race_id INTEGER NOT NULL,
  klass_id INTEGER NOT NULL,
  nyckel TEXT NOT NULL,
  delta REAL NOT NULL,
  antal INTEGER NOT NULL,
  PRIMARY KEY (race_id, klass_id, nyckel)
);

CREATE TABLE IF NOT EXISTS modell_körning (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tidpunkt TEXT NOT NULL DEFAULT (datetime('now')),
  antal_lopp INTEGER,
  antal_löpare INTEGER,
  antal_sträckor INTEGER,
  lambda REAL,
  iterationer INTEGER,
  ms INTEGER
);

CREATE INDEX IF NOT EXISTS idx_resultat_person ON resultat(person_id);
CREATE INDEX IF NOT EXISTS idx_formaga_person ON formaga(person_id, datum);
CREATE INDEX IF NOT EXISTS idx_resultat_klass ON resultat(race_id, klass_id);
CREATE INDEX IF NOT EXISTS idx_race_datum ON race(datum);
`;

/**
 * Lägger till en kolumn om den saknas.
 *
 * Projektet har inget migrationsramverk: SCHEMA körs vid varje öppnaDb() och
 * CREATE TABLE IF NOT EXISTS rör aldrig en tabell som redan finns. En ny kolumn
 * måste därför läggas till separat, och det måste gå att göra om utan verkan.
 *
 * Kontrollen görs mot pragma_table_info i stället för att fånga "duplicate column
 * name" — annars sväljs andra fel på köpet. SQLite tillåter NOT NULL i ADD COLUMN
 * bara tillsammans med ett icke-null DEFAULT.
 */
export function säkerställKolumn(db, tabell, kolumn, definition) {
  const finns = db
    .prepare('SELECT name FROM pragma_table_info(?)')
    .all(tabell)
    .some((rad) => rad.name === kolumn);
  if (!finns) db.exec(`ALTER TABLE ${tabell} ADD COLUMN ${kolumn} ${definition}`);
}

export function öppnaDb(sökväg = './data/myorienteering.db') {
  if (sökväg !== ':memory:') mkdirSync(dirname(sökväg), { recursive: true });
  const db = new DatabaseSync(sökväg);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  säkerställKolumn(db, 'race', 'nummer', 'INTEGER NOT NULL DEFAULT 1');
  säkerställKolumn(db, 'race', 'distans', 'TEXT');

  const sats = (sql) => db.prepare(sql);

  const iOrganisation = sats('INSERT INTO organisation (id, namn) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn');
  const iPerson = sats('INSERT INTO person (id, namn, organisation_id) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn, organisation_id = COALESCE(excluded.organisation_id, person.organisation_id)');
  const iEvent = sats('INSERT INTO event (id, namn, arrangör, ändrad) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn, arrangör = excluded.arrangör, ändrad = excluded.ändrad');
  // distans skrivs med COALESCE: /results/person bär inte alltid WRSInfo, och en
  // om-synk får inte nolla en distans vi redan fyllt på via /events.
  const iRace = sats(`
    INSERT INTO race (id, event_id, namn, datum, nummer, distans) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      namn = excluded.namn, datum = excluded.datum, nummer = excluded.nummer,
      distans = COALESCE(excluded.distans, race.distans)`);
  const iKlass = sats('INSERT INTO klass (id, event_id, namn) VALUES (?, ?, ?) ON CONFLICT(id, event_id) DO UPDATE SET namn = excluded.namn');
  const iResultat = sats(`
    INSERT INTO resultat (race_id, klass_id, person_id, status, godkänd, tid_sek, placering, starttid, måltid, källa)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(race_id, klass_id, person_id) DO UPDATE SET
      status = excluded.status, godkänd = excluded.godkänd, tid_sek = excluded.tid_sek,
      placering = excluded.placering, starttid = excluded.starttid, måltid = excluded.måltid,
      källa = excluded.källa`);
  const hämtaResultatId = sats('SELECT id FROM resultat WHERE race_id = ? AND klass_id = ? AND person_id = ?');
  const rensaSplits = sats('DELETE FROM split WHERE resultat_id = ?');
  const iSplit = sats('INSERT INTO split (resultat_id, ordning, kontrollkod, kumulativ_sek, status) VALUES (?, ?, ?, ?, ?)');

  const radTillResultat = (rad) => ({
    person: { id: rad.person_id, namn: rad.person_namn, organisation: rad.organisation },
    tidSek: rad.tid_sek,
    placering: rad.placering,
    status: rad.status,
    godkänd: rad.godkänd === 1,
    starttid: rad.starttid,
    måltid: rad.måltid,
    splits: [],
  });

  const splitsFör = sats('SELECT ordning, kontrollkod, kumulativ_sek, status FROM split WHERE resultat_id = ? ORDER BY ordning');

  return {
    rå: db,

    sparaLopp(lopp, källa = 'eventor') {
      db.exec('BEGIN');
      try {
        iEvent.run(lopp.event.id, lopp.event.namn, lopp.event.arrangör ?? null, lopp.event.ändrad ?? null);
        iRace.run(lopp.race.id, lopp.event.id, lopp.race.namn ?? '', lopp.race.datum ?? null, lopp.race.nummer ?? 1, lopp.race.distans ?? null);

        for (const klass of lopp.klasser) {
          iKlass.run(klass.id, lopp.event.id, klass.namn);
          for (const r of klass.resultat) {
            if (!r.person?.id) continue;
            if (r.person.organisationId) iOrganisation.run(r.person.organisationId, r.person.organisation ?? '');
            iPerson.run(r.person.id, r.person.namn ?? '', r.person.organisationId ?? null);
            iResultat.run(
              lopp.race.id,
              klass.id,
              r.person.id,
              r.status ?? null,
              r.godkänd ? 1 : 0,
              r.tidSek ?? null,
              r.placering ?? null,
              r.starttid ?? null,
              r.måltid ?? null,
              källa,
            );
            const id = hämtaResultatId.get(lopp.race.id, klass.id, r.person.id).id;
            rensaSplits.run(id);
            for (const s of r.splits ?? []) {
              iSplit.run(id, s.ordning, s.kontrollkod ?? null, s.kumulativSek ?? null, s.status ?? null);
            }
          }
        }
        db.exec('COMMIT');
      } catch (fel) {
        db.exec('ROLLBACK');
        throw fel;
      }
    },

    antalResultat() {
      return db.prepare('SELECT COUNT(*) AS n FROM resultat').get().n;
    },

    resultatFörPerson(personId, { från = null, till = null } = {}) {
      const rader = db
        .prepare(
          `SELECT r.id, r.tid_sek, r.placering, r.status, r.godkänd, r.källa, r.starttid,
                  ra.datum, ra.id AS race_id, e.namn AS event_namn, e.id AS event_id,
                  k.namn AS klass_namn, k.id AS klass_id, ra.distans
           FROM resultat r
           JOIN race ra ON ra.id = r.race_id
           JOIN event e ON e.id = ra.event_id
           JOIN klass k ON k.id = r.klass_id AND k.event_id = e.id
           WHERE r.person_id = ?
             AND (? IS NULL OR ra.datum >= ?)
             AND (? IS NULL OR ra.datum <= ?)
           ORDER BY ra.datum DESC`,
        )
        .all(personId, från, från, till, till);
      return rader.map((rad) => ({
        resultatId: rad.id,
        eventId: rad.event_id,
        eventNamn: rad.event_namn,
        raceId: rad.race_id,
        klassId: rad.klass_id,
        klassNamn: rad.klass_namn,
        distans: rad.distans,
        datum: rad.datum,
        tidSek: rad.tid_sek,
        placering: rad.placering,
        status: rad.status,
        godkänd: rad.godkänd === 1,
        källa: rad.källa,
      }));
    },

    klassResultat(raceId, klassId) {
      const rader = db
        .prepare(
          `SELECT r.id, r.person_id, p.namn AS person_namn, o.namn AS organisation,
                  r.tid_sek, r.placering, r.status, r.godkänd, r.starttid, r.måltid
           FROM resultat r
           JOIN person p ON p.id = r.person_id
           LEFT JOIN organisation o ON o.id = p.organisation_id
           WHERE r.race_id = ? AND r.klass_id = ?
           ORDER BY COALESCE(r.placering, 9999), r.tid_sek`,
        )
        .all(raceId, klassId);

      return rader.map((rad) => {
        const resultat = radTillResultat(rad);
        resultat.splits = splitsFör.all(rad.id).map((s) => ({
          ordning: s.ordning,
          kontrollkod: s.kontrollkod,
          kumulativSek: s.kumulativ_sek,
          status: s.status,
        }));
        return resultat;
      });
    },

    /**
     * De (race, klass) modellen ska anpassas på: alla klasser där minst en profil
     * sprungit. Modellens sträcksvårighet är ändå definierad per klass, så klasser
     * ingen av oss sprungit tillför ingenting — och de är 82 % av spegeln.
     */
    klasserAttModellera({ minLöpare = 3 } = {}) {
      return db
        .prepare(
          `SELECT r.race_id, r.klass_id, ra.datum, COUNT(*) AS antal
           FROM resultat r
           JOIN race ra ON ra.id = r.race_id
           WHERE r.godkänd = 1
             AND EXISTS (
               SELECT 1 FROM resultat p
               WHERE p.race_id = r.race_id AND p.klass_id = r.klass_id
                 AND p.person_id IN (SELECT person_id FROM profil)
             )
           GROUP BY r.race_id, r.klass_id
           HAVING COUNT(*) >= ?
           ORDER BY ra.datum`,
        )
        .all(minLöpare)
        .map((rad) => ({
          raceId: rad.race_id,
          klassId: rad.klass_id,
          datum: rad.datum,
          antal: rad.antal,
          nyckel: `${rad.race_id}|${rad.klass_id}`,
        }));
    },

    /** Skriver om modellens utfall i sin helhet — en anpassning ersätter den förra. */
    sparaModell(modell, meta = {}) {
      const iForm = sats(
        `INSERT INTO formaga (person_id, race_id, klass_id, datum, form, antal_sträckor, osäkerhet)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(person_id, race_id, klass_id) DO UPDATE SET
           datum = excluded.datum, form = excluded.form,
           antal_sträckor = excluded.antal_sträckor, osäkerhet = excluded.osäkerhet`,
      );
      const iAlfa = sats(
        `INSERT INTO formaga_person (person_id, alfa, antal_lopp, osäkerhet) VALUES (?, ?, ?, ?)
         ON CONFLICT(person_id) DO UPDATE SET
           alfa = excluded.alfa, antal_lopp = excluded.antal_lopp, osäkerhet = excluded.osäkerhet`,
      );
      const iDelta = sats(
        `INSERT INTO strack_svarighet (race_id, klass_id, nyckel, delta, antal) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(race_id, klass_id, nyckel) DO UPDATE SET
           delta = excluded.delta, antal = excluded.antal`,
      );
      const dela = (nyckel) => nyckel.split('|').map(Number);

      db.exec('BEGIN');
      try {
        db.exec('DELETE FROM formaga');
        db.exec('DELETE FROM formaga_person');
        db.exec('DELETE FROM strack_svarighet');
        for (const f of modell.form) {
          const [raceId, klassId] = dela(f.loppNyckel);
          iForm.run(f.personId, raceId, klassId, f.datum, f.form, f.antalSträckor, f.osäkerhet);
        }
        for (const l of modell.löpare) {
          iAlfa.run(l.personId, l.alfa, l.antalLopp, l.osäkerhet);
        }
        for (const s of modell.sträckor) {
          const [raceId, klassId] = dela(s.loppNyckel);
          iDelta.run(raceId, klassId, s.nyckel, s.delta, s.antal);
        }
        sats(
          `INSERT INTO modell_körning (antal_lopp, antal_löpare, antal_sträckor, lambda, iterationer, ms)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          meta.antalLopp ?? null,
          modell.löpare.length,
          modell.sträckor.length,
          meta.lambda ?? null,
          meta.iterationer ?? null,
          meta.ms ?? null,
        );
        db.exec('COMMIT');
      } catch (fel) {
        db.exec('ROLLBACK');
        throw fel;
      }
    },

    /** Löparens formpunkter i tidsordning, med tävlingens namn för att kunna peka ut lopp. */
    förmågaFör(personId, { distans = null } = {}) {
      return db
        .prepare(
          `SELECT f.race_id, f.klass_id, f.datum, f.form, f.antal_sträckor, f.osäkerhet,
                  e.namn AS event_namn, k.namn AS klass_namn, ra.distans
           FROM formaga f
           JOIN race ra ON ra.id = f.race_id
           JOIN event e ON e.id = ra.event_id
           LEFT JOIN klass k ON k.id = f.klass_id AND k.event_id = e.id
           WHERE f.person_id = ?
             AND (? IS NULL OR ra.distans = ?)
           ORDER BY f.datum`,
        )
        .all(personId, distans, distans)
        .map((rad) => ({
          raceId: rad.race_id,
          klassId: rad.klass_id,
          klassNamn: rad.klass_namn,
          eventNamn: rad.event_namn,
          datum: rad.datum,
          form: rad.form,
          nivå: -rad.form,
          antalSträckor: rad.antal_sträckor,
          osäkerhet: rad.osäkerhet,
        }));
    },

    /**
     * Gallrar spegeln till det vi har ett ändamål för (KRAV-20).
     *
     * Behåller **hela** klasser där någon profil sprungit — analysen behöver
     * klasskamraternas tider för sin 25 %-referens, så att rensa bort andra löpare ur en
     * klass vi själva sprungit skulle förstöra analysen. Allt annat går bort, liksom de
     * personer som därefter inte förekommer någonstans.
     *
     * Profiler och följda konkurrenter behålls alltid: en följd person måste gå att visa
     * namnet på även om vi aldrig mött hen.
     *
     * Ordningen är styrd av främmandenycklarna — resultat före person, barn före förälder.
     * `split` faller med sitt resultat via ON DELETE CASCADE.
     */
    gallra({ torrkör = true } = {}) {
      // Utan profiler är "klasser en profil sprungit" tomt, och gallringen skulle radera
      // hela spegeln. Det är nästan säkert ett misstag och inte en önskan.
      const antalProfiler = db.prepare('SELECT COUNT(*) AS n FROM profil').get().n;
      if (antalProfiler === 0) {
        throw new Error('Gallring avbruten: det finns ingen profil, så allt skulle raderas.');
      }

      const BEHÅLL = `
        SELECT 1 FROM resultat p
        WHERE p.race_id = r.race_id AND p.klass_id = r.klass_id
          AND p.person_id IN (SELECT person_id FROM profil)`;
      const räkna = (sql) => db.prepare(sql).get().n;

      const utfall = {
        torrkör,
        behållnaKlasser: räkna(`
          SELECT COUNT(*) AS n FROM (
            SELECT race_id, klass_id FROM resultat r WHERE EXISTS (${BEHÅLL})
            GROUP BY race_id, klass_id)`),
        resultat: { borttagna: räkna(`SELECT COUNT(*) AS n FROM resultat r WHERE NOT EXISTS (${BEHÅLL})`) },
        splits: {
          borttagna: räkna(`
            SELECT COUNT(*) AS n FROM split s
            WHERE s.resultat_id IN (SELECT id FROM resultat r WHERE NOT EXISTS (${BEHÅLL}))`),
        },
      };

      // En person behålls om hen är profil, är följd, eller har ett resultat som blir kvar.
      const BEHÅLL_PERSON = `
        p.id IN (SELECT person_id FROM profil)
        OR p.id IN (SELECT följd_person_id FROM följer)
        OR EXISTS (SELECT 1 FROM resultat r WHERE r.person_id = p.id AND EXISTS (${BEHÅLL}))
        OR EXISTS (SELECT 1 FROM anmälan a WHERE a.person_id = p.id)`;
      utfall.personer = {
        borttagna: räkna(`SELECT COUNT(*) AS n FROM person p WHERE NOT (${BEHÅLL_PERSON})`),
      };

      if (torrkör) return utfall;

      db.exec('BEGIN');
      try {
        // Modelltabellerna först — de pekar på person och skulle annars blockera.
        db.exec(`DELETE FROM formaga WHERE person_id IN (SELECT p.id FROM person p WHERE NOT (${BEHÅLL_PERSON}))`);
        db.exec(`DELETE FROM formaga_person WHERE person_id IN (SELECT p.id FROM person p WHERE NOT (${BEHÅLL_PERSON}))`);
        db.exec(`DELETE FROM resultat AS r WHERE NOT EXISTS (${BEHÅLL})`);
        db.exec(`DELETE FROM person AS p WHERE NOT (${BEHÅLL_PERSON})`);
        // Sträcksvårighet för klasser som inte längre finns.
        db.exec(`DELETE FROM strack_svarighet WHERE NOT EXISTS (
          SELECT 1 FROM resultat r WHERE r.race_id = strack_svarighet.race_id
            AND r.klass_id = strack_svarighet.klass_id)`);
        db.exec(`DELETE FROM klass WHERE NOT EXISTS (
          SELECT 1 FROM resultat r JOIN race ra ON ra.id = r.race_id
          WHERE r.klass_id = klass.id AND ra.event_id = klass.event_id)`);
        // Racet bär tävlingens datum. För en tävling vi är anmälda till finns inga
        // resultat ännu, men skal-racet från synkaAnmälningar måste överleva — utan
        // det vet startsidan inte när tävlingen går, och en tävling som redan varit
        // blir liggande under "kommande" för alltid.
        db.exec(`DELETE FROM race WHERE NOT EXISTS (SELECT 1 FROM resultat r WHERE r.race_id = race.id)
          AND NOT EXISTS (SELECT 1 FROM anmälan a WHERE a.event_id = race.event_id)`);
        // Tävlingar vi är anmälda till behålls även utan resultat — de ska synas på startsidan.
        db.exec(`DELETE FROM event WHERE NOT EXISTS (SELECT 1 FROM race ra WHERE ra.event_id = event.id)
          AND NOT EXISTS (SELECT 1 FROM anmälan a WHERE a.event_id = event.id)`);
        db.exec('DELETE FROM organisation WHERE NOT EXISTS (SELECT 1 FROM person p WHERE p.organisation_id = organisation.id)');
        db.exec('COMMIT');
      } catch (fel) {
        db.exec('ROLLBACK');
        throw fel;
      }
      return utfall;
    },

    /**
     * Fyller på distansen i efterhand från /events. Rör bara race vi redan har —
     * listan från Eventor täcker hela landet, spegeln bara våra lopp.
     * @returns {number} antal uppdaterade rader
     */
    sättRaceDistans(poster) {
      const sats = db.prepare('UPDATE race SET distans = ? WHERE id = ? AND distans IS NULL');
      let n = 0;
      db.exec('BEGIN');
      try {
        for (const p of poster) n += sats.run(p.distans, p.raceId).changes;
        db.exec('COMMIT');
      } catch (fel) {
        db.exec('ROLLBACK');
        throw fel;
      }
      return n;
    },

    /** Månaderna där något lopp saknar distans, som `2026-03`. Driver backfillen. */
    månaderUtanDistans() {
      return db
        .prepare(
          `SELECT DISTINCT substr(datum, 1, 7) AS månad FROM race
            WHERE distans IS NULL AND datum IS NOT NULL ORDER BY månad`,
        )
        .all()
        .map((r) => r.månad);
    },

    senasteModellKörning() {
      return db.prepare('SELECT * FROM modell_körning ORDER BY id DESC LIMIT 1').get() ?? null;
    },

    sparaProfil(personId, namn) {
      db.prepare('INSERT INTO profil (person_id, namn) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET namn = excluded.namn').run(personId, namn);
    },

    profiler() {
      return db.prepare('SELECT person_id AS personId, namn FROM profil ORDER BY namn').all();
    },

    följ(profilId, personId, källa = 'manuell') {
      db.prepare('INSERT INTO följer (profil_person_id, följd_person_id, källa) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(profilId, personId, källa);
    },

    avfölj(profilId, personId) {
      db.prepare('DELETE FROM följer WHERE profil_person_id = ? AND följd_person_id = ?').run(profilId, personId);
    },

    följda(profilId) {
      return db
        .prepare(
          `SELECT f.följd_person_id AS personId, p.namn, o.namn AS organisation, f.källa
           FROM följer f
           JOIN person p ON p.id = f.följd_person_id
           LEFT JOIN organisation o ON o.id = p.organisation_id
           WHERE f.profil_person_id = ?
           ORDER BY p.namn`,
        )
        .all(profilId);
    },

    sparaAnmälan(eventId, personId, klassNamn) {
      db.prepare('INSERT INTO anmälan (event_id, person_id, klass_namn) VALUES (?, ?, ?) ON CONFLICT(event_id, person_id) DO UPDATE SET klass_namn = excluded.klass_namn').run(eventId, personId, klassNamn ?? null);
    },

    kommandeAnmälningar(personId, idag) {
      return db
        .prepare(
          `SELECT a.event_id AS eventId, e.namn AS eventNamn, e.arrangör, a.klass_namn AS klassNamn,
                  MIN(ra.datum) AS datum
           FROM anmälan a
           JOIN event e ON e.id = a.event_id
           LEFT JOIN race ra ON ra.event_id = e.id
           WHERE a.person_id = ?
           GROUP BY a.event_id
           HAVING datum >= ?
           ORDER BY datum`,
        )
        .all(personId, idag);
    },

    synkCursor(källa, nyckel) {
      return db.prepare('SELECT cursor FROM synk_status WHERE källa = ? AND nyckel = ?').get(källa, nyckel)?.cursor ?? null;
    },

    sättSynkCursor(källa, nyckel, cursor) {
      db.prepare(
        `INSERT INTO synk_status (källa, nyckel, cursor, senaste_synk) VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(källa, nyckel) DO UPDATE SET cursor = excluded.cursor, senaste_synk = datetime('now')`,
      ).run(källa, nyckel, cursor);
    },

    synkStatus() {
      return db.prepare('SELECT källa, nyckel, cursor, senaste_synk AS senasteSynk FROM synk_status ORDER BY senaste_synk DESC').all();
    },

    loggaApi(källa, endpoint, status, ms) {
      db.prepare('INSERT INTO api_logg (källa, endpoint, http_status, ms) VALUES (?, ?, ?, ?)').run(källa, endpoint, status ?? null, ms ?? null);
    },

    apiLogg(gräns = 50) {
      return db.prepare('SELECT tidpunkt, källa, endpoint, http_status AS status, ms FROM api_logg ORDER BY id DESC LIMIT ?').all(gräns);
    },

    stäng() {
      db.close();
    },
  };
}
