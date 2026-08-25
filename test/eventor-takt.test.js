import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skapaEventor } from '../lib/eventor.js';

/** Svarar OK och antecknar när anropet gjordes. */
function svarar(kod = 200, kropp = '<Organisation><OrganisationId>361</OrganisationId></Organisation>') {
  const tider = [];
  const hämta = async () => {
    tider.push(Date.now());
    return { ok: kod < 400, status: kod, async text() { return kropp; } };
  };
  return { hämta, tider };
}

test('anrop stryps till minst pausMs isär', async () => {
  // Utan strypning sköt klienten så fort loopen orkade. Det gick igenom 88
  // profiler mot en tjänst som just rest sig ur ett femtimmarsavbrott.
  const { hämta, tider } = svarar();
  const e = skapaEventor({ nyckel: 'x', hämta, pausMs: 60 });
  await e.organisation();
  await e.organisation();
  await e.organisation();
  assert.equal(tider.length, 3);
  assert.ok(tider[1] - tider[0] >= 55, `andra anropet kom efter ${tider[1] - tider[0]} ms`);
  assert.ok(tider[2] - tider[1] >= 55, `tredje anropet kom efter ${tider[2] - tider[1]} ms`);
});

test('utan pausMs går det som förut', async () => {
  const { hämta, tider } = svarar();
  const e = skapaEventor({ nyckel: 'x', hämta });
  await e.organisation();
  await e.organisation();
  assert.ok(tider[1] - tider[0] < 50, 'ingen paus när ingen begärts');
});

test('upprepade serverfel bryter i stället för att fortsätta hamra', async () => {
  // Det som hände skarpt: 88 profiler i rad fick 500 och klienten körde vidare
  // genom allihop. En tjänst som kastar fel på varje anrop mår inte bättre av fler.
  let anrop = 0;
  const hämta = async () => {
    anrop += 1;
    return { ok: false, status: 500, async text() { return ''; } };
  };
  const e = skapaEventor({ nyckel: 'x', hämta, maxFel: 3 });
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(() => e.organisation());
  }
  await assert.rejects(() => e.organisation(), /för många fel i rad/);
  assert.equal(anrop, 3, 'inga fler anrop efter att brytaren slagit');
});

test('ett lyckat anrop nollställer felräknaren', async () => {
  let kod = 500;
  const hämta = async () => ({ ok: kod < 400, status: kod, async text() { return '<x/>'; } });
  const e = skapaEventor({ nyckel: 'x', hämta, maxFel: 3 });
  await assert.rejects(() => e.organisation());
  await assert.rejects(() => e.organisation());
  kod = 200;
  await e.organisation();
  kod = 500;
  // Räknaren ska ha nollställts, så två nya fel får inte fälla brytaren.
  await assert.rejects(() => e.organisation(), /Eventor svarade 500/);
  await assert.rejects(() => e.organisation(), /Eventor svarade 500/);
});

test('brytaren är avstängd när maxFel inte satts', async () => {
  let anrop = 0;
  const hämta = async () => {
    anrop += 1;
    return { ok: false, status: 500, async text() { return ''; } };
  };
  const e = skapaEventor({ nyckel: 'x', hämta });
  for (let i = 0; i < 5; i += 1) await assert.rejects(() => e.organisation());
  assert.equal(anrop, 5);
});
