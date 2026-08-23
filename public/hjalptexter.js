// Förklaringarna till måtten i gränssnittet, samlade på ett ställe.
// Ren data utan DOM — kan därför läsas av både webbläsaren och testsviten.
//
// Ett mått ingen förstår är värre än inget mått: det inbjuder till fel slutsats.

export const HJÄLP = {
  formagekurva: {
    rubrik: 'Blir jag bättre — eller var banorna lättare?',
    text:
      'Kurvan visar din **förmåga**, inte din tid. En modell anpassas över alla dina lopp ' +
      'samtidigt och delar upp varje sträcktid i två delar: hur svår sträckan var, och hur ' +
      'bra du gick den dagen. Sträckans svårighet skattas ur alla löpares tider, så en lätt ' +
      'bana lyfter inte kurvan.\n\n' +
      'Uppåt är bättre. Varje prick är ett lopp och den heldragna linjen är en glidande ' +
      'median genom dem — enskilda lopp svänger alltid, formen syns i linjen. Har du få ' +
      'lopp ritas i stället ett skuggat band för osäkerheten i varje enskilt lopp.\n\n' +
      'Den streckade linjen är trenden, räknad som medianen av alla parvisa lutningar. Den ' +
      'tål ett enstaka katastroflopp, till skillnad från en linje som anpassas till minsta ' +
      'kvadratsumma.\n\n' +
      'Står det **osäker riktning** spänner osäkerheten över noll: dina lopp varierar mer än ' +
      'trenden lutar, och då går det inte att säga åt vilket håll det går. Det är ett ärligare ' +
      'svar än en pil.',
  },
  'felfri-diff': {
    rubrik: 'Varför växer diffen felfritt?',
    text:
      'Felfri tid är din tid minus dina egna bommar. Att skillnaden **växer** när bommarna ' +
      'räknas bort betyder att motståndaren tappade mer än du — deras grundfart är alltså ' +
      'bättre än resultatlistan antyder, och den jämna målgången berodde på deras miss. ' +
      'Krymper skillnaden i stället var det du som tappade mest, och då ligger vinsten i ' +
      'tekniken snarare än i formen.\n\n' +
      'Räkningen: felfri diff = faktisk diff + (deras bommade tid − din bommade tid).',
  },

  'felfri-tid': {
    rubrik: 'Felfri tid',
    text:
      'Din tid minus den tid du bedöms ha tappat på bommar. Svarar på frågan: hur hade ' +
      'loppet sett ut om allt gått rent? Den är alltid en uppskattning — bommen mäts mot ' +
      'vad du borde ha klarat sträckan på, inte mot en klocka som stannade.',
  },

  bom: {
    rubrik: 'Hur en bom räknas fram',
    text:
      'Först uppskattas vad du borde ha klarat sträckan på, utifrån din egen normalprestation ' +
      'i just det loppet — inte utifrån segrarens tid. Sträckan räknas som bom när tappet mot ' +
      'den förväntade tiden överstiger **både** sekundgränsen och procentgränsen.\n\n' +
      'Båda villkoren behövs. Annars vore 25 sekunder på en timslång sträcka lika illa som ' +
      '25 sekunder på en halvminut.\n\n' +
      'Samma metod som WinSplits använder, så siffrorna går att känna igen.',
  },

  normalprestation: {
    rubrik: 'Normalprestation',
    text:
      'Din fart jämfört med medelvärdet av de 25 procent snabbaste på varje sträcka, ' +
      'sammanfattad som medianen över hela banan. 100 procent betyder att du höll samma ' +
      'fart som klassens topp.\n\n' +
      'Medianen används just för att den inte dras med av enstaka katastrofsträckor — ' +
      'det är dem vi vill hitta, inte gömma i ett medelvärde.',
  },

  idealtid: {
    rubrik: 'Idealtid',
    text:
      'Summan av den snabbaste tiden på varje enskild sträcka, oavsett vem som sprang den. ' +
      'Ingen springer så — det är banans teoretiska golv och säger mest om hur mycket som ' +
      'fanns att hämta.',
  },

  farger: {
    rubrik: 'Så läser du tabellen',
    text:
      'Gult = snabbast i klassen på den sträckan. Rosa = bom, med tappet angivet under tiden. ' +
      'Siffran i parentes är placeringen på just den sträckan, inte i loppet.\n\n' +
      'Ett streck betyder att sträckan inte går att mäta: stämplingen saknas, eller så ' +
      'motsäger tiden banans ordning. Det senare är vanligare än man tror och beror nästan ' +
      'alltid på en kontrollenhet med felställd klocka.',
  },

  'litet-underlag': {
    // Rubriken används på två ställen: vid nyckeltalet "Analyserade" och vid varningen
    // i tävlingsvyn. Den måste därför svara på frågan i båda lägena.
    rubrik: 'Varför analyseras inte alla lopp?',
    text:
      'Bomanalysen jämför mot de 25 procent snabbaste på varje sträcka. I en liten klass blir ' +
      'det en eller två löpare, och då säger måttet mer om dem än om dig.\n\n' +
      'Under tre jämförbara löpare på en sträcka visas därför ingen bomanalys alls, och loppet ' +
      'räknas inte som analyserat. Hellre ingen siffra än en som inte håller.',
  },

  placeringsfordelning: {
    rubrik: 'Sträckplaceringar',
    text:
      'Alla dina analyserade sträckor fördelade på vilken placering de gav i klassen. ' +
      'Profilen säger något en sluttid aldrig gör.\n\n' +
      'Många sträckor på plats 2–3 men aldrig 1 är en jämn löpare som saknar det översta ' +
      'steget. Både ettor och bottennapp är en ojämn löpare — där finns mer att hämta i ' +
      'tekniken än i farten.',
  },

  klunga: {
    rubrik: 'Drag och häng',
    text:
      'Hur stor del av banan du sprang tillsammans med någon annan. **Drog** betyder att du ' +
      'låg strax före och gjorde jobbet; **hängde** att du låg strax bakom.\n\n' +
      'Räknas ur stämplingstiderna: inom sju sekunder räknas det som full klunga, sedan ' +
      'avtar det linjärt till noll vid tjugo sekunder. Ligger du mitt i ett tåg räknas du ' +
      'som hängande, inte dragande — den som leder gör jobbet.\n\n' +
      'Frågan den besvarar är obekväm men nyttig: sprang du ditt eget lopp? Ett högt ' +
      'hängindex betyder att du tränade löpning den dagen, inte orientering.\n\n' +
      'Vid tilldelade starttider bygger analysen på att alla startade på sin tid. Vad som ' +
      'hände mellan kontrollerna är okänt, så tolka enskilda sträckor försiktigt.',
  },

  stracksvarighet: {
    rubrik: 'Bommade i klassen',
    text:
      'Hur många av löparna som klassades som bom på just den sträckan. Det avgör hur du ska ' +
      'läsa din egen bom.\n\n' +
      'Tappade du 1:20 där nio av tretton också tappade, var kontrollen svår. Var du ensam om ' +
      'det, var det ditt vägval. Samma siffra i din rad betyder helt olika saker i de två fallen.',
  },

  'utan-bommar': {
    rubrik: 'Resultat utan bommar',
    text:
      'Klassens resultatlista omräknad på allas felfria tid, alltså som om ingen hade bommat. ' +
      'Visar vad som satt i tekniken och vad som satt i farten.\n\n' +
      'Flyttar du dig långt uppåt i den här listan ligger din vinst i att bomma mindre. Står du ' +
      'still ligger den i löpstyrka och fart.',
  },

  troskel: {
    rubrik: 'Bomgränsen',
    text:
      'Ett tapp räknas som bom först när det överstiger båda värdena. Standard är 20 sekunder ' +
      'och 20 procent.\n\n' +
      'Höj dem för att bara se de grova missarna. Sänk dem för att fånga småtapp — den sortens ' +
      'sekunder som ligger i vägval och i sista tjugo metrarna in mot kontrollen.',
  },

  konkurrentforslag: {
    rubrik: 'Hur förslagen rangordnas',
    text:
      'Efter hur ofta ni mötts de senaste två åren och hur nära i tid ni ligger, med tyngre ' +
      'vikt på det senaste året. Bara personer du mött minst två gånger föreslås.\n\n' +
      'Listan bygger på klasser du själv sprungit, eftersom Eventor saknar personsökning helt ' +
      '— man kan inte slå upp en löpare på namn där.',
  },

  riktning: {
    rubrik: 'Riktning',
    text:
      'Skillnaden i normalprestation mellan dina fem senaste analyserade lopp och de fem ' +
      'dessförinnan, i procentenheter. Uppåt betyder att du närmat dig klassens topp.\n\n' +
      'Kräver minst sex analyserade lopp för att visas alls.',
  },

  insikter: {
    rubrik: 'Träningsinsikter',
    text:
      'Mönster i dina bommar över flera lopp — kommer de tidigt på banan, sent i loppet, på ' +
      'de långa sträckorna, eller i kedjor där en miss drar med sig nästa?\n\n' +
      'Varje slutsats visar sitt belägg, så att du kan värdera den och avfärda den. Ett råd ' +
      'utan underlag går inte att bedöma. Krävs minst tre analyserade lopp.',
  },

  'externa-lankar': {
    rubrik: 'Vart går länkarna?',
    text:
      'Eventor-länken går till den officiella resultatlistan för just den här klassen och ' +
      'etappen. Livelox-länken går till klassens rutter, om någon lagt upp dem.\n\n' +
      'Livelox-länken byggs **blint**: vi vet inte om de har rutter förrän du klickar, och att ' +
      'fråga dem i förväg vore ett anrop mot dem varje gång sidan visas. Eventor gör precis ' +
      'likadant på sin egen resultatlista. Får du ett felmeddelande betyder det att ingen ' +
      'laddat upp någon rutt, inte att länken är trasig.\n\n' +
      'Länkarna visas bara för lopp som kommer från Eventor. Ett KM eller en klubbträning som ' +
      'lästs in ur en fil finns inte där.',
  },
  bubbeldiagram: {
    rubrik: 'Hur läser jag bubblorna?',
    text:
      'Vågrätt: hur snabb motståndaren är **när ingen av er bommar** — er felfria tid ' +
      'jämförd. Till vänster om den streckade linjen är de snabbare än du, till höger ' +
      'långsammare.\n\n' +
      'Lodrätt: hur mycket de **själva** tappar på bommar i ett normallopp. Högt upp ' +
      'betyder att de ofta bommar, inte att de är dåliga.\n\n' +
      'Det är därför de två axlarna är värda var sitt håll: **uppe till vänster** sitter ' +
      'de som är snabbare än du men slarvar — dem slår du genom att gå rent, utan att bli ' +
      'snabbare. **Nere till vänster** sitter de som är både snabbare och felfria, och där ' +
      'finns ingen genväg. En resultatlista blandar ihop de två.\n\n' +
      'Bubblans storlek är antalet gemensamma starter, alltså hur mycket punkten är värd. ' +
      'En liten bubbla vilar på två lopp och kan flytta sig mycket nästa gång.\n\n' +
      'Båda värdena är medianer, så ett enda katastroflopp flyttar ingen tvärs över ' +
      'diagrammet. Skalorna kapas vid de yttersta tio procenten; den som ligger utanför ' +
      'klistras mot kanten.',
  },
  distansfilter: {
    rubrik: 'Vad gör distansfiltret?',
    text:
      'Sprint, medel och lång är olika grenar. Den som är stark på en teknisk medeldistans ' +
      'är inte nödvändigtvis det på en sprint, och att blanda dem i samma kurva döljer ' +
      'skillnaden.\n\n' +
      'Filtret väljer **vilka lopp som visas** — det räknar inte om modellen. Förmågan ' +
      'anpassas alltid över alla dina lopp samtidigt, eftersom det är just strukturen över ' +
      'flera lopp som skiljer din form från banans svårighet. Att anpassa den på enbart dina ' +
      'sprintlopp hade gett ett sämre underlag, inte ett renare.\n\n' +
      'Distansen kommer från Eventors kalender. Lopp som saknar distans där — PreO, ultralopp ' +
      'och klubbträningar ur fil — faller bort när du filtrerar i stället för att gissas in i ' +
      'fel fack.\n\n' +
      '**Stafett saknas.** Spegeln innehåller inga stafettresultat: Eventor levererar dem i ' +
      'ett annat format än de individuella loppen, och vi läser bara det senare. En knapp som ' +
      'alltid gav tomt hade varit ett löfte vi inte kan hålla.',
  },
  medlemskalla: {
    rubrik: 'Vem räknas som medlem?',
    text:
      'Den som står i klubbens **egen medlemsförteckning** — alltså den som betalar. ' +
      'Förteckningen importeras ur medlemssystemet och är den enda källa som faktiskt vet ' +
      'vad medlemskap betyder.\n\n' +
      'De två andra källorna ljuger, var och en på sitt sätt. Spegeln vet bara vem som ' +
      '*sprungit* för klubben, och den uppgiften revideras aldrig — den som bytt klubb står ' +
      'kvar för alltid. Eventors medlemslista visar vad klubben registrerat där, vilket är ' +
      'en administrativ handling som ofta släpar efter verkligheten.\n\n' +
      'Skillnaden är inte teoretisk: samma klubb var 206 personer enligt spegeln, 189 enligt ' +
      'Eventor och 186 enligt förteckningen.\n\n' +
      'Saknas förteckningen faller vyn tillbaka på spegeln, och då står det så här bredvid ' +
      'åldersfördelningen.',
  },
  'aldrig-tavlat': {
    rubrik: 'Betalar men tävlar inte',
    text:
      'Medlemmar som aldrig synts i ett speglat resultat. Här finns motions- och ' +
      'familjemedlemmar som aldrig tänkt tävla, föräldrar som är med för barnens skull, och ' +
      'nyblivna medlemmar som ännu inte kommit till start.\n\n' +
      'Talet går bara att räkna när medlemsförteckningen finns. Spegeln känner per definition ' +
      'bara dem som tävlat, så före importen var den här gruppen osynlig — den fanns inte i ' +
      'någon siffra alls.\n\n' +
      'Läs det inte rakt av som misslyckad rekrytering. Men rör det sig uppåt år efter år är ' +
      'det värt att fråga varför.',
  },
  'aktiva-per-ar': {
    rubrik: 'Vem räknas som aktiv?',
    text:
      'Den som sprungit **minst ett lopp** under året, räknat en gång oavsett hur många ' +
      'starter det blev. En stafett räknas som en tävling även om man sprang fyra sträckor.\n\n' +
      'Talet vilar på vad som finns speglat, inte på medlemsregistret. Har någon sprungit ' +
      'tävlingar som aldrig hämtats hem syns hen inte här. Innevarande år är förstås inte ' +
      'färdigt — jämför det med föregående år först i november.\n\n' +
      '**Blekta år har tunt underlag.** Medlemssynken hämtar fem år bakåt, så äldre år ' +
      'innehåller bara det som kommit in på andra vägar. 2019 har tio speglade tävlingar mot ' +
      'ett normalårs hundra, och 2020 har en enda — det ser ut som att klubben var liten då, ' +
      'men det är synken som är tunn. Jämför bara år som inte är blekta.',
  },
  alderspyramid: {
    rubrik: 'Hur läses pyramiden?',
    text:
      'Kvinnor åt vänster, män åt höger, och **samma skala på båda sidor** — annars går ' +
      'sidorna inte att jämföra, vilket är hela poängen med formen.\n\n' +
      'Åldern är den man fyller i år, precis som orienteringens klasser räknar. Bara ' +
      'medlemmar som faktiskt sprungit något lopp finns med.\n\n' +
      'Födelseåret hämtas ur klubbens egen medlemslista och lagras bara för klubbens egna ' +
      'medlemmar. Eventor lämnar ändå bara året, aldrig datumet. Saknas året redovisas ' +
      'personen separat under staplarna i stället för att gissas in i en grupp.',
  },
  'nya-i-ar': {
    rubrik: 'Vad räknas som ny?',
    text:
      'Första **speglade** loppet ligger i år. Det är inte samma sak som första loppet ' +
      'någonsin: spegeln går bara tillbaka så långt som den synkats, så en medlem som ' +
      'sprungit i tjugo år men vars äldsta hämtade lopp är från i år räknas som ny här.\n\n' +
      'Listan blir tillförlitlig först när klubbens historik är speglad tillräckligt långt bakåt.',
  },
  slutade: {
    rubrik: 'Vad betyder "inte synts"?',
    text:
      'Sista speglade loppet ligger mer än tolv månader tillbaka. Det behöver inte betyda ' +
      'att någon slutat — man kan vara skadad, föräldraledig eller ha sprungit tävlingar ' +
      'som inte hämtats hem.\n\n' +
      'Listan är alltså en fråga att ställa, inte ett svar: **vilka är det värt att höra av ' +
      'sig till?**',
  },
  stafett: {
    rubrik: 'Varför ingen bomanalys på stafett?',
    text:
      'Stafettbanor är **gafflade**: löparna på samma sträcka springer samma kontroller i ' +
      'olika ordning, och ofta inte ens samma kontroller. På en uppmätt DM-stafett hade nio ' +
      'löpare på sträckan sju olika kontrollmängder, med som mest två i en grupp.\n\n' +
      'Bomanalysen jämför din tid på en sträcka mot de 25 procent snabbaste **på samma ' +
      'sträcka**. Med två löpare i en gafflingsgrupp finns inget att jämföra med, och en ' +
      'siffra räknad på det vore påhittad snarare än osäker.\n\n' +
      'Det som visas är därför vad som faktiskt går att jämföra: sträckans totaltid — ' +
      'gafflingsvarianterna är byggda för att vara lika långa — och de placeringar Eventor ' +
      'själv räknat ut.',
  },
  placeringskurva: {
    rubrik: 'Vad visar kurvan?',
    text:
      'Varje linje är ett lag, och varje steg åt höger är en växling. **Plats 1 ligger ' +
      'överst**, som i en resultatlista — en linje som stiger är ett lag som tar sig framåt.\n\n' +
      'Placeringarna är Eventors egna, uträknade vid varje växel. Det är den enda siffra i ' +
      'stafetten som säger något om laget snarare än om löparen.\n\n' +
      'Lag som inte fullföljde saknar placering på någon växel och ritas inte alls. En linje ' +
      'som bara tar slut läses som ett tapp, inte som ett brutet lopp — och det vore fel.',
  },
  synk: {
    rubrik: 'Var kommer data ifrån?',
    text:
      'Resultat och sträcktider hämtas från Eventor, och klubbträningar kan läsas in ur en ' +
      'IOF XML-fil från MeOS eller OLA. Allt lagras lokalt.\n\n' +
      'Visningen läser alltid den lokala spegeln, aldrig Eventor direkt. Deras villkor kräver ' +
      'att data mellanlagras, och all trafik loggas hos dem.',
  },
};

/** Slår upp en hjälptext. Returnerar null för okänd nyckel. */
export function hjälptext(nyckel) {
  return HJÄLP[nyckel] ?? null;
}

/** Alla nycklar, för test och översikt. */
export function hjälpnycklar() {
  return Object.keys(HJÄLP);
}
