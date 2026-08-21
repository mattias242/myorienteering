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
function kvantil(sorterade, q) {
  if (sorterade.length === 0) return 0;
  const i = Math.min(sorterade.length - 1, Math.max(0, Math.round(q * (sorterade.length - 1))));
  return sorterade[i];
}

/** Glidande median — visar formen utan att jämna bort en verklig svacka. */
function glidandeMedian(värden, fönster) {
  const halva = Math.floor(fönster / 2);
  return värden.map((_, i) => {
    const del = värden.slice(Math.max(0, i - halva), i + halva + 1).sort((a, b) => a - b);
    const m = del.length >> 1;
    return del.length % 2 ? del[m] : (del[m - 1] + del[m]) / 2;
  });
}

/**
 * Trendgraf över lopp.
 *
 * Med `x` på punkterna placeras de på en riktig tidsaxel; utan blir de jämnt fördelade.
 *
 * Två saker som skarp data tvingade fram: med drygt hundra lopp blir en sammanhängande
 * linje en seismograf där ingen form går att läsa, så många punkter ritas som prickar
 * med en glidande median genom. Och skalan sätts på kvantiler i stället för min och max
 * — ett enda katastroflopp tryckte annars ihop alla andra lopp till ett streck.
 */
export function trendGraf(punkter, { högreÄrBättre = true, band = false, trendlinje = null } = {}) {
  if (punkter.length < 2) return '<p class="tom">För få lopp för en trend ännu.</p>';
  const b = 320;
  const h = 120;
  const marginal = 8;
  const värden = punkter.map((p) => p.värde);

  const alla = band
    ? punkter.flatMap((p) => [p.värde - (p.spann ?? 0), p.värde + (p.spann ?? 0)])
    : värden;
  const sorterade = [...alla].sort((a, b2) => a - b2);
  let min = kvantil(sorterade, 0.03);
  let max = kvantil(sorterade, 0.97);
  if (trendlinje) {
    min = Math.min(min, trendlinje.från.värde, trendlinje.till.värde);
    max = Math.max(max, trendlinje.från.värde, trendlinje.till.värde);
  }
  const marg = (max - min) * 0.08 || 0.01;
  min -= marg;
  max += marg;
  const spann = max - min || 1;

  const harX = punkter.every((p) => Number.isFinite(p.x));
  const minX = harX ? Math.min(...punkter.map((p) => p.x)) : 0;
  const maxX = harX ? Math.max(...punkter.map((p) => p.x)) : punkter.length - 1;
  const xSpann = maxX - minX || 1;

  const px = (p, i) => marginal + ((harX ? p.x - minX : i) / xSpann) * (b - 2 * marginal);
  const py = (v) => {
    // Värden utanför skalan klistras mot kanten i stället för att ritas utanför bilden.
    const andel = Math.max(0, Math.min(1, (v - min) / spann));
    return h - marginal - (högreÄrBättre ? andel : 1 - andel) * (h - 2 * marginal);
  };

  const många = punkter.length > 25;

  let bandYta = '';
  if (band && !många) {
    const övre = punkter.map((p, i) => `${px(p, i).toFixed(1)},${py(p.värde + (p.spann ?? 0)).toFixed(1)}`);
    const undre = punkter
      .map((p, i) => `${px(p, i).toFixed(1)},${py(p.värde - (p.spann ?? 0)).toFixed(1)}`)
      .reverse();
    bandYta = `<polygon points="${[...övre, ...undre].join(' ')}" fill="currentColor" opacity="0.12"/>`;
  }

  let linjer = '';
  if (många) {
    const fönster = Math.max(3, Math.min(15, Math.round(punkter.length / 10) * 2 + 1));
    const jämn = glidandeMedian(värden, fönster);
    const linje = punkter.map((p, i) => `${px(p, i).toFixed(1)},${py(jämn[i]).toFixed(1)}`).join(' ');
    linjer = `<polyline points="${linje}" fill="none" stroke="currentColor" stroke-width="2" opacity="0.85"/>`;
  } else {
    const linje = punkter.map((p, i) => `${px(p, i).toFixed(1)},${py(p.värde).toFixed(1)}`).join(' ');
    linjer = `<polyline points="${linje}" fill="none" stroke="currentColor" stroke-width="2" opacity="0.75"/>`;
  }

  const prickar = punkter
    .map((p, i) => {
      const r = många ? 1.6 : 3;
      return `<circle cx="${px(p, i).toFixed(1)}" cy="${py(p.värde).toFixed(1)}" r="${r}"><title>${esc(p.etikett)}</title></circle>`;
    })
    .join('');

  let trend = '';
  if (trendlinje) {
    trend = `<line x1="${px({ x: trendlinje.från.x }, 0).toFixed(1)}" y1="${py(trendlinje.från.värde).toFixed(1)}"
      x2="${px({ x: trendlinje.till.x }, punkter.length - 1).toFixed(1)}" y2="${py(trendlinje.till.värde).toFixed(1)}"
      stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.5"/>`;
  }

  return `<svg class="trend" viewBox="0 0 ${b} ${h}" preserveAspectRatio="none" role="img">
    ${bandYta}
    ${linjer}
    ${trend}
    <g fill="currentColor" opacity="${många ? 0.45 : 1}">${prickar}</g>
  </svg>`;
}
