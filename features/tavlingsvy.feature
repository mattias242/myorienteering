# language: sv
# Krav: KRAV-11
Egenskap: Tävlingsvy med sträcktidstabell
  Som orienterare vill jag se sträcktiderna med mina bommar utpekade,
  så att jag slipper leta i ett annat system efter min egen analys.

  Bakgrund:
    Givet en tom spegel

  Scenario: Bommar färgkodas i tabellen
    Givet speglade resultat för klassen "H45" på "Vårträffen"
    När jag hämtar analysen för klassen via API:t
    Så har "Mattias" rosa markering på sina bomsträckor
    Och sträckans snabbaste löpare har gul markering
    Och felfri tid visas för varje löpare
