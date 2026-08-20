import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseraKlass, sträcktider } from '../lib/analys.js';

/** Bygger en löpare med givna sträcktider (ej kumulativa) — kumulativt räknas fram här. */
function löpare(id, namn, sträckor, extra = {}) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: t === null ? null : summa };
  });
  return {
    person: { id, namn },
    tidSek: summa,
    status: 'OK',
    godkänd: true,
    splits,
    ...extra,
  };
}

/** Åtta löpare som springer exakt lika: varje sträcka tar 100, 200, 150, 300, 250 sekunder. */
const JÄMN_BANA = [100, 200, 150, 300, 250];
function jämnKlass() {
  return Array.from({ length: 8 }, (_, i) => löpare(i + 1, `Löpare ${i + 1}`, [...JÄMN_BANA]));
}

test('sträcktider härleds ur kumulativa splits', () => {
  const r = löpare(1, 'A', [100, 200, 150]);
  assert.deepEqual(
    sträcktider(r).map((s) => s.tidSek),
    [100, 200, 150],
  );
});

test('sträcktid saknas när stämplingen saknas', () => {
  const r = {
    person: { id: 1, namn: 'A' },
    tidSek: 450,
    godkänd: false,
    splits: [
      { ordning: 1, kontrollkod: 101, kumulativSek: 100 },
      { ordning: 2, kontrollkod: 102, kumulativSek: null, status: 'Missing' },
      { ordning: 3, kontrollkod: 103, kumulativSek: 450 },
    ],
  };
  const s = sträcktider(r);
  assert.equal(s[0].tidSek, 100);
  assert.equal(s[1].tidSek, null, 'sträckan till den saknade kontrollen går inte att mäta');
  assert.equal(s[2].tidSek, null, 'inte heller sträckan därifrån');
});

test('en tydlig bom pekas ut och tidsförlusten mäts', () => {
  const klass = jämnKlass();
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 95, 300, 250]);

  const analys = analyseraKlass(klass);
  const mattias = analys.löpare.find((l) => l.personId === 1);
  const bommar = mattias.sträckor.filter((s) => s.ärBom);

  assert.equal(bommar.length, 1);
  assert.equal(bommar[0].ordning, 3);
  assert.ok(
    bommar[0].deltaSek > 80 && bommar[0].deltaSek < 110,
    `tidsförlusten ${bommar[0].deltaSek} ska ligga nära de 95 sekunder som lades på`,
  );
});

test('litet tapp under trösklarna är ingen bom', () => {
  const klass = jämnKlass();
  klass[0] = löpare(1, 'Mattias', [100, 200, 150, 300, 250 + 15]);

  const analys = analyseraKlass(klass);
  const mattias = analys.löpare.find((l) => l.personId === 1);
  assert.equal(mattias.sträckor[4].ärBom, false);
  assert.equal(mattias.tidsförlustSek, 0);
});

test('tröskeln i procent skyddar korta sträckor', () => {
  // 25 sekunder på en 30-sekunderssträcka är en bom; 25 sekunder på en timme är det inte.
  const klass = Array.from({ length: 8 }, (_, i) => löpare(i + 1, `L${i + 1}`, [30, 3600]));
  klass[0] = löpare(1, 'Mattias', [30, 3600 + 25]);
  const analys = analyseraKlass(klass);
  const mattias = analys.löpare.find((l) => l.personId === 1);
  assert.equal(mattias.sträckor[1].ärBom, false, '25 s på en timme är under procenttröskeln');
});

test('felfri tid är faktisk tid minus tidsförlusterna', () => {
  const klass = jämnKlass();
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 95, 300, 250]);

  const analys = analyseraKlass(klass);
  const mattias = analys.löpare.find((l) => l.personId === 1);
  assert.ok(mattias.felfriTidSek < mattias.tidSek);
  assert.equal(mattias.felfriTidSek, mattias.tidSek - mattias.tidsförlustSek);
});

test('för litet underlag ger ingen bomanalys', () => {
  // KRAV-7: med två löpare blir "25 % snabbaste" en enda löpare och måttet brus.
  const klass = [löpare(1, 'A', [100, 200]), löpare(2, 'B', [110, 260])];
  const analys = analyseraKlass(klass);
  assert.equal(analys.tillräckligtUnderlag, false);
  assert.equal(analys.motivering, 'för litet underlag');
  assert.ok(analys.löpare.every((l) => l.sträckor.every((s) => s.ärBom === false)));
});

test('den som springer som topp 25 procent får index nära 1', () => {
  const analys = analyseraKlass(jämnKlass());
  for (const l of analys.löpare) {
    assert.ok(Math.abs(l.piNormal - 1) < 0.001, `piNormal ${l.piNormal} ska vara ~1 när alla är lika`);
  }
});

test('felstämplad löpare analyseras men ingår inte i jämförelseunderlaget', () => {
  // KRAV-8. Den felstämplade är extremt långsam; ingår hon i underlaget dras snittet upp.
  const klass = jämnKlass();
  const långsam = löpare(99, 'Karin', [900, 900, 900, 900, 900], { godkänd: false, status: 'MisPunch' });
  const utan = analyseraKlass(klass);
  const med = analyseraKlass([...klass, långsam]);

  const idUtan = utan.löpare.find((l) => l.personId === 1).piNormal;
  const idMed = med.löpare.find((l) => l.personId === 1).piNormal;
  assert.ok(Math.abs(idUtan - idMed) < 0.001, 'en felstämplad ska inte flytta de andras index');
  assert.ok(med.löpare.some((l) => l.personId === 99), 'men hon ska själv finnas med i analysen');
});

test('placering per sträcka räknas fram', () => {
  const klass = [
    löpare(1, 'A', [100, 200]),
    löpare(2, 'B', [90, 210]),
    löpare(3, 'C', [110, 190]),
    löpare(4, 'D', [120, 220]),
  ];
  const analys = analyseraKlass(klass);
  assert.equal(analys.löpare.find((l) => l.personId === 2).sträckor[0].placering, 1);
  assert.equal(analys.löpare.find((l) => l.personId === 1).sträckor[0].placering, 2);
  assert.equal(analys.löpare.find((l) => l.personId === 3).sträckor[1].placering, 1);
});

test('idealtid är summan av bästa sträcktid på varje sträcka', () => {
  const klass = [löpare(1, 'A', [100, 200]), löpare(2, 'B', [90, 210]), löpare(3, 'C', [110, 190])];
  const analys = analyseraKlass(klass);
  assert.equal(analys.idealtidSek, 90 + 190);
});

test('trösklarna går att ändra', () => {
  const klass = jämnKlass();
  klass[0] = löpare(1, 'Mattias', [100, 200, 150 + 40, 300, 250]);

  const strikt = analyseraKlass(klass, { tröskelSek: 60, tröskelProcent: 20 });
  const generös = analyseraKlass(klass, { tröskelSek: 10, tröskelProcent: 10 });

  assert.equal(strikt.löpare.find((l) => l.personId === 1).sträckor[2].ärBom, false);
  assert.equal(generös.löpare.find((l) => l.personId === 1).sträckor[2].ärBom, true);
});

test('tom klass kraschar inte', () => {
  const analys = analyseraKlass([]);
  assert.equal(analys.löpare.length, 0);
  assert.equal(analys.tillräckligtUnderlag, false);
});
