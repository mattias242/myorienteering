// IOF XML 3.0 ResultList — formatet MeOS och OLA exporterar, och det WinSplits
// levererar. Tider är rena sekunder här, till skillnad från Eventors mm:ss.
//
// Bygger på erfarenheterna från meos-receipt: skarpa filer innehåller stämplingar
// märkta Missing och Additional, och tider som motsäger banans ordning.
import { XMLParser } from 'fast-xml-parser';
import { tillSekunder } from './tid.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  removeNSPrefix: true,
  trimValues: true,
  isArray: (namn) => ['ClassResult', 'PersonResult', 'SplitTime', 'Race'].includes(namn),
});

const lista = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const heltal = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

/** IOF-statusar som betyder ett fullföljt, godkänt lopp. */
const GODKÄND = new Set(['OK', 'Finished']);

function namnAv(person) {
  const n = person?.Name;
  if (!n) return '';
  return [n.Given, n.Family].filter(Boolean).join(' ').trim();
}

/**
 * Tolkar en IOF XML 3.0 ResultList till samma form som lib/eventor-xml.js ger,
 * så att resten av systemet inte behöver veta varifrån datat kom.
 */
export function tolkaIofResultList(xml) {
  const rot = parser.parse(xml)?.ResultList;
  if (!rot) return [];

  const ev = rot.Event ?? {};
  const eventId = heltal(ev.Id);
  const datum = ev.StartTime?.Date ?? null;

  const klasser = lista(rot.ClassResult)
    .map((cr) => {
      const klass = cr.Class ?? {};
      const resultat = lista(cr.PersonResult)
        .map((pr) => {
          const r = pr.Result;
          if (!r) return null;
          const status = r.Status ?? null;
          return {
            person: {
              id: heltal(pr.Person?.Id),
              namn: namnAv(pr.Person),
              organisationId: heltal(pr.Organisation?.Id),
              organisation: pr.Organisation?.Name ?? null,
            },
            tidSek: tillSekunder(r.Time),
            placering: heltal(r.Position),
            status,
            godkänd: GODKÄND.has(status),
            starttid: r.StartTime ?? null,
            måltid: r.FinishTime ?? null,
            bricka: heltal(r.ControlCard),
            // Additional-stämplingar är extrabesök och hör inte till banans ordning.
            splits: lista(r.SplitTime)
              .filter((s) => s['@status'] !== 'Additional')
              .map((s, i) => ({
                ordning: i + 1,
                kontrollkod: heltal(s.ControlCode),
                kumulativSek: s['@status'] === 'Missing' ? null : tillSekunder(s.Time),
                status: s['@status'] ?? null,
              })),
          };
        })
        .filter((r) => r && r.person.id !== null);

      return { id: heltal(klass.Id), namn: klass.Name ?? '', resultat };
    })
    .filter((k) => k.resultat.length > 0);

  if (!eventId || klasser.length === 0) return [];

  return [
    {
      event: { id: eventId, namn: ev.Name ?? '', arrangör: null, ändrad: null },
      race: { id: eventId, namn: '', datum },
      klasser,
    },
  ];
}
