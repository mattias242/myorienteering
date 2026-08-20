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
  let föregående = 0;

  const sträckor = splits.map((s) => {
    const tidSek = s.kumulativSek === null || föregående === null ? null : s.kumulativSek - föregående;
    const sträcka = {
      ordning: s.ordning,
      kontrollkod: s.kontrollkod,
      frånKod: splits.find((f) => f.ordning === s.ordning - 1)?.kontrollkod ?? 'S',
      kumulativSek: s.kumulativSek,
      // En negativ sträcktid betyder felställd kontrollklocka, inte att någon sprang bakåt.
      tidSek: tidSek !== null && tidSek > 0 ? tidSek : null,
    };
    föregående = s.kumulativSek;
    return sträcka;
  });

  // Sista sträckan in i mål läggs bara till när den finns på riktigt. I vissa
  // exporter är sista stämplingen målenheten, och då vore målsträckan noll lång.
  const sista = splits.at(-1);
  if (sista && sista.kumulativSek !== null && resultat.tidSek) {
    const tidSek = resultat.tidSek - sista.kumulativSek;
    if (tidSek > 0) {
      sträckor.push({
        ordning: sista.ordning + 1,
        kontrollkod: 'M',
        frånKod: sista.kontrollkod,
        kumulativSek: resultat.tidSek,
        tidSek,
      });
    }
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

  // Referenstider per sträcka. Bara godkända löpare ingår i underlaget (KRAV-8):
  // en felstämplad kan ha stått still och letat, och skulle förvrida referensen.
  const referens = [];
  for (let i = 0; i < antalSträckor; i++) {
    const tider = löpare
      .filter((l) => l.godkänd)
      .map((l) => l.sträckor[i]?.tidSek)
      .filter((t) => typeof t === 'number' && t > 0);
    referens.push({ tider, topp: toppReferens(tider), bästa: tider.length ? Math.min(...tider) : null });
  }

  const tillräckligtUnderlag = referens.some((r) => r.tider.length >= MIN_UNDERLAG);

  // Steg 1: prestationsindex per sträcka.
  for (const l of löpare) {
    l.sträckor.forEach((s, i) => {
      const topp = referens[i]?.topp ?? null;
      s.pi = topp && s.tidSek ? topp / s.tidSek : null;
    });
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

    l.sträckor.forEach((s, i) => {
      const topp = referens[i]?.topp ?? null;
      const nogUnderlag = (referens[i]?.tider.length ?? 0) >= MIN_UNDERLAG;
      s.bästaSek = referens[i]?.bästa ?? null;
      s.placering = placeringPåSträcka(löpare, i, s.tidSek);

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

  const idealtidSek = referens.every((r) => r.bästa !== null)
    ? referens.reduce((a, r) => a + r.bästa, 0)
    : null;

  return {
    löpare,
    antalSträckor,
    idealtidSek,
    tröskelSek,
    tröskelProcent,
    tillräckligtUnderlag,
    motivering: tillräckligtUnderlag ? null : 'för litet underlag',
  };
}

function placeringPåSträcka(löpare, index, tidSek) {
  if (!tidSek) return null;
  const snabbare = löpare.filter((l) => {
    const t = l.sträckor[index]?.tidSek;
    return l.godkänd && typeof t === 'number' && t < tidSek;
  }).length;
  return snabbare + 1;
}
