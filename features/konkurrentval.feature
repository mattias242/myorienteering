# language: sv
# Krav: KRAV-22
Egenskap: Välja konkurrenter visuellt och per distans
  Som orienterare vill jag se mina konkurrenter utspridda efter grundfart och
  bomtid, så att jag kan skilja den som är snabbare från den som bara bommade
  mindre — och göra det per distans.

  Bakgrund:
    Givet en tom spegel
    Och en profil för "Mattias" med Eventor-person-id 1

  Scenario: Den som är snabbare i grunden hamnar till vänster
    Givet två speglade sprintlopp där "Bommaren" är snabbare men bommar
    När jag hämtar konkurrenterna via API:t
    Så har "Bommaren" negativ grundfart
    Och har "Bommaren" en bomtid över noll

  Scenario: Filtrerar jag på medel försvinner sprintloppen
    Givet två speglade sprintlopp där "Bommaren" är snabbare men bommar
    När jag hämtar konkurrenterna för distansen "Middle"
    Så finns inga bubblor

  Scenario: Min utveckling går att avgränsa till en distans
    Givet två speglade sprintlopp där "Bommaren" är snabbare men bommar
    När jag hämtar min utveckling för distansen "Sprint"
    Så bygger trenden på 2 lopp
    När jag hämtar min utveckling för distansen "Long"
    Så bygger trenden på 0 lopp
