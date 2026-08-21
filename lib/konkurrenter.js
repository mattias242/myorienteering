// Konkurrenter, trender och träningsinsikter (KRAV-12, KRAV-13, KRAV-14).
// Rena funktioner ovanpå analysmotorn — spegeln skickas in som färdiga rader.
import { analyseraKlass } from './analys.js';

/**
 * Föreslår konkurrenter ur de klasser man själv sprungit (KRAV-12).
 * Rangordnar på antal gemensamma starter och tidsnärhet — man vet vilka man vill
 * jämföra sig med, men inte deras person-id.
 */
export function föreslåKonkurrenter(minaLopp, klassResultatFör, { nu = new Date(), max = 10 } = {}) {
  const kandidater = new Map();

  for (const lopp of minaLopp) {
    const klass = klassResultatFör(lopp.raceId, lopp.klassId);
    const jag = klass.find((r) => r.person.id === lopp.personId);
    if (!jag?.tidSek) continue;

    // Nyare lopp väger tyngre: det är dagens konkurrenter man vill följa.
    const ålderÅr = åldersskillnad(lopp.datum, nu);
    if (ålderÅr > 2) continue;
    const vikt = ålderÅr <= 1 ? 1 : 0.5;

    for (const r of klass) {
      if (!r.person.id || r.person.id === lopp.personId || !r.tidSek || !r.godkänd) continue;
      const post = kandidater.get(r.person.id) ?? {
        personId: r.person.id,
        namn: r.person.namn,
        organisation: r.person.organisation,
        starter: 0,
        vikt: 0,
        diffar: [],
      };
      post.starter += 1;
      post.vikt += vikt;
      post.diffar.push((r.tidSek - jag.tidSek) / jag.tidSek);
      kandidater.set(r.person.id, post);
    }
  }

  return [...kandidater.values()]
    .filter((k) => k.starter >= 2)
    .map((k) => {
      const snittDiff = k.diffar.reduce((a, b) => a + b, 0) / k.diffar.length;
      const närhet = 1 / (1 + Math.abs(snittDiff) * 4);
      return {
        personId: k.personId,
        namn: k.namn,
        organisation: k.organisation,
        gemensammaStarter: k.starter,
        snittDiffProcent: Number((snittDiff * 100).toFixed(1)),
        poäng: Number((k.vikt * närhet).toFixed(3)),
        motivering:
          `${k.starter} gemensamma starter, i snitt ` +
          `${snittDiff >= 0 ? '' : '−'}${Math.abs(snittDiff * 100).toFixed(0)} % ` +
          `${snittDiff >= 0 ? 'långsammare' : 'snabbare'} än du`,
      };
    })
    .sort((a, b) => b.poäng - a.poäng)
    .slice(0, max);
}

/**
 * Head-to-head mot en följd konkurrent (KRAV-13). Redovisar både faktiskt resultat
 * och resultat räknat på felfri tid — "vem är snabbast när ingen bommar".
 */
export function headToHead(minaLopp, klassResultatFör, jagId, motId) {
  const möten = [];
  let mina = 0;
  let deras = 0;
  let minaFelfria = 0;
  let derasFelfria = 0;

  for (const lopp of minaLopp) {
    const klass = klassResultatFör(lopp.raceId, lopp.klassId);
    const jag = klass.find((r) => r.person.id === jagId);
    const motståndare = klass.find((r) => r.person.id === motId);
    if (!jag?.tidSek || !motståndare?.tidSek) continue;

    const analys = analyseraKlass(klass);
    const jagAnalys = analys.löpare.find((l) => l.personId === jagId);
    const motAnalys = analys.löpare.find((l) => l.personId === motId);

    const jagVann = jag.tidSek < motståndare.tidSek;
    if (jagVann) mina += 1;
    else deras += 1;

    const jagFelfri = jagAnalys?.felfriTidSek ?? null;
    const motFelfri = motAnalys?.felfriTidSek ?? null;
    if (jagFelfri && motFelfri) {
      if (jagFelfri < motFelfri) minaFelfria += 1;
      else derasFelfria += 1;
    }

    möten.push({
      datum: lopp.datum,
      eventNamn: lopp.eventNamn,
      klassNamn: lopp.klassNamn,
      minTidSek: jag.tidSek,
      derasTidSek: motståndare.tidSek,
      diffSek: jag.tidSek - motståndare.tidSek,
      minFelfriSek: jagFelfri,
      derasFelfriSek: motFelfri,
      diffFelfriSek: jagFelfri && motFelfri ? jagFelfri - motFelfri : null,
      jagVann,
    });
  }

  möten.sort((a, b) => (a.datum < b.datum ? 1 : -1));
  const diffar = möten.map((m) => m.diffSek);

  return {
    möten,
    antal: möten.length,
    minaSegrar: mina,
    derasSegrar: deras,
    minaSegrarFelfritt: minaFelfria,
    derasSegrarFelfritt: derasFelfria,
    snittDiffSek: diffar.length ? Math.round(diffar.reduce((a, b) => a + b, 0) / diffar.length) : null,
  };
}

/**
 * Mina lopp med klassens analys, en gång per lopp.
 *
 * trend, insikter och placeringarÖverTid gjorde tidigare var sin identisk
 * genomgång — samma klassladdning och samma analyseraKlass tre gånger om. På en
 * profil med 153 lopp blev det 459 klassanalyser för en sidladdning, och
 * gränssnittet stod och laddade i över en sekund. Genomgången hör hemma på ett
 * ställe, och de tre funktionerna tar utfallet.
 *
 * Filtrering på tillräckligtUnderlag görs *inte* här: trend redovisar även lopp
 * utan underlag (med flaggan satt), medan insikter hoppar över dem. Varje
 * konsument behåller sin egen regel.
 *
 * @returns {{lopp:object, klass:object[], analys:object, jag:object}[]}
 */
export function analyseradeLopp(minaLopp, klassResultatFör, personId) {
  const ut = [];
  for (const lopp of minaLopp) {
    const klass = klassResultatFör(lopp.raceId, lopp.klassId);
    if (klass.length < 3) continue;
    const analys = analyseraKlass(klass);
    const jag = analys.löpare.find((l) => l.personId === personId);
    if (!jag) continue;
    ut.push({ lopp, klass, analys, jag });
  }
  return ut;
}

/** Trend över tid: normalprestation och bomfrekvens per lopp, äldst först. */
export function trend(analyserade) {
  return analyserade
    .map(({ lopp, klass, analys, jag }) => {
      if (!jag.piNormal) return null;
      return {
        datum: lopp.datum,
        eventNamn: lopp.eventNamn,
        klassNamn: lopp.klassNamn,
        raceId: lopp.raceId,
        klassId: lopp.klassId,
        piNormal: Number(jag.piNormal.toFixed(3)),
        bomfrekvens: jag.bomfrekvens,
        tidsförlustSek: jag.tidsförlustSek,
        tidSek: jag.tidSek,
        felfriTidSek: jag.felfriTidSek,
        placering: jag.placering,
        antalIKlassen: klass.length,
        tillräckligtUnderlag: analys.tillräckligtUnderlag,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.datum < b.datum ? -1 : 1));
}

/**
 * Sträckplaceringar summerade över alla analyserade lopp.
 * Profilen skiljer den jämna löparen från den ojämna, vilket ingen sluttid gör.
 */
export function placeringarÖverTid(analyserade) {
  const fördelning = {};
  let antalSträckor = 0;

  for (const { jag } of analyserade) {
    for (const [intervall, antal] of Object.entries(jag.placeringsfördelning)) {
      fördelning[intervall] = (fördelning[intervall] ?? 0) + antal;
      antalSträckor += antal;
    }
  }
  return { fördelning, antalSträckor };
}

/**
 * Träningsinsikter ur bommönster över flera lopp (KRAV-14).
 * Varje insikt redovisar sitt belägg — ett råd utan underlag går inte att värdera.
 */
export function insikter(analyseradeLoppen) {
  const bommar = [];
  let analyserade = 0;
  let sträckorTotalt = 0;

  for (const { lopp, analys, jag } of analyseradeLoppen) {
    if (!analys.tillräckligtUnderlag) continue;

    analyserade += 1;
    const mätbara = jag.sträckor.filter((s) => s.tidSek);
    sträckorTotalt += mätbara.length;

    mätbara.forEach((s, i) => {
      if (!s.ärBom) return;
      bommar.push({
        loppDatum: lopp.datum,
        eventNamn: lopp.eventNamn,
        andelAvBanan: mätbara.length > 1 ? i / (mätbara.length - 1) : 0,
        deltaSek: s.deltaSek,
        längdRelativt: s.förväntadSek,
        efterBom: i > 0 && mätbara[i - 1].ärBom,
      });
    });
  }

  const resultat = [];
  const antal = bommar.length;
  if (analyserade < 3 || antal === 0) {
    return { analyseradeLopp: analyserade, antalBommar: antal, insikter: resultat };
  }

  const tidiga = bommar.filter((b) => b.andelAvBanan <= 0.25).length;
  if (tidiga / antal > 0.35) {
    resultat.push({
      rubrik: 'Bommarna kommer tidigt på banan',
      belägg: `${tidiga} av ${antal} bommar låg på den första fjärdedelen`,
      råd: 'Träna startrutinen: läs in första kontrollen innan du springer, och håll ned farten tills kartbilden sitter.',
      vikt: tidiga / antal,
    });
  }

  const sena = bommar.filter((b) => b.andelAvBanan >= 0.75).length;
  if (sena / antal > 0.35) {
    resultat.push({
      rubrik: 'Bommarna kommer sent i loppet',
      belägg: `${sena} av ${antal} bommar låg på den sista fjärdedelen`,
      råd: 'Tyder på att koncentrationen viker när du blir trött. Träna långpass med kartläsning i slutet.',
      vikt: sena / antal,
    });
  }

  const långa = bommar.filter((b) => b.längdRelativt && b.längdRelativt > 240).length;
  if (långa / antal > 0.4) {
    resultat.push({
      rubrik: 'De långa sträckorna kostar mest',
      belägg: `${långa} av ${antal} bommar låg på sträckor över fyra minuter`,
      råd: 'Dela upp långa sträckor i etapper med tydliga uppfångare i stället för att sikta direkt på kontrollen.',
      vikt: långa / antal,
    });
  }

  const kedjor = bommar.filter((b) => b.efterBom).length;
  if (kedjor >= 2 && kedjor / antal > 0.2) {
    resultat.push({
      rubrik: 'En bom drar med sig nästa',
      belägg: `${kedjor} av ${antal} bommar kom direkt efter en annan bom`,
      råd: 'Stanna upp efter en miss och läs om kartan i stället för att jaga tid — annars blir en bom till två.',
      vikt: kedjor / antal,
    });
  }

  const andelBommade = sträckorTotalt > 0 ? antal / sträckorTotalt : 0;
  if (andelBommade < 0.08 && analyserade >= 3) {
    resultat.push({
      rubrik: 'Du löper rent',
      belägg: `bara ${antal} bommar på ${sträckorTotalt} analyserade sträckor`,
      råd: 'Tekniken sitter. Här ligger vinsten i löpstyrka och fart snarare än i färre missar.',
      vikt: 0.5,
    });
  }

  return {
    analyseradeLopp: analyserade,
    antalBommar: antal,
    insikter: resultat.sort((a, b) => b.vikt - a.vikt),
  };
}

function åldersskillnad(datum, nu) {
  if (!datum) return 99;
  const d = new Date(datum);
  return (nu - d) / (1000 * 60 * 60 * 24 * 365);
}

/**
 * Konkurrentprofiler för bubbeldiagrammet (KRAV-22).
 *
 * Två axlar som säger olika saker om samma motståndare:
 * - `grundfartSek` — deras felfria tid minus min, medianen över era möten.
 *   Negativt betyder att de är snabbare än jag när ingen av oss bommar.
 * - `bomtidSek` — vad de själva tappar på bommar, medianen över era möten.
 *
 * Poängen är att skilja *snabb* från *felfri*. Den som slår mig i resultatlistan
 * för att jag bommade är en annan sorts motståndare än den som är snabbare i
 * grunden, och en resultatlista kan inte skilja dem åt.
 *
 * Median, inte medelvärde — samma skäl som i bomanalysen: ett enda katastroflopp
 * ska inte flytta någons bubbla tvärs över diagrammet.
 *
 * Vill man bara se en distans filtreras `minaLopp` av anroparen. Analysen är
 * densamma; det är underlaget som krymper.
 *
 * @param {object[]} minaLopp rader ur db.resultatFörPerson
 * @param {(raceId:number, klassId:number) => object[]} klassResultatFör
 * @param {number} personId profilen
 */
export function konkurrentprofiler(
  minaLopp,
  klassResultatFör,
  personId,
  { nu = new Date(), minStarter = 2, max = 24, behåll = new Set() } = {},
) {
  const möten = new Map();

  for (const lopp of minaLopp) {
    if (åldersskillnad(lopp.datum, nu) > 2) continue;
    const klass = klassResultatFör(lopp.raceId, lopp.klassId);
    if (klass.length < 3) continue;

    const analys = analyseraKlass(klass);
    if (!analys.tillräckligtUnderlag) continue;
    const jag = analys.löpare.find((l) => l.personId === personId);
    if (!jag?.felfriTidSek) continue;

    for (const l of analys.löpare) {
      if (l.personId === personId || !l.felfriTidSek || !l.godkänd) continue;
      const post = möten.get(l.personId) ?? {
        personId: l.personId,
        namn: l.namn,
        organisation: l.organisation,
        grundfart: [],
        bomtid: [],
        senaste: null,
      };
      post.grundfart.push(l.felfriTidSek - jag.felfriTidSek);
      post.bomtid.push(l.tidsförlustSek ?? 0);
      if (!post.senaste || lopp.datum > post.senaste) post.senaste = lopp.datum;
      möten.set(l.personId, post);
    }
  }

  return (
    [...möten.values()]
      .filter((p) => p.grundfart.length >= minStarter)
      .map((p) => ({
        personId: p.personId,
        namn: p.namn,
        organisation: p.organisation,
        gemensammaStarter: p.grundfart.length,
        grundfartSek: Math.round(median(p.grundfart)),
        bomtidSek: Math.round(median(p.bomtid)),
        senaste: p.senaste,
      }))
      // Ett diagram med hundratals bubblor är en färgklick, inte ett underlag. De man
      // redan följer får alltid plats; resten rangordnas på hur många gånger ni mötts,
      // eftersom en bubbla som vilar på två lopp inte går att dra slutsatser av.
      .sort((a, b) => {
        const kvar = (p) => (behåll.has(p.personId) ? 1 : 0);
        return kvar(b) - kvar(a) || b.gemensammaStarter - a.gemensammaStarter || (a.senaste < b.senaste ? 1 : -1);
      })
      .slice(0, max)
      .sort((a, b) => a.grundfartSek - b.grundfartSek)
  );
}

/** Medianen av en talserie. Kopia av analysens — den är privat och ska så förbli. */
function median(tal) {
  const s = [...tal].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
