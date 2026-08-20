# language: sv
# Krav: KRAV-1, KRAV-2, KRAV-3, KRAV-4
Egenskap: Spegling av mina resultat
  Som orienterare vill jag att mina resultat finns samlade lokalt,
  så att jag kan analysera dem utan att gång på gång belasta Eventor.

  Bakgrund:
    Givet en tom spegel
    Och en profil för "Mattias" med Eventor-person-id 121051

  Scenario: Resultat med sträcktider hämtas och lagras
    Givet att Eventor svarar med fixturen "resultat-person.xml"
    När jag synkar resultat för "Mattias"
    Så finns 2 resultat lagrade för "Mattias"
    Och resultatet från "SAIS-trampen, medel" har 15 sträcktider
    Och sträcktiderna är lagrade som kumulativa sekunder

  Scenario: Om-synk skapar inga dubbletter
    Givet att Eventor svarar med fixturen "resultat-person.xml"
    Och att jag redan synkat resultat för "Mattias"
    När jag synkar resultat för "Mattias" igen
    Så finns 2 resultat lagrade för "Mattias"

  Scenario: Resultat från en lokal MeOS-fil kan importeras
    Givet en IOF XML-fil från en klubbträning
    När jag importerar filen till spegeln
    Så finns resultaten lagrade med källan "fil"
    Och tävlingen syns bland de senaste resultaten
