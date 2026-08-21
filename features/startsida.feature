# language: sv
# Krav: KRAV-10
Egenskap: Kommande tävlingar på startsidan
  Som orienterare vill jag att "kommande" betyder kommande, så att jag kan
  lita på listan i stället för att kontrollera datumen själv.

  Bakgrund:
    Givet en tom spegel
    Och en profil för "Vilgot" med Eventor-person-id 1

  Scenario: En anmälan framåt i tiden visas
    Givet en anmälan till "Älghandikappen" den "2026-08-20"
    När jag hämtar startsidan den "2026-08-19"
    Så visas "Älghandikappen" bland kommande tävlingar

  Scenario: En tävling som redan gått ligger inte kvar under kommande
    Givet en anmälan till "Älghandikappen" den "2026-08-20"
    När jag hämtar startsidan den "2026-08-21"
    Så visas inga kommande tävlingar

  Scenario: En anmälan vars datum saknas påstås inte ligga framåt
    Givet en anmälan till "Älghandikappen" utan känt datum
    När jag hämtar startsidan den "2026-08-21"
    Så visas inga kommande tävlingar
