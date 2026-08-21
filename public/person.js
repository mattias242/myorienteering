import {
  q,
  esc,
  hämta,
  hämtaFörhämtat,
  formateraTid,
  aktivProfil,
  ritaHuvud,
  trendGraf,
  visaAktivProfil,
  ritaDistansval,
  distansEtikett,
} from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Min utveckling', 'person.html');
visaAktivProfil();
ritaHjälp();

const profil = aktivProfil();

let valdDistans = '';

async function ladda() {
  ritaDistansval(q('#distansval'), valdDistans);
  try {
    const [data, utv] = await Promise.all([
      hämtaFörhämtat(`/api/person/${profil}/trend?distans=${valdDistans}`),
      hämtaFörhämtat(`/api/person/${profil}/utveckling?distans=${valdDistans}`),
    ]);
    ritaUtveckling(utv);
    ritaNyckeltal(data);
    ritaInsikter(data.insikter);
    ritaPlaceringar(data.placeringar.fördelning, data.placeringar.antalSträckor);
    ritaGraf(data.trend);
    ritaLopp(data.trend);
    q('#distansnot').textContent = valdDistans
      ? `${data.trend.length} analyserade ${distansEtikett(valdDistans).toLowerCase()}lopp.`
      : `${data.trend.length} analyserade lopp. Modellen anpassas alltid på alla lopp — filtret väljer bara vilka som visas.`;
  } catch (fel) {
    q('#nyckeltal').innerHTML = `<p class="fel">Kunde inte hämta: ${esc(fel.message)}</p>`;
  }
}

document.addEventListener('click', (e) => {
  const knapp = e.target.closest('button[data-distans]');
  if (!knapp) return;
  valdDistans = knapp.dataset.distans;
  ladda();
});

if (!profil) {
  q('#nyckeltal').innerHTML = '<p class="tom">Välj en profil på startsidan först.</p>';
} else {
  await ladda();
}

/**
 * Förmågekurvan (KRAV-17). Uppåt är bättre — modellen räknar i logaritmerad tid där
 * lägre är snabbare, så tecknet vänds här och inte i modellen.
 */
function ritaUtveckling(u) {
  const mål = q('#utveckling');
  if (!u.punkter || u.punkter.length === 0) {
    mål.innerHTML =
      '<p class="tom">Ingen förmågekurva ännu. Kurvan byggs av ett nattligt jobb ' +
      'som väger dina lopp mot varandra.</p>';
    return;
  }

  const punkter = u.punkter.map((p) => ({
    x: p.dag,
    värde: p.nivå,
    spann: p.osäkerhet ?? 0,
    etikett: `${p.datum} ${p.eventNamn ?? ''} ${p.klassNamn ?? ''}`.trim(),
  }));

  // Rubriken svarar på frågan i klartext, eller säger rakt ut att den inte går att svara på.
  let rubrik;
  if (u.motivering) {
    rubrik = `<p class="tom">${esc(u.motivering)} — kurvan visas ändå.</p>`;
  } else if (!u.säkerRiktning) {
    rubrik =
      `<p class="svag">Dina lopp varierar mer än trenden lutar. <strong>Riktningen går ` +
      `inte att fastställa</strong> på ${u.span.antalLopp} lopp.</p>`;
  } else {
    const takt = u.perÅrProcent === null ? null : `${Math.abs(u.perÅrProcent).toFixed(1)} % per år`;
    const ord = u.snabbare ? 'snabbare' : 'långsammare';
    rubrik =
      `<p class="stort">Du är <strong>${Math.abs(u.förändringProcent).toFixed(1)} % ${ord}</strong> ` +
      `än när mätningen börjar${takt ? ` — ${takt}` : ''}.</p>`;
  }

  const trendlinje =
    u.motivering || punkter.length < 2
      ? null
      : (() => {
          // Trenden ritas från modellens lutning, inte från första och sista punkten.
          const x1 = punkter[0].x;
          const x2 = punkter.at(-1).x;
          const mitt = punkter.reduce((a, p) => a + p.värde, 0) / punkter.length;
          // Tillbaka till log-skala. Kurvan ritar `nivå` = −form, så en förbättring
          // (positiv procent) ska luta UPPÅT: låg vänsterände, hög högerände.
          const total = -Math.log(1 - u.förändringProcent / 100);
          return {
            från: { x: x1, värde: mitt - total / 2 },
            till: { x: x2, värde: mitt + total / 2 },
          };
        })();

  const spanText = u.span
    ? `<p class="svag" style="font-size:0.8rem">${u.span.antalLopp} lopp, ${u.span.från} till ${u.span.till}.</p>`
    : `<p class="svag" style="font-size:0.8rem">${u.punkter.length} lopp.</p>`;

  mål.innerHTML = `${rubrik}${trendGraf(punkter, { band: true, trendlinje })}${spanText}`;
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
  // En ramp från skogsgrönt (bra placering) till konturbrunt och magenta (dålig),
  // i stället för sex olikfärgade kulörer. Ordningen bär betydelsen — då ska
  // färgen göra det också.
  const färger = ['#2f7a4c', '#3f8f5f', '#8fbf8b', '#a9683a', '#c4562f', '#c9007a'];
  const rader = Object.entries(fördelning).filter(([, n]) => n > 0);
  // Andel, inte antal: en säsong med fler lopp ger fler sträckor i varje fack, och
  // absoluta tal går därför inte att jämföra mellan år eller mellan distanser.
  // En decimal räcker — 4,6 % och 4,63 % säger samma sak om var man ligger.
  const andel = (n) => `${((n / antalSträckor) * 100).toFixed(1).replace('.', ',')} %`;

  q('#placeringar').innerHTML =
    `<div class="staplar">` +
    rader
      .map(
        ([etikett, n], i) =>
          `<div class="stapel" style="flex:${n};background:${färger[i % färger.length]}"
             title="${esc(etikett)}: ${andel(n)} (${n} sträckor)"></div>`,
      )
      .join('') +
    `</div><div class="stapel-legend">` +
    rader
      .map(
        ([etikett, n], i) =>
          `<span title="${n} sträckor"><i style="background:${färger[i % färger.length]}"></i>` +
          `${esc(etikett)}: ${andel(n)}</span>`,
      )
      .join('') +
    `</div><p class="svag" style="font-size:0.8rem;margin:0.5rem 0 0">` +
    `Andel av ${antalSträckor} analyserade sträckor.</p>`;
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
