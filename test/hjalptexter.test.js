import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusText } from '../public/gemensam.js';
import { readFileSync, readdirSync } from 'node:fs';
import { HJÄLP, hjälptext, hjälpnycklar } from '../public/hjalptexter.js';

const PUBLIC = new URL('../public/', import.meta.url);

/** Filerna som utgör gränssnittet. hjalp.js beskriver mönstret i sin kommentar och räknas inte. */
function gränssnittsfiler() {
  return readdirSync(PUBLIC)
    .filter((f) => /\.(html|js)$/.test(f) && f !== 'hjalptexter.js' && f !== 'hjalp.js')
    .map((f) => readFileSync(new URL(f, PUBLIC), 'utf8'));
}

/** Nycklar som skrivs ut ordagrant i markupen. Mallplatshållare går inte att kontrollera. */
function användaNycklar() {
  const nycklar = new Set();
  for (const innehåll of gränssnittsfiler()) {
    for (const [, nyckel] of innehåll.matchAll(/data-hjalp="([^"]+)"/g)) {
      if (!nyckel.includes('${')) nycklar.add(nyckel);
    }
  }
  return nycklar;
}

/** Nycklar som nämns någonstans — även de som sätts dynamiskt, som 'riktning' i nyckeltalen. */
function nämndaNycklar() {
  const filer = gränssnittsfiler();
  return new Set(hjälpnycklar().filter((n) => filer.some((f) => f.includes(`'${n}'`) || f.includes(`"${n}"`))));
}

test('varje (i)-ikon i gränssnittet har en text bakom sig', () => {
  // En ikon utan text ger en knapp som inte gör något — precis den sortens
  // tystnad som är svår att upptäcka i en manuell genomklickning.
  const saknas = [...användaNycklar()].filter((n) => !hjälptext(n));
  assert.deepEqual(saknas, [], `nycklar utan hjälptext: ${saknas.join(', ')}`);
});

test('varje hjälptext används någonstans', () => {
  // Fångar texter som blivit kvar när en vy byggts om — död dokumentation som
  // ingen ser men alla underhåller.
  const nämnda = nämndaNycklar();
  const oanvända = hjälpnycklar().filter((n) => !nämnda.has(n));
  assert.deepEqual(oanvända, [], `hjälptexter som ingen ikon pekar på: ${oanvända.join(', ')}`);
});

test('okänd nyckel ger null i stället för att krascha', () => {
  assert.equal(hjälptext('finns-inte'), null);
});

test('varje text har rubrik och innehåll som säger något', () => {
  for (const [nyckel, post] of Object.entries(HJÄLP)) {
    assert.ok(post.rubrik?.length > 2, `${nyckel} saknar rubrik`);
    assert.ok(post.text?.length > 60, `${nyckel} har för tunn text`);
  }
});

test('förklaringen av felfri diff täcker båda riktningarna', () => {
  // Den vanligaste frågan är varför en diff kan växa när bommarna räknas bort.
  // Svaret är obegripligt om man bara får veta det ena fallet.
  const t = hjälptext('felfri-diff').text;
  assert.match(t, /växer/);
  assert.match(t, /[Kk]rymper/);
  assert.match(t, /felfri diff = faktisk diff/);
});

// --- Statusord -------------------------------------------------------------

test('varje statuskod i spegeln har ett svenskt ord', () => {
  // Utan översättning läcker Eventors engelska koder ut i gränssnittet — "inactive"
  // stod i stafettlistan innan den lades till. Koderna kommer ur skarp data.
  const iSpegeln = [
    'OK', 'MisPunch', 'MissingPunch', 'DidNotStart', 'DidNotFinish',
    'Disqualified', 'NotCompeting', 'Cancelled', 'Inactive', 'OverTime',
  ];
  for (const kod of iSpegeln.filter((k) => k !== 'OK')) {
    const ord = statusText(kod, false);
    assert.ok(ord, `${kod} saknar ord`);
    assert.notEqual(ord, kod.toLowerCase(), `${kod} är oöversatt och läcker ut som engelska`);
  }
  assert.equal(statusText('OK', true), '', 'ett godkänt lopp har ingen statustext');
});
