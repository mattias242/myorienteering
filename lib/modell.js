// Modellkärnan (KRAV-17, KRAV-18, KRAV-19) — ren kärna utan IO, som lib/analys.js.
//
// Bomanalysen i lib/analys.js svarar på "hur gick det här loppet". Den här modellen
// svarar på "hur går det för mig över tid", vilket kräver att löparens utveckling skiljs
// från banornas svårighet. Den anpassar
//
//     log(sträcktid)  =  form(löpare, lopp)  +  delta(sträcka)  +  residual
//
// där `delta` är sträckans skattade tidskostnad — det som ersätter sträcklängden vi inte
// kommer åt (KRAV-6, KRAV-18) — och `form` är löparens dagsform, krympt mot hens
// långsiktiga förmåga `alfa`.
//
// REGLER SOM ÄR LÄTTA ATT BRYTA
//
// * **Medianen, inte medelvärdet.** Bommarnas högersvans drar varje medelvärde uppåt.
//   Mätt på skarp data: samma modell med medelvärden ger log-RMSE 0,4171 mot medianens
//   0,2655 — sämre än den heuristik den skulle ersätta.
// * **Inom ett enda lopp är form och banans svårighet perfekt sammanblandade.** Om hela
//   fältet är dubbelt så snabbt går det inte att avgöra om alla sprang bättre eller om
//   banan var lättare. Det är *bara* strukturen över flera lopp — samma löpare på andra
//   banor — som separerar dem. Därför är krympningen mot `alfa` inte en finess utan
//   själva mekanismen, och därför är en modell anpassad på ett enda lopp meningslös.
// * **Krympningen ska vara svag.** λ = 2 mättes som bäst mot undanhållen data (0,2655,
//   mot 0,2661 utan krympning och 0,2665 vid λ = 6). För hård krympning gör modellen
//   blind för verklig dagsform.
// * **Lägre form är bättre.** Form är en logaritmerad tid; den som blir snabbare får en
//   *sjunkande* kurva. Vänd tecknet i gränssnittet, inte i modellen.

import { sträcktider } from './analys.js';

/** Minsta antal löpare på en sträcka för att dess svårighet ska gå att skatta (KRAV-19). */
export const MIN_LÖPARE = 3;
/** Minsta antal mätbara sträckor för att en löpares form i ett lopp ska gå att skatta. */
export const MIN_STRÄCKOR = 3;
/** Krympning mot långsiktig förmåga. Mätt som bäst på skarp data. */
export const LAMBDA = 2;
/** Anpassningen konvergerar långt före detta; fler varv ändrar inget. */
export const ITERATIONER = 15;

function median(a) {
  if (a.length === 0) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Robust spridning: medianavvikelsen skalad så att den motsvarar en standardavvikelse. */
function robustSpridning(a) {
  const m = median(a);
  if (m === null) return null;
  const mad = median(a.map((v) => Math.abs(v - m)));
  return mad === null ? null : 1.4826 * mad;
}

/**
 * Anpassar modellen över flera lopp.
 *
 * @param {Array<{nyckel: string, datum: string, resultat: Array}>} lopp
 *   `resultat` har samma form som lib/analys.js tar emot.
 * @param {{lambda?: number, iterationer?: number, minLöpare?: number, minSträckor?: number}} val
 */
export function anpassaModell(lopp, val = {}) {
  const lambda = val.lambda ?? LAMBDA;
  const iterationer = val.iterationer ?? ITERATIONER;
  const minLöpare = val.minLöpare ?? MIN_LÖPARE;
  const minSträckor = val.minSträckor ?? MIN_STRÄCKOR;

  const tomt = {
    tillräckligtUnderlag: false,
    motivering: 'för litet underlag',
    löpare: [],
    form: [],
    sträckor: [],
  };

  // --- Observationer -------------------------------------------------------
  // Sträckans identitet är kontrollkodsparet, aldrig ordningstalet — en extrastämpling
  // förskjuter annars alla följande sträckor. Samma regel som i lib/analys.js.
  const datumFör = new Map();
  let obs = [];
  for (const l of lopp ?? []) {
    datumFör.set(l.nyckel, l.datum ?? null);
    for (const r of l.resultat ?? []) {
      // Felstämplade och brutna ingår inte i underlaget, av samma skäl som i KRAV-8:
      // de kan ha stått still och letat, och skulle förvrida sträckans svårighet.
      if (r.godkänd !== true) continue;
      const personId = r.person?.id;
      if (personId == null) continue;
      for (const s of sträcktider(r)) {
        if (!(s.tidSek > 0)) continue;
        obs.push({
          personId,
          loppNyckel: l.nyckel,
          nyckel: `${s.frånKod}>${s.kontrollkod}`,
          y: Math.log(s.tidSek),
        });
      }
    }
  }
  if (obs.length === 0) return tomt;

  // --- Gallra bort det som inte går att skatta (KRAV-19) --------------------
  const räkna = (nyckelFn) => {
    const m = new Map();
    for (const o of obs) m.set(nyckelFn(o), (m.get(nyckelFn(o)) ?? 0) + 1);
    return m;
  };
  const legNyckel = (o) => `${o.loppNyckel}|${o.nyckel}`;
  const prNyckel = (o) => `${o.loppNyckel}|${o.personId}`;

  // Sträckor först, sedan person-lopp: en löpare kan tappa sitt underlag när tunna
  // sträckor faller bort, och ska då inte få en form som vilar på två observationer.
  const legAntal = räkna(legNyckel);
  obs = obs.filter((o) => legAntal.get(legNyckel(o)) >= minLöpare);
  if (obs.length === 0) return tomt;
  const prAntal = räkna(prNyckel);
  obs = obs.filter((o) => prAntal.get(prNyckel(o)) >= minSträckor);
  if (obs.length === 0) return tomt;

  // --- Indexering ----------------------------------------------------------
  const legIdx = new Map();
  const prIdx = new Map();
  const perIdx = new Map();
  const legInfo = [];
  const prInfo = [];
  const perInfo = [];

  for (const o of obs) {
    const lk = legNyckel(o);
    if (!legIdx.has(lk)) {
      legIdx.set(lk, legInfo.length);
      legInfo.push({ loppNyckel: o.loppNyckel, nyckel: o.nyckel });
    }
    const pk = prNyckel(o);
    if (!prIdx.has(pk)) {
      if (!perIdx.has(o.personId)) {
        perIdx.set(o.personId, perInfo.length);
        perInfo.push({ personId: o.personId });
      }
      prIdx.set(pk, prInfo.length);
      prInfo.push({
        personId: o.personId,
        loppNyckel: o.loppNyckel,
        datum: datumFör.get(o.loppNyckel) ?? null,
        person: perIdx.get(o.personId),
      });
    }
    o.l = legIdx.get(lk);
    o.r = prIdx.get(pk);
  }

  const NL = legInfo.length;
  const NR = prInfo.length;
  const NP = perInfo.length;

  // Grupperade observationsindex, så att varje varv slipper svepa hela mängden.
  const gruppera = (nyckelAv, M) => {
    const g = Array.from({ length: M }, () => []);
    for (const o of obs) g[nyckelAv(o)].push(o);
    return g;
  };
  const perLeg = gruppera((o) => o.l, NL);
  const perPr = gruppera((o) => o.r, NR);
  const prPerPerson = Array.from({ length: NP }, () => []);
  prInfo.forEach((p, j) => prPerPerson[p.person].push(j));

  // --- Anpassning ----------------------------------------------------------
  const delta = new Float64Array(NL);
  const form = new Float64Array(NR);
  const alfa = new Float64Array(NP);

  for (let it = 0; it < iterationer; it++) {
    for (let j = 0; j < NL; j++) {
      delta[j] = median(perLeg[j].map((o) => o.y - form[o.r]));
    }
    for (let j = 0; j < NR; j++) {
      const g = perPr[j];
      const m = median(g.map((o) => o.y - delta[o.l]));
      form[j] = (g.length * m + lambda * alfa[prInfo[j].person]) / (g.length + lambda);
    }
    for (let p = 0; p < NP; p++) {
      const rader = prPerPerson[p];
      alfa[p] = rader.reduce((a, j) => a + form[j], 0) / rader.length;
    }
  }

  // --- Osäkerhet -----------------------------------------------------------
  // Ett mått utan osäkerhet inbjuder till fel slutsats (KRAV-19).
  const formRader = prInfo.map((p, j) => {
    const g = perPr[j];
    const res = g.map((o) => o.y - delta[o.l] - form[j]);
    const spridning = robustSpridning(res);
    return {
      personId: p.personId,
      loppNyckel: p.loppNyckel,
      datum: p.datum,
      form: form[j],
      antalSträckor: g.length,
      osäkerhet: spridning === null ? null : spridning / Math.sqrt(g.length),
    };
  });

  const löpare = perInfo.map((p, i) => {
    const rader = prPerPerson[i].map((j) => form[j]);
    const spridning = rader.length > 1 ? robustSpridning(rader) : null;
    return {
      personId: p.personId,
      alfa: alfa[i],
      antalLopp: rader.length,
      osäkerhet: spridning === null ? null : spridning / Math.sqrt(rader.length),
    };
  });

  const sträckor = legInfo.map((l, j) => ({
    loppNyckel: l.loppNyckel,
    nyckel: l.nyckel,
    delta: delta[j],
    antal: perLeg[j].length,
  }));

  return { tillräckligtUnderlag: true, motivering: null, löpare, form: formRader, sträckor };
}

/**
 * Löparens utveckling över tid (KRAV-17).
 *
 * `nivå` är formen med omvänt tecken, så att kurvan pekar uppåt när löparen blir bättre.
 * Förändringen mäts mellan första och sista punkten i fönstret och uttrycks i procent —
 * positivt betyder snabbare.
 */
export function utveckling(modell, personId, { från = null, till = null } = {}) {
  const punkter = (modell?.form ?? [])
    .filter((f) => f.personId === personId)
    .filter((f) => (från ? f.datum >= från : true) && (till ? f.datum <= till : true))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)))
    .map((f) => ({
      datum: f.datum,
      loppNyckel: f.loppNyckel,
      form: f.form,
      nivå: -f.form,
      antalSträckor: f.antalSträckor,
      osäkerhet: f.osäkerhet,
    }));

  if (punkter.length < 2) {
    return { punkter, förändringProcent: null, snabbare: null };
  }

  const kvot = Math.exp(punkter.at(-1).form - punkter[0].form);
  const förändringProcent = (1 - kvot) * 100;
  return { punkter, förändringProcent, snabbare: förändringProcent > 0 };
}
