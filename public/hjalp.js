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
      hållInomSkärmen(panel);
    });
  }
}

/**
 * Panelen är vänsterankrad vid ikonen. Sitter ikonen långt till höger — i en
 * nyckeltalsruta eller en tabellcell — hamnar panelen utanför skärmen på en mobil.
 * Att täcka varje sådant läge med egna CSS-regler blir en jakt utan slut; mät i
 * stället efter att den visats och putta in den.
 */
function hållInomSkärmen(panel) {
  const marginal = 8;
  panel.style.marginLeft = '';
  const rect = panel.getBoundingClientRect();
  const utanförHöger = rect.right - (window.innerWidth - marginal);
  if (utanförHöger > 0) {
    // Flytta vänsterut, men aldrig så långt att vänsterkanten hamnar utanför.
    panel.style.marginLeft = `${-Math.min(utanförHöger, rect.left - marginal)}px`;
  }
}

function stängAlla() {
  for (const p of document.querySelectorAll('.hjalp')) p.hidden = true;
  for (const k of document.querySelectorAll('button.info')) k.setAttribute('aria-expanded', 'false');
}

// Klick utanför och Escape stänger — annars blir en öppen panel kvar i vägen.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.hjalp-plats')) stängAlla();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') stängAlla();
});
