import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  föreslåKonkurrenter,
  headToHead,
  trend,
  insikter,
  konkurrentprofiler,
  analyseradeLopp,
} from '../lib/konkurrenter.js';

const NU = new Date('2026-08-21');

function löpare(id, namn, sträckor, godkänd = true) {
  let summa = 0;
  const splits = sträckor.map((t, i) => {
    summa += t;
    return { ordning: i + 1, kontrollkod: 100 + i, kumulativSek: summa };
  });
  return { person: { id, namn, organisation: 'Klubb' }, tidSek: summa, godkänd, status: 'OK', splits };
}

/** Bygger en klass där "jag" (id 1) har givna sträcktider och sju andra springer jämnt. */
function klassMed(minaSträckor, bana = [100, 200, 150, 300, 250]) {
  const andra = Array.from({ length: 7 }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [...bana]));
  return [löpare(1, 'Mattias', minaSträckor), ...andra];
}

test('konkurrenter rangordnas på gemensamma starter och tidsnärhet', () => {
  const klass = [
    löpare(1, 'Mattias', [100, 200]),
    löpare(2, 'Nära Nilsson', [105, 210]),
    löpare(3, 'Långt Larsson', [300, 600]),
  ];
  const lopp = [
    { raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01' },
    { raceId: 2, klassId: 1, personId: 1, datum: '2026-06-01' },
  ];
  const förslag = föreslåKonkurrenter(lopp, () => klass, { nu: NU });

  assert.equal(förslag[0].namn, 'Nära Nilsson');
  assert.equal(förslag[0].gemensammaStarter, 2);
  assert.ok(förslag[0].motivering.includes('2 gemensamma starter'));
  assert.ok(förslag.findIndex((f) => f.namn === 'Långt Larsson') > 0);
});

test('den man mött bara en gång föreslås inte', () => {
  const klass = [löpare(1, 'Mattias', [100]), löpare(2, 'Enda Gången', [110])];
  const lopp = [{ raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01' }];
  assert.deepEqual(föreslåKonkurrenter(lopp, () => klass, { nu: NU }), []);
});

test('gamla lopp räknas inte som dagens konkurrenter', () => {
  const klass = [löpare(1, 'Mattias', [100]), löpare(2, 'Gammal Bekant', [110])];
  const lopp = [
    { raceId: 1, klassId: 1, personId: 1, datum: '2019-05-01' },
    { raceId: 2, klassId: 1, personId: 1, datum: '2019-06-01' },
  ];
  assert.deepEqual(föreslåKonkurrenter(lopp, () => klass, { nu: NU }), []);
});

test('head-to-head visar både faktiskt och felfritt utfall', () => {
  // KRAV-13: jag är snabbare i grunden men bommar bort segern.
  const klassA = klassMed([100, 200, 150 + 200, 300, 250]); // jag bommar 200 s
  klassA.push(löpare(2, 'Erik', [110, 210, 160, 310, 260]));
  const lopp = [{ raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01', eventNamn: 'Vårträffen', klassNamn: 'H45' }];

  const h2h = headToHead(lopp, () => klassA, 1, 2);
  assert.equal(h2h.antal, 1);
  assert.equal(h2h.derasSegrar, 1, 'Erik vinner på faktisk tid');
  assert.equal(h2h.minaSegrarFelfritt, 1, 'men jag är snabbare räknat på felfri tid');
  assert.ok(h2h.möten[0].diffFelfriSek < 0);
});

test('trenden ger ett värde per lopp, äldst först', () => {
  const lopp = [
    { raceId: 2, klassId: 1, personId: 1, datum: '2026-06-01', eventNamn: 'B', klassNamn: 'H45' },
    { raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01', eventNamn: 'A', klassNamn: 'H45' },
  ];
  const t = trend(analyseradeLopp(lopp, () => klassMed([100, 200, 150, 300, 250]), 1));
  assert.equal(t.length, 2);
  assert.equal(t[0].eventNamn, 'A');
  assert.ok(t[0].piNormal > 0);
});

test('tidiga bommar ger insikt om startrutin', () => {
  // KRAV-14: belägget ska följa med rådet.
  const lopp = Array.from({ length: 4 }, (_, i) => ({
    raceId: i + 1,
    klassId: 1,
    personId: 1,
    datum: `2026-0${i + 3}-01`,
    eventNamn: `Tävling ${i + 1}`,
  }));
  // Bom på sträcka 1 av 5 i varje lopp.
  const t = insikter(analyseradeLopp(lopp, () => klassMed([100 + 150, 200, 150, 300, 250]), 1));

  assert.ok(t.analyseradeLopp >= 3);
  const tidig = t.insikter.find((i) => i.rubrik.includes('tidigt'));
  assert.ok(tidig, 'insikten om tidiga bommar ska finnas');
  assert.match(tidig.belägg, /\d+ av \d+/);
  assert.ok(tidig.råd.length > 20);
});

test('den som löper rent får veta det i stället för ett påhittat fel', () => {
  const lopp = Array.from({ length: 4 }, (_, i) => ({
    raceId: i + 1,
    klassId: 1,
    personId: 1,
    datum: `2026-0${i + 3}-01`,
  }));
  const t = insikter(analyseradeLopp(lopp, () => klassMed([100, 200, 150, 300, 250]), 1));
  assert.equal(t.antalBommar, 0);
  assert.deepEqual(t.insikter, [], 'utan bommar finns inget mönster att uttala sig om');
});

test('för få lopp ger inga insikter', () => {
  const lopp = [{ raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01' }];
  const t = insikter(analyseradeLopp(lopp, () => klassMed([250, 200, 150, 300, 250]), 1));
  assert.deepEqual(t.insikter, []);
});

// --- Konkurrentprofiler (bubbeldiagrammet) ----------------------------------
// Två axlar som säger olika saker: grundfart är hur snabb motståndaren är när
// ingen bommar, bomtid är hur mycket hen själv tappar. Den som är snabbare men
// bommar mer är slagbar genom att gå rent — det syns inte i en resultatlista.

/** Jag går rent, Bommaren är snabbare i grunden men tappar en halvminut. */
function klassMedBommare() {
  const jämn = [100, 200, 150, 300, 250];
  return [
    löpare(1, 'Mattias', [...jämn]),
    löpare(2, 'Bommaren', [90, 180, 135 + 120, 270, 225]),
    löpare(3, 'Jämna Jansson', [102, 204, 153, 306, 255]),
    ...Array.from({ length: 6 }, (_, i) => löpare(i + 10, `Löpare ${i + 10}`, [...jämn])),
  ];
}

const TVÅ_LOPP = [
  { raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01' },
  { raceId: 2, klassId: 1, personId: 1, datum: '2026-06-01' },
];

test('grundfart är negativ för den som är snabbare än jag på felfri tid', () => {
  const profiler = konkurrentprofiler(TVÅ_LOPP, () => klassMedBommare(), 1, { nu: NU });
  const bommaren = profiler.find((p) => p.namn === 'Bommaren');
  assert.ok(bommaren.grundfartSek < 0, `förväntade negativ grundfart, fick ${bommaren.grundfartSek}`);
});

test('bomtiden är motståndarens egen tidsförlust, inte skillnaden mot mig', () => {
  const profiler = konkurrentprofiler(TVÅ_LOPP, () => klassMedBommare(), 1, { nu: NU });
  assert.ok(profiler.find((p) => p.namn === 'Bommaren').bomtidSek > 60);
  assert.equal(profiler.find((p) => p.namn === 'Jämna Jansson').bomtidSek, 0);
});

test('profilen räknar med hur många gånger vi mötts', () => {
  const profiler = konkurrentprofiler(TVÅ_LOPP, () => klassMedBommare(), 1, { nu: NU });
  assert.ok(profiler.every((p) => p.gemensammaStarter === 2));
  assert.ok(!profiler.some((p) => p.personId === 1), 'jag själv är ingen konkurrent');
});

test('den man mött bara en gång får ingen bubbla', () => {
  const ett = [{ raceId: 1, klassId: 1, personId: 1, datum: '2026-05-01' }];
  assert.deepEqual(konkurrentprofiler(ett, () => klassMedBommare(), 1, { nu: NU }), []);
});

test('lopp utan tillräckligt underlag ger ingen bubbla', () => {
  const liten = [löpare(1, 'Mattias', [100, 200]), löpare(2, 'Ensam', [110, 210])];
  assert.deepEqual(konkurrentprofiler(TVÅ_LOPP, () => liten, 1, { nu: NU }), []);
});
