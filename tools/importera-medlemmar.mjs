#!/usr/bin/env node
// Importerar klubbens medlemsförteckning (KRAV-26).
//
//   node tools/importera-medlemmar.mjs data/medlemmar-export.csv
//   node tools/importera-medlemmar.mjs export.csv heders.csv    # flera slås ihop
//
// Flera filer behövs när en medlemstyp fallit ur huvudexporten: importen ersätter
// hela förteckningen, så en ensam kompletteringsfil hade raderat resten.
//
// Läser namn, födelseår, kön och medlemstyp — inget annat. Exporten ur
// medlemssystemet bär e-post, telefon, adress och kontaktuppgifter till
// minderårigas målsmän; de fälten passerar aldrig in i databasen.
//
// Matchar mot spegeln på namn plus födelseår och gissar aldrig. Det som inte
// matchar skrivs ut för handpåläggning.

import { readFileSync } from 'node:fs';
import { öppnaDb } from '../lib/db.js';
import { tolkaMedlemsrader, matcha, slåIhop } from '../lib/medlemskap.js';

/** Minimal CSV-läsare som klarar citerade fält med komman och radbrytningar i. */
function läsCsv(text) {
  const rader = [];
  let fält = [];
  let värde = '';
  let citerat = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (citerat) {
      if (c === '"' && text[i + 1] === '"') { värde += '"'; i += 1; }
      else if (c === '"') citerat = false;
      else värde += c;
    } else if (c === '"') citerat = true;
    else if (c === ',') { fält.push(värde); värde = ''; }
    else if (c === '\n') { fält.push(värde); rader.push(fält); fält = []; värde = ''; }
    else if (c !== '\r') värde += c;
  }
  if (värde || fält.length) { fält.push(värde); rader.push(fält); }
  const rubriker = rader.shift().map((r) => r.replace(/^﻿/, ''));
  return rader
    .filter((r) => r.length === rubriker.length)
    .map((r) => Object.fromEntries(rubriker.map((h, i) => [h, r[i]])));
}

const filer = process.argv.slice(2);
if (!filer.length) {
  console.error('Ange CSV-filen: node tools/importera-medlemmar.mjs <fil> [fil ...]');
  process.exit(1);
}

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const organisationId = Number(process.env.EVENTOR_ORGANISATION ?? 361);

let råaTotalt = 0;
const listor = [];
for (const f of filer) {
  const råa = läsCsv(readFileSync(f, 'utf8'));
  råaTotalt += råa.length;
  const tolkade = tolkaMedlemsrader(råa);
  listor.push(tolkade);
  if (filer.length > 1) console.log(`  ${f}: ${råa.length} rader → ${tolkade.length} medlemmar`);
}
const medlemmar = slåIhop(listor);
const personer = db.klubbensMedlemmar(organisationId);
const { träffar, omatchade } = matcha(medlemmar, personer);

const antal = db.ersättMedlemskap([...träffar, ...omatchade]);

console.log(`Rader i exporten:            ${råaTotalt}`);
console.log(`Medlemmar efter slutdatum:   ${medlemmar.length}`);
console.log(`Medlemstyper:                ${[...new Set(medlemmar.map((m) => m.medlemstyp))].join(', ')}`);
console.log(`  matchade mot spegeln:      ${träffar.length}`);
console.log(`  utan person i spegeln:     ${omatchade.length}`);
console.log(`Sparade i medlemskap:        ${antal}`);

const kvar = personer.filter((p) => !träffar.some((t) => t.personId === p.personId));
console.log(`\nI spegeln som org ${organisationId} men inte i förteckningen: ${kvar.length}`);
console.log('(de har sprungit för klubben men betalar inte längre — de räknas inte som medlemmar)');

if (omatchade.length) {
  console.log('\nBetalande utan person i spegeln — har aldrig tävlat, eller stavas annorlunda:');
  for (const m of omatchade) console.log(`  ${m.namn} (${m.födelseår ?? 'okänt år'}, ${m.medlemstyp ?? '—'})`);
}

db.stäng();
