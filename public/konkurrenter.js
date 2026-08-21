import { q, esc, hämta, formateraDiff, aktivProfil, ritaHuvud, visaAktivProfil } from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Konkurrenter', 'konkurrenter.html');
visaAktivProfil();
ritaHjälp();

const profil = aktivProfil();

async function ladda() {
  if (!profil) {
    q('#foljda').innerHTML = '<p class="tom">Välj en profil på startsidan först.</p>';
    q('#forslag').innerHTML = '';
    return;
  }
  try {
    const data = await hämta(`/api/foljer?profil=${profil}`);
    ritaFöljda(data.följda);
    ritaFörslag(data.förslag);
  } catch (fel) {
    q('#foljda').innerHTML = `<p class="fel">Kunde inte hämta: ${esc(fel.message)}</p>`;
  }
}

function ritaFöljda(följda) {
  if (följda.length === 0) {
    q('#foljda').innerHTML = '<p class="tom">Du följer ingen ännu. Välj ur förslagen nedan.</p>';
    return;
  }
  q('#foljda').innerHTML = följda
    .map(
      (f) => `<div class="rad">
        <div>
          <div class="titel">${esc(f.namn)}</div>
          <div class="under">${esc(f.organisation ?? '')}</div>
        </div>
        <div class="höger">
          <button class="liten" data-jamfor="${f.personId}" data-namn="${esc(f.namn)}">Jämför</button>
          <button class="liten" data-avfolj="${f.personId}">Sluta följa</button>
        </div>
      </div>`,
    )
    .join('');
}

function ritaFörslag(förslag) {
  if (förslag.length === 0) {
    q('#forslag').innerHTML = '<p class="tom">Inga förslag — synka fler lopp först.</p>';
    return;
  }
  q('#forslag').innerHTML = förslag
    .map(
      (f) => `<div class="rad">
        <div>
          <div class="titel">${esc(f.namn)}</div>
          <div class="under">${esc(f.organisation ?? '')} · ${esc(f.motivering)}</div>
        </div>
        <div class="höger">
          <button class="liten primar" data-folj="${f.personId}">Följ</button>
        </div>
      </div>`,
    )
    .join('');
}

async function visaJämförelse(motId, namn) {
  const kort = q('#h2h-kort');
  kort.hidden = false;
  q('#h2h-rubrik').textContent = `Du mot ${namn}`;
  q('#h2h').innerHTML = '<p class="tom">Laddar…</p>';
  kort.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  try {
    const h = await hämta(`/api/person/${profil}/headtohead/${motId}`);
    if (h.antal === 0) {
      q('#h2h').innerHTML = '<p class="tom">Ni har inga gemensamma lopp i spegeln.</p>';
      return;
    }
    const nyckeltal = `<div class="nyckeltal">
      <div><div class="etikett">Möten</div><div class="värde">${h.antal}</div></div>
      <div><div class="etikett">Segrar</div><div class="värde">${h.minaSegrar}–${h.derasSegrar}</div></div>
      <div><div class="etikett">Felfritt <span data-hjalp="felfri-tid"></span></div>
        <div class="värde">${h.minaSegrarFelfritt}–${h.derasSegrarFelfritt}</div></div>
      <div><div class="etikett">Snittdiff</div><div class="värde">${formateraDiff(h.snittDiffSek)}</div></div>
    </div>`;

    const möten = h.möten
      .map(
        (m) => `<div class="rad">
          <div>
            <div class="titel">${esc(m.eventNamn ?? '')}</div>
            <div class="under">${esc(m.datum ?? '')} · ${esc(m.klassNamn ?? '')}</div>
          </div>
          <div class="höger siffra">
            <div>${formateraDiff(m.diffSek)}</div>
            <div class="under">${m.diffFelfriSek !== null ? `felfritt ${formateraDiff(m.diffFelfriSek)}` : ''}</div>
          </div>
        </div>`,
      )
      .join('');

    q('#h2h').innerHTML =
      nyckeltal +
      '<p class="svag" style="font-size:0.8rem;margin:0.8rem 0 0.2rem">Minus betyder att du var ' +
      'snabbare. Raden under varje möte visar samma jämförelse utan bådas bommar. ' +
      '<span data-hjalp="felfri-diff"></span></p>' +
      möten;
    ritaHjälp(q('#h2h'));
  } catch (fel) {
    q('#h2h').innerHTML = `<p class="fel">${esc(fel.message)}</p>`;
  }
}

document.addEventListener('click', async (e) => {
  const knapp = e.target.closest('button');
  if (!knapp) return;

  if (knapp.dataset.folj) {
    await hämta('/api/foljer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profil, personId: Number(knapp.dataset.folj), källa: 'skördad' }),
    });
    await ladda();
  } else if (knapp.dataset.avfolj) {
    await hämta('/api/foljer', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profil, personId: Number(knapp.dataset.avfolj) }),
    });
    q('#h2h-kort').hidden = true;
    await ladda();
  } else if (knapp.dataset.jamfor) {
    await visaJämförelse(Number(knapp.dataset.jamfor), knapp.dataset.namn);
  }
});

await ladda();
