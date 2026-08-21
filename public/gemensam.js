// Delade hjälpare för alla sidor. Ingen build — laddas som vanlig modul.

export const q = (s, rot = document) => rot.querySelector(s);

/** All text från Eventor passerar här innan den blir HTML — namn är främmande data. */
export function esc(värde) {
  if (värde === null || värde === undefined) return '';
  return String(värde)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formateraTid(sekunder) {
  if (sekunder === null || sekunder === undefined || !Number.isFinite(sekunder)) return '';
  const total = Math.round(Math.abs(sekunder));
  const t = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const tecken = sekunder < 0 ? '−' : '';
  return t > 0
    ? `${tecken}${t}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${tecken}${m}:${String(s).padStart(2, '0')}`;
}

export function formateraDiff(sekunder) {
  if (sekunder === null || sekunder === undefined || !Number.isFinite(sekunder)) return '';
  if (sekunder === 0) return '±0:00';
  return (sekunder > 0 ? '+' : '−') + formateraTid(Math.abs(sekunder));
}

export function statusText(status, godkänd) {
  if (godkänd) return '';
  const karta = {
    MisPunch: 'felstämpling',
    MissingPunch: 'felstämpling',
    DidNotFinish: 'bruten',
    DidNotStart: 'ej start',
    Disqualified: 'diskad',
    OverTime: 'maxtid',
    NotCompeting: 'utom tävlan',
  };
  return karta[status] ?? (status ? status.toLowerCase() : '');
}

export async function hämta(url, val) {
  const svar = await fetch(url, val);
  if (!svar.ok) {
    let text = `${svar.status}`;
    try {
      text = (await svar.json()).fel ?? text;
    } catch {
      /* behåll statuskoden */
    }
    throw new Error(text);
  }
  return svar.json();
}

/** Profilen ligger i adressen om den finns där, annars i webbläsarens minne. */
export function aktivProfil() {
  const url = new URLSearchParams(location.search).get('profil');
  if (url) return Number(url);
  try {
    const sparad = localStorage.getItem('myo-profil');
    return sparad ? Number(sparad) : null;
  } catch {
    return null;
  }
}

export function sättProfil(personId) {
  try {
    localStorage.setItem('myo-profil', String(personId));
  } catch {
    /* privat läge — profilen får väljas om */
  }
  // Länkarna i menyn bär profilen i adressen och byggs när sidan laddas. Utan den
  // här uppdateringen pekar de kvar på den profil som var vald innan bytet, och
  // nästa sida visar fel person — eller sparar följningar på fel person.
  uppdateraNavProfil(personId);
}

/** Skriver om profil-parametern i menyns länkar till den nu valda profilen. */
export function uppdateraNavProfil(personId) {
  for (const a of document.querySelectorAll('nav a[href]')) {
    const url = new URL(a.getAttribute('href'), location.href);
    url.searchParams.set('profil', String(personId));
    a.setAttribute('href', `${url.pathname.split('/').pop()}${url.search}`);
  }
}

export function navigering(aktiv) {
  const profil = aktivProfil();
  const p = profil ? `?profil=${profil}` : '';
  const sidor = [
    ['index.html', 'Hem'],
    ['person.html', 'Min utveckling'],
    ['konkurrenter.html', 'Konkurrenter'],
  ];
  return `<nav>${sidor
    .map(([fil, namn]) => `<a href="${fil}${p}" class="${fil === aktiv ? 'aktiv' : ''}">${namn}</a>`)
    .join('')}</nav>`;
}

export function ritaHuvud(titel, aktivSida) {
  const el = document.createElement('header');
  el.innerHTML = `<h1>${esc(titel)} <span id="huvud-profil" class="marke"></span></h1>${navigering(aktivSida)}`;
  document.body.prepend(el);
}

/**
 * Skriver ut vems profil sidan gäller. Utan det går det inte att se att man
 * råkat hamna på fel person — och följningar sparas på den profil sidan visar.
 */
export async function visaAktivProfil() {
  const id = aktivProfil();
  const märke = q('#huvud-profil');
  if (!märke || !id) return null;
  try {
    const profiler = await hämta('/api/profiler');
    const profil = profiler.find((p) => p.personId === id);
    märke.textContent = profil ? profil.namn : `Person ${id}`;
    return profil ?? null;
  } catch {
    märke.textContent = `Person ${id}`;
    return null;
  }
}

/** Enkel linjegraf i SVG — inget bibliotek behövs för en trendkurva. */
export function trendGraf(punkter, { högreÄrBättre = true } = {}) {
  if (punkter.length < 2) return '<p class="tom">För få lopp för en trend ännu.</p>';
  const b = 320;
  const h = 120;
  const marginal = 6;
  const värden = punkter.map((p) => p.värde);
  const min = Math.min(...värden);
  const max = Math.max(...värden);
  const spann = max - min || 1;

  const koord = (v, i) => {
    const x = marginal + (i / (punkter.length - 1)) * (b - 2 * marginal);
    const andel = (v - min) / spann;
    const y = h - marginal - (högreÄrBättre ? andel : 1 - andel) * (h - 2 * marginal);
    return [x, y];
  };

  const linje = punkter.map((p, i) => koord(p.värde, i).join(',')).join(' ');
  const prickar = punkter
    .map((p, i) => {
      const [x, y] = koord(p.värde, i);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"><title>${esc(p.etikett)}</title></circle>`;
    })
    .join('');

  return `<svg class="trend" viewBox="0 0 ${b} ${h}" preserveAspectRatio="none" role="img">
    <polyline points="${linje}" fill="none" stroke="currentColor" stroke-width="2" opacity="0.75"/>
    <g fill="currentColor">${prickar}</g>
  </svg>`;
}
