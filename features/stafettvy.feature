# language: sv
# Krav: KRAV-23, KRAV-24
Egenskap: Stafetten i gränssnittet
  Som orienterare vill jag se vad som hände i stafetten — mina sträcktider,
  var laget låg vid varje växling och hur det slutade — utan att leta i
  resultatlistan hos Eventor.

  Bakgrund:
    Givet en tom spegel
    Och en profil för "Saxad" med Eventor-person-id 200003

  Scenario: Mina stafetter listas
    Givet att Eventor svarar med fixturen "resultat-stafett.xml"
    När jag synkar resultat för "Saxad"
    Och jag hämtar mina stafetter via API:t
    Så listas 1 stafett
    Och listas mina båda sträckor 1 och 3

  Scenario: En stafett visar alla lag med sina sträckor
    Givet att Eventor svarar med fixturen "resultat-stafett.xml"
    När jag synkar resultat för "Saxad"
    Och jag hämtar stafetten via API:t
    Så visas 2 lag
    Och bär laget "Stenungsunds OK 1" fyra sträckor i ordning
    Och saknar det felstämplade laget totaltid
