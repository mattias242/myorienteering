#!/usr/bin/env node
// Importerar klubbens medlemsförteckning (KRAV-26).
//
//   node tools/importera-medlemmar.mjs data/medlemmar-export.csv
//
// Läser namn, födelseår, kön och medlemstyp — inget annat. Exporten ur
// medlemssystemet bär e-post, telefon, adress och kontaktuppgifter till
// minderårigas målsmän; de fälten passerar aldrig in i databasen.
//
// Matchar mot spegeln på namn plus födelseår och gissar aldrig. Det som inte
// matchar skrivs ut för handpåläggning.

import { readFileSync } from 'node:fs';
import { öppnaDb } from '../lib/db.js';
import { tolkaMedlemsrader, matcha } from '../lib/medlemskap.js';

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

const fil = process.argv[2];
if (!fil) {
  console.error('Ange CSV-filen: node tools/importera-medlemmar.mjs <fil>');
  process.exit(1);
}

const db = öppnaDb(`${process.env.DATA_DIR ?? './data'}/myorienteering.db`);
const organisationId = Number(process.env.EVENTOR_ORGANISATION ?? 361);

const råa = läsCsv(readFileSync(fil, 'utf8'));
const medlemmar = tolkaMedlemsrader(råa);
const personer = db.klubbensMedlemmar(organisationId);
const { träffar, omatchade } = matcha(medlemmar, personer);

const antal = db.ersättMedlemskap([...träffar, ...omatchade]);

console.log(`Rader i exporten:            ${råa.length}`);
console.log(`Medlemmar efter slutdatum:   ${medlemmar.length}`);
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
