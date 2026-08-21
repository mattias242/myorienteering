# language: sv
# Krav: KRAV-21
Egenskap: Länkar vidare till Eventor och Livelox
  Som orienterare vill jag komma från sträcktidstabellen till klassens
  resultatlista och till rutterna, så att jag slipper leta upp samma
  tävling en gång till i ett annat system.

  Bakgrund:
    Givet en tom spegel

  Scenario: Tävlingsvyn länkar till Eventor och Livelox
    Givet speglade resultat för klassen "H45" på "Vårträffen"
    När jag hämtar analysen för klassen via API:t
    Så pekar Eventor-länken på tävlingen, etappen och klassen
    Och pekar Livelox-länken på klassen med etappnummer 1

  Scenario: En senare etapp får sitt eget etappnummer
    Givet speglade resultat för klassen "H45" på "O-Ringen" som etapp 3
    När jag hämtar analysen för klassen via API:t
    Så pekar Livelox-länken på klassen med etappnummer 3

  Scenario: Ett lopp som lästs in ur en fil får inga externa länkar
    Givet speglade resultat för klassen "H45" på "Klubbmästerskapet" med källan "fil"
    När jag hämtar analysen för klassen via API:t
    Så saknas externa länkar helt
