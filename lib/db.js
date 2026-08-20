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
  datum TEXT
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

CREATE INDEX IF NOT EXISTS idx_resultat_person ON resultat(person_id);
CREATE INDEX IF NOT EXISTS idx_resultat_klass ON resultat(race_id, klass_id);
CREATE INDEX IF NOT EXISTS idx_race_datum ON race(datum);
`;

export function öppnaDb(sökväg = './data/myorienteering.db') {
  if (sökväg !== ':memory:') mkdirSync(dirname(sökväg), { recursive: true });
  const db = new DatabaseSync(sökväg);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);

  const sats = (sql) => db.prepare(sql);

  const iOrganisation = sats('INSERT INTO organisation (id, namn) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn');
  const iPerson = sats('INSERT INTO person (id, namn, organisation_id) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn, organisation_id = COALESCE(excluded.organisation_id, person.organisation_id)');
  const iEvent = sats('INSERT INTO event (id, namn, arrangör, ändrad) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn, arrangör = excluded.arrangör, ändrad = excluded.ändrad');
  const iRace = sats('INSERT INTO race (id, event_id, namn, datum) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET namn = excluded.namn, datum = excluded.datum');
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
        iRace.run(lopp.race.id, lopp.event.id, lopp.race.namn ?? '', lopp.race.datum ?? null);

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
                  k.namn AS klass_namn, k.id AS klass_id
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
           HAVING datum IS NULL OR datum >= ?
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
