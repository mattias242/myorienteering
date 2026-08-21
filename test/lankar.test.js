import test from 'node:test';
import assert from 'node:assert/strict';
import { eventorResultatlista, liveloxKlass, externaLänkar } from '../lib/lankar.js';

// Formaten är verifierade skarpt mot Eventor och Livelox. Ändras de här strängarna
// utan att en riktig länk provats är felet osynligt tills någon klickar.
const LOPP = { eventId: 55613, raceId: 57475, klassId: 665750, raceNummer: 1, källa: 'eventor' };

test('Eventor-länken pekar på tävling, etapp och klass', () => {
  assert.equal(
    eventorResultatlista(LOPP),
    'https://eventor.orientering.se/Events/ResultList' +
      '?eventId=55613&eventRaceId=57475&eventClassId=665750&overallResults=False',
  );
});

test('Livelox-länken kodar kolon som %3A', () => {
  const url = liveloxKlass(LOPP);
  assert.ok(url.includes('eventExternalIdentifier=0%3A55613-1'), url);
  assert.ok(url.startsWith('https://www.livelox.com/Viewer?'), url);
});

test('Livelox får samma etappsuffix på båda parametrarna', () => {
  const u = new URL(liveloxKlass({ ...LOPP, raceNummer: 3 }));
  assert.equal(u.searchParams.get('eventExternalIdentifier'), '0:55613-3');
  assert.equal(u.searchParams.get('classExternalId'), '665750-3');
});

test('etappnumret är 1 när det saknas', () => {
  const u = new URL(liveloxKlass({ eventId: 55613, klassId: 665750 }));
  assert.equal(u.searchParams.get('eventExternalIdentifier'), '0:55613-1');
  assert.equal(u.searchParams.get('classExternalId'), '665750-1');
});

test('externaLänkar ger båda länkarna för ett Eventor-lopp', () => {
  const länkar = externaLänkar(LOPP);
  assert.equal(länkar.eventor, eventorResultatlista(LOPP));
  assert.equal(länkar.livelox, liveloxKlass(LOPP));
});

test('ett lopp ur en fil får inga länkar', () => {
  // IOF-filens eventId hamnar i samma nummerrymd som Eventors (KRAV-4).
  // En länk skulle alltså peka på någon annans tävling.
  assert.equal(externaLänkar({ ...LOPP, källa: 'fil' }), null);
});

test('saknade id ger inga länkar', () => {
  assert.equal(externaLänkar({ ...LOPP, eventId: null }), null);
  assert.equal(externaLänkar({ ...LOPP, klassId: undefined }), null);
  assert.equal(externaLänkar({ ...LOPP, raceId: null }), null);
});

test('id som inte är heltal släpps aldrig in i en href', () => {
  assert.equal(externaLänkar({ ...LOPP, eventId: '55613"><script>' }), null);
  assert.equal(externaLänkar({ ...LOPP, klassId: 1.5 }), null);
  assert.equal(eventorResultatlista({ ...LOPP, raceId: 'abc' }), null);
  assert.equal(liveloxKlass({ ...LOPP, raceNummer: 'x' }), null);
});
