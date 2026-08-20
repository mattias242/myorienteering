// WinSplits konverteringstjänst används som facit (KRAV-9): vi skickar in en klass
// och får tillbaka deras egen bomanalys. Testsviten bevisar att koden gör vad vi tror
// — det här prövar om vi trott rätt saker.
import { sträcktider } from './analys.js';
import { formateraTid } from './tid.js';

const FACIT_URL = 'http://obasen.orientering.se/winsplits/api/classes/csv';

/** WinSplits skriver tider som "3.05" (minuter.sekunder) i sin HTML. */
export function tolkaWinSplitsTid(text) {
  if (!text) return null;
  const rent = String(text).trim().replace(/^\+/, '');
  const delar = rent.split('.');
  if (delar.length === 1) return Number(delar[0]) || 0;
  if (delar.length === 2) return Number(delar[0]) * 60 + Number(delar[1]);
  if (delar.length === 3) return Number(delar[0]) * 3600 + Number(delar[1]) * 60 + Number(delar[2]);
  return null;
}

/** Bygger WinSplits CSV-format: status;plac;namn;klubb;starttid;kod;kumulativ;...;F;sluttid */
export function tillCsv(resultat) {
  return resultat
    .filter((r) => r.tidSek)
    .map((r, i) => {
      const status = r.godkänd ? 'Ok' : 'Mp';
      const namn = (r.person?.namn ?? `Löpare ${i + 1}`).replace(/;/g, ' ');
      const klubb = (r.person?.organisation ?? '').replace(/;/g, ' ');
      const start = (r.starttid ?? '').slice(11, 19) || '00:00:00';
      const splits = (r.splits ?? [])
        .filter((s) => s.kumulativSek !== null && s.kontrollkod !== null)
        .flatMap((s) => [s.kontrollkod, formateraTid(s.kumulativSek)]);
      return [status, r.placering ?? '', namn, klubb, start, ...splits, 'F', formateraTid(r.tidSek)].join(';');
    })
    .join('\n');
}

/**
 * Läser ut WinSplits bomtider per löpare ur svarets HTML.
 * Returnerar Map: namn → { totalSek, sträckor: [sekunder per bom i ordning] }
 */
export function tolkaFacitHtml(html, kändaNamn = null) {
  const facit = new Map();
  // Breda tabeller delas i flera kolumnblock, och varje löpare upprepas i varje block.
  // Totalen står bara i det första blocket, så posterna måste ackumuleras per namn
  // i stället för att skrivas över.
  //
  // Cellernas CSS-klasser flyttar sig beroende på hur många kolumner tabellen fick,
  // så namnet letas i första hand bland de namn vi själva skickade in.
  const rader = html.split(/<TR\b/i).slice(1);
  let aktuell = null;

  for (const rad of rader) {
    const träffat = kändaNamn
      ? kändaNamn.find((n) => n && rad.includes(`>${n}<`))
      : rad.match(/class="C17"[^>]*>([^<]+)</i)?.[1]?.trim();
    if (träffat) {
      aktuell = träffat;
      if (!facit.has(aktuell)) facit.set(aktuell, { totalSek: 0, bommar: [] });
    }
    if (!aktuell) continue;
    const post = facit.get(aktuell);

    // Totalen står i cellen med rowspan (totaltidscellen) och är inte en sträcka.
    const celler = [...rad.matchAll(/<TD class="(C\d+)"([^>]*)>\s*<A title="([^"]*)"/g)];
    for (const [, , attribut, title] of celler) {
      const bom = title.match(/Bommad tid:\s*([\d.:]+)/);
      if (!bom) continue;
      if (attribut.includes('rowspan')) post.totalSek = tolkaWinSplitsTid(bom[1]);
      else post.bommar.push(tolkaWinSplitsTid(bom[1]));
    }
  }
  return facit;
}

/** Hämtar WinSplits egen analys för en klass. */
export async function hämtaFacit(resultat, { tröskelSek = 20, tröskelProcent = 20 } = {}) {
  const csv = tillCsv(resultat);
  const url = `${FACIT_URL}?timeLossConditionTime=${tröskelSek}&timeLossConditionPercent=${tröskelProcent}&language=sv`;
  const svar = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/csv; charset=utf-8' },
    body: csv,
  });
  if (!svar.ok) throw new Error(`WinSplits svarade ${svar.status}`);
  const namn = resultat.map((r) => r.person?.namn).filter(Boolean);
  return tolkaFacitHtml(await svar.text(), namn);
}

/** Sant när löparens kumulativa tider växer hela vägen — ingen felställd kontrollklocka. */
export function harRenData(resultat) {
  let förra = 0;
  for (const s of resultat.splits ?? []) {
    if (s.kumulativSek === null || s.kumulativSek === undefined) return false;
    if (s.kumulativSek <= förra) return false;
    förra = s.kumulativSek;
  }
  return resultat.tidSek > förra;
}

/** Jämför vår analys med WinSplits facit och returnerar avvikelser per löpare. */
export function jämför(vårAnalys, facit) {
  const avvikelser = [];
  for (const l of vårAnalys.löpare) {
    const deras = facit.get(l.namn);
    if (!deras) continue;
    const vår = l.tidsförlustSek ?? 0;
    const diff = vår - deras.totalSek;
    avvikelser.push({
      namn: l.namn,
      vårTidsförlust: vår,
      derasTidsförlust: deras.totalSek,
      diffSek: diff,
      våraBommar: l.antalBommar,
      derasBommar: deras.bommar.length,
      sträckorna: sträcktider,
    });
  }
  return avvikelser;
}
