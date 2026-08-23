# language: sv
# Krav: KRAV-26
Egenskap: Betalande medlemskap avgör vem klubben räknar
  Som klubbfunktionär vill jag att statistiken utgår från vår egen
  medlemsförteckning, så att den som bytt klubb inte räknas kvar i evighet.

  Bakgrund:
    Givet en tom spegel

  Scenario: Den som slutat betala räknas inte som medlem
    Givet speglade klubblopp 2024, 2025 och 2026
    Och en medlemsförteckning som saknar en av löparna
    När jag hämtar klubbstatistiken via API:t
    Så räknas 2 medlemmar

  Scenario: Betalande som aldrig tävlat räknas ändå
    Givet speglade klubblopp 2024, 2025 och 2026
    Och en medlemsförteckning med en medlem utan person i spegeln
    När jag hämtar klubbstatistiken via API:t
    Så räknas 4 medlemmar
    Och redovisas 1 medlem som aldrig tävlat

  Scenario: Utan förteckning används spegeln som förut
    Givet speglade klubblopp 2024, 2025 och 2026
    När jag hämtar klubbstatistiken via API:t
    Så räknas 4 medlemmar
