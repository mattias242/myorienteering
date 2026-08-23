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
    // Stafettspecifika: ett anmält lag som ströks före start, och ett som stod kvar
    // som anmält utan att komma iväg — IOF kallar det "har ännu inte startat", vilket
    // för en avgjord tävling betyder att det aldrig blev av (KRAV-23).
    Cancelled: 'struket',
    Inactive: 'ej start',
  };
  // Okänd kod visas som den är, i gemener. Det är fulare än en översättning men
  // ärligare än att gissa vad Eventor menade.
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
    ['index.html', 'Översikt'],
    ['person.html', 'Min utveckling'],
    ['konkurrenter.html', 'Konkurrenter'],
    ['stafett.html', 'Stafett'],
    ['klubb.html', 'Klubben'],
  ];
  return `<nav>${sidor
    .map(([fil, namn]) => `<a href="${fil}${p}" class="${fil === aktiv ? 'aktiv' : ''}">${namn}</a>`)
    .join('')}</nav>`;
}

/**
 * Skalet: sidomeny och sidrubrik.
 *
 * Menyn ligger i en <aside> som CSS lägger till vänster på skärm och överst i
 * mobilen. Rubriken hör däremot till innehållet och skrivs in först i <main> —
 * annars konkurrerar den med menyn om blicken på en bred skärm.
 *
 * #huvud-profil och nav a[href] måste finnas kvar: visaAktivProfil() skriver i
 * det förra och uppdateraNavProfil() skriver om det senare vid profilbyte.
 */
export function ritaHuvud(titel, aktivSida) {
  const sido = document.createElement('aside');
  sido.className = 'sido';
  sido.innerHTML = `<div class="ordmarke"><span class="ring"></span>MyO</div>${navigering(aktivSida)}`;
  document.body.prepend(sido);

  const huvud = document.createElement('div');
  huvud.className = 'sidhuvud';
  huvud.innerHTML = `<h1>${esc(titel)}</h1><span id="huvud-profil" class="marke"></span>`;
  document.querySelector('main')?.prepend(huvud);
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

/**
 * Bubbeldiagram över konkurrenter (KRAV-22).
 *
 * x = grundfart, hur snabba de är på felfri tid jämfört med dig. Vänster är
 * snabbare. y = hur mycket de själva tappar på bommar. Bubblans storlek är
 * antalet gemensamma starter, alltså hur mycket underlag punkten vilar på.
 *
 * Läsanvisning: uppe till vänster sitter de som är snabbare än du men bommar —
 * dem slår du genom att gå rent. Nere till vänster sitter de som är snabbare
 * *och* felfria, och där finns ingen genväg.
 *
 * Skalorna kapas vid 90:e percentilen så att ett enda katastroflopp inte trycker
 * ihop alla andra i ett hörn. Kapade punkter klistras mot kanten, som i trendgrafen.
 */
export function bubbelGraf(bubblor) {
  if (bubblor.length === 0) {
    return '<p class="tom">Inga gemensamma lopp att rita ännu.</p>';
  }

  const b = 340;
  const h = 220;
  const vä = 44;
  const hö = 14;
  const upp = 22;
  const ned = 34;

  const kvant = (tal, andel) => {
    const s = [...tal].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(andel * s.length))];
  };

  const maxX = Math.max(60, kvant(bubblor.map((p) => Math.abs(p.grundfartSek)), 0.9));
  const maxY = Math.max(60, kvant(bubblor.map((p) => p.bomtidSek), 0.9));
  const klamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const px = (v) => vä + ((klamp(v, -maxX, maxX) + maxX) / (2 * maxX)) * (b - vä - hö);
  const py = (v) => h - ned - (klamp(v, 0, maxY) / maxY) * (h - upp - ned);
  const radie = (n) => Math.min(11, 3 + Math.sqrt(n) * 1.8);

  const mmss = (sek) => {
    const m = Math.floor(Math.abs(sek) / 60);
    const s = Math.abs(sek) % 60;
    return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s} s`;
  };

  const nollinje =
    `<line x1="${px(0).toFixed(1)}" y1="${upp}" x2="${px(0).toFixed(1)}" y2="${h - ned}" ` +
    `class="axel" stroke-dasharray="3 3"/>`;
  const basinje = `<line x1="${vä}" y1="${h - ned}" x2="${b - hö}" y2="${h - ned}" class="axel"/>`;

  const yTopp =
    `<line x1="${vä - 3}" y1="${py(maxY).toFixed(1)}" x2="${vä}" y2="${py(maxY).toFixed(1)}" class="axel"/>` +
    `<text x="${vä - 6}" y="${(py(maxY) + 3).toFixed(1)}" class="tick" text-anchor="end">${mmss(maxY)}</text>`;

  const xTick = (v) =>
    `<text x="${px(v).toFixed(1)}" y="${h - ned + 13}" class="tick" text-anchor="middle">` +
    `${v === 0 ? '0' : `${v > 0 ? '+' : '−'}${mmss(v)}`}</text>`;

  const punkter = [...bubblor]
    // Stora bubblor först, så att små inte försvinner under dem.
    .sort((x, y) => y.gemensammaStarter - x.gemensammaStarter)
    .map((p) => {
      const snabbare = p.grundfartSek < 0;
      const titel =
        `${p.namn}${p.organisation ? ` (${p.organisation})` : ''} — ` +
        `${p.grundfartSek === 0 ? 'lika snabb som du' : `${mmss(p.grundfartSek)} ${snabbare ? 'snabbare' : 'långsammare'}`}` +
        ` i grunden, bommar ${mmss(p.bomtidSek)} per lopp, ${p.gemensammaStarter} möten`;
      return (
        `<circle class="bubbla ${p.följd ? 'foljd' : 'forslag'}" data-person="${p.personId}" ` +
        `cx="${px(p.grundfartSek).toFixed(1)}" cy="${py(p.bomtidSek).toFixed(1)}" r="${radie(p.gemensammaStarter).toFixed(1)}">` +
        `<title>${esc(titel)}</title></circle>`
      );
    })
    .join('');

  return (
    `<svg class="bubbel" viewBox="0 0 ${b} ${h}" role="img" aria-label="Konkurrenter efter grundfart och bomtid">` +
    `${basinje}${nollinje}` +
    `${yTopp}` +
    `${xTick(-maxX)}${xTick(0)}${xTick(maxX)}` +
    `<text x="0" y="10" class="tick">↑ bommad tid per lopp</text>` +
    `<text x="${vä}" y="${h - 4}" class="tick">← snabbare</text>` +
    `<text x="${b - hö}" y="${h - 4}" class="tick" text-anchor="end">långsammare →</text>` +
    `${punkter}</svg>`
  );
}

// --- Förhämtning ------------------------------------------------------------
//
// Sidorna är fyra vanliga dokument, inte en SPA. Det som gör ett sidbyte
// hackigt är inte navigeringen utan väntan på API:t — "Min utveckling" räknar
// om varje lopp i spegeln. Genom att hämta svaret i bakgrunden medan man ändå
// tittar på startsidan är det redan på plats när man klickar.
//
// sessionStorage och inte en variabel: en vanlig navigering slänger allt
// JS-minne. Lagringen är per flik och försvinner när fliken stängs.

const CACHE_PREFIX = 'myo:cache:';

/** Så länge ett förhämtat svar får användas. Synk och följ/avfölj tömmer cachen ändå. */
export const FÖRHÄMTNING_SEK = 180;

/** Läser ett sparat svar som är yngre än maxÅlderSek. Returnerar null annars. */
function läsCache(url, maxÅlderSek) {
  try {
    const rå = sessionStorage.getItem(CACHE_PREFIX + url);
    if (!rå) return null;
    const { tid, data } = JSON.parse(rå);
    return Date.now() - tid < maxÅlderSek * 1000 ? data : null;
  } catch {
    // Privat läge, full kvot eller trasig post — cachen är en bekvämlighet.
    return null;
  }
}

function skrivCache(url, data) {
  try {
    sessionStorage.setItem(CACHE_PREFIX + url, JSON.stringify({ tid: Date.now(), data }));
  } catch {
    /* full kvot: strunta i det, nästa sida hämtar som vanligt */
  }
}

/** Tömmer förhämtningen. Måste köras efter en synk, annars visas gamla siffror. */
export function glömFörhämtat() {
  try {
    for (const nyckel of Object.keys(sessionStorage)) {
      if (nyckel.startsWith(CACHE_PREFIX)) sessionStorage.removeItem(nyckel);
    }
  } catch {
    /* ingen sessionStorage att tömma */
  }
}

/**
 * Hämtar adresserna i bakgrunden när webbläsaren ändå är sysslolös, så att
 * nästa sida har svaret färdigt. Fel ignoreras med flit — en förhämtning som
 * misslyckas ska inte synas någonstans, sidan hämtar då som vanligt.
 */
export function förhämta(urlar) {
  const kör = () => {
    for (const url of urlar) {
      if (läsCache(url, FÖRHÄMTNING_SEK)) continue;
      fetch(url)
        .then((svar) => (svar.ok ? svar.json() : null))
        .then((data) => data && skrivCache(url, data))
        .catch(() => {});
    }
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(kör, { timeout: 2000 });
  else setTimeout(kör, 300);
}

/**
 * Som hämta(), men tar ett förhämtat svar om det finns och är färskt.
 * Faller tillbaka på ett riktigt anrop annars — anroparen märker ingen skillnad.
 */
export async function hämtaFörhämtat(url) {
  const sparat = läsCache(url, FÖRHÄMTNING_SEK);
  if (sparat) return sparat;
  const data = await hämta(url);
  skrivCache(url, data);
  return data;
}

// --- Distansval --------------------------------------------------------------
//
// Eventors egna värden i adressen, svenska etiketter i knappen — samma skäl som
// att statuskoderna lagras oöversatta. Stafett saknas med flit: spegeln bär inga
// stafettresultat alls, eftersom lib/eventor-xml.js bara läser <PersonResult> och
// stafetter kommer som <TeamResult>. En knapp som alltid ger tomt vore ett löfte
// vi inte kan hålla.

export const DISTANSER = [
  ['', 'Alla'],
  ['Sprint', 'Sprint'],
  ['Middle', 'Medel'],
  ['Long', 'Lång'],
];

export const distansEtikett = (värde) => DISTANSER.find(([v]) => v === värde)?.[1] ?? 'Alla';

/** Ritar knappraden. Knapparna bär data-distans och hanteras av sidans klicklyssnare. */
export function ritaDistansval(element, vald) {
  element.innerHTML = DISTANSER.map(
    ([värde, text]) =>
      `<button class="liten ${värde === vald ? 'primar' : ''}" data-distans="${värde}">${text}</button>`,
  ).join('');
}

/**
 * Placeringskurvan genom en stafett (KRAV-23).
 *
 * En linje per lag, x = växling, y = placering. **Y-axeln är vänd**: plats 1 ligger
 * överst, som i en resultatlista. Det är stafettens egen berättelse och något ingen
 * annan vy i systemet kan visa — att laget låg trea efter första växeln, tappade
 * till femte, och tog sig tillbaka.
 *
 * Bara lag med placering på varje växel ritas. Ett lag som brutit har en kurva som
 * slutar i tomma intet, och en linje som bara försvinner läses som att laget föll
 * tillbaka — inte som att det aldrig kom fram.
 */
export function placeringskurva(lag, { mittLagId = null } = {}) {
  const serier = lag
    .map((l) => ({
      id: l.id,
      namn: l.namn,
      mitt: l.id === mittLagId,
      platser: l.sträckor.map((s) => s.lagplaceringEfter),
    }))
    .filter((s) => s.platser.length > 1 && s.platser.every((p) => typeof p === 'number' && p > 0));

  if (serier.length < 2) return '';

  const växlingar = Math.max(...serier.map((s) => s.platser.length));
  const sämsta = Math.max(...serier.flatMap((s) => s.platser));
  const b = 340;
  const h = 200;
  const vä = 26;
  const hö = 12;
  const upp = 14;
  const ned = 26;

  const px = (i) => vä + (växlingar > 1 ? i / (växlingar - 1) : 0.5) * (b - vä - hö);
  // Plats 1 överst: y växer nedåt med placeringen.
  const py = (plats) => upp + ((plats - 1) / Math.max(1, sämsta - 1)) * (h - upp - ned);

  const linje = (s) =>
    `<polyline class="kurva ${s.mitt ? 'mitt' : ''}" points="${s.platser
      .map((p, i) => `${px(i).toFixed(1)},${py(p).toFixed(1)}`)
      .join(' ')}" fill="none"><title>${esc(s.namn)}</title></polyline>`;

  // Mitt lag ritas sist så att det hamnar överst bland de andra.
  const ordnade = [...serier.filter((s) => !s.mitt), ...serier.filter((s) => s.mitt)];

  const axel =
    `<text x="0" y="${py(1) + 3}" class="tick">1</text>` +
    `<text x="0" y="${py(sämsta) + 3}" class="tick">${sämsta}</text>` +
    Array.from({ length: växlingar }, (_, i) =>
      `<text x="${px(i).toFixed(1)}" y="${h - 8}" class="tick" text-anchor="middle">${i + 1}</text>`,
    ).join('');

  return (
    `<svg class="placeringskurva" viewBox="0 0 ${b} ${h}" role="img" ` +
    `aria-label="Lagens placering efter varje växling">${axel}${ordnade.map(linje).join('')}</svg>`
  );
}
