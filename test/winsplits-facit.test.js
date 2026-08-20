import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tolkaWinSplitsTid, tolkaFacitHtml, tillCsv } from '../lib/winsplits-facit.js';

test('WinSplits skriver tider som minuter.sekunder', () => {
  assert.equal(tolkaWinSplitsTid('3.05'), 185);
  assert.equal(tolkaWinSplitsTid('+1.30'), 90);
  assert.equal(tolkaWinSplitsTid('0.23'), 23);
  assert.equal(tolkaWinSplitsTid('1.05.30'), 3930);
});

test('CSV får kumulativa tider och avslutas med måltiden', () => {
  const csv = tillCsv([
    {
      person: { id: 1, namn: 'Anna Test', organisation: 'Klubb A' },
      tidSek: 720,
      placering: 1,
      godkänd: true,
      starttid: '2026-03-22T10:00:00',
      splits: [
        { ordning: 1, kontrollkod: 31, kumulativSek: 180 },
        { ordning: 2, kontrollkod: 32, kumulativSek: 360 },
      ],
    },
  ]);
  assert.equal(csv, 'Ok;1;Anna Test;Klubb A;10:00:00;31;3:00;32;6:00;F;12:00');
});

test('bomtiden hittas även när tabellen delas i flera kolumnblock', () => {
  // WinSplits delar breda tabeller i block och upprepar varje löpare i varje block.
  // Totalen står bara i det första blocket; läses blocken var för sig försvinner den.
  const html = `
    <TR id="1_0"><TD class="C16">1</TD><TD class="C17">Jesper Blom</TD>
      <TD class="C18" rowspan="2"><A title="+27.44
Bommad tid: 5.22">49.40</A></TD>
      <TD class="C18" rowspan="2">+27.44</TD>
      <TD class="C36"><A title="+12.37
Bommad tid: 5.22">19.12</A></TD><TD class="C22">(10)</TD>
    </TR>
    <TR id="1_1"><TD class="C1">Stenungsunds OK</TD>
      <TD class="C33"><A title="+12.37">19.12</A></TD>
    </TR>
    <TR id="1_0"><TD class="C16">1</TD><TD class="C17">Jesper Blom</TD>
      <TD class="C32"><A title="+1.25">3.55</A></TD><TD class="C31">(5)</TD>
    </TR>`;
  const facit = tolkaFacitHtml(html);
  const jesper = facit.get('Jesper Blom');
  assert.equal(jesper.totalSek, 322, 'totalen från första blocket ska överleva andra blocket');
  assert.equal(jesper.bommar.length, 1, 'en bommad sträcka, inte totalcellen räknad som sträcka');
  assert.equal(jesper.bommar[0], 322);
});

test('löpare utan bom får noll, inte saknad post', () => {
  const html = `
    <TR id="2_0"><TD class="C16">2</TD><TD class="C17">Anna Felfri</TD>
      <TD class="C18" rowspan="2"><A title="+2.10">30.00</A></TD>
      <TD class="C30"><A title="+0.15">3.15</A></TD>
    </TR>`;
  const facit = tolkaFacitHtml(html);
  assert.equal(facit.get('Anna Felfri').totalSek, 0);
  assert.equal(facit.get('Anna Felfri').bommar.length, 0);
});
