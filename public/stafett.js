import {
  q,
  esc,
  hämta,
  formateraTid,
  statusText,
  aktivProfil,
  ritaHuvud,
  visaAktivProfil,
  placeringskurva,
} from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Stafett', 'stafett.html');
visaAktivProfil();
ritaHjälp();

const profil = aktivProfil();
const param = new URLSearchParams(location.search);

if (!profil) {
  q('#stafetter').innerHTML = '<p class="tom">Välj en profil på startsidan först.</p>';
} else {
  await ritaLista();
  if (param.get('race') && param.get('klass')) {
    await visaStafett(Number(param.get('race')), Number(param.get('klass')));
  }
}

async function ritaLista() {
  try {
    const { stafetter } = await hämta(`/api/stafetter?profil=${profil}`);
    if (stafetter.length === 0) {
      q('#stafetter').innerHTML =
        '<p class="tom">Inga speglade stafetter. Stafetter kommer in vid synk, precis som andra lopp.</p>';
      return;
    }
    q('#stafetter').innerHTML = stafetter
      .map((s) => {
        const mina = s.minaSträckor
          .map((x) => `str ${x.stafettsträcka}${x.tidSek ? ` ${formateraTid(x.tidSek)}` : ''}`)
          .join(' · ');
        return `<div class="rad">
          <div>
            <div class="titel"><a href="stafett.html?profil=${profil}&race=${s.raceId}&klass=${s.klassId}">${esc(s.eventNamn)}</a></div>
            <div class="under">${esc(s.datum)} · ${esc(s.klassNamn ?? '')} · ${esc(mina)}</div>
          </div>
          <div class="höger">
            <div class="siffra">${lagtid(s.lag)}</div>
            <div class="under siffra">${s.lag.placering ? `${s.lag.placering} av ${s.antalLag}` : ''}</div>
          </div>
        </div>`;
      })
      .join('');
  } catch (fel) {
    q('#stafetter').innerHTML = `<p class="fel">Kunde inte hämta: ${esc(fel.message)}</p>`;
  }
}

/**
 * Ett lag som inte fullföljde har ingen tid — status i stället, aldrig en påhittad
 * siffra. `function` och inte `const`: den anropas från kod som körs innan filens
 * nedre hälft hunnit evalueras, och en pilfunktion hade kastat vid uppstart.
 */
function lagtid(lag) {
  if (lag.tidSek) return formateraTid(lag.tidSek);
  return `<span class="svag">${esc(statusText(lag.status, false) || '–')}</span>`;
}

async function visaStafett(raceId, klassId) {
  const kort = q('#detalj-kort');
  kort.hidden = false;
  q('#detalj').innerHTML = '<p class="tom">Laddar…</p>';
  try {
    const d = await hämta(`/api/stafett/${raceId}/klass/${klassId}`);
    q('#detalj-rubrik').textContent = `${d.eventNamn ?? 'Stafett'} · ${d.klassNamn ?? ''} · ${d.datum ?? ''}`;
    document.title = `${d.klassNamn ?? 'Stafett'} — ${d.eventNamn ?? 'MyOrienteering'}`;
    ritaLänkar(d.länkar);
    ritaKurva(d.lag);
    ritaLag(d.lag);
  } catch (fel) {
    q('#detalj').innerHTML = `<p class="fel">${esc(fel.message)}</p>`;
  }
}

function ritaLänkar(länkar) {
  const plats = q('#externa');
  if (!länkar) {
    plats.hidden = true;
    return;
  }
  const länk = (url, text) =>
    `<a class="extern" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  plats.innerHTML = länk(länkar.eventor, 'Resultatlistan i Eventor') + länk(länkar.livelox, 'Rutter i Livelox');
  plats.hidden = false;
}

/** Vilket lag är mitt? Det som har en av mina sträckor. */
function mittLagId(lag) {
  const mitt = lag.find((l) => l.sträckor.some((s) => String(s.person.id) === String(profil)));
  return mitt?.id ?? null;
}

function ritaKurva(lag) {
  const svg = placeringskurva(lag, { mittLagId: mittLagId(lag) });
  q('#kurva').hidden = !svg;
  if (!svg) return;
  q('#kurvritning').innerHTML = svg;
  ritaHjälp(q('#kurva'));
}

/**
 * Ett lag per block, sträckorna i ordning.
 *
 * Ingen bomanalys och inga sträckplaceringar mot fältet — stafettbanor är gafflade
 * och sträckorna går inte att jämföra kontroll för kontroll (KRAV-24). Det som
 * visas är vad Eventor själv räknat ut: sträcktid, plats på sträckan, och lagets
 * placering efter växeln.
 */
function ritaLag(lag) {
  if (lag.length === 0) {
    q('#detalj').innerHTML = '<p class="tom">Inga lag i den här klassen.</p>';
    return;
  }
  const mitt = mittLagId(lag);
  q('#detalj').innerHTML = lag
    .map((l) => {
      const rader = l.sträckor
        .map(
          (s) => `<tr>
            <td class="str siffra">${s.stafettsträcka}${s.stafettsträckaOrdning > 1 ? `:${s.stafettsträckaOrdning}` : ''}</td>
            <td class="namn">${esc(s.person.namn)}</td>
            <td class="siffra">${s.tidSek ? formateraTid(s.tidSek) : `<span class="svag">${esc(statusText(s.status, false) || '–')}</span>`}</td>
            <td class="siffra svag">${s.placering ? `${s.placering}` : '–'}</td>
          </tr>`,
        )
        .join('');
      return `<div class="lagblock${l.id === mitt ? ' mitt' : ''}">
        <div class="laghuvud">
          <span class="titel">${esc(l.namn)}</span>
          <span class="höger siffra">${lagtid(l)}${l.placering ? ` · ${l.placering}` : ''}</span>
        </div>
        <table class="lagstrackor">
          <thead><tr><th class="str">Str</th><th class="namn">Namn</th><th>Tid</th><th>Plats</th></tr></thead>
          <tbody>${rader}</tbody>
        </table>
      </div>`;
    })
    .join('');
}
