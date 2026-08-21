import { q, esc, hämta, formateraTid, statusText, ritaHuvud } from './gemensam.js';
import { ritaHjälp } from './hjalp.js';

ritaHuvud('Sträcktider', 'index.html');
ritaHjälp();

const param = new URLSearchParams(location.search);
const raceId = param.get('race');
const klassId = param.get('klass');

async function ladda() {
  if (!raceId || !klassId) {
    q('#tabell').innerHTML = '<p class="tom">Välj en tävling från startsidan.</p>';
    return;
  }
  const tröskelSek = q('#troskelSek').value;
  const tröskelProcent = q('#troskelProcent').value;

  try {
    const data = await hämta(
      `/api/tavling/${raceId}/klass/${klassId}/analys?troskelSek=${tröskelSek}&troskelProcent=${tröskelProcent}`,
    );
    rita(data);
  } catch (fel) {
    q('#tabell').innerHTML = `<p class="fel">Kunde inte hämta analysen: ${esc(fel.message)}</p>`;
  }
}

/**
 * Länkarna vidare till Eventor och Livelox (KRAV-21). Servern bygger adresserna och
 * ger null när loppet inte kommer från Eventor — vyn avgör inget själv.
 *
 * rel="noreferrer" är inte kosmetika: våra egna adresser bär ?profil= och ?race=, och
 * utan den skickas hela URL:en som Referer till Eventor och Livelox. Samma skäl som
 * data-exclude-search på Umami-scriptet (KRAV-15).
 */
function ritaExternaLänkar(länkar) {
  const plats = q('#externa');
  if (!länkar) {
    plats.hidden = true;
    plats.innerHTML = '';
    return;
  }
  const länk = (url, text) =>
    `<a class="extern" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  plats.innerHTML =
    länk(länkar.eventor, 'Resultatlistan i Eventor') +
    länk(länkar.livelox, 'Rutter i Livelox') +
    '<span data-hjalp="externa-lankar"></span>';
  plats.hidden = false;
  ritaHjälp(plats);
}

/**
 * Profilens eget lopp överst: de fem tal man vill ha direkt efter målgång.
 * Alla räknas redan av analysen — tidEfterLedare har bara aldrig visats någonstans.
 * Kortet göms helt om profilen inte sprang klassen; en rad med tomma streck vore
 * bara brus i en klass man tittar på som utomstående.
 */
function ritaMittResultat(data) {
  const kort = q('#mitt-kort');
  const jag = data.löpare.find((l) => l.ärProfil);
  if (!jag) {
    kort.hidden = true;
    return;
  }
  // jag.tidEfterLedare är en serie per kontroll, inte ett tal — sluttidsdiffen
  // räknas mot den snabbaste godkända tiden i klassen.
  const tider = data.löpare.filter((l) => l.godkänd && l.tidSek).map((l) => l.tidSek);
  const vinnartid = tider.length ? Math.min(...tider) : null;
  const mot = vinnartid !== null && jag.tidSek ? jag.tidSek - vinnartid : null;

  const tal = [
    ['Sluttid', formateraTid(jag.tidSek) || statusText(jag.status, jag.godkänd) || '–', null],
    ['Mot ledaren', mot === null ? '–' : mot === 0 ? 'ledare' : `+${formateraTid(mot)}`, null],
    ['Bommad tid', formateraTid(jag.tidsförlustSek) || '0:00', 'bom'],
    ['Normalprest.', jag.piNormal ? `${(jag.piNormal * 100).toFixed(0)} %` : '–', 'normalprestation'],
    ['Placering', jag.placering ? `${jag.placering}/${data.löpare.length}` : '–', null],
  ];
  q('#mitt-resultat').innerHTML = tal
    .map(
      ([etikett, värde, hjälp]) =>
        `<div><div class="etikett">${esc(etikett)}` +
        (hjälp ? ` <span data-hjalp="${hjälp}"></span>` : '') +
        `</div><div class="värde">${esc(värde)}</div></div>`,
    )
    .join('');
  kort.hidden = false;
  ritaHjälp(q('#mitt-resultat'));
}

function rita(data) {
  // Tävlingens namn är sidans rubrik; klass och datum blir dataraden ovanför den.
  const h1 = document.querySelector('.sidhuvud h1');
  if (h1) h1.textContent = data.eventNamn ?? 'Tävling';
  q('#rubrik').textContent = [data.klassNamn, data.datum].filter(Boolean).join(' · ');
  document.title = `${data.klassNamn ?? 'Klass'} — ${data.eventNamn ?? 'MyOrienteering'}`;
  ritaExternaLänkar(data.länkar);
  ritaMittResultat(data);

  if (data.löpare.length === 0) {
    q('#tabell').innerHTML = '<p class="tom">Inga resultat i den här klassen.</p>';
    return;
  }

  const kumulativ = q('#visaKumulativ').checked;

  // Banans sträckor tas från den löpare som har flest — extrastämplingar hos någon
  // enstaka löpare får inte bestämma kolumnerna.
  const mall = data.löpare.reduce((a, l) => (l.sträckor.length > a.sträckor.length ? l : a), data.löpare[0]);
  const kolumner = mall.sträckor.map((s) => ({ nyckel: s.nyckel, kod: s.kontrollkod, ordning: s.ordning }));

  const perSträcka = new Map((data.sträckor ?? []).map((s) => [s.nyckel, s]));

  const huvud = `<thead><tr>
      <th class="namn">Namn</th>
      <th>Tid</th>
      <th>Felfri</th>
      ${kolumner.map((k, i) => `<th>${i + 1}<br><span class="svag">${esc(k.kod)}</span></th>`).join('')}
    </tr></thead>`;

  // Hur många bommade på varje sträcka? Det är skillnaden mellan "jag var dålig"
  // och "kontrollen var svår" — och den skillnaden syns inte i den egna raden.
  const fot = `<tfoot><tr>
      <td class="namn">Bommade i klassen <span data-hjalp="stracksvarighet"></span></td>
      <td colspan="2"></td>
      ${kolumner
        .map((k) => {
          const s = perSträcka.get(k.nyckel);
          if (!s || !s.antalLöpare) return '<td class="svag">–</td>';
          const andel = s.andelBommar ?? 0;
          const klass = andel >= 0.4 ? 'bom' : '';
          return `<td class="${klass}">${s.antalBommar}/${s.antalLöpare}</td>`;
        })
        .join('')}
    </tr></tfoot>`;

  const kroppar = data.löpare
    .map((l) => {
      const klasser = [l.ärProfil ? 'profil' : '', l.ärFöljd ? 'foljd' : ''].filter(Boolean).join(' ');
      const status = statusText(l.status, l.godkänd);
      const celler = kolumner
        .map((k) => {
          const s = l.sträckor.find((x) => x.nyckel === k.nyckel);
          if (!s || s.tidSek === null) return '<td class="svag">–</td>';
          const bäst = s.placering === 1;
          const cellKlass = [bäst ? 'bast' : '', s.ärBom ? 'bom' : ''].filter(Boolean).join(' ');
          const visad = kumulativ ? s.kumulativSek : s.tidSek;
          const bomtext = s.ärBom ? `<br><span class="bomtext">+${formateraTid(s.deltaSek)}</span>` : '';
          return `<td class="${cellKlass}">${formateraTid(visad)}
            <span class="plac">(${s.placering ?? '–'})</span>${bomtext}</td>`;
        })
        .join('');

      const bomsammanfattning = l.antalBommar > 0 ? ` <span class="bomtext">${l.antalBommar} bom</span>` : '';
      // Klungindex bara när det finns något att rapportera — de flesta springer ensamma.
      const klunga =
        l.klungIndex > 5
          ? ` <span class="klunga-marke" title="drag ${l.dragIndex} %, häng ${l.hängIndex} %">${
              l.hängIndex > l.dragIndex ? 'hängde' : 'drog'
            } ${Math.round(l.klungIndex)} %</span>`
          : '';
      return `<tr class="${klasser}">
        <td class="namn">${esc(l.namn)}${l.ärProfil ? ' <span class="marke">du</span>' : ''}
          <div class="under svag">${esc(l.organisation ?? '')}${bomsammanfattning}${klunga}</div></td>
        <td>${status ? `<span class="svag">${esc(status)}</span>` : formateraTid(l.tidSek)}
          <span class="plac">(${l.placering ?? '–'})</span></td>
        <td>${l.felfriTidSek ? formateraTid(l.felfriTidSek) : '<span class="svag">–</span>'}</td>
        ${celler}
      </tr>`;
    })
    .join('');

  const varning = data.tillräckligtUnderlag
    ? ''
    : '<p class="tom">Klassen är för liten för bomanalys — sträcktiderna visas ändå. ' +
      '<span data-hjalp="litet-underlag"></span></p>';

  const ideal = data.idealtidSek
    ? `<p class="svag" style="font-size:0.8rem">Idealtid: ${formateraTid(data.idealtidSek)}
        <span data-hjalp="idealtid"></span></p>`
    : '';

  const k = data.klunga ?? {};
  const klungNot = k.antalMätbara
    ? `<p class="svag" style="font-size:0.8rem;margin:0.2rem 0 0">Klunganalys på ${
        k.antalMätbara
      } löpare <span data-hjalp="klunga"></span>${
        k.tilldeladStart
          ? ' · <em>tilldelade starttider — bygger på att alla startade på sin tid</em>'
          : ''
      }</p>`
    : '';

  // Hur hade det gått om ingen bommat? Ofta en helt annan resultatlista.
  const utan = (data.utanBommar ?? []).slice(0, 10);
  const utanLista = utan.length
    ? `<details class="utan-bommar"><summary>Resultat utan bommar
         <span data-hjalp="utan-bommar"></span></summary>` +
      utan
        .map(
          (l) => `<div class="rad">
            <div><div class="titel">${l.placeringUtanBommar}. ${esc(l.namn)}${
              l.ärProfil ? ' <span class="marke">du</span>' : ''
            }</div>
            <div class="under">faktiskt ${l.placering ?? '–'} · ${
              l.tidsförlustSek ? `<span class="bomtext">${formateraTid(l.tidsförlustSek)} bommat</span>` : 'inga bommar'
            }</div></div>
            <div class="höger siffra">${formateraTid(l.felfriTidSek)}</div>
          </div>`,
        )
        .join('') +
      '</details>'
    : '';

  q('#tabell').innerHTML =
    varning +
    `<div class="tabellhölje"><table class="strackor">${huvud}<tbody>${kroppar}</tbody>${fot}</table></div>` +
    ideal +
    klungNot +
    utanLista;
  ritaHjälp(q('#tabell'));
}

for (const id of ['#troskelSek', '#troskelProcent', '#visaKumulativ']) {
  q(id).addEventListener('change', ladda);
}

await ladda();
