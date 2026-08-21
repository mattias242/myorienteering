import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anpassaModell, utveckling, MIN_STRÄCKOR } from '../lib/modell.js';

/** En löpare med givna sträcktider (ej kumulativa). `null` = saknad stämpling. */
function löpare(id, namn, sträckor) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t ?? 0;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: t === null ? null : summa };
  });
  return { person: { id, namn }, tidSek: summa, status: 'OK', godkänd: true, splits };
}

/** Banan är densamma i alla lopp; varje löpare har en egen faktor mot den. */
const BANA = [120, 240, 180, 300, 210, 150];

/**
 * Bygger ett lopp där löpare `i` springer banan × faktor(i).
 * `banfaktor` skalar hela banan — så att "lättare bana" går att skilja från "bättre löpare".
 */
function lopp(nyckel, datum, faktorer, { banfaktor = 1, bom = null } = {}) {
  const resultat = faktorer.map((f, i) => {
    const tider = BANA.map((t) => Math.round(t * banfaktor * f));
    if (bom && bom.löpare === i) tider[bom.sträcka] += bom.sek;
    return löpare(i + 1, `Löpare ${i + 1}`, tider);
  });
  return { nyckel, datum, resultat };
}

/** Åtta löpare med jämnt spridda nivåer, "Mattias" är index 0. */
const FAKTORER = [1.0, 1.05, 1.1, 0.95, 1.15, 0.9, 1.2, 1.02];

function treLopp(sista = {}) {
  return [
    lopp('r1|k1', '2026-04-01', FAKTORER),
    lopp('r2|k1', '2026-05-01', FAKTORER),
    lopp('r3|k1', '2026-06-01', sista.faktorer ?? FAKTORER, sista),
  ];
}

const förmågaFör = (m, id) => m.löpare.find((l) => l.personId === id)?.alfa;
const formFör = (m, id, nyckel) =>
  m.form.find((f) => f.personId === id && f.loppNyckel === nyckel)?.form;

test('en löpare på samma nivå i alla lopp får en stabil förmåga', () => {
  const m = anpassaModell(treLopp());
  assert.equal(m.tillräckligtUnderlag, true);
  const f1 = formFör(m, 1, 'r1|k1');
  const f3 = formFör(m, 1, 'r3|k1');
  assert.ok(Math.abs(f3 - f1) < 0.02, `formen driver: ${f1} → ${f3}`);
});

test('en löpare som blir 10 procent snabbare syns som förbättrad', () => {
  const snabbare = [...FAKTORER];
  snabbare[0] = FAKTORER[0] * 0.9;
  const m = anpassaModell(treLopp({ faktorer: snabbare }));

  const före = formFör(m, 1, 'r1|k1');
  const efter = formFör(m, 1, 'r3|k1');
  // Lägre form = snabbare. 10 % snabbare ≈ log(0,9) ≈ −0,105.
  assert.ok(efter < före, `förväntade förbättring, fick ${före} → ${efter}`);
  assert.ok(Math.abs(efter - före + 0.105) < 0.04, `fel storlek: ${efter - före}`);
});

test('de andra löparna påverkas inte när en förbättras', () => {
  const snabbare = [...FAKTORER];
  snabbare[0] = FAKTORER[0] * 0.9;
  const m = anpassaModell(treLopp({ faktorer: snabbare }));
  for (const id of [2, 3, 4, 5]) {
    const d = formFör(m, id, 'r3|k1') - formFör(m, id, 'r1|k1');
    assert.ok(Math.abs(d) < 0.03, `löpare ${id} drev ${d}`);
  }
});

test('en lättare bana räknas som lättare bana, inte som förbättring (KRAV-17)', () => {
  const m = anpassaModell(treLopp({ banfaktor: 0.5 }));

  const före = formFör(m, 1, 'r1|k1');
  const efter = formFör(m, 1, 'r3|k1');
  assert.ok(Math.abs(efter - före) < 0.03, `banan lurade förmågan: ${före} → ${efter}`);

  const svår1 = m.sträckor.filter((s) => s.loppNyckel === 'r1|k1').reduce((a, s) => a + s.delta, 0);
  const svår3 = m.sträckor.filter((s) => s.loppNyckel === 'r3|k1').reduce((a, s) => a + s.delta, 0);
  assert.ok(svår3 < svår1, 'den lättare banan borde ha lägre skattad svårighet');
});

test('sträckans skattade svårighet följer hur tidskrävande den är (KRAV-18)', () => {
  const m = anpassaModell(treLopp());
  const s = m.sträckor.filter((x) => x.loppNyckel === 'r1|k1');
  // BANA = [120, 240, 180, 300, 210, 150] → sträcka 2 (240) svårare än sträcka 1 (120).
  const d = (i) => s.find((x) => x.nyckel === `${i === 0 ? 'S' : 99 + i}>${100 + i}`).delta;
  assert.ok(d(1) > d(0), 'en dubbelt så lång sträcka ska ha högre delta');
  assert.ok(Math.abs(d(1) - d(0) - Math.log(2)) < 0.05, 'skillnaden ska vara ungefär log(2)');
});

test('en grov bom drar inte ned förmågeskattningen', () => {
  const m = anpassaModell(treLopp({ bom: { löpare: 0, sträcka: 2, sek: 600 } }));
  const före = formFör(m, 1, 'r1|k1');
  const efter = formFör(m, 1, 'r3|k1');
  assert.ok(Math.abs(efter - före) < 0.05, `bommen läckte in i formen: ${före} → ${efter}`);
});

test('för litet underlag ger ingen skattning (KRAV-19)', () => {
  const m = anpassaModell([lopp('r1|k1', '2026-04-01', [1.0, 1.1])]);
  assert.equal(m.tillräckligtUnderlag, false);
  assert.equal(m.motivering, 'för litet underlag');
});

test('en löpare med för få mätbara sträckor får ingen form', () => {
  const kort = {
    nyckel: 'r9|k1',
    datum: '2026-07-01',
    resultat: [
      ...FAKTORER.map((f, i) => löpare(i + 1, `L${i + 1}`, BANA.map((t) => Math.round(t * f)))),
      löpare(99, 'Avbröt', [120, null, null, null, null, null]),
    ],
  };
  const m = anpassaModell([kort, lopp('r1|k1', '2026-04-01', FAKTORER)]);
  assert.ok(MIN_STRÄCKOR >= 3);
  assert.equal(formFör(m, 99, 'r9|k1'), undefined);
});

test('utveckling redovisas i procent med riktning', () => {
  // Jämn förbättring om totalt ~10 % över året.
  const m = anpassaModell(serieÅr((i) => 1.0 - i * 0.0095));
  const u = utveckling(m, 1);

  assert.equal(u.punkter.length, 12);
  assert.ok(u.punkter[0].datum < u.punkter.at(-1).datum, 'punkterna ska ligga i tidsordning');
  assert.ok(u.förändringProcent > 6 && u.förändringProcent < 14, `fick ${u.förändringProcent}`);
  assert.equal(u.snabbare, true);
});

test('utveckling för en okänd person är tom, inte ett påhitt', () => {
  const m = anpassaModell(treLopp());
  const u = utveckling(m, 4242);
  assert.deepEqual(u.punkter, []);
  assert.equal(u.förändringProcent, null);
});

// --- Trendens robusthet -----------------------------------------------------

/** Sex lopp en gång i månaden. `nivåAv(i)` ger "Mattias" nivå i lopp i. */
function serie(nivåAv, extraAv = () => ({})) {
  return Array.from({ length: 6 }, (_, i) => {
    const nivåer = [...FAKTORER];
    nivåer[0] = nivåAv(i);
    return lopp(`r${i}|k1`, `2026-0${i + 1}-01`, nivåer, extraAv(i));
  });
}

/** Tolv lopp en gång i månaden — ett spann som räcker för en årstakt. */
function serieÅr(nivåAv) {
  return Array.from({ length: 12 }, (_, i) => {
    const nivåer = [...FAKTORER];
    nivåer[0] = nivåAv(i);
    const månad = String(i + 1).padStart(2, '0');
    return lopp(`r${i}|k1`, `2026-${månad}-01`, nivåer);
  });
}

test('en jämn löpare får en trend nära noll', () => {
  const m = anpassaModell(serie(() => 1.0));
  const u = utveckling(m, 1);
  assert.ok(Math.abs(u.förändringProcent) < 2, `fick ${u.förändringProcent} %`);
});

test('ett enda uselt lopp välter inte trenden', () => {
  // Jämn nivå hela vägen utom ett katastroflopp i mitten.
  const m = anpassaModell(serie((i) => (i === 3 ? 1.6 : 1.0)));
  const u = utveckling(m, 1);
  assert.ok(
    Math.abs(u.förändringProcent) < 6,
    `en enstaka dålig dag drog trenden till ${u.förändringProcent} %`,
  );
});

test('en stadig förbättring syns som en säker riktning', () => {
  const m = anpassaModell(serie((i) => 1.0 - i * 0.02));
  const u = utveckling(m, 1);
  assert.equal(u.snabbare, true);
  assert.equal(u.säkerRiktning, true, 'en stadig trend ska ha en fastställd riktning');
  assert.ok(u.förändringProcent > 5, `fick ${u.förändringProcent} %`);
  assert.ok(u.intervallProcent.låg < u.förändringProcent + 1e-9);
  assert.ok(u.intervallProcent.hög > u.förändringProcent - 1e-9);
});

test('brus utan riktning redovisas som osäkert, inte som en trend', () => {
  // Bra och dåliga dagar om vartannat, utan drift åt något håll.
  const m = anpassaModell(serie((i) => [1.0, 1.12, 0.92, 1.08, 0.95, 1.0][i]));
  const u = utveckling(m, 1);
  assert.equal(u.säkerRiktning, false, 'rent brus ska inte ge en fastställd riktning');
});

test('en trend som ligger an mot noll är inte en fastställd riktning', () => {
  // Sågtand som börjar lågt och slutar högt: medianlutningen blir exakt noll, och
  // bandets ena ände ligger på noll. Att bara jämföra tecken skulle kalla det säkert.
  const m = anpassaModell(serie((i) => (i % 2 ? 1.12 : 0.92)));
  const u = utveckling(m, 1);
  assert.equal(u.säkerRiktning, false);
});

test('span redovisar vad trenden faktiskt vilar på', () => {
  const m = anpassaModell(serie(() => 1.0));
  const u = utveckling(m, 1);
  assert.equal(u.span.antalLopp, 6);
  assert.equal(u.span.från, '2026-01-01');
  assert.equal(u.span.till, '2026-06-01');
  assert.ok(u.span.dagar > 140 && u.span.dagar < 160, `fick ${u.span.dagar} dagar`);
});

test('förändring per år är skalad från trenden, inte från spannet', () => {
  // Elva månader mellan första och sista loppet, alltså strax under ett år.
  const m = anpassaModell(serieÅr((i) => 1.0 - i * 0.0095));
  const u = utveckling(m, 1);
  assert.ok(u.perÅrProcent !== null, 'spannet räcker för en årstakt');
  assert.ok(u.perÅrProcent > u.förändringProcent, `${u.perÅrProcent} vs ${u.förändringProcent}`);
  assert.ok(u.perÅrProcent < u.förändringProcent * 1.3, 'årstakten ska ligga nära spannets takt');
});

test('två lopp ger ingen trend, hur lockande extrapolationen än är (KRAV-19)', () => {
  const två = [
    lopp('r1|k1', '2026-01-01', FAKTORER),
    lopp('r2|k1', '2026-05-01', FAKTORER.map((f, i) => (i === 0 ? f * 1.3 : f))),
  ];
  const u = utveckling(anpassaModell(två), 1);
  assert.equal(u.punkter.length, 2);
  assert.equal(u.förändringProcent, null);
  assert.equal(u.perÅrProcent, null);
  assert.equal(u.motivering, 'för få lopp för en trend');
});

test('lopp inom samma månad ger ingen trend', () => {
  const tätt = Array.from({ length: 5 }, (_, i) =>
    lopp(`r${i}|k1`, `2026-03-0${i + 1}`, FAKTORER),
  );
  const u = utveckling(anpassaModell(tätt), 1);
  assert.equal(u.förändringProcent, null);
  assert.equal(u.motivering, 'för kort tidsspann för en trend');
});

test('årstakt redovisas inte för ett spann under ett halvår', () => {
  const m = anpassaModell(serie(() => 1.0)); // sex lopp över ~fem månader
  const u = utveckling(m, 1);
  assert.equal(u.motivering, null, 'trenden i sig ska gå att räkna');
  assert.equal(u.perÅrProcent, null, 'men årstakten är en ren extrapolation');
  assert.ok(u.förändringProcent !== null);
});

// --- Undanhållning, det som gör modellen falsifierbar -----------------------

test('undanhållna observationer påverkar inte anpassningen men följer med ut', () => {
  const serieData = serieÅr(() => 1.0);
  const utan = anpassaModell(serieData);
  const med = anpassaModell(serieData, {
    // Håll undan en enda observation: löpare 1 på sträcka 2 i första loppet.
    undantag: (o) => o.personId === 1 && o.loppNyckel === 'r0|k1' && o.nyckel === '101>102',
  });

  assert.equal(med.undanhållna.length, 1);
  const u = med.undanhållna[0];
  assert.equal(u.personId, 1);
  assert.ok(Number.isFinite(u.y), 'det observerade värdet ska följa med');
  assert.ok(Number.isFinite(u.gissning), 'modellen ska kunna gissa på den');
  // Gissningen ska ligga nära sanningen — löparen är jämn och banan känd.
  assert.ok(Math.abs(u.gissning - u.y) < 0.15, `gissningen missade med ${u.gissning - u.y}`);

  // Och sträckans svårighet ska knappt röra sig av att en av åtta löpare hålls undan.
  const delta = (m) => m.sträckor.find((s) => s.loppNyckel === 'r0|k1' && s.nyckel === '101>102').delta;
  assert.ok(Math.abs(delta(med) - delta(utan)) < 0.05);
});

test('utan undantag är listan tom, inte saknad', () => {
  const m = anpassaModell(serieÅr(() => 1.0));
  assert.deepEqual(m.undanhållna, []);
});

test('en undanhållen sträcka som ingen annan sprungit får ingen gissning', () => {
  // Håll undan hela sträckan för alla löpare — då finns den inte i anpassningen.
  const m = anpassaModell(serieÅr(() => 1.0), {
    undantag: (o) => o.loppNyckel === 'r0|k1' && o.nyckel === '101>102',
  });
  assert.ok(m.undanhållna.length > 0);
  assert.ok(
    m.undanhållna.every((u) => u.gissning === null),
    'utan underlag ska ingen siffra hittas på',
  );
});

test('samma trend blir säkrare med fler lopp (Sens intervall)', () => {
  // Identisk lutning, olika många lopp. Fler lopp ska ge ett smalare intervall.
  const bygg = (antal) =>
    Array.from({ length: antal }, (_, i) => {
      const nivåer = [...FAKTORER];
      nivåer[0] = 1.0 - i * (0.1 / (antal - 1));
      const dag = new Date(Date.UTC(2026, 0, 1) + i * (700 / (antal - 1)) * 86400000);
      return lopp(`r${i}|k1`, dag.toISOString().slice(0, 10), nivåer);
    });

  const få = utveckling(anpassaModell(bygg(5)), 1);
  const många = utveckling(anpassaModell(bygg(40)), 1);

  const bredd = (u) => u.intervallProcent.hög - u.intervallProcent.låg;
  assert.ok(bredd(många) < bredd(få), `${bredd(många)} borde vara smalare än ${bredd(få)}`);
  assert.equal(många.säkerRiktning, true, 'fyrtio lopp med jämn trend ska ge fastställd riktning');
  assert.equal(många.snabbare, true);
});

test('intervallet omsluter den skattade förändringen', () => {
  const m = anpassaModell(serieÅr((i) => 1.0 - i * 0.0095));
  const u = utveckling(m, 1);
  assert.ok(u.intervallProcent.låg <= u.förändringProcent);
  assert.ok(u.intervallProcent.hög >= u.förändringProcent);
});
