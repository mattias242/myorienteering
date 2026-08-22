# language: sv
# Krav: KRAV-23, KRAV-24
Egenskap: Spegling av stafetter
  Som orienterare vill jag att klubbens stafetter finns i spegeln som lag och
  sträckor, så att den enda tävling på året jag springer för någon annan än mig
  själv inte är osynlig.

  Bakgrund:
    Givet en tom spegel
    Och en profil för "Saxad" med Eventor-person-id 200003

  Scenario: Lagets sträckor speglas
    Givet att Eventor svarar med fixturen "resultat-stafett.xml"
    När jag synkar resultat för "Saxad"
    Så finns laget "Stenungsunds OK 1" med 4 sträckor
    Och lagets tid är summan av sträckorna, inte sista sträckans

  Scenario: Samma löpare kan springa två sträckor i samma lag
    Givet att Eventor svarar med fixturen "resultat-stafett.xml"
    När jag synkar resultat för "Saxad"
    Så har "Saxad" sprungit stafettsträckorna 1 och 3

  Scenario: Om-synk av en stafett skapar inga dubbletter
    Givet att Eventor svarar med fixturen "resultat-stafett.xml"
    Och att jag redan synkat resultat för "Saxad"
    När jag synkar resultat för "Saxad" igen
    Så finns laget "Stenungsunds OK 1" med 4 sträckor

  Scenario: Lagsträckor bomanalyseras aldrig
    Givet att Eventor svarar med fixturen "resultat-stafett.xml"
    När jag synkar resultat för "Saxad"
    Så saknar stafettklassen underlag för bomanalys
