import { test } from 'node:test';
import assert from 'node:assert/strict';
import { öppnaDb } from '../lib/db.js';
import { synkaStafetter } from '../lib/synk.js';

/** Ett lopp i den form tolkaResultatListList lämnar det. */
function lopp(eventId, raceId, { medLag = false } = {}) {
  const klass = { id: 1, namn: 'H45', lag: [], resultat: [] };
  if (medLag) {
    klass.lag = [{ namn: `Lag ${eventId}`, nyckel: `Lag ${eventId}`, tidSek: 100, status: 'OK' }];
    klass.resultat = [
      { person: { id: 1, namn: 'Jag' }, tidSek: 50, status: 'OK', godkänd: true,
        lagNamn: `Lag ${eventId}`, lagNyckel: `Lag ${eventId}`, stafettsträcka: 1, splits: [] },
    ];
  } else {
    klass.resultat = [{ person: { id: 1, namn: 'Jag' }, tidSek: 50, status: 'OK', godkänd: true, splits: [] }];
  }
  return {
    event: { id: eventId, namn: `Tävling ${eventId}` },
    race: { id: raceId, namn: '', datum: '2021-09-12' },
    klasser: [klass],
  };
}

function attrapp(minaLopp) {
  const hämtadeEvent = [];
  return {
    hämtadeEvent,
    async resultatFörPerson() {
      return minaLopp;
    },
    async resultatFörEvent(eventId) {
      hämtadeEvent.push(eventId);
      // Hela tävlingen har flera lag — det är därför den är värd ett eget anrop.
      const eget = minaLopp.find((l) => l.event.id === eventId);
      const klass = eget.klasser[0];
      return [
        {
          ...eget,
          klasser: [
            {
              ...klass,
              lag: [...klass.lag, { namn: 'Annat lag', nyckel: 'Annat lag', tidSek: 90, status: 'OK' }],
              resultat: [
                ...klass.resultat,
                { person: { id: 9, namn: 'Motståndare' }, tidSek: 45, status: 'OK', godkänd: true,
                  lagNamn: 'Annat lag', lagNyckel: 'Annat lag', stafettsträcka: 1, splits: [] },
              ],
            },
          ],
        },
      ];
    },
  };
}

test('bakåtsynken hämtar bara tävlingar som har lag', () => {
  // En rak bakåtsynk hade hämtat hem allt gallringen tog bort. Här är ändamålet
  // stafetthistoriken, och då ska bara stafetterna kosta anrop (KRAV-1).
  const db = öppnaDb(':memory:');
  const e = attrapp([lopp(100, 200), lopp(101, 201, { medLag: true }), lopp(102, 202)]);

  return synkaStafetter(db, e, 1, { från: '2019-01-01', till: '2023-12-31' }).then((utfall) => {
    assert.deepEqual(e.hämtadeEvent, [101], 'bara stafettävlingen ska hämtas');
    assert.equal(utfall.stafetter, 1);
    assert.equal(db.rå.prepare('SELECT COUNT(*) AS n FROM lag').get().n, 2, 'hela klassen sparas, inte bara mitt lag');
    db.stäng();
  });
});

test('en tävling hämtas bara en gång även om flera profiler sprungit den', async () => {
  const db = öppnaDb(':memory:');
  const e = attrapp([lopp(101, 201, { medLag: true })]);
  const hämtade = new Set();

  await synkaStafetter(db, e, 1, { från: '2019-01-01', till: '2023-12-31', hämtade });
  await synkaStafetter(db, e, 2, { från: '2019-01-01', till: '2023-12-31', hämtade });

  assert.deepEqual(e.hämtadeEvent, [101], 'andra profilen ska inte kosta ett nytt anrop');
  db.stäng();
});

test('en redan speglad stafett hämtas inte om', async () => {
  const db = öppnaDb(':memory:');
  const e = attrapp([lopp(101, 201, { medLag: true })]);
  await synkaStafetter(db, e, 1, { från: '2019-01-01', till: '2023-12-31' });
  await synkaStafetter(db, e, 2, { från: '2019-01-01', till: '2023-12-31' });
  assert.equal(e.hämtadeEvent.length, 1);
  db.stäng();
});
