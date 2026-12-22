# Luštica – GIS analiza terena

Veb GIS aplikacija za poluostrvo Luštica (Boka Kotorska, Crna Gora). Omogućava crtanje trasa na 3D terenu, visinske profile iz stvarnog digitalnog modela visina (Copernicus DEM GLO-30), analizu nagiba, poređenje trasa, 3D prelet i planiranje mreže turističkog voza.

Aplikacija je u potpunosti dvojezična (srpski latinica / engleski). **API ključevi nisu potrebni.**

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # statički sajt u dist/
npm test           # jedinični testovi (analiza, prevodi, geometrija voza)
```

## Jezik

- **Izbor jezika:** birač SR / EN nalazi se u zaglavlju bočne trake. Izbor se pamti u pregledaču.
- **Podrazumevani jezik:** srpski kada je jezik pregledača srpski, inače engleski.
- **Izveštaji:** izveštaji o trasi, pregled terena i izveštaj o izvodljivosti turističkog voza mogu se generisati na srpskom ili engleskom, nezavisno od jezika interfejsa.

## Podaci

- **Nadmorska visina:** Copernicus DEM GLO-30 (rezolucija ≈30 m, model površi – obuhvata zgrade i vegetaciju; visine u odnosu na EGM2008). Isečak za Lušticu nalazi se u `public/data/lustica_cop30.tif` i može se preuzeti iz aplikacije.
- **Podloge mape:** satelitski snimak (Esri), ulice (OpenStreetMap), topografska (OpenTopoMap) i oflajn senčenje reljefa.

## Turistički voz

- **Faze i stanice:** radni prostor „Turistički voz“ sadrži faze 1, 2, 3A i 3B sa svim predloženim stanicama. Stanice nisu unapred postavljene: svaka se postavlja na mapu i označava kao preliminarna ili terenski proverena.
- **Provera izvodljivosti:** trasa se precrtava po osi puta, a aplikacija je proverava prema profilu vozila:
  - nagib prema savladivom nagibu;
  - poluprečnik krivina prema poluprečniku okretanja;
  - potrebna širina zbog zanošenja vagona;
  - serpentine.
- **Proračuni eksploatacije:** vreme između stanica, kapacitet, učestalost polazaka i potrošnja energije.

**Ograničenje:** podaci o putevima iz OpenStreetMap-a nisu mogli biti preuzeti u razvojnom okruženju. Rezultati trasa važe tek nakon uvoza putne mreže ili terenskog snimanja (GPX).

## Pravna napomena

Analize su skrining zasnovan na podacima. One ne zamenjuju procenu uticaja na životnu sredinu, terensko snimanje, dozvole niti odobrenje trase od strane nadležnih organa.
