// Klunganalys: drag- och hängindex enligt WinSplits publicerade metod.
//
// Frågan den besvarar är den obekväma: sprang jag mitt eget lopp, eller hängde jag
// på någon? En löpare med högt hängindex har tränat löpning den dagen, inte orientering.
//
// Enda indata är stämplingstider. Vad som hände mellan kontrollerna är okänt, så
// tiderna interpoleras linjärt längs sträckan. WinSplits varnar själva för att tolka
// enskilda sträckor för hårt; över en hel bana jämnar det ut sig.
//
// Kräver absoluta klockslag, alltså starttid plus kumulativ sträcktid. Observera att
// 71 % av starttiderna i spegeln är TILLDELADE (hel minut) snarare än verkliga — för
// dem bygger analysen på antagandet att löparen startade på sin tid.
import { sträcktider } from './analys.js';

/** Inom detta försprång räknas hängningen som fullständig. */
const FULLT_SEK = 7;
/** Bortom detta finns ingen klunga alls. */
const NOLL_SEK = 20;
/** Punkter per sträcka vid integreringen. Indexet anges i procent, så det räcker gott. */
const STEG = 100;

/**
 * Momentant index för ett givet försprång i sekunder.
 * Positivt försprång = löparen ligger före. Negativt = bakom, alltså inget drag.
 */
export function hängIndex(försprångSek) {
  if (!(försprångSek >= 0)) return 0;
  if (försprångSek <= FULLT_SEK) return 100;
  if (försprångSek >= NOLL_SEK) return 0;
  return (100 * (NOLL_SEK - försprångSek)) / (NOLL_SEK - FULLT_SEK);
}

/** Klockslag efter midnatt ur en ISO-tidsstämpel. */
function sekunderPåDygnet(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/T(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * Absoluta stämplingstider per sträcka: { nyckel, ordning, start, slut }.
 * Sträckor med otillförlitliga tider hoppas över — de går inte att placera på klockan.
 */
function sträckorMedKlockslag(resultat) {
  const start = sekunderPåDygnet(resultat.starttid);
  if (start === null) return null;

  const sträckor = sträcktider(resultat);
  let föregåendeKumulativ = 0;
  const ut = [];
  for (const s of sträckor) {
    if (s.kumulativSek === null) {
      // Otrovärdig stämpling — vi vet inte var på klockan löparen befann sig.
      föregåendeKumulativ = null;
      continue;
    }
    if (föregåendeKumulativ !== null) {
      ut.push({
        nyckel: s.nyckel,
        ordning: s.ordning,
        start: start + föregåendeKumulativ,
        slut: start + s.kumulativSek,
        tidSek: s.tidSek,
      });
    }
    föregåendeKumulativ = s.kumulativSek;
  }
  return ut;
}

/**
 * Drag- och hängindex för en hel klass.
 * @param {Array} resultat Löpare enligt lib/db.js klassResultat
 */
export function klunganalys(resultat) {
  const löpare = resultat.map((r) => ({
    personId: r.person?.id ?? null,
    namn: r.person?.namn ?? '',
    organisation: r.person?.organisation ?? null,
    tidSek: r.tidSek ?? null,
    godkänd: r.godkänd === true,
    klockslag: sträckorMedKlockslag(r),
  }));

  const antalUtanStarttid = löpare.filter((l) => l.klockslag === null).length;
  const mätbara = löpare.filter((l) => l.klockslag !== null && l.klockslag.length > 0);

  // Samla alla sträckor som förekommer, i den ordning de dyker upp.
  const nycklar = [];
  for (const l of mätbara) {
    for (const s of l.klockslag) if (!nycklar.includes(s.nyckel)) nycklar.push(s.nyckel);
  }

  const perLöpare = new Map(
    löpare.map((l) => [
      l,
      { sträckor: [], mätbar: l.klockslag !== null && l.klockslag.length > 0 },
    ]),
  );

  for (const nyckel of nycklar) {
    const deltagare = mätbara
      .map((l) => ({ l, s: l.klockslag.find((x) => x.nyckel === nyckel) }))
      .filter((x) => x.s);

    for (const { l, s } of deltagare) {
      const { drag, häng, sällskap } = sträckindex(s, l, deltagare);
      perLöpare.get(l).sträckor.push({
        nyckel,
        ordning: s.ordning,
        tidSek: s.tidSek,
        dragIndex: avrunda(drag),
        hängIndex: avrunda(häng),
        sällskap,
      });
    }
  }

  for (const l of löpare) {
    const post = perLöpare.get(l);
    l.sträckor = post.sträckor;
    l.mätbar = post.mätbar;

    // Banans index viktas med sträcktid. WinSplits viktar med sträcklängd, men den
    // finns inte i datat — tiden är den bästa längdproxy vi har (KRAV-6).
    l.dragIndex = viktatMedel(post.sträckor, 'dragIndex');
    l.hängIndex = viktatMedel(post.sträckor, 'hängIndex');
    l.klungIndex = l.dragIndex === null ? null : avrunda(Math.min(100, l.dragIndex + l.hängIndex));
    delete l.klockslag;
  }

  return { löpare, antalUtanStarttid, antalMätbara: mätbara.length };
}

/**
 * Index för en enskild sträcka. Tidsdifferensen mot varje annan löpare interpoleras
 * linjärt och det momentana indexet integreras längs sträckan.
 */
function sträckindex(min, jag, deltagare) {
  const motparter = [];

  for (const { l, s } of deltagare) {
    if (l === jag) continue;
    // Positivt = jag ligger före.
    const d0 = s.start - min.start;
    const d1 = s.slut - min.slut;
    // Är vi långt isär vid båda ändarna finns ingen klunga att tala om.
    if (Math.abs(d0) > NOLL_SEK && Math.abs(d1) > NOLL_SEK) continue;
    motparter.push({ l, d0, d1 });
  }
  if (motparter.length === 0) return { drag: 0, häng: 0, sällskap: [] };

  // Står vi exakt still mot varandra hela sträckan är ingen dragare — dela lika.
  const heltJämsides = motparter.some((m) => m.d0 === 0 && m.d1 === 0);

  let dragSumma = 0;
  let hängSumma = 0;
  const bidrag = new Map();

  for (let i = 0; i <= STEG; i++) {
    const t = i / STEG;
    const vikt = i === 0 || i === STEG ? 0.5 : 1; // trapetsregeln

    let bästaDrag = 0;
    let bästaHäng = 0;
    let dragAv = null;
    let hängPå = null;

    for (const m of motparter) {
      // d = hens klockslag − mitt. Positivt betyder att hen passerar senare,
      // alltså att jag ligger före med d sekunder.
      const d = m.d0 + (m.d1 - m.d0) * t;
      const drag = hängIndex(d); // mitt försprång ⇒ jag drar hen
      const häng = hängIndex(-d); // mitt underläge ⇒ jag hänger på hen
      if (drag > bästaDrag) {
        bästaDrag = drag;
        dragAv = m.l;
      }
      if (häng > bästaHäng) {
        bästaHäng = häng;
        hängPå = m.l;
      }
    }

    dragSumma += bästaDrag * vikt;
    hängSumma += bästaHäng * vikt;
    if (dragAv) bidrag.set(dragAv, (bidrag.get(dragAv) ?? 0) + bästaDrag * vikt);
    if (hängPå) bidrag.set(hängPå, (bidrag.get(hängPå) ?? 0) + bästaHäng * vikt);
  }

  let drag = dragSumma / STEG;
  let häng = hängSumma / STEG;

  if (heltJämsides) {
    // Samtidiga stämplingar hela vägen: ingen drog, båda gjorde halva jobbet.
    drag = 50;
    häng = 50;
  } else if (häng > 0) {
    // Hänger man själv på någon räknas man inte som dragare — den som leder
    // klungan gör jobbet, inte den som ligger mitt i tåget.
    drag = 0;
  }

  const sällskap = [...bidrag.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([l]) => ({ personId: l.personId, namn: l.namn }));

  return { drag, häng, sällskap };
}

function viktatMedel(sträckor, fält) {
  const giltiga = sträckor.filter((s) => s.tidSek > 0);
  if (giltiga.length === 0) return null;
  const vikt = giltiga.reduce((a, s) => a + s.tidSek, 0);
  return avrunda(giltiga.reduce((a, s) => a + s[fält] * s.tidSek, 0) / vikt);
}

const avrunda = (v) => (v === null ? null : Number(v.toFixed(1)));

/**
 * Tid vunnen på hängning (KRAV-13 i anda): jämför farten på sträckor där löparen
 * sprang ensam med farten på sträckor där hen hängde.
 *
 * WinSplits kallar det själva "endast en grov approximation" — resultatet kan bli
 * negativt, vilket betyder att löparen förlorade på att hänga.
 *
 * @param {object} klungLöpare utdata ur klunganalys för en löpare
 * @param {Map} referensPerNyckel nyckel → medel av 25 % snabbaste, ur analyseraKlass
 */
export function tidVunnenPåHängning(klungLöpare, referensPerNyckel, { gräns = 20 } = {}) {
  const medIndex = klungLöpare.sträckor
    .map((s) => ({ ...s, topp: referensPerNyckel.get(s.nyckel) }))
    .filter((s) => s.topp > 0 && s.tidSek > 0);

  const ensamma = medIndex.filter((s) => s.hängIndex < gräns);
  const hängde = medIndex.filter((s) => s.hängIndex >= gräns);
  if (ensamma.length < 3 || hängde.length === 0) {
    return { vunnetSek: null, motivering: 'för få sträckor att jämföra', hängdaSträckor: hängde.length };
  }

  // Farten när ingen drog: medelvärdet av prestationsindex på de ensamma sträckorna.
  const eget = ensamma.reduce((a, s) => a + s.topp / s.tidSek, 0) / ensamma.length;
  if (!(eget > 0)) return { vunnetSek: null, motivering: 'kunde inte mäta egen fart', hängdaSträckor: hängde.length };

  const vunnet = hängde.reduce((a, s) => a + (s.topp / eget - s.tidSek), 0);
  return {
    vunnetSek: Math.round(vunnet),
    hängdaSträckor: hängde.length,
    ensammaSträckor: ensamma.length,
    egetIndex: Number(eget.toFixed(3)),
    motivering: null,
  };
}
