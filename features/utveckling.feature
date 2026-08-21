# language: sv
# Krav: KRAV-17, KRAV-18, KRAV-19
Egenskap: Utveckling skild från banornas svårighet
  Som orienterare vill jag veta om jag blivit bättre och inte bara sprungit lättare banor,
  så att jag kan lita på att kurvan säger något om mig och inte om underlaget.

  Scenario: En löpare som förbättrats syns som förbättrad
    Givet tre lopp där alla löpare utom "Mattias" håller samma nivå
    Och att "Mattias" är 10 procent snabbare i det sista loppet
    När modellen anpassas
    Så har "Mattias" förmåga förbättrats mellan första och sista loppet
    Och de övriga löparnas förmåga är i stort sett oförändrad

  Scenario: Lättare banor räknas inte som förbättring
    Givet tre lopp där alla löpare utom "Mattias" håller samma nivå
    Och att banan i det sista loppet är hälften så tidskrävande
    När modellen anpassas
    Så är "Mattias" förmåga i stort sett oförändrad
    Och den sista banans skattade svårighet är lägre än den förstas

  Scenario: En bom drar inte ned förmågeskattningen
    Givet tre lopp där alla löpare utom "Mattias" håller samma nivå
    Och att "Mattias" bommar grovt på en sträcka i det sista loppet
    När modellen anpassas
    Så är "Mattias" förmåga i stort sett oförändrad

  Scenario: För tunt underlag ger ingen förmågekurva
    Givet ett enda lopp med 2 löpare
    När modellen anpassas
    Så saknas förmågeskattning med motiveringen "för litet underlag"
