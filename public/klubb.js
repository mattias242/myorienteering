import { q, esc, hämta, ritaHuvud, distansEtikett } from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Klubben', 'klubb.html');
ritaHjälp();

try {
  const d = await hämta('/api/klubb');
  if (d.fel) {
    q('#nyckeltal').innerHTML = `<p class="tom">${esc(d.fel)}</p>`;
  } else {
    ritaNyckeltal(d);
    ritaAktiva(d.aktivaPerÅr);
    ritaÅldrar(d);
    ritaPersoner('#nya', d.nya, (p) => p.förstaLoppet, 'Ingen ny medlem har sprungit i år.');
    ritaPersoner('#slutade', d.slutade, (p) => p.sistaLoppet, 'Alla har synts det senaste året.');
    ritaDistanser(d);
  }
} catch (fel) {
  q('#nyckeltal').innerHTML = `<p class="fel">Kunde inte hämta: ${esc(fel.message)}</p>`;
}

function ritaNyckeltal(d) {
  const iår = d.aktivaPerÅr.at(-1);
  const föregående = d.aktivaPerÅr.at(-2);
  const tal = [
    ['Medlemmar', d.antalMedlemmar, d.harFörteckning ? 'medlemskalla' : null],
    ['Har sprungit', d.antalMedStarter, null],
    // Betalar men syns aldrig i ett resultat. Talet går bara att räkna när
    // förteckningen finns — spegeln känner per definition bara de tävlande.
    ...(d.harFörteckning ? [['Tävlar aldrig', d.aldrigTävlat, 'aldrig-tavlat']] : []),
    ['Aktiva i år', iår ? iår.antal : '–', 'aktiva-per-ar'],
    ['Mot i fjol', föregående && iår ? `${iår.antal - föregående.antal >= 0 ? '+' : ''}${iår.antal - föregående.antal}` : '–', null],
    ['Nya i år', d.nya.length, null],
  ];
  q('#nyckeltal').innerHTML = tal
    .map(
      ([etikett, värde, hjälp]) =>
        `<div><div class="etikett">${esc(etikett)}` +
        (hjälp ? ` <span data-hjalp="${hjälp}"></span>` : '') +
        `</div><div class="värde">${esc(värde)}</div></div>`,
    )
    .join('');
  ritaHjälp(q('#nyckeltal'));
}

/** Liggande staplar: åren är få och namnen korta, då är en tabell tydligare än en kurva. */
function ritaAktiva(rader) {
  if (rader.length === 0) {
    q('#aktiva').innerHTML = '<p class="tom">Inga speglade lopp ännu.</p>';
    return;
  }
  const max = Math.max(...rader.map((r) => r.antal), 1);
  const tunna = rader.filter((r) => r.tunt);
  q('#aktiva').innerHTML =
    rader
      .map(
        (r) => `<div class="stapelrad${r.tunt ? ' tunt' : ''}" title="${r.tävlingar} speglade tävlingar${
          r.tunt ? ' — tunt underlag' : ''
        }">
        <span class="stapeletikett siffra">${r.år}</span>
        <span class="stapelspår"><span class="stapelfyllnad" style="width:${(r.antal / max) * 100}%"></span></span>
        <span class="stapeltal siffra">${r.antal}</span>
      </div>`,
      )
      .join('') +
    (tunna.length > 0
      ? `<p class="svag" style="font-size:0.8rem;margin:0.6rem 0 0">` +
        `Blekta år har tunt underlag: ${tunna
          .map((r) => `${r.år} (${r.tävlingar} speglade tävlingar)`)
          .join(', ')}. Det säger hur mycket som hämtats hem, inte hur många som sprang.</p>`
      : '');
}

/**
 * Befolkningspyramid: kvinnor åt vänster, män åt höger, samma skala på båda sidor.
 * Delad skala är hela poängen — annars går sidorna inte att jämföra.
 */
function ritaÅldrar(d) {
  const rader = d.åldrar.filter((g) => g.män + g.kvinnor > 0);
  if (rader.length === 0) {
    q('#aldrar').innerHTML = '<p class="tom">Inga födelseår kända ännu. Kör medlemsgenomgången.</p>';
    return;
  }
  const max = Math.max(...d.åldrar.map((g) => Math.max(g.män, g.kvinnor)));
  q('#aldrar').innerHTML =
    d.åldrar
      .map(
        (g) => `<div class="pyramidrad">
          <span class="pyramidvänster"><span class="pyramidstapel kvinnor" style="width:${(g.kvinnor / max) * 100}%"></span></span>
          <span class="pyramidetikett siffra">${esc(g.grupp)}</span>
          <span class="pyramidhöger"><span class="pyramidstapel man" style="width:${(g.män / max) * 100}%"></span></span>
        </div>`,
      )
      .join('') +
    `<div class="stapel-legend"><span><i class="kvinnor"></i>kvinnor</span><span><i class="man"></i>män</span>` +
    (d.utanFödelseår > 0
      ? `<span class="svag">${d.utanFödelseår} utan känt födelseår</span>`
      : '') +
    `<span class="svag">${d.harFörteckning ? 'hela klubben' : 'endast de som tävlat'}</span>` +
    `</div>`;
}

function ritaPersoner(vart, personer, datum, tomtBesked) {
  if (personer.length === 0) {
    q(vart).innerHTML = `<p class="tom">${esc(tomtBesked)}</p>`;
    return;
  }
  q(vart).innerHTML = personer
    .map(
      (p) => `<div class="rad">
        <div class="titel">${esc(p.namn ?? `Person ${p.personId}`)}</div>
        <div class="höger siffra">${esc(datum(p))}</div>
      </div>`,
    )
    .join('');
}

function ritaDistanser(d) {
  const totalt = d.distanser.reduce((a, x) => a + x.starter, 0);
  if (totalt === 0) {
    q('#distanser').innerHTML = '<p class="tom">Inga starter med känd distans.</p>';
    return;
  }
  const max = Math.max(...d.distanser.map((x) => x.starter));
  q('#distanser').innerHTML =
    d.distanser
      .map(
        (x) => `<div class="stapelrad">
          <span class="stapeletikett">${esc(distansEtikett(x.distans))}</span>
          <span class="stapelspår"><span class="stapelfyllnad" style="width:${(x.starter / max) * 100}%"></span></span>
          <span class="stapeltal siffra">${((x.starter / totalt) * 100).toFixed(0).replace('.', ',')} %</span>
        </div>`,
      )
      .join('') +
    (d.utanDistans > 0
      ? `<p class="svag" style="font-size:0.8rem;margin:0.5rem 0 0">${d.utanDistans} starter saknar känd distans — PreO, ultralopp och klubbträningar.</p>`
      : '');
}
