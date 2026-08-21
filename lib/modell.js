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
/** Minsta antal lopp för att en trend ska vara meningsfull (KRAV-19). */
export const MIN_LOPP_FÖR_TREND = 4;
/** Minsta antal dagar trenden måste spänna över. Två lopp samma månad säger inget om ett år. */
export const MIN_DAGAR_FÖR_TREND = 90;
/** Under ett halvår är en årstakt en ren extrapolation och redovisas inte. */
export const MIN_DAGAR_FÖR_ÅRSTAKT = 180;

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
 * `undantag` markerar observationer som inte får användas vid anpassningen men ändå
 * returneras i `undanhållna`, med sitt observerade värde. Det är vad som gör modellen
 * falsifierbar: tools/utvardera-modell.mjs anpassar utan dem och mäter träffsäkerheten
 * på just dem, i samma anda som korsvalideringen mot WinSplits.
 *
 * @param {{lambda?: number, iterationer?: number, minLöpare?: number, minSträckor?: number,
 *          undantag?: (o: {personId: number, loppNyckel: string, nyckel: string}) => boolean}} val
 */
export function anpassaModell(lopp, val = {}) {
  const lambda = val.lambda ?? LAMBDA;
  const iterationer = val.iterationer ?? ITERATIONER;
  const minLöpare = val.minLöpare ?? MIN_LÖPARE;
  const minSträckor = val.minSträckor ?? MIN_STRÄCKOR;
  const undantag = val.undantag ?? null;

  const tomt = {
    tillräckligtUnderlag: false,
    motivering: 'för litet underlag',
    löpare: [],
    form: [],
    sträckor: [],
    undanhållna: [],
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

  // Undanhållna observationer lämnar anpassningen helt, men följer med ut så att den
  // som mäter kan jämföra modellens gissning med vad som faktiskt hände.
  let undanhållna = [];
  if (undantag) {
    const kvar = [];
    for (const o of obs) (undantag(o) ? undanhållna : kvar).push(o);
    obs = kvar;
    if (obs.length === 0) return tomt;
  }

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

  // De undanhållna får med sig modellens gissning där den finns. Saknas sträckan eller
  // löparen i anpassningen finns ingen gissning — och då ska ingen heller hittas på.
  const deltaFör = new Map(legInfo.map((l, j) => [`${l.loppNyckel}|${l.nyckel}`, delta[j]]));
  const formFör = new Map(prInfo.map((p, j) => [`${p.loppNyckel}|${p.personId}`, form[j]]));
  const undanhållnaUt = undanhållna.map((o) => {
    const d = deltaFör.get(`${o.loppNyckel}|${o.nyckel}`);
    const f = formFör.get(`${o.loppNyckel}|${o.personId}`);
    return {
      personId: o.personId,
      loppNyckel: o.loppNyckel,
      nyckel: o.nyckel,
      y: o.y,
      gissning: d === undefined || f === undefined ? null : d + f,
    };
  });

  return {
    tillräckligtUnderlag: true,
    motivering: null,
    löpare,
    form: formRader,
    sträckor,
    undanhållna: undanhållnaUt,
  };
}

/**
 * Theil–Sen-lutning: medianen av alla parvisa lutningar.
 *
 * Ett vanligt minsta-kvadratanpassat streck låter ett enda uruselt lopp svänga hela
 * trenden. Medianen av de parvisa lutningarna bryr sig inte om enstaka utliggare, vilket
 * är precis vad som behövs när underlaget är tävlingsresultat.
 *
 * Osäkerheten är **Sens rangbaserade konfidensintervall**, inte kvartilavståndet bland
 * lutningarna. Skillnaden är avgörande och kostade en omskrivning: kvartilavståndet
 * domineras av par som ligger nära varandra i tid, där ett par dagars mellanrum och en
 * normal dagsformsvängning ger en absurd lutning per dag. Med kvartilerna fick **noll av
 * 89 profiler** en fastställd riktning, hur tydlig trenden än var. Sens intervall utgår i
 * stället från hur många par som behöver ligga på fel sida för att medianen ska flytta
 * sig, och blir därför smalare ju fler lopp man har — precis som det ska.
 */
function theilSen(punkter) {
  const n = punkter.length;
  if (n < 2) return null;
  // Alla par upp till en rimlig storlek; däröver räcker ett jämnt glest urval.
  const steg = n > 300 ? Math.ceil(n / 300) : 1;
  const urval = [];
  for (let i = 0; i < n; i += steg) urval.push(punkter[i]);
  const m = urval.length;

  const lutningar = [];
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      const dt = urval[j].dag - urval[i].dag;
      if (dt <= 0) continue;
      lutningar.push((urval[j].form - urval[i].form) / dt);
    }
  }
  if (lutningar.length === 0) return null;
  lutningar.sort((a, b) => a - b);

  // Sens intervall: C = z·√(m(m−1)(2m+5)/18) är spridningen i Kendalls statistika.
  const N = lutningar.length;
  const C = 1.96 * Math.sqrt((m * (m - 1) * (2 * m + 5)) / 18);
  const iLåg = Math.max(0, Math.floor((N - C) / 2));
  const iHög = Math.min(N - 1, Math.ceil((N + C) / 2));

  return {
    lutning: median(lutningar),
    låg: lutningar[iLåg],
    hög: lutningar[iHög],
    antalPar: N,
  };
}

const DAG = 86400000;

/**
 * Löparens utveckling över tid (KRAV-17).
 *
 * `nivå` är formen med omvänt tecken, så att kurvan pekar uppåt när löparen blir bättre.
 *
 * Förändringen läses ur en **robust trend genom alla lopp**, inte ur skillnaden mellan
 * första och sista punkten. Skarp körning visade varför: en löpare med två lopp fick
 * "44 % långsammare" av ett enda dåligt tillfälle. Trenden svarar på frågan man faktiskt
 * ställer — går det åt rätt håll — och tål ett uselt lopp.
 *
 * Osäkerheten kommer ur spridningen i de parvisa lutningarna. Spänner den över noll är
 * riktningen inte fastställd, och då ska gränssnittet säga det i stället för att peka.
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
      dag: f.datum ? Date.parse(f.datum) / DAG : null,
    }));

  const tomt = (motivering) => ({
    punkter,
    förändringProcent: null,
    perÅrProcent: null,
    snabbare: null,
    säkerRiktning: false,
    span: null,
    motivering,
  });

  const medDag = punkter.filter((p) => Number.isFinite(p.dag));
  if (medDag.length < MIN_LOPP_FÖR_TREND) return tomt('för få lopp för en trend');

  const dagar = medDag.at(-1).dag - medDag[0].dag;
  // En lutning genom några lopp på samma månad säger ingenting om ett år. Att ändå
  // skala upp den ger absurditeter — skarp körning gav "173 % långsammare per år" ur
  // två lopp fyra månader isär.
  if (dagar < MIN_DAGAR_FÖR_TREND) return tomt('för kort tidsspann för en trend');

  const ts = theilSen(medDag);
  if (!ts) return tomt('för få lopp för en trend');
  const procentAv = (lutning, över) => (1 - Math.exp(lutning * över)) * 100;

  return {
    punkter,
    motivering: null,
    förändringProcent: procentAv(ts.lutning, dagar),
    perÅrProcent: dagar >= MIN_DAGAR_FÖR_ÅRSTAKT ? procentAv(ts.lutning, 365) : null,
    snabbare: ts.lutning < 0,
    // Rör osäkerhetsbandet noll är riktningen inte fastställd (KRAV-19). Att bara
    // jämföra tecknen räcker inte: en lutning som är exakt noll i ena änden ser då ut
    // att peka lika säkert som en som ligger klart på ena sidan.
    säkerRiktning: (ts.låg > 0 && ts.hög > 0) || (ts.låg < 0 && ts.hög < 0),
    intervallProcent: {
      låg: Math.min(procentAv(ts.låg, dagar), procentAv(ts.hög, dagar)),
      hög: Math.max(procentAv(ts.låg, dagar), procentAv(ts.hög, dagar)),
    },
    span: {
      från: medDag[0].datum,
      till: medDag.at(-1).datum,
      dagar: Math.round(dagar),
      antalLopp: punkter.length,
    },
  };
}
