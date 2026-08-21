import {
  q,
  esc,
  hämta,
  formateraTid,
  statusText,
  aktivProfil,
  sättProfil,
  ritaHuvud,
  förhämta,
  glömFörhämtat,
} from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Översikt', 'index.html');
ritaHjälp();

const profilval = q('#profilval');
let profiler = [];

async function laddaProfiler() {
  profiler = await hämta('/api/profiler');
  if (profiler.length === 0) {
    profilval.innerHTML = '<option>Inga profiler</option>';
    q('#kommande').innerHTML = '<p class="tom">Lägg till profiler i MYO_PROFILER och starta om.</p>';
    q('#senaste').innerHTML = '';
    return null;
  }
  const vald = aktivProfil() ?? profiler[0].personId;
  profilval.innerHTML = profiler
    .map((p) => `<option value="${p.personId}" ${p.personId === vald ? 'selected' : ''}>${esc(p.namn)}</option>`)
    .join('');
  sättProfil(vald);
  return vald;
}

function ritaKommande(kommande) {
  if (kommande.length === 0) {
    q('#kommande').innerHTML = '<p class="tom">Inga anmälningar framåt. Anmälan görs i Eventor.</p>';
    return;
  }
  q('#kommande').innerHTML = kommande
    .map(
      (k) => `<div class="rad">
        <div>
          <div class="titel">${esc(k.eventNamn)}</div>
          <div class="under">${esc(k.klassNamn ?? '')}${k.arrangör ? ` · ${esc(k.arrangör)}` : ''}</div>
        </div>
        <div class="höger siffra">${esc(k.datum ?? '')}</div>
      </div>`,
    )
    .join('');
}

function ritaSenaste(senaste, profil) {
  if (senaste.length === 0) {
    q('#senaste').innerHTML = '<p class="tom">Inga speglade resultat ännu. Tryck på Synka.</p>';
    return;
  }
  q('#senaste').innerHTML = senaste
    .map((r) => {
      const status = statusText(r.status, r.godkänd);
      const bom =
        !r.tillräckligtUnderlag
          ? '<span class="svag">för litet underlag</span>'
          : r.antalBommar > 0
            ? `<span class="bomtext">${r.antalBommar} bom · ${formateraTid(r.tidsförlustSek)}</span>`
            : '<span class="svag">inga bommar</span>';
      return `<div class="rad">
        <div>
          <div class="titel"><a href="tavling.html?race=${r.raceId}&klass=${r.klassId}&profil=${profil}">${esc(r.eventNamn)}</a></div>
          <div class="under">${esc(r.datum)} · ${esc(r.klassNamn)} · ${bom}</div>
        </div>
        <div class="höger">
          <div class="siffra">${status ? esc(status) : formateraTid(r.tidSek)}</div>
          <div class="under siffra">${r.placering ? `${r.placering} av ${r.antalIKlassen}` : ''}</div>
        </div>
      </div>`;
    })
    .join('');
}

async function ladda() {
  const profil = Number(profilval.value);
  if (!profil) return;
  sättProfil(profil);
  try {
    const data = await hämta(`/api/dashboard?profil=${profil}`);
    ritaKommande(data.kommande);
    ritaSenaste(data.senaste, profil);
    // Startsidan är billig, de andra två är dyra. Hämta dem medan användaren
    // ändå läser här, så att sidbytet inte möts av "Laddar…".
    förhämta([
      `/api/person/${profil}/trend`,
      `/api/person/${profil}/utveckling`,
      `/api/foljer?profil=${profil}&distans=`,
    ]);
  } catch (fel) {
    q('#senaste').innerHTML = `<p class="fel">Kunde inte hämta: ${esc(fel.message)}</p>`;
  }
}

profilval.addEventListener('change', () => {
  // Förhämtningen gäller den profil som var vald när den gjordes.
  glömFörhämtat();
  return ladda();
});

q('#synka').addEventListener('click', async () => {
  const knapp = q('#synka');
  const besked = q('#synkbesked');
  knapp.disabled = true;
  besked.textContent = 'Synkar mot Eventor…';
  // Spegeln ändras — allt förhämtat är i samma stund föråldrat.
  glömFörhämtat();
  try {
    const svar = await hämta('/api/synk', { method: 'POST' });
    const lopp = svar.profiler.reduce((a, p) => a + p.lopp, 0);
    besked.textContent = `Klart: ${lopp} lopp, ${svar.anmälningar?.anmälningar ?? 0} anmälningar.`;
    await ladda();
  } catch (fel) {
    besked.textContent = `Misslyckades: ${fel.message}`;
  } finally {
    knapp.disabled = false;
  }
});

const vald = await laddaProfiler();
if (vald) await ladda();
