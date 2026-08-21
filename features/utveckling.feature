# language: sv
# Krav: KRAV-17, KRAV-18, KRAV-19
Egenskap: Utveckling skild från banornas svårighet
  Som orienterare vill jag veta om jag blivit bättre och inte bara sprungit lättare banor,
  så att jag kan lita på att kurvan säger något om mig och inte om underlaget.

  Scenario: En löpare som förbättrats syns som förbättrad
    Givet sex lopp under ett halvår där alla löpare utom "Mattias" håller samma nivå
    Och att "Mattias" förbättras jämnt med 10 procent över serien
    När modellen anpassas
    Så visar trenden att "Mattias" blivit snabbare
    Och de övriga löparnas förmåga är i stort sett oförändrad

  Scenario: Lättare banor räknas inte som förbättring
    Givet sex lopp under ett halvår där alla löpare utom "Mattias" håller samma nivå
    Och att banorna i andra halvan är hälften så tidskrävande
    När modellen anpassas
    Så är "Mattias" förmåga i stort sett oförändrad
    Och de senare banornas skattade svårighet är lägre än de tidigares

  Scenario: En bom drar inte ned förmågeskattningen
    Givet sex lopp under ett halvår där alla löpare utom "Mattias" håller samma nivå
    Och att "Mattias" bommar grovt på en sträcka i ett av loppen
    När modellen anpassas
    Så är "Mattias" förmåga i stort sett oförändrad

  Scenario: För tunt underlag ger ingen förmågekurva
    Givet ett enda lopp med 2 löpare
    När modellen anpassas
    Så saknas förmågeskattning med motiveringen "för litet underlag"
