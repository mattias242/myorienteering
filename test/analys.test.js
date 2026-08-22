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

test('stämpling ur ordning förgiftar inte de omgivande sträckorna', () => {
  // Skarp data innehåller stämplingar vars tid motsäger banans ordning — oftast en
  // kontrollenhet med felställd klocka. Verifierat i H14 på SAIS-trampen 2026, där en
  // löpare hade kontroll 82 på 2:01 efter kontroll 100 på 32:51.
  const r = {
    person: { id: 1, namn: 'A' },
    tidSek: 2012,
    godkänd: true,
    splits: [
      { ordning: 1, kontrollkod: 100, kumulativSek: 600 },
      { ordning: 2, kontrollkod: 101, kumulativSek: 1200 },
      { ordning: 3, kontrollkod: 82, kumulativSek: 121 }, // felställd klocka
      { ordning: 4, kontrollkod: 102, kumulativSek: 1800 },
    ],
  };
  const s = sträcktider(r);
  assert.equal(s[0].tidSek, 600);
  assert.equal(s[1].tidSek, 600);
  assert.equal(s[2].tidSek, null, 'den motsägande stämplingen går inte att mäta');
  assert.equal(s[3].tidSek, null, 'inte heller sträckan därifrån — den spänner över två sträckor');
  assert.equal(s.at(-1).tidSek, 212, 'men målsträckan mäts igen, och blir inte 31 minuter lång');
});

test('sträckor jämförs via kontrollkodspar, inte via ordningstal', () => {
  // En löpare med en extrastämpling får sina följande sträckor förskjutna ett steg.
  // Jämförs de på ordningstal ställs fel sträcka mot fel referens, och löparen
  // ser ut att ha bommat allt efter extrastämplingen.
  const bana = [
    { ordning: 1, kontrollkod: 31, kumulativSek: 100 },
    { ordning: 2, kontrollkod: 32, kumulativSek: 300 },
    { ordning: 3, kontrollkod: 33, kumulativSek: 450 },
  ];
  const normal = (id) => ({
    person: { id, namn: `L${id}` },
    tidSek: 600,
    godkänd: true,
    splits: bana.map((s) => ({ ...s })),
  });
  const klass = [1, 2, 3, 4, 5, 6, 7].map(normal);
  // Löpare 8 stämplar en gång extra på kontroll 99 mellan 31 och 32, men springer lika fort.
  klass.push({
    person: { id: 8, namn: 'Extra' },
    tidSek: 600,
    godkänd: true,
    splits: [
      { ordning: 1, kontrollkod: 31, kumulativSek: 100 },
      { ordning: 2, kontrollkod: 99, kumulativSek: 200 },
      { ordning: 3, kontrollkod: 32, kumulativSek: 300 },
      { ordning: 4, kontrollkod: 33, kumulativSek: 450 },
    ],
  });

  const analys = analyseraKlass(klass);
  const extra = analys.löpare.find((l) => l.personId === 8);
  const slutsträcka = extra.sträckor.find((s) => s.frånKod === 33);
  assert.equal(slutsträcka.ärBom, false, 'sträckan 33→mål är identisk med de andras och är ingen bom');
  assert.equal(extra.antalBommar, 0, 'en extrastämpling ska inte göra hela resten till bommar');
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

// --- Underlagsspärr på prestationsindex ------------------------------------
//
// En sträcka bara en enda löpare sprungit har sig själv som referens: topp blir
// löparens egen tid och pi exakt 1,0. Det drar normalprestationen mot 1 och gör
// analysen tyst fel — precis motsatsen till "hellre ingen siffra än en påhittad".
// Uppstår vid extrastämplingar i dag, och vid gafflade banor i stafett.

/** Som jämnKlass, men en löpare har en extrastämpling som skapar egna sträckor. */
function klassMedExtrastämpling() {
  const klass = jämnKlass();
  const avvikaren = klass[0];
  // Kontrollkod 999 finns inte på banan: den bildar sträckorna 100>999 och 999>102,
  // som ingen annan har.
  avvikaren.splits = [
    { ordning: 1, kontrollkod: 100, kumulativSek: 100 },
    { ordning: 2, kontrollkod: 999, kumulativSek: 200 },
    { ordning: 3, kontrollkod: 102, kumulativSek: 450 },
    { ordning: 4, kontrollkod: 103, kumulativSek: 750 },
    { ordning: 5, kontrollkod: 104, kumulativSek: 1000 },
  ];
  return klass;
}

test('en sträcka utan underlag får inget prestationsindex', () => {
  const analys = analyseraKlass(klassMedExtrastämpling());
  const jag = analys.löpare.find((l) => l.personId === 1);
  const ensamma = jag.sträckor.filter((s) => s.nyckel.includes('999'));

  assert.ok(ensamma.length > 0, 'testet förutsätter att extrastämplingen skapar egna sträckor');
  for (const s of ensamma) {
    assert.equal(s.pi, null, `sträckan ${s.nyckel} har bara en löpare och ska sakna index`);
  }
});

test('normalprestationen dras inte mot 1 av ensamma sträckor', () => {
  // Avvikaren är exakt lika snabb som alla andra på de sträckor som går att jämföra,
  // så normalprestationen ska bli 1,0 av rätt skäl — räknad på de jämförbara sträckorna,
  // inte utspädd med påhittade ettor.
  const analys = analyseraKlass(klassMedExtrastämpling());
  const jag = analys.löpare.find((l) => l.personId === 1);
  const medIndex = jag.sträckor.filter((s) => s.pi !== null);
  assert.ok(
    medIndex.every((s) => !s.nyckel.includes('999')),
    'bara sträckor med underlag ska ligga till grund för normalprestationen',
  );
});
