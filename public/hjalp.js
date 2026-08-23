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
      // Alltid mot hela dokumentet, aldrig mot `rot`: ikoner registreras i olika
      // omgångar (sidan först, sedan omritade block), och en stängning scopad till
      // den egna omgången lämnar kvar paneler från de andra.
      stängAlla();
      if (öppen) return;
      panel.hidden = false;
      knapp.setAttribute('aria-expanded', 'true');
      placera(knapp, panel);
      öppen_ = { knapp, panel };
    });
  }
}

/** Den panel som är öppen just nu, så att den kan följa med när sidan rullar. */
let öppen_ = null;

/**
 * Placerar panelen mot ikonen och håller den inom skärmen.
 *
 * Panelen ligger `position: fixed` och räknas alltså mot fönstret, inte mot sin
 * förälder. Det är hela poängen: som absolut positionerad klipptes den av varje
 * förälder med `overflow: hidden` — nyckeltalsrutan har det för sina rundade hörn
 * och tabellhöljet för att kunna svepas i sidled, så förklaringen kapades mitt i
 * meningen. Priset är att läget måste räknas fram, och det görs här.
 */
function placera(knapp, panel) {
  const marginal = 8;
  // Nollställ före mätning: annars mäts panelen i sitt förra läge.
  panel.style.left = '0px';
  panel.style.top = '0px';
  const k = knapp.getBoundingClientRect();
  const p = panel.getBoundingClientRect();

  // Vänsterankrad vid ikonen, men aldrig utanför skärmkanten.
  const vänster = Math.max(marginal, Math.min(k.left, window.innerWidth - p.width - marginal));

  // Under ikonen om det får plats, annars ovanför, annars klistrad mot underkanten.
  let topp = k.bottom + 6;
  if (topp + p.height > window.innerHeight - marginal) {
    const ovanför = k.top - 6 - p.height;
    topp = ovanför >= marginal ? ovanför : Math.max(marginal, window.innerHeight - p.height - marginal);
  }

  panel.style.left = `${vänster}px`;
  panel.style.top = `${topp}px`;
}

function stängAlla() {
  for (const p of document.querySelectorAll('.hjalp')) p.hidden = true;
  for (const k of document.querySelectorAll('button.info')) k.setAttribute('aria-expanded', 'false');
  öppen_ = null;
}

// En fixerad panel följer inte med sidan av sig själv. Den måste flyttas om, annars
// blir den kvar mitt på skärmen medan ikonen den hör till rullar bort.
for (const händelse of ['scroll', 'resize']) {
  window.addEventListener(
    händelse,
    () => {
      if (!öppen_ || öppen_.panel.hidden) return;
      placera(öppen_.knapp, öppen_.panel);
    },
    { passive: true },
  );
}

// Klick utanför och Escape stänger — annars blir en öppen panel kvar i vägen.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.hjalp-plats')) stängAlla();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') stängAlla();
});
