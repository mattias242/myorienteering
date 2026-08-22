// Bomanalys enligt WinSplits publicerade algoritm (KRAV-5).
// Ren kärna: in kommer en klass löpare med kumulativa sträcktider, ut kommer
// prestationsindex, bommar och tidsförluster. Ingen IO, inga beroenden.
//
// Avvikelse mot WinSplits (KRAV-6): normalprestationen är en OVIKTAD median.
// WinSplits viktar med sträcklängd, men sträcklängder per sträcka finns inte i
// den data vi kan hämta. Avvikelsen mäts i tools/korsvalidera-winsplits.mjs.

/** Minsta antal jämförelselöpare på en sträcka för att en bomflagg ska vara meningsfull (KRAV-7). */
const MIN_UNDERLAG = 3;

/**
 * Härleder sträcktider ur kumulativa splits.
 * En sträcka går bara att mäta när både dess början och slut har en tid.
 */
export function sträcktider(resultat) {
  const splits = [...(resultat.splits ?? [])].sort((a, b) => a.ordning - b.ordning);

  // Kumulativa tider måste växa längs banan. En tid som motsäger ordningen kommer
  // nästan alltid från en kontrollenhet med felställd klocka, precis som en stämpling
  // kan saknas helt. I båda fallen blir sträckan dit omätbar — och sträckan därifrån
  // också, eftersom den då spänner över två sträckor och inte går att jämföra med
  // klassens referens för en enskild sträcka. Hellre ingen siffra än en påhittad.
  let baslinje = 0;
  let lucka = false;
  let frånKod = 'S';

  const sträckor = splits.map((s) => {
    const trovärdig = s.kumulativSek !== null && s.kumulativSek > baslinje;
    const mätbar = trovärdig && !lucka;
    const sträcka = {
      ordning: s.ordning,
      kontrollkod: s.kontrollkod,
      frånKod,
      kumulativSek: trovärdig ? s.kumulativSek : null,
      tidSek: mätbar ? s.kumulativSek - baslinje : null,
    };
    if (trovärdig) {
      baslinje = s.kumulativSek;
      lucka = false;
    } else {
      lucka = true;
    }
    frånKod = s.kontrollkod;
    return sträcka;
  });

  // Sista sträckan in i mål läggs bara till när den finns på riktigt. I vissa
  // exporter är sista stämplingen målenheten, och då vore målsträckan noll lång.
  const sista = splits.at(-1);
  if (sista && resultat.tidSek && resultat.tidSek > baslinje) {
    sträckor.push({
      ordning: sista.ordning + 1,
      kontrollkod: 'M',
      frånKod: sista.kontrollkod,
      kumulativSek: resultat.tidSek,
      tidSek: lucka ? null : resultat.tidSek - baslinje,
    });
  }

  return sträckor;
}

/** Medelvärdet av de 25 % snabbaste tiderna — WinSplits robusta referens. */
function toppReferens(tider) {
  if (tider.length === 0) return null;
  const sorterade = [...tider].sort((a, b) => a - b);
  const antal = Math.max(1, Math.ceil(sorterade.length * 0.25));
  const topp = sorterade.slice(0, antal);
  return topp.reduce((a, b) => a + b, 0) / topp.length;
}

function median(värden) {
  if (värden.length === 0) return null;
  const s = [...värden].sort((a, b) => a - b);
  const mitt = Math.floor(s.length / 2);
  return s.length % 2 ? s[mitt] : (s[mitt - 1] + s[mitt]) / 2;
}

function standardavvikelse(värden) {
  if (värden.length < 2) return null;
  const snitt = värden.reduce((a, b) => a + b, 0) / värden.length;
  const varians = värden.reduce((a, v) => a + (v - snitt) ** 2, 0) / (värden.length - 1);
  return Math.sqrt(varians);
}

/**
 * Analyserar en hel klass.
 * @param {Array} resultat  Löpare enligt lib/eventor-xml.js: { person, tidSek, godkänd, splits }
 * @param {{tröskelSek?: number, tröskelProcent?: number}} val
 */
export function analyseraKlass(resultat, val = {}) {
  const tröskelSek = val.tröskelSek ?? 20;
  const tröskelProcent = val.tröskelProcent ?? 20;

  const löpare = resultat.map((r) => ({
    personId: r.person?.id ?? null,
    namn: r.person?.namn ?? '',
    organisation: r.person?.organisation ?? null,
    tidSek: r.tidSek ?? null,
    placering: r.placering ?? null,
    status: r.status ?? null,
    godkänd: r.godkänd === true,
    sträckor: sträcktider(r),
  }));

  const antalSträckor = Math.max(0, ...löpare.map((l) => l.sträckor.length));

  // Sträckans identitet är kontrollkodsparet, inte dess ordningstal. En löpare med
  // en extrastämpling får alla följande ordningstal förskjutna, och skulle annars
  // jämföras mot fel sträcka hela vägen in i mål.
  for (const l of löpare) {
    for (const s of l.sträckor) s.nyckel = `${s.frånKod}>${s.kontrollkod}`;
  }

  // Referenstider per sträcka. Bara godkända löpare ingår i underlaget (KRAV-8):
  // en felstämplad kan ha stått still och letat, och skulle förvrida referensen.
  const referens = new Map();
  for (const l of löpare) {
    if (!l.godkänd) continue;
    for (const s of l.sträckor) {
      if (typeof s.tidSek !== 'number' || s.tidSek <= 0) continue;
      if (!referens.has(s.nyckel)) referens.set(s.nyckel, []);
      referens.get(s.nyckel).push(s.tidSek);
    }
  }

  const referensPer = new Map();
  for (const [nyckel, tider] of referens) {
    referensPer.set(nyckel, {
      tider,
      topp: toppReferens(tider),
      bästa: Math.min(...tider),
      antal: tider.length,
    });
  }

  const tillräckligtUnderlag = [...referensPer.values()].some((r) => r.antal >= MIN_UNDERLAG);

  // Steg 1: prestationsindex per sträcka.
  //
  // Underlagsspärren är inte en detalj. En sträcka bara en löpare sprungit har sig
  // själv som referens — topp blir hens egen tid och index exakt 1,0. Utan spärren
  // späds normalprestationen ut mot 1 av påhittade ettor, och analysen blir tyst fel
  // i stället för utebliven. Det händer vid extrastämplingar, och skulle hända på
  // varje gafflad bana.
  for (const l of löpare) {
    for (const s of l.sträckor) {
      const ref = referensPer.get(s.nyckel);
      const nogUnderlag = (ref?.antal ?? 0) >= MIN_UNDERLAG;
      s.pi = nogUnderlag && ref.topp && s.tidSek ? ref.topp / s.tidSek : null;
    }
  }

  // Steg 2: normalprestation = median av löparens index (oviktad, se KRAV-6).
  for (const l of löpare) {
    const index = l.sträckor.map((s) => s.pi).filter((p) => typeof p === 'number' && p > 0);
    l.piNormal = median(index);
    l.konsistens = standardavvikelse(index);
  }

  // Steg 3 och 4: förväntad tid, avvikelse och bomflagg.
  for (const l of löpare) {
    let tidsförlust = 0;
    let bommar = 0;
    let mätbara = 0;

    l.sträckor.forEach((s) => {
      const ref = referensPer.get(s.nyckel);
      const topp = ref?.topp ?? null;
      const nogUnderlag = (ref?.antal ?? 0) >= MIN_UNDERLAG;
      s.bästaSek = ref?.bästa ?? null;
      s.placering = placeringPåSträcka(löpare, s.nyckel, s.tidSek);

      if (!topp || !l.piNormal || !s.tidSek) {
        s.förväntadSek = null;
        s.deltaSek = null;
        s.deltaProcent = null;
        s.ärBom = false;
        return;
      }

      mätbara += 1;
      const förväntad = topp / l.piNormal;
      const delta = s.tidSek - förväntad;
      const deltaProcent = (delta / förväntad) * 100;

      s.förväntadSek = Math.round(förväntad);
      s.deltaSek = Math.round(delta);
      s.deltaProcent = Number(deltaProcent.toFixed(1));
      s.ärBom =
        tillräckligtUnderlag && nogUnderlag && delta > tröskelSek && deltaProcent > tröskelProcent;

      if (s.ärBom) {
        tidsförlust += s.deltaSek;
        bommar += 1;
      }
    });

    l.tidsförlustSek = tidsförlust;
    l.antalBommar = bommar;
    l.bomfrekvens = mätbara > 0 ? Number((bommar / mätbara).toFixed(3)) : null;
    l.felfriTidSek = l.tidSek !== null ? l.tidSek - tidsförlust : null;
  }

  // Idealtiden ("Supermans tid") summerar bästa tid på banans egna sträckor. Extra-
  // stämplingar bildar sträckor som bara en enda löpare har, och hör inte till banan.
  const banansSträckor = [...referensPer.entries()].filter(([, r]) => r.antal >= MIN_UNDERLAG);
  const idealtidSek = banansSträckor.length
    ? Math.round(banansSträckor.reduce((a, [, r]) => a + r.bästa, 0))
    : null;

  const sträckor = sammanfattaSträckor(löpare, referensPer);
  for (const l of löpare) {
    l.placeringsfördelning = placeringsfördelning(l);
    const rankade = l.sträckor
      .filter((s) => typeof s.pi === 'number' && s.tidSek)
      .sort((a, b) => b.pi - a.pi);
    l.bästaSträcka = rankade[0] ?? null;
    l.sämstaSträcka = rankade.at(-1) ?? null;
    l.tidEfterLedare = tidEfterLedare(l, löpare);
  }

  // Resultatlistan som den hade sett ut om ingen bommat — "jag hade varit trea".
  const utanBommar = löpare
    .filter((l) => l.godkänd && l.felfriTidSek)
    .sort((a, b) => a.felfriTidSek - b.felfriTidSek)
    .map((l, i) => {
      l.placeringUtanBommar = i + 1;
      return l;
    });

  return {
    löpare,
    sträckor,
    utanBommar,
    antalSträckor,
    idealtidSek,
    tröskelSek,
    tröskelProcent,
    tillräckligtUnderlag,
    motivering: tillräckligtUnderlag ? null : 'för litet underlag',
  };
}

/**
 * Sammanfattar varje sträcka över hela klassen. Svarar på frågan som gör den egna
 * bommen begriplig: var jag ensam om att tappa här, eller var kontrollen en kluring?
 */
function sammanfattaSträckor(löpare, referensPer) {
  const mall = löpare.reduce(
    (a, l) => (l.sträckor.length > a.sträckor.length ? l : a),
    { sträckor: [] },
  );

  return mall.sträckor.map((s) => {
    const ref = referensPer.get(s.nyckel);
    const alla = löpare
      .map((l) => l.sträckor.find((x) => x.nyckel === s.nyckel))
      .filter((x) => x && typeof x.tidSek === 'number');
    const bommade = alla.filter((x) => x.ärBom).length;
    const index = alla.map((x) => x.pi).filter((p) => typeof p === 'number' && p > 0);

    return {
      ordning: s.ordning,
      nyckel: s.nyckel,
      kod: s.kontrollkod,
      frånKod: s.frånKod,
      bästaSek: ref?.bästa ?? null,
      medel25Sek: ref?.topp ? Math.round(ref.topp) : null,
      antalLöpare: alla.length,
      antalBommar: bommade,
      andelBommar: alla.length ? Number((bommade / alla.length).toFixed(3)) : null,
      // Hög spridning betyder att sträckan skilde löparna åt — ett vägvalsproblem
      // snarare än ren löpning.
      spridning: standardavvikelse(index),
    };
  });
}

const INTERVALL = [
  ['1', 1, 1],
  ['2-3', 2, 3],
  ['4-6', 4, 6],
  ['7-10', 7, 10],
  ['11-20', 11, 20],
  ['>20', 21, Infinity],
];

function placeringsfördelning(l) {
  const ut = Object.fromEntries(INTERVALL.map(([namn]) => [namn, 0]));
  for (const s of l.sträckor) {
    if (!s.placering) continue;
    const hink = INTERVALL.find(([, låg, hög]) => s.placering >= låg && s.placering <= hög);
    if (hink) ut[hink[0]] += 1;
  }
  return ut;
}

/** Tidsavstånd till den som ledde vid varje kontroll — förloppet, inte bara utfallet. */
function tidEfterLedare(l, löpare) {
  return l.sträckor.map((s) => {
    if (s.kumulativSek === null) return null;
    const kumulativa = löpare
      .map((x) => x.sträckor.find((y) => y.nyckel === s.nyckel)?.kumulativSek)
      .filter((t) => typeof t === 'number');
    if (kumulativa.length === 0) return null;
    return s.kumulativSek - Math.min(...kumulativa);
  });
}

function placeringPåSträcka(löpare, nyckel, tidSek) {
  if (!tidSek) return null;
  const snabbare = löpare.filter((l) => {
    const t = l.sträckor.find((s) => s.nyckel === nyckel)?.tidSek;
    return l.godkänd && typeof t === 'number' && t < tidSek;
  }).length;
  return snabbare + 1;
}
