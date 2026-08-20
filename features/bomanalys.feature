# language: sv
# Krav: KRAV-5, KRAV-6, KRAV-7, KRAV-8
Egenskap: Bomanalys enligt WinSplits algoritm
  Som orienterare vill jag veta var jag tappade tid,
  så att jag vet vad jag ska träna på i stället för att bara se en sluttid.

  Scenario: En tydlig bom pekas ut
    Givet en klass med 8 löpare som springer jämnt
    Och att "Mattias" tappar 95 sekunder på sträcka 3
    När klassen analyseras med trösklarna 20 sekunder och 20 procent
    Så är sträcka 3 markerad som bom för "Mattias"
    Och tidsförlusten är mellan 80 och 110 sekunder
    Och ingen annan sträcka är markerad som bom för "Mattias"

  Scenario: Litet tapp under trösklarna är ingen bom
    Givet en klass med 8 löpare som springer jämnt
    Och att "Mattias" tappar 15 sekunder på sträcka 5
    När klassen analyseras med trösklarna 20 sekunder och 20 procent
    Så är sträcka 5 inte markerad som bom för "Mattias"

  Scenario: Felfri tid räknas fram
    Givet en klass med 8 löpare som springer jämnt
    Och att "Mattias" tappar 95 sekunder på sträcka 3
    När klassen analyseras med trösklarna 20 sekunder och 20 procent
    Så är "Mattias" felfria tid kortare än hans faktiska tid
    Och skillnaden motsvarar hans sammanlagda tidsförlust

  Scenario: För litet underlag ger ingen bomanalys
    Givet en klass med 2 löpare
    När klassen analyseras med trösklarna 20 sekunder och 20 procent
    Så saknas bomanalys med motiveringen "för litet underlag"
