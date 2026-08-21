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

function rita(data) {
  q('#rubrik').textContent = `${data.eventNamn ?? 'Tävling'} · ${data.klassNamn ?? ''} · ${data.datum ?? ''}`;
  document.title = `${data.klassNamn ?? 'Klass'} — ${data.eventNamn ?? 'MyOrienteering'}`;

  if (data.löpare.length === 0) {
    q('#tabell').innerHTML = '<p class="tom">Inga resultat i den här klassen.</p>';
    return;
  }

  const kumulativ = q('#visaKumulativ').checked;

  // Banans sträckor tas från den löpare som har flest — extrastämplingar hos någon
  // enstaka löpare får inte bestämma kolumnerna.
  const mall = data.löpare.reduce((a, l) => (l.sträckor.length > a.sträckor.length ? l : a), data.löpare[0]);
  const kolumner = mall.sträckor.map((s) => ({ nyckel: s.nyckel, kod: s.kontrollkod, ordning: s.ordning }));

  const huvud = `<thead><tr>
      <th class="namn">Namn</th>
      <th>Tid</th>
      <th>Felfri</th>
      ${kolumner.map((k, i) => `<th>${i + 1}<br><span class="svag">${esc(k.kod)}</span></th>`).join('')}
    </tr></thead>`;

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
      return `<tr class="${klasser}">
        <td class="namn">${esc(l.namn)}${l.ärProfil ? ' <span class="marke">du</span>' : ''}
          <div class="under svag">${esc(l.organisation ?? '')}${bomsammanfattning}</div></td>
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

  q('#tabell').innerHTML =
    varning +
    `<div class="tabellhölje"><table class="strackor">${huvud}<tbody>${kroppar}</tbody></table></div>` +
    ideal;
  ritaHjälp(q('#tabell'));
}

for (const id of ['#troskelSek', '#troskelProcent', '#visaKumulativ']) {
  q(id).addEventListener('change', ladda);
}

await ladda();
