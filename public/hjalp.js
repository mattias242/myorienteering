// Gör om <span data-hjalp="nyckel"></span> till en (i)-knapp med en utfällbar förklaring.
//
// Tryck, inte hover: sidan används mest i mobilen, och en tooltip som kräver muspekare
// är osynlig där. Panelen ligger kvar tills man stänger den, så man kan läsa förklaringen
// medan man tittar på siffran den gäller.
import { hjälptext } from './hjalptexter.js';

let räknare = 0;

const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/** Minimal formatering: **fet** och blankradsbrytning. Texten är vår egen, inte främmande. */
function tillHtml(text) {
  return text
    .split('\n\n')
    .map((stycke) => `<p>${esc(stycke).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')}</p>`)
    .join('');
}

/** Kopplar på alla hjälpikoner i ett träd. Anropas om efter att innehåll ritats om. */
export function ritaHjälp(rot = document) {
  for (const plats of rot.querySelectorAll('[data-hjalp]')) {
    if (plats.dataset.hjalpKlar === 'ja') continue;
    const post = hjälptext(plats.dataset.hjalp);
    if (!post) continue;

    const id = `hjalp-${++räknare}`;
    plats.dataset.hjalpKlar = 'ja';
    plats.classList.add('hjalp-plats');
    plats.innerHTML =
      `<button type="button" class="info" aria-expanded="false" aria-controls="${id}" ` +
      `aria-label="Förklaring: ${esc(post.rubrik)}">i</button>` +
      `<span class="hjalp" id="${id}" role="note" hidden>` +
      `<strong class="hjalp-rubrik">${esc(post.rubrik)}</strong>${tillHtml(post.text)}</span>`;

    const knapp = plats.querySelector('button');
    const panel = plats.querySelector('.hjalp');
    knapp.addEventListener('click', (e) => {
      e.stopPropagation();
      const öppen = !panel.hidden;
      stängAlla(rot);
      if (öppen) return;
      panel.hidden = false;
      knapp.setAttribute('aria-expanded', 'true');
    });
  }
}

function stängAlla(rot = document) {
  for (const p of rot.querySelectorAll('.hjalp')) p.hidden = true;
  for (const k of rot.querySelectorAll('button.info')) k.setAttribute('aria-expanded', 'false');
}

// Klick utanför och Escape stänger — annars blir en öppen panel kvar i vägen.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.hjalp-plats')) stängAlla();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') stängAlla();
});
