// Tider kommer i två skepnader: Eventors eget XML skriver "29:23" medan
// IOF XML 3.0 skriver rena sekunder. Allt lagras internt som sekunder.

/**
 * Tolkar "29:23", "1:05:30" eller "2317" till sekunder. Saknad tid ger null.
 *
 * **En negativ tid ger också null.** Eventor skriver ibland `-82:00` som sträcktid,
 * och måltider som ligger före starttiden — i en skarp spegel var 236 kumulativa
 * splits och 25 sluttider negativa, varav nio på resultat med status OK. En
 * varaktighet kan inte vara negativ, och en sträcktid räknad ur den blir nonsens.
 * Hellre ingen siffra än en påhittad, samma regel som för stämplingar ur ordning.
 */
export function tillSekunder(värde) {
  if (värde === undefined || värde === null || värde === '') return null;
  if (typeof värde === 'number') {
    return Number.isFinite(värde) && värde >= 0 ? Math.round(värde) : null;
  }

  const text = String(värde).trim();
  if (text === '') return null;

  const delar = text.split(':');
  if (delar.some((d) => d === '' || Number.isNaN(Number(d)))) return null;

  const tal = delar.map(Number);
  let sek = null;
  if (tal.length === 1) sek = Math.round(tal[0]);
  else if (tal.length === 2) sek = tal[0] * 60 + Math.round(tal[1]);
  else if (tal.length === 3) sek = tal[0] * 3600 + tal[1] * 60 + Math.round(tal[2]);
  // Minustecknet gäller bara första fältet, så "-1:05:30" hade dessutom räknats
  // fel som -3270 i stället för -3930. Ännu ett skäl att inte släppa igenom det.
  return sek !== null && sek >= 0 ? sek : null;
}

/** Slår ihop Eventors <Date> och <Clock> till en ISO-liknande lokal tidsstämpel. */
export function tillKlockslag(datum, klocka) {
  if (!datum) return null;
  return klocka ? `${datum}T${klocka}` : datum;
}

/** Sekunder → "29:23" eller "1:05:30". */
export function formateraTid(sekunder) {
  if (sekunder === null || sekunder === undefined || !Number.isFinite(sekunder)) return '';
  const total = Math.round(Math.abs(sekunder));
  const t = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const tecken = sekunder < 0 ? '-' : '';
  return t > 0
    ? `${tecken}${t}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${tecken}${m}:${String(s).padStart(2, '0')}`;
}

/** Differens med tecken, som i sträcktidstabeller: "+1:35". */
export function formateraDiff(sekunder) {
  if (sekunder === null || sekunder === undefined || !Number.isFinite(sekunder)) return '';
  if (sekunder === 0) return '±0:00';
  return (sekunder > 0 ? '+' : '') + formateraTid(sekunder);
}
