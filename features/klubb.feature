# language: sv
# Krav: KRAV-25
Egenskap: Klubbens sammansättning
  Som klubbfunktionär vill jag se hur många som är aktiva och hur åldrarna
  fördelar sig, så att jag ser om återväxten finns innan den saknas.

  Bakgrund:
    Givet en tom spegel

  Scenario: Aktiva medlemmar räknas per år
    Givet speglade klubblopp 2024, 2025 och 2026
    När jag hämtar klubbstatistiken via API:t
    Så var 3 medlemmar aktiva 2024
    Och var 2 medlemmar aktiva 2026

  Scenario: Den utan känt födelseår gissas inte in i en åldersgrupp
    Givet speglade klubblopp 2024, 2025 och 2026
    Och en medlem utan känt födelseår
    När jag hämtar klubbstatistiken via API:t
    Så redovisas 1 medlem utan födelseår separat
