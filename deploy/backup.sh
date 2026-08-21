#!/bin/bash
# Backup av MyOrienteering på neomeda-nas.
#
# Lager 1: konsistent snapshot till /volume2/docker/myorienteering/backup (14 dagar)
# Lager 2: kopia till /volume1/NetBackup/myorienteering — annan fysisk volym (30 dagar)
#
# Samma mönster som /volume2/docker/uptime-kuma/backup.sh.
# Körs av DSM Task Scheduler som mattiaswahlberg (medlem i docker-gruppen).
# Ingen nedtid: myorienteering.db kopieras med sqlite3 .backup, som tar ett
# transaktionskonsistent snapshot av en databas som skrivs till.
#
# Spegeln är dyr att bygga om — den kostade 1 200 Eventor-anrop — och innehåller
# personuppgifter om drygt 30 000 löpare. Arkivet är därför chmod 600.
set -euo pipefail

APP_DIR=/volume2/docker/myorienteering
DATA_DIR=${APP_DIR}/data
BACKUP_ROOT=${APP_DIR}/backup
OFFSITE_ROOT=/volume1/NetBackup/myorienteering
RETENTION_DAYS=14
OFFSITE_RETENTION_DAYS=30

TS=$(date +%F-%H%M)
WORK=$(mktemp -d)
ARCHIVE=${BACKUP_ROOT}/myorienteering-${TS}.tar.gz
trap 'rm -rf "${WORK}"' EXIT

log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "${BACKUP_ROOT}"
log "Startar backup → ${ARCHIVE}"

# --- Databasen ---
src="${DATA_DIR}/myorienteering.db"
[[ -f "${src}" ]] || { log "FEL: ${src} saknas"; exit 1; }
sqlite3 "${src}" ".backup '${WORK}/myorienteering.db'"

# Verifiera direkt — en trasig backup som upptäcks först vid en återställning
# är värre än ingen backup alls.
result=$(sqlite3 "${WORK}/myorienteering.db" "PRAGMA integrity_check;")
[[ "${result}" == "ok" ]] || { log "FEL: myorienteering.db underkänd: ${result}"; exit 1; }

# Ett tomt schema klarar integrity_check galant. Kontrollera att innehållet finns.
resultat=$(sqlite3 "${WORK}/myorienteering.db" "SELECT COUNT(*) FROM resultat;")
profiler=$(sqlite3 "${WORK}/myorienteering.db" "SELECT COUNT(*) FROM profil;")
[[ "${resultat}" -gt 1000 ]] || { log "FEL: bara ${resultat} resultat i backupen"; exit 1; }
log "  databasen OK ($(du -h "${WORK}/myorienteering.db" | cut -f1), ${resultat} resultat, ${profiler} profiler)"

# --- Konfiguration ---
# .env innehåller Eventor-nyckeln, som är en värdehandling — därav chmod 600 nedan.
mkdir -p "${WORK}/config"
for f in docker-compose.yml Dockerfile .env; do
  [[ -f "${APP_DIR}/${f}" ]] && cp -a "${APP_DIR}/${f}" "${WORK}/config/${f}"
done

tar czf "${ARCHIVE}" -C "${WORK}" .
chmod 600 "${ARCHIVE}"
log "Arkiv klart: $(du -h "${ARCHIVE}" | cut -f1)"

# --- Lager 2: annan fysisk volym ---
if mkdir -p "${OFFSITE_ROOT}" 2>/dev/null; then
  cp -a "${ARCHIVE}" "${OFFSITE_ROOT}/"
  log "Kopierad till ${OFFSITE_ROOT}"
  find "${OFFSITE_ROOT}" -name 'myorienteering-*.tar.gz' -mtime +${OFFSITE_RETENTION_DAYS} -delete
else
  log "VARNING: kunde inte skriva till ${OFFSITE_ROOT} — lager 2 hoppades över"
fi

# --- Rensa gamla ---
find "${BACKUP_ROOT}" -name 'myorienteering-*.tar.gz' -mtime +${RETENTION_DAYS} -delete
log "Klart. Behåller $(ls -1 "${BACKUP_ROOT}"/myorienteering-*.tar.gz 2>/dev/null | wc -l) arkiv lokalt."
