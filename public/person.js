import { q, esc, hämta, formateraTid, aktivProfil, ritaHuvud, trendGraf, visaAktivProfil } from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Min utveckling', 'person.html');
visaAktivProfil();
ritaHjälp();

const profil = aktivProfil();

if (!profil) {
  q('#nyckeltal').innerHTML = '<p class="tom">Välj en profil på startsidan först.</p>';
} else {
  try {
    const data = await hämta(`/api/person/${profil}/trend`);
    ritaNyckeltal(data);
    ritaInsikter(data.insikter);
    ritaPlaceringar(data.placeringar.fördelning, data.placeringar.antalSträckor);
    ritaGraf(data.trend);
    ritaLopp(data.trend);
  } catch (fel) {
    q('#nyckeltal').innerHTML = `<p class="fel">Kunde inte hämta: ${esc(fel.message)}</p>`;
  }
}

function ritaNyckeltal({ trend, insikter }) {
  if (trend.length === 0) {
    q('#nyckeltal').innerHTML = '<p class="tom">Inga analyserade lopp ännu. Synka på startsidan.</p>';
    return;
  }
  const analyserade = trend.filter((t) => t.tillräckligtUnderlag);
  const snittPi = analyserade.length
    ? analyserade.reduce((a, t) => a + t.piNormal, 0) / analyserade.length
    : null;
  const tidsförlust = analyserade.reduce((a, t) => a + (t.tidsförlustSek ?? 0), 0);
  const senasteFem = analyserade.slice(-5);
  const tidigareFem = analyserade.slice(-10, -5);
  const riktning =
    senasteFem.length >= 3 && tidigareFem.length >= 3
      ? senasteFem.reduce((a, t) => a + t.piNormal, 0) / senasteFem.length -
        tidigareFem.reduce((a, t) => a + t.piNormal, 0) / tidigareFem.length
      : null;

  const kort = [
    ['Lopp', trend.length, null],
    ['Analyserade', analyserade.length, 'litet-underlag'],
    ['Normalprest.', snittPi ? `${(snittPi * 100).toFixed(0)} %` : '–', 'normalprestation'],
    ['Bommad tid', formateraTid(tidsförlust) || '0:00', 'bom'],
    ['Bommar', insikter.antalBommar, null],
    [
      'Riktning',
      riktning === null
        ? '–'
        : `${riktning >= 0 ? '↑' : '↓'} ${Math.abs(riktning * 100).toFixed(1)} p.e.`,
      'riktning',
    ],
  ];

  q('#nyckeltal').innerHTML = kort
    .map(
      ([etikett, värde, hjälp]) =>
        `<div><div class="etikett">${esc(etikett)}` +
        (hjälp ? ` <span data-hjalp="${hjälp}"></span>` : '') +
        `</div><div class="värde">${esc(värde)}</div></div>`,
    )
    .join('');
  ritaHjälp(q('#nyckeltal'));
}

function ritaInsikter(data) {
  if (!data.insikter.length) {
    q('#insikter').innerHTML =
      data.analyseradeLopp < 3
        ? `<p class="tom">Behöver minst tre analyserade lopp — har ${data.analyseradeLopp}.</p>`
        : '<p class="tom">Inget tydligt mönster i bommarna ännu.</p>';
    return;
  }
  q('#insikter').innerHTML = data.insikter
    .map(
      (i) => `<div class="insikt">
        <div class="rubrik">${esc(i.rubrik)}</div>
        <div class="belagg">${esc(i.belägg)}</div>
        <div class="rad-rad">${esc(i.råd)}</div>
      </div>`,
    )
    .join('');
}

/**
 * Sträckplaceringar summerade över säsongen. En löpare med många sträckor på plats
 * 2–3 men aldrig 1 har en helt annan profil än en med både ettor och bottennapp —
 * och den skillnaden syns inte i någon sluttid.
 */
function ritaPlaceringar(fördelning, antalSträckor) {
  if (!antalSträckor) {
    q('#placeringar').innerHTML = '<p class="tom">Inga analyserade sträckor ännu.</p>';
    return;
  }
  const färger = ['#c8452e', '#2f6fb0', '#3f8f52', '#c98a1e', '#4c9aa8', '#8a8a84'];
  const rader = Object.entries(fördelning).filter(([, n]) => n > 0);

  q('#placeringar').innerHTML =
    `<div class="staplar">` +
    rader
      .map(
        ([etikett, n], i) =>
          `<div class="stapel" style="flex:${n};background:${färger[i % färger.length]}"
             title="${esc(etikett)}: ${n} sträckor"></div>`,
      )
      .join('') +
    `</div><div class="stapel-legend">` +
    rader
      .map(
        ([etikett, n], i) =>
          `<span><i style="background:${färger[i % färger.length]}"></i>${esc(etikett)}: ${n}</span>`,
      )
      .join('') +
    `</div><p class="svag" style="font-size:0.8rem;margin:0.5rem 0 0">${antalSträckor} analyserade sträckor.</p>`;
}

function ritaGraf(trend) {
  const punkter = trend
    .filter((t) => t.tillräckligtUnderlag)
    .map((t) => ({
      värde: t.piNormal,
      etikett: `${t.datum} ${t.eventNamn}: ${(t.piNormal * 100).toFixed(0)} %`,
    }));
  q('#graf').innerHTML = trendGraf(punkter, { högreÄrBättre: true });
}

function ritaLopp(trend) {
  if (trend.length === 0) {
    q('#lopp').innerHTML = '<p class="tom">Inga lopp.</p>';
    return;
  }
  q('#lopp').innerHTML = [...trend]
    .reverse()
    .map(
      (t) => `<div class="rad">
        <div>
          <div class="titel"><a href="tavling.html?race=${t.raceId}&klass=${t.klassId}&profil=${profil}">${esc(t.eventNamn)}</a></div>
          <div class="under">${esc(t.datum)} · ${esc(t.klassNamn)} ·
            ${t.tillräckligtUnderlag
              ? `${(t.piNormal * 100).toFixed(0)} %${t.tidsförlustSek ? ` · <span class="bomtext">${formateraTid(t.tidsförlustSek)} bommat</span>` : ''}`
              : '<span class="svag">för litet underlag</span>'}
          </div>
        </div>
        <div class="höger siffra">${formateraTid(t.tidSek)}
          <div class="under">${t.placering ? `${t.placering} av ${t.antalIKlassen}` : ''}</div>
        </div>
      </div>`,
    )
    .join('');
}
