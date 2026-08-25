# Driftsättning

> **Konkreta adresser, id:n och sökvägar står i `deploy/HEMLIGT.md`**, som är gitignorerad.
> Det här dokumentet beskriver hur driften fungerar; platshållarna `<nas-värdnamn>`,
> `<tunnel-id>` och de andra fylls i därifrån. Skälet är att repot är publikt och att en
> karta över hemnätverket inte hör hemma där — samma princip som att `.env` aldrig checkas in.

Tjänsten kör som Docker-container på <nas-värdnamn> i `<volym>/docker/myorienteering`.

| | |
|---|---|
| Adress (Tailscale) | `http://<nas-värdnamn>:3466` |
| Adress (LAN) | `http://<nas-värdnamn>:3466` |
| Port på NAS | 3466 → 3457 i containern |
| Databas | `<volym>/docker/myorienteering/data/myorienteering.db` |
| Hemligheter | `<volym>/docker/myorienteering/.env` (chmod 600) |

## Åtkomst utifrån: <publik-domän>

Publik adress, men **inte publik tjänst**. Cloudflare Access ligger framför och släpper
bara in en godkänd e-postadress; allt annat omdirigeras till inloggning, även `/api/*`.
Verifierat: `GET /api/health` utan session ger 302 till `<team>.cloudflareaccess.com`.

Trafiken går via en **Cloudflare Tunnel** — NAS:en kopplar ut, ingen port öppnas i
routern och ingen origin exponeras. Ingress-reglerna bor hos Cloudflare
(`config_src: cloudflare`) och ändras utan att containern rörs.

| | |
|---|---|
| Tunnel | `myorienteering`, id `<tunnel-id>` |
| Ingress | `<publik-domän>` → `http://<nas-lan-ip>:3466`, annars 404 |
| DNS | CNAME `myo` → `<tunnel-id>.cfargotunnel.com`, proxied |
| Access-app | `MyOrienteering`, session 168 h, policy "Endast Mattias" |
| Inloggning | engångskod på mejl (onetimepin) |
| Container | `<volym>/docker/myo-cloudflared` |

**Ordningen spelar roll:** Access-skyddet skapades *innan* tunneln startades. Hade
tunneln kommit först hade tjänsten stått öppen i mellantiden.

Lägga till fler som får logga in: Cloudflare Zero Trust → Access → Applications →
MyOrienteering → policyn "Endast Mattias" → lägg till e-postadress.

**Ingen oskyddad publik exponering.** Spegeln innehåller namn, klubb och
resultathistorik för drygt 30 000 löpare, varav de allra flesta aldrig har bett om att
finnas här (KRAV-15). Tailscale fungerar fortfarande parallellt på `<nas-värdnamn>:3466`.

## Deploya om

```bash
tar czf /tmp/myo.tar.gz --exclude=node_modules --exclude=.git --exclude=data \
  --exclude='*.db' --exclude='*.log' --exclude=.env .
scp -O /tmp/myo.tar.gz <användare>@<nas-värdnamn>:<volym>/docker/myorienteering/
ssh <användare>@<nas-värdnamn> "cd <volym>/docker/myorienteering && \
  tar xzf myo.tar.gz && \
  sed -i "s|<!-- MYO_STATISTIK -->|<statistik-tagg>|" public/*.html && \
  /var/packages/ContainerManager/target/usr/bin/docker-compose up -d --build"
```

**`sed`-raden injicerar statistiken.** `public/*.html` bär markören `<!-- MYO_STATISTIK -->`
i stället för Umami-nyckeln, eftersom repot är publikt. Den färdiga taggen står i
`HEMLIGT.md`. Körs ersättningen inte laddas ingenting alls — sidan fungerar och konsolen
förblir ren. Taggen måste bära `data-exclude-search="true"`: utan den lagrar Umami våra
query-strängar, och de bär person-id (KRAV-15).

`data/` och `.env` ligger utanför tarballen och rörs aldrig av en omdeploy.
Tar-varningar om `LIBARCHIVE.xattr.com.apple.provenance` är macOS utökade attribut och
är ofarliga.

### Efter en deploy som rör förmågemodellen

Tabellerna skapas automatiskt vid start (`CREATE TABLE IF NOT EXISTS`), men de blir
**tomma**. Kortet "Blir jag bättre?" visar då bara *"Ingen förmågekurva ännu"* för alla
profiler. Modellen måste köras mot NAS:ens egen databas:

```bash
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec myorienteering node tools/modellera.mjs"
```

Tar cirka 15 sekunder på 1 800 klasser. **Kör den efter varje synk** — nya lopp får annars
ingen förmågepunkt och kurvan slutar växa utan att något ser trasigt ut.

**Ännu inte schemalagt.** Jobbet behöver in i DSM Task Scheduler bredvid backupen, och det
kräver root — se backloggen i valvet.

### Efter en deploy som rör distansen (sprint/medel/lång)

Kolumnen `race.distans` läggs till automatiskt vid start, men den blir **tom**.
Distansfiltret på konkurrentsidan visar då noll lopp för varje distans, utan att något
ser trasigt ut. Backfillen hämtar den ur Eventors kalender:

```bash
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec myorienteering node tools/synka-distanser.mjs"
```

Ett anrop per månad som har lopp utan distans — cirka nittio anrop för en spegel som
går tillbaka till 2019, mot ett per tävling om distansen hämtats via `/results/event`.
Verktyget är idempotent och tar bara månader som fortfarande saknar något, så det går
att köra om efter ett avbrott.

Lopp som ärligt saknar distans blir kvar som `NULL`: PreO, ultralopp och filimporter
finns inte i kalendern med en `WRSInfo/Distance`. De faller bort när man filtrerar
i stället för att gissas in i fel fack. Räkna med att ett tiotal månader står kvar
som "luckor" efter en lyckad körning — det är de månaderna.

### Bakåtsynk av stafetthistorik

```bash
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec myorienteering \
   node tools/synka-stafetter.mjs --från 2019-01-01"
```

**Kör inte en vanlig synk över gamla år.** Gallringen (KRAV-20) har medvetet tagit bort de
klasser ingen profil sprungit — 266 581 resultat ner till 48 551. En bakåtsynk med
`tools/synka.mjs --ar 2019` hämtar hem alltihop igen, kostar hundratals `/results/event`
och måste sedan gallras bort på nytt. Det här verktyget hämtar bara lopp som innehåller
lag, och delar tävlingar mellan profiler så att en klubbstafett kostar ett anrop och inte
ett per deltagare.

### Efter en deploy som lägger till ett fält på stafettresultat

En vanlig synk hoppar över tävlingar som redan är speglade (KRAV-1), så ett nytt fält
förblir tomt för alltid. Hämta om just stafetterna i stället:

```bash
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec myorienteering node tools/uppdatera-stafetter.mjs"
```

Ett anrop per stafettävling, inte per profil. Verktyget listar själv vilka som saknar
fältet och är idempotent — går det att köra om efter ett avbrott.

### Fälla: `DATA_DIR` är `/data` i containern, inte `./data`

Verktygen läser `process.env.DATA_DIR` och hamnar därför rätt. Men ett handskrivet
`node -e` som pekar på `./data/myorienteering.db` skapar tyst en **tom** databas i
`/app/data` och rapporterar noll rader — utan felmeddelande. Det hände under gallringen
och såg först ut som att spegeln var tom.

Använd alltid `process.env.DATA_DIR + '/myorienteering.db'` i engångskommandon mot
containern.

### Gallring (KRAV-20)

```bash
D=/var/packages/ContainerManager/target/usr/bin/docker
<volym>/docker/myorienteering/backup.sh                  # 1. backup först, alltid
ssh … "$D exec myorienteering node tools/gallra.mjs"      # 2. torrkörning
ssh … "$D exec myorienteering node tools/gallra.mjs --skarpt"
ssh … "$D exec myorienteering node tools/modellera.mjs"   # 3. obligatoriskt efteråt
```

Steg 3 är inte valfritt: `strack_svarighet` pekar annars på klasser som inte längre finns.

Utfall 2026-08-21: 266 581 → 48 551 resultat, 30 134 → 11 835 personer, 158 MB → 32 MB.
Analysen på fem stickprovsklasser var bit för bit identisk före och efter.

### Takten mot Eventor

Klienten hade ingen strypning: en synk sköt igenom 88 profiler så fort loopen orkade.
När Eventor var skört gav det 88 raka 500:or utan att körningen brydde sig — den fortsatte
hamra på en tjänst som redan låg. Två rattar i miljön, båda av som standard:

| Variabel | Betyder |
|---|---|
| `MYO_EVENTOR_PAUS_MS` | minsta tid mellan två anrop, mätt från föregående anrops *start* |
| `MYO_EVENTOR_MAXFEL` | antal serverfel i rad innan klienten slutar anropa |

```bash
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec \
   -e MYO_EVENTOR_PAUS_MS=2000 -e MYO_EVENTOR_MAXFEL=5 \
   myorienteering node tools/synka.mjs"
```

Pausen räknas från föregående anrops start, inte dess slut — en trög tjänst ska inte få
dubbelt straff av att vi väntar lika länge till efter ett svar som redan tog fem sekunder.

Brytaren räknar bara **5xx**. En 404 är ett svar om att något inte finns, inte ett tecken
på att tjänsten mår dåligt, och ett lyckat anrop nollställer räknaren.

**Efter ett avbrott hos Eventor: börja långsamt.** Tjänsten kan se frisk ut i en handfull
mätningar och ändå falla under last — det hände 2026-08-25, där sex av sex anrop svarade
på 0,09 s strax innan en synk gav 500 rakt igenom.

### Medlemsförteckningen (KRAV-26)

Klubbvyn räknar den som betalar, och det vet bara klubbens eget medlemssystem. Exporten
därifrån bär e-post, telefon, adress och kontaktuppgifter till minderårigas målsmän —
**skala ner den innan den lämnar datorn**, till namn, födelsedatum, kön, medlemstyp och
slutdatum. Verktyget läser bara de fälten, men det som aldrig kopieras kan aldrig läcka.

```bash
scp -O data/medlemmar-minimal.csv <användare>@<nas-värdnamn>:<volym>/docker/myorienteering/data/
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec myorienteering \
   node tools/importera-medlemmar.mjs /data/medlemmar-minimal.csv"
```

Importen ersätter hela förteckningen varje gång — en rad som försvunnit ur exporten
försvinner här. Kör om vid varje ny export. `*.csv` är gitignorerad.

**Uppdatera medlemslistan först.** Namnet på en person skrivs över av Eventors medlemslista,
så en föråldrad lista kan bära fel namn på rätt person-id. Produktionen hade det, och
matchningen såg det som en dubblett:

```bash
ssh <användare>@<nas-värdnamn> \
  "/var/packages/ContainerManager/target/usr/bin/docker exec myorienteering \
   node tools/lagg-till-medlem.mjs --bara-lista --tvinga-lista"
```

Verifiera efteråt mot `/api/klubb`: `harFörteckning` ska vara `true` och summan av
åldersfördelningen ska stämma med antalet rader i exporten.

### Fälla: `docker restart` läser inte om `.env`

Profilnamnen kommer ur `MYO_PROFILER` och skrivs över vid varje start, så en ändring i
`.env` borde räcka. Men `env_file` läses när containern *skapas*, inte när den startas om
— `docker restart` ger en container som fortfarande bär de gamla värdena, utan att något
ser fel ut. Använd:

```bash
ssh <användare>@<nas-värdnamn> \
  "cd <volym>/docker/myorienteering && \
   /var/packages/ContainerManager/target/usr/bin/docker-compose up -d --force-recreate"
```

Verifiera efteråt mot `/api/profiler`, inte mot filen — filen sa rätt hela tiden.

## Två fällor

**Node 24, inte 22.** `node:sqlite` kräver experimentflagga i Node 22 — containern startar
men kraschar direkt vid första databasanropet.

**Eget dockernätverk går inte.** NAS:en har 33 nätverk och svarar
`could not find an available, non-overlapping IPv4 address pool`. Därför
`network_mode: bridge` i compose-filen.

## Backup

`backup.sh` på NAS:en tar ett `sqlite3 .backup`-snapshot utan nedtid, verifierar det med
`PRAGMA integrity_check` **och** en radräkning (ett tomt schema klarar integritetstestet
galant), och lägger arkivet på två ställen:

- `<volym>/docker/myorienteering/backup` — 14 dagar
- `<volym>/NetBackup/myorienteering` — annan fysisk volym, 30 dagar

Arkivet är ~67 MB och innehåller databasen plus `.env`, `Dockerfile` och
`docker-compose.yml`. Chmod 600 — det bär både Eventor-nyckeln och personuppgifterna.

Återställning:

```bash
ARK=$(ls -t <volym>/docker/myorienteering/backup/*.tar.gz | head -1)
tar xzf "$ARK" -C /tmp/atersta
cp /tmp/atersta/myorienteering.db <volym>/docker/myorienteering/data/
```

**Schemaläggningen måste läggas in i DSM** (kräver root, går inte via SSH):
Control Panel → Task Scheduler → Create → Scheduled Task → User-defined script.
Användare `mattiaswahlberg`, dagligen kl 04:00, kommando:

```
<volym>/docker/myorienteering/backup.sh
```

## Övervakning

Två monitorer i Uptime Kuma, tillagda via `monitors.json` som resten:

- `myorienteering` (NAS-tjänster) — HTTP mot `http://<nas-lan-ip>:3466/api/health`
- `app: myorienteering` (NAS-containrar) — containerstatus via docker.sock

Hälso-endpointen läser databasen, så en 200:a betyder att både processen och spegeln
lever. Statussida: `http://<nas-värdnamn>:3462/status/nas`.

## Statistik

Umami (egen instans på `<umami-värd>`), website-id
`<umami-website-id>`.

Scriptet har **`data-exclude-search="true"`**. Utan det hade Umami lagrat våra
query-strängar, och de bär person-id: `?profil=116666`, `?race=…&klass=…`. Det hade
byggt upp ett register över vilka löpares profiler som tittas på. Sökvägen räcker för att
se vilka vyer som används.

Innehållsblockerare stoppar ofta analysdomäner, så saknad statistik betyder inte
nödvändigtvis att något är trasigt. Verifiera serversidan med:

```bash
curl -s -X POST https://<umami-värd>/api/send -H 'Content-Type: application/json' \
  -d '{"type":"event","payload":{"website":"<umami-website-id>",
       "hostname":"<nas-värdnamn>","url":"/test"}}'
```
