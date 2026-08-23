import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tillSekunder, tillKlockslag, formateraTid, formateraDiff } from '../lib/tid.js';

test('tolkar Eventors mm:ss', () => {
  assert.equal(tillSekunder('29:23'), 1763);
  assert.equal(tillSekunder('0:58'), 58);
  assert.equal(tillSekunder('3:32'), 212);
});

test('tolkar timmar när loppet är långt', () => {
  assert.equal(tillSekunder('1:05:30'), 3930);
  assert.equal(tillSekunder('2:00:00'), 7200);
});

test('tolkar rena sekunder från IOF XML', () => {
  assert.equal(tillSekunder('2317'), 2317);
  assert.equal(tillSekunder(2317), 2317);
});

test('saknad tid ger null i stället för noll', () => {
  // En kontroll utan tid betyder trasig enhet, inte att löparen var där på 0 sekunder.
  assert.equal(tillSekunder(undefined), null);
  assert.equal(tillSekunder(null), null);
  assert.equal(tillSekunder(''), null);
});

test('klockslag från datum och tid', () => {
  assert.equal(tillKlockslag('2026-03-22', '10:59:11'), '2026-03-22T10:59:11');
  assert.equal(tillKlockslag(undefined, '10:59:11'), null);
});

test('formaterar sekunder som orienterare läser dem', () => {
  assert.equal(formateraTid(1763), '29:23');
  assert.equal(formateraTid(58), '0:58');
  assert.equal(formateraTid(3930), '1:05:30');
  assert.equal(formateraTid(null), '');
});

test('formaterar differenser med tecken', () => {
  assert.equal(formateraDiff(95), '+1:35');
  assert.equal(formateraDiff(-12), '-0:12');
  assert.equal(formateraDiff(0), '±0:00');
});

// --- Negativa tider ---------------------------------------------------------

test('en negativ tid är ingen tid', () => {
  // Eventor skriver ibland "-82:00" som sträcktid, och måltider som ligger före
  // starttiden. Skarp spegel: 236 kumulativa splits och 25 sluttider var negativa,
  // varav nio på resultat med status OK. En varaktighet kan inte vara negativ, och
  // hellre ingen siffra än en påhittad — samma regel som för stämplingar ur ordning.
  assert.equal(tillSekunder('-82:00'), null);
  assert.equal(tillSekunder('-1:05:30'), null);
  assert.equal(tillSekunder('-45'), null);
  assert.equal(tillSekunder(-45), null);
});

test('noll är en giltig tid, till skillnad från negativ', () => {
  assert.equal(tillSekunder('0'), 0);
  assert.equal(tillSekunder('0:00'), 0);
});
