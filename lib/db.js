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
  organisation_id INTEGER REFERENCES organisation(id),
  -- Fylls BARA för den egna klubbens medlemmar, ur medlemslistan (KRAV-25).
  -- Eventor lämnar ändå bara året. Resultatparsningen får aldrig skriva hit:
  -- spegeln har ingen anledning att veta åldern på 30 000 främmande löpare (KRAV-15).
  födelseår INTEGER,
  kön TEXT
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

CREATE TABLE IF NOT EXISTS lag (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  race_id INTEGER NOT NULL REFERENCES race(id),
  klass_id INTEGER NOT NULL,
  -- Nyckeln är lagnamn plus nummerlapp: samma lagnamn förekommer två gånger i en
  -- klass när ett lag ströks och ett annat startade under samma namn (KRAV-23).
  nyckel TEXT NOT NULL,
  namn TEXT NOT NULL,
  bibnummer TEXT,
  organisation_id INTEGER,
  tid_sek INTEGER,
  placering INTEGER,
  status TEXT,
  UNIQUE (race_id, klass_id, nyckel)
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
  lag_id INTEGER REFERENCES lag(id),
  stafettsträcka INTEGER,
  stafettsträcka_ordning INTEGER,
  -- Lagets läge EFTER växeln, som Eventor själv räknat ut. Bär stafettens egen
  -- berättelse: var laget låg vid varje växling (KRAV-23).
  lagplacering_efter INTEGER,
  lagtid_efter_sek INTEGER
  -- Unikhetsnyckeln ligger i idx_resultat_nyckel nedan, inte som tabellvillkor:
  -- SQLite tillåter inte uttryck i UNIQUE-villkor, och nyckeln behöver COALESCE.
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

-- Ett resultat identifieras av tävling, klass, person — och för stafett även av lag
-- och stafettsträcka (KRAV-2, KRAV-23). Saxade lag betyder att samma person bär
-- sträcka 1 och 3 i samma lag, vilket det gamla villkoret gjorde omöjligt.
-- COALESCE behövs eftersom NULL aldrig är lika med NULL i ett unikt index: utan det
-- hade individuella resultat sluppit nyckeln helt och dubbletter kunnat uppstå.
CREATE TABLE IF NOT EXISTS medlemskap (
  nyckel TEXT NOT NULL,
  födelseår INTEGER,
  namn TEXT NOT NULL,
  kön TEXT,
  medlemstyp TEXT,
  person_id INTEGER,
  importerad TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (nyckel, födelseår)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_resultat_nyckel
  ON resultat(race_id, klass_id, person_id, COALESCE(lag_id, 0), COALESCE(stafettsträcka, 0));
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

/**
 * Byter det gamla unikhetsvillkoret på `resultat` mot idx_resultat_nyckel.
 *
 * Villkoret `UNIQUE (race_id, klass_id, person_id)` låg som tabellvillkor, och
 * SQLite kan varken ändra eller släppa ett sådant — tabellen måste byggas om.
 * Det gamla villkoret gjorde saxade stafettlag omöjliga: samma person på sträcka
 * 1 och 3 i samma lag krockade, och den andra raden skrev tyst över den första.
 *
 * Idempotent: känns det gamla auto-indexet inte igen görs ingenting. Körs innan
 * SCHEMA, så att indexet i SCHEMA kan skapas på den ombyggda tabellen.
 */
export function säkerställResultatnyckel(db) {
  const finnsTabell = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'resultat'")
    .all().length > 0;
  if (!finnsTabell) return false;

  // Ett tabellvillkor ger ett autoindex med origin 'u'. Vårt eget heter något.
  const gammalt = db
    .prepare('SELECT name, origin FROM pragma_index_list(?)')
    .all('resultat')
    .filter((i) => i.origin === 'u');
  if (gammalt.length === 0) return false;

  const kolumner = db.prepare('SELECT name FROM pragma_table_info(?)').all('resultat').map((r) => r.name);
  const gemensamma = kolumner.filter((k) => k !== 'lag_id' && k !== 'stafettsträcka').join(', ');

  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE resultat_ny (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      race_id INTEGER NOT NULL,
      klass_id INTEGER NOT NULL,
      person_id INTEGER NOT NULL,
      status TEXT,
      godkänd INTEGER NOT NULL DEFAULT 0,
      tid_sek INTEGER,
      placering INTEGER,
      starttid TEXT,
      måltid TEXT,
      källa TEXT NOT NULL,
      lag_id INTEGER,
      stafettsträcka INTEGER
    )`);
    db.exec(`INSERT INTO resultat_ny (${gemensamma}) SELECT ${gemensamma} FROM resultat`);
    db.exec('DROP TABLE resultat');
    db.exec('ALTER TABLE resultat_ny RENAME TO resultat');
    db.exec('COMMIT');
  } catch (fel) {
    db.exec('ROLLBACK');
    throw fel;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  return true;
}

/**
 * Nollar negativa tider som redan hunnit sparas.
 *
 * lib/tid.js avvisar dem numera, men rättningen gäller bara ny tolkning — i en
 * skarp spegel låg 236 kumulativa splits och 25 sluttider negativa sedan 2022, och
 * de hade blivit kvar tills varje lopp synkats om. En varaktighet kan inte vara
 * negativ; sträcktider räknade ur den blir nonsens och skulle ha analyserats.
 * @returns {number} antal rader som städades
 */
export function städaNegativaTider(db) {
  const finns = (tabell) =>
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").all(tabell).length > 0;
  let n = 0;
  if (finns('resultat')) n += db.prepare('UPDATE resultat SET tid_sek = NULL WHERE tid_sek < 0').run().changes;
  if (finns('split')) n += db.prepare('UPDATE split SET kumulativ_sek = NULL WHERE kumulativ_sek < 0').run().changes;
  return n;
}

export function öppnaDb(sökväg = './data/myorienteering.db') {
  if (sökväg !== ':memory:') mkdirSync(dirname(sökväg), { recursive: true });
  const db = new DatabaseSync(sökväg);
  db.exec('PRAGMA foreign_keys = ON');
  // Före SCHEMA: det nya unika indexet kan inte skapas medan det gamla
  // tabellvillkoret finns kvar på en databas från före stafettstödet.
  säkerställResultatnyckel(db);
  db.exec(SCHEMA);
  säkerställKolumn(db, 'race', 'nummer', 'INTEGER NOT NULL DEFAULT 1');
  säkerställKolumn(db, 'race', 'distans', 'TEXT');
  säkerställKolumn(db, 'resultat', 'stafettsträcka_ordning', 'INTEGER');
  säkerställKolumn(db, 'resultat', 'lagplacering_efter', 'INTEGER');
  säkerställKolumn(db, 'resultat', 'lagtid_efter_sek', 'INTEGER');
  säkerställKolumn(db, 'person', 'födelseår', 'INTEGER');
  säkerställKolumn(db, 'person', 'kön', 'TEXT');
  städaNegativaTider(db);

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
  // Konfliktmålet måste vara exakt uttrycken i idx_resultat_nyckel, annars hittar
  // SQLite inget index att göra upsert mot.
  const iResultat = sats(`
    INSERT INTO resultat (race_id, klass_id, person_id, status, godkänd, tid_sek, placering,
                          starttid, måltid, källa, lag_id, stafettsträcka, stafettsträcka_ordning,
                          lagplacering_efter, lagtid_efter_sek)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(race_id, klass_id, person_id, COALESCE(lag_id, 0), COALESCE(stafettsträcka, 0))
    DO UPDATE SET
      status = excluded.status, godkänd = excluded.godkänd, tid_sek = excluded.tid_sek,
      placering = excluded.placering, starttid = excluded.starttid, måltid = excluded.måltid,
      källa = excluded.källa, lag_id = excluded.lag_id,
      stafettsträcka_ordning = excluded.stafettsträcka_ordning,
      lagplacering_efter = excluded.lagplacering_efter,
      lagtid_efter_sek = excluded.lagtid_efter_sek`);
  const hämtaResultatId = sats(`
    SELECT id FROM resultat
     WHERE race_id = ? AND klass_id = ? AND person_id = ?
       AND COALESCE(stafettsträcka, 0) = COALESCE(?, 0)`);
  const iLag = sats(`
    INSERT INTO lag (race_id, klass_id, nyckel, namn, bibnummer, organisation_id, tid_sek, placering, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(race_id, klass_id, nyckel) DO UPDATE SET
      namn = excluded.namn, bibnummer = excluded.bibnummer,
      organisation_id = excluded.organisation_id, tid_sek = excluded.tid_sek,
      placering = excluded.placering, status = excluded.status`);
  const hämtaLagId = sats('SELECT id FROM lag WHERE race_id = ? AND klass_id = ? AND nyckel = ?');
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

          // Lagen först: resultatraderna pekar på dem. Laget identifieras av sitt
          // namn och inte av klubben — kombinationslag över klubbgränser är vanliga.
          const lagId = new Map();
          for (const l of klass.lag ?? []) {
            const nyckel = l.nyckel ?? l.namn;
            iLag.run(
              lopp.race.id, klass.id, nyckel, l.namn, l.bibnummer ?? null,
              l.organisationId ?? null, l.tidSek ?? null, l.placering ?? null, l.status ?? null,
            );
            lagId.set(nyckel, hämtaLagId.get(lopp.race.id, klass.id, nyckel).id);
          }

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
              r.lagNyckel || r.lagNamn ? (lagId.get(r.lagNyckel ?? r.lagNamn) ?? null) : null,
              r.stafettsträcka ?? null,
              r.stafettsträckaOrdning ?? null,
              r.lagplaceringEfter ?? null,
              r.lagtidEfterSek ?? null,
            );
            const id = hämtaResultatId.get(
              lopp.race.id, klass.id, r.person.id, r.stafettsträcka ?? null,
            ).id;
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

    /**
     * Personens lopp, nyast först.
     *
     * Stafettsträckor utelämnas som standard. De hör hemma i stafettvyn, inte i
     * loppistan: analysen kan inte ge dem underlag (KRAV-24), så de skulle visas
     * som "för litet underlag" och länka till en tom sträcktidstabell — det ser ut
     * som en misslyckad analys i stället för som en stafett. `inkluderaLag` finns
     * för den som faktiskt vill ha dem.
     */
    resultatFörPerson(personId, { från = null, till = null, inkluderaLag = false } = {}) {
      const rader = db
        .prepare(
          `SELECT r.id, r.tid_sek, r.placering, r.status, r.godkänd, r.källa, r.starttid,
                  ra.datum, ra.id AS race_id, e.namn AS event_namn, e.id AS event_id,
                  k.namn AS klass_namn, k.id AS klass_id, ra.distans,
                  r.lag_id, r.stafettsträcka
           FROM resultat r
           JOIN race ra ON ra.id = r.race_id
           JOIN event e ON e.id = ra.event_id
           JOIN klass k ON k.id = r.klass_id AND k.event_id = e.id
           WHERE r.person_id = ?
             AND (? OR r.lag_id IS NULL)
             AND (? IS NULL OR ra.datum >= ?)
             AND (? IS NULL OR ra.datum <= ?)
           ORDER BY ra.datum DESC`,
        )
        .all(personId, inkluderaLag ? 1 : 0, från, från, till, till);
      return rader.map((rad) => ({
        resultatId: rad.id,
        eventId: rad.event_id,
        eventNamn: rad.event_namn,
        raceId: rad.race_id,
        klassId: rad.klass_id,
        klassNamn: rad.klass_namn,
        distans: rad.distans,
        lagId: rad.lag_id,
        stafettsträcka: rad.stafettsträcka,
        datum: rad.datum,
        tidSek: rad.tid_sek,
        placering: rad.placering,
        status: rad.status,
        godkänd: rad.godkänd === 1,
        källa: rad.källa,
      }));
    },

    /**
     * Klassens individuella resultat, i den form analysen vill ha dem.
     *
     * `lag_id IS NULL` är inte en detalj: stafettbanor är gafflade, och
     * `analyseraKlass` förutsätter att alla sprungit samma bana. Släpps lagsträckor
     * in blir bomanalysen tyst fel i stället för utebliven (KRAV-24). Lagens
     * sträckor läses med lagResultat().
     */
    klassResultat(raceId, klassId) {
      const rader = db
        .prepare(
          `SELECT r.id, r.person_id, p.namn AS person_namn, o.namn AS organisation,
                  r.tid_sek, r.placering, r.status, r.godkänd, r.starttid, r.måltid
           FROM resultat r
           JOIN person p ON p.id = r.person_id
           LEFT JOIN organisation o ON o.id = p.organisation_id
           WHERE r.race_id = ? AND r.klass_id = ? AND r.lag_id IS NULL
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

    /**
     * Hur många resultat klassen har speglade — lagsträckor inräknade.
     *
     * Synken använder den för att avgöra om en tävling redan är hämtad.
     * `klassResultat` duger inte: den filtrerar bort lagrader (KRAV-24), så en
     * fullt speglad stafett hade sett tom ut och hämtats om vid varje synk, för
     * alltid. Det är precis den sortens tysta trafik KRAV-1 finns för att hindra.
     */
    antalIKlassen(raceId, klassId) {
      return db
        .prepare('SELECT COUNT(*) AS n FROM resultat WHERE race_id = ? AND klass_id = ?')
        .get(raceId, klassId).n;
    },

    /**
     * Tävlingar som har lag men saknar något av de fält som tillkommit efter
     * speglingen — sträckans ordning eller växlingsplaceringen.
     *
     * Växlingsplaceringen krävs bara av lag som **själva** fullföljde. En sträcka
     * med status OK i ett felstämplat lag har ingen placering, och det är korrekt:
     * ett diskat lag har ingen. Utan den avgränsningen listade backfillen 23
     * tävlingar som ofullständiga varje gång, hur många gånger den än kördes.
     *
     * Den krävs inte heller av parallella sträckor: vid en växling med flera
     * samtidiga löpare definieras lagets placering en gång, på den första. Av 895
     * saknade placeringar i ett godkänt lag låg 894 på ordning 2 eller 3, och den
     * enda kvarvarande var en sträcka utan tid — utan tid finns ingen växling.
     * Driver backfillen: en vanlig synk hoppar över redan speglade tävlingar, så
     * ett nytt fält fylls aldrig i av sig självt.
     */
    stafettEventUtanOrdning() {
      return db
        .prepare(
          `SELECT DISTINCT ra.event_id AS eventId
             FROM lag l
             JOIN race ra ON ra.id = l.race_id
             JOIN resultat r ON r.lag_id = l.id
            WHERE r.stafettsträcka_ordning IS NULL
               OR (r.godkänd = 1 AND l.status IN ('OK', 'Finished')
                   AND COALESCE(r.stafettsträcka_ordning, 1) = 1
                   AND r.tid_sek IS NOT NULL
                   AND r.lagplacering_efter IS NULL)
            ORDER BY ra.event_id`,
        )
        .all()
        .map((r) => r.eventId);
    },

    /**
     * Löparens stafetter, nyast först — hens egna sträckor plus lagets utfall.
     *
     * Motsvarigheten till resultatFörPerson för stafett, och skild från den med
     * flit: ett lopp i loppistan är en individuell prestation med bomanalys, medan
     * en stafett är ett lags resultat där löparens del är en sträcka av flera.
     */
    stafetterFörPerson(personId) {
      const lagen = db
        .prepare(
          `SELECT DISTINCT l.id, l.namn, l.bibnummer, l.tid_sek, l.placering, l.status,
                  ra.id AS race_id, ra.datum, e.id AS event_id, e.namn AS event_namn,
                  l.klass_id, k.namn AS klass_namn
             FROM lag l
             JOIN resultat r ON r.lag_id = l.id AND r.person_id = ?
             JOIN race ra ON ra.id = l.race_id
             JOIN event e ON e.id = ra.event_id
             LEFT JOIN klass k ON k.id = l.klass_id AND k.event_id = e.id
            ORDER BY ra.datum DESC`,
        )
        .all(personId);

      const mina = db.prepare(
        `SELECT stafettsträcka, stafettsträcka_ordning, tid_sek, placering, status, godkänd
           FROM resultat WHERE lag_id = ? AND person_id = ?
          ORDER BY stafettsträcka, stafettsträcka_ordning`,
      );
      const antal = db.prepare('SELECT COUNT(*) AS n FROM lag WHERE race_id = ? AND klass_id = ?');

      return lagen.map((l) => ({
        raceId: l.race_id,
        klassId: l.klass_id,
        klassNamn: l.klass_namn,
        eventId: l.event_id,
        eventNamn: l.event_namn,
        datum: l.datum,
        antalLag: antal.get(l.race_id, l.klass_id).n,
        lag: {
          id: l.id,
          namn: l.namn,
          bibnummer: l.bibnummer,
          tidSek: l.tid_sek,
          placering: l.placering,
          status: l.status,
        },
        minaSträckor: mina.all(l.id, personId).map((r) => ({
          stafettsträcka: r.stafettsträcka,
          stafettsträckaOrdning: r.stafettsträcka_ordning,
          tidSek: r.tid_sek,
          placering: r.placering,
          status: r.status,
          godkänd: r.godkänd === 1,
        })),
      }));
    },

    /** Klassens lag med sina sträckor i ordning. Motsvarigheten till klassResultat. */
    lagResultat(raceId, klassId) {
      const lagen = db
        .prepare(
          `SELECT id, nyckel, namn, bibnummer, organisation_id, tid_sek, placering, status
             FROM lag WHERE race_id = ? AND klass_id = ?
            ORDER BY COALESCE(placering, 9999), namn`,
        )
        .all(raceId, klassId);

      const sträckor = db.prepare(
        `SELECT r.id, r.person_id, p.namn AS person_namn, o.namn AS organisation,
                r.tid_sek, r.placering, r.status, r.godkänd, r.starttid, r.måltid,
                r.stafettsträcka, r.stafettsträcka_ordning,
                r.lagplacering_efter, r.lagtid_efter_sek
           FROM resultat r
           JOIN person p ON p.id = r.person_id
           LEFT JOIN organisation o ON o.id = p.organisation_id
          WHERE r.lag_id = ?
          ORDER BY r.stafettsträcka, r.stafettsträcka_ordning`,
      );

      return lagen.map((l) => ({
        id: l.id,
        nyckel: l.nyckel,
        namn: l.namn,
        bibnummer: l.bibnummer,
        organisationId: l.organisation_id,
        tidSek: l.tid_sek,
        placering: l.placering,
        status: l.status,
        sträckor: sträckor.all(l.id).map((rad) => ({
          ...radTillResultat(rad),
          stafettsträcka: rad.stafettsträcka,
          stafettsträckaOrdning: rad.stafettsträcka_ordning,
          lagplaceringEfter: rad.lagplacering_efter,
          lagtidEfterSek: rad.lagtid_efter_sek,
        })),
      }));
    },

    senasteModellKörning() {
      return db.prepare('SELECT * FROM modell_körning ORDER BY id DESC LIMIT 1').get() ?? null;
    },

    /**
     * Antal speglade tävlingar per år. Måttet på hur väl spegeln täcker året —
     * utan det läses en tunn synk som att klubben var mindre då (KRAV-25).
     */
    tävlingarPerÅr() {
      return db
        .prepare(
          `SELECT substr(datum, 1, 4) AS år, COUNT(*) AS n FROM race
            WHERE datum IS NOT NULL GROUP BY år ORDER BY år`,
        )
        .all()
        .map((r) => ({ år: Number(r.år), tävlingar: r.n }));
    },

    /** Klubbens medlemmar med de uppgifter vi har om dem (KRAV-25). */
    /**
     * Ersätter hela förteckningen i en transaktion. Medlemskap är en ögonblicksbild
     * ur klubbens system, inte något som växer fram — en rad som försvunnit ur
     * exporten ska försvinna här, annars räknas den som slutat betala i evighet.
     */
    ersättMedlemskap(rader) {
      db.exec('BEGIN');
      try {
        db.exec('DELETE FROM medlemskap');
        const sats = db.prepare(
          'INSERT INTO medlemskap (nyckel, födelseår, namn, kön, medlemstyp, person_id) VALUES (?, ?, ?, ?, ?, ?)',
        );
        for (const r of rader) {
          sats.run(r.nyckel, r.födelseår ?? null, r.namn, r.kön ?? null, r.medlemstyp ?? null, r.personId ?? null);
        }
        db.exec('COMMIT');
      } catch (fel) {
        db.exec('ROLLBACK');
        throw fel;
      }
      return rader.length;
    },

    /** Tom lista betyder "ingen förteckning importerad", inte "noll medlemmar". */
    betalandeMedlemmar() {
      return db
        .prepare('SELECT person_id AS personId, namn, födelseår, kön, medlemstyp FROM medlemskap ORDER BY namn')
        .all();
    },

    klubbensMedlemmar(organisationId) {
      return db
        .prepare('SELECT id, namn, födelseår, kön FROM person WHERE organisation_id = ? ORDER BY namn')
        .all(organisationId)
        .map((r) => ({ personId: r.id, namn: r.namn, födelseår: r.födelseår, kön: r.kön }));
    },

    /**
     * En rad per start för klubbens medlemmar: vem, när, vilken distans.
     * Lagsträckor räknas inte som egna starter — fyra sträckor i en stafett är
     * en tävling, inte fyra (KRAV-25).
     */
    klubbensStarter(organisationId) {
      return db
        .prepare(
          `SELECT DISTINCT r.person_id, ra.datum, ra.distans, ra.id AS race_id
             FROM resultat r
             JOIN person p ON p.id = r.person_id
             JOIN race ra ON ra.id = r.race_id
            WHERE p.organisation_id = ? AND r.lag_id IS NULL AND ra.datum IS NOT NULL
            ORDER BY ra.datum`,
        )
        .all(organisationId)
        .map((r) => ({ personId: r.person_id, datum: r.datum, distans: r.distans, raceId: r.race_id }));
    },

    /**
     * Födelseår och kön för en av klubbens egna medlemmar (KRAV-25).
     * Anropas bara från medlemsgenomgången, aldrig från resultatspeglingen.
     */
    sparaMedlemsuppgifter(personId, { födelseår = null, kön = null } = {}) {
      db.prepare(
        `UPDATE person SET födelseår = COALESCE(?, födelseår), kön = COALESCE(?, kön)
          WHERE id = ?`,
      ).run(födelseår, kön, personId);
    },

    sparaProfil(personId, namn) {
      db.prepare('INSERT INTO profil (person_id, namn) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET namn = excluded.namn').run(personId, namn);
    },

    /**
     * Tar bort profilen men lämnar personen och resultaten. Profilen är ett val
     * — "den här vill jag följa" — och det valet ska gå att ångra utan att
     * spegeln tappar något den hämtat hem.
     *
     * @returns {number} antal borttagna rader, 0 om profilen inte fanns
     */
    taBortProfil(personId) {
      return db.prepare('DELETE FROM profil WHERE person_id = ?').run(personId).changes;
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
