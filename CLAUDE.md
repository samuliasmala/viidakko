# Lasten maailma

Selaimessa toimiva 3D-maailma, jota lapset laajentavat yhdessä aikuisen kanssa.
Yksi yhtenäinen maailma: saari, jolla on viidakko, ja sitä ympäröivä meri, jossa
voi sukeltaa. Uusia alueita ja eläimiä lisätään jatkuvasti.

## Kenen kanssa työskentelet

- Lapset toivovat, aikuinen kirjoittaa. Aikuinen ei välttämättä ole ohjelmoija.
- Vastaa suomeksi, lyhyesti ja ilman ammattisanastoa.
- Kun toive on selvä, toteuta se heti. Kysy korkeintaan yksi tarkentava kysymys.
- Kun olet valmis, kerro mistä kohtaa maailmaa muutos löytyy ja miten sinne pääsee.
- Maailma on rauhallinen: ei väkivaltaa, eläimet eivät satuta toisiaan eivätkä kulkijaa.

## Tärkein sääntö: moottori ja sisältö ovat erillään

- `content/` on sisältö. **Lasten toiveet toteutetaan täällä.**
- `src/engine/` on moottori. Sitä muutetaan vain, kun aikuinen pyytää uutta ominaisuutta.
- Jos toive ei onnistu pelkkää sisältöä muuttamalla (esimerkiksi tarvitaan uusi tapa
  liikkua), sano se suoraan ja ehdota moottoriin yleistä ominaisuutta, jota mikä tahansa
  sisältö voi käyttää. Älä tee erikoistapausta yhdelle eläimelle.

```
content/
  world.json            maailman kartta: maasto, taivas, vesi, alueet, näkökohdat, vakiolennon reitti
  regions/<alue>.json   alueen ilme: värit, sumu, valo, maasto, kasvillisuus, eläimet
  plants/<kasvi>.json   kasvilaji: muoto (kelp, rosette, tree), koko, värit, huojunta, tiheys
  animals/<eläin>.json  malli, koko, käyttäytyminen
assets/
  models/               .glb-mallit
  CREDITS.md            jokaisen mallin lähde ja lisenssi
src/
  engine/               renderöinti, liikkuminen, käyttäytymismallit, lataus
    content/            skeemat (schema.ts), tarkistus ja lataus
    world/              maaston korkeusfunktio, lohkot, Web Worker
    env/                taivas, sumu, valot, vedenpinta
    vegetation/         kasvien sijoittelu (scatter.ts), muodot (shapes.ts), instansointi ja huojunta
  quality/              laatuprofiilit, laitteen arvaus (detect.ts), säädin (governor.ts)
tools/                  apuskriptit (mallien teko ja pakkaus, sisällön tarkistus)
bench/results.jsonl     vakiolentojen tulokset (dev-palvelin kirjoittaa)
```

Sisällön värit annetaan muodossa `#rrggbb`. Valon voimakkuus 1 on tavallinen kirkas
päivä.

## Maailma syntyy säännöistä ja siemenluvusta

- Alueen tiedosto kuvaa säännöt (mitä kasvaa, kuinka tiheästi, millaisessa maastossa)
  ja siemenluvun (`seed`). Kasvien ja kivien paikat lasketaan niistä, eikä niitä
  tallenneta yksitellen.
- Sama siemenluku tuottaa täsmälleen saman maailman jokaisella laitteella.
- Laatutasot ovat sisäkkäisiä: `low` näyttää osan `ultra`-tason kasveista, samoilla
  paikoilla. Puu ei saa siirtyä tai vaihtua, kun taso vaihtuu.
- Käsin sijoitetut asiat (laivanhylky, lapsen toivoma erikoispuu) tallennetaan
  alueen `placed`-listaan, ja ne säilyvät, vaikka säännöt muuttuvat.
- Älä vaihda siemenlukua ilman lupaa, koska se muuttaa koko alueen.

## Tekniikka

- Three.js `three/webgpu`-paketista: `WebGPURenderer`, joka käyttää WebGL 2:ta
  automaattisesti, jos WebGPU puuttuu. Three.js-versio on lukittu `package.json`:ssa.
- Shaderit kirjoitetaan TSL:llä. Ei `ShaderMaterial`ia, ei raakaa GLSL:ää tai WGSL:ää,
  koska ne eivät toimi molemmilla taustajärjestelmillä.
- Vite ja TypeScript. Sisältötiedostot tarkistetaan Zod-skeemoilla.
- Staattinen sivu. Ei backendiä, ei kirjautumista, ei ulkoisia palveluja ajon aikana.
- Koodi ja kenttien nimet englanniksi, kommentit ja viestit käyttäjälle suomeksi.
- Uusi riippuvuus vaatii aikuisen luvan.

## Laatutasot

Neljä profiilia tiedostossa `src/quality/profiles.ts`:

| Taso     | Laite                         | Ajatus                                         |
| -------- | ----------------------------- | ---------------------------------------------- |
| `low`    | tavallinen puhelin            | perustaso, jonka pitää jo näyttää hyvältä      |
| `medium` | hyvä puhelin, vanha läppäri   | enemmän kasvillisuutta, pidempi näkyvyys       |
| `high`   | tavallinen tietokone          | varjot ja kevyt jälkikäsittely                 |
| `ultra`  | pelikone (esim. RTX 4090)     | täysi tiheys, valonsäteet, tilavuussumu, parvet|

Säännöt:

- **Suunnittele `low` ensin.** Lisäkerrokset rakennetaan sen päälle, ei toisin päin.
- Mikään määrä, etäisyys tai efekti ei ole kovakoodattu. Sisältö antaa suhteellisen
  arvon (esim. `density: 0.8`), profiili antaa kertoimen.
- Laitetta ei tunnisteta ominaisuuksien koodissa. Kaikki kulkee profiilin kautta.
- Maailma on sama kaikilla tasoilla: samat alueet ja samat eläinlajit, vain määrät
  ja ilme vaihtelevat. Yhtään eläintä ei saa puuttua kokonaan `low`-tasolta.
- Vain WebGPU:lla toimivalla ominaisuudella (esim. compute shader -parvi) on oltava
  kevyempi vastine WebGL 2:lle.
- Jokaiselle uudelle ominaisuudelle määritellään arvo kaikille neljälle tasolle.
- Aloitustaso arvataan laitteesta. Sen jälkeen kuvataajuutta mitataan ja säädetään
  ensin resoluutiota, sitten piirtoetäisyyttä. Valinta muistetaan seuraavaan kertaan.
- Pakotus testausta varten: `?quality=low|medium|high|ultra` ja `?webgl=1`.

Tavoitteet (lähtöarvoja, tarkenna mittaamalla):

- `low`: 30 kuvaa sekunnissa vertailupuhelimella (Galaxy S23) vielä viiden minuutin jälkeen.
- `ultra`: 60 kuvaa sekunnissa 1440p-tarkkuudella pelikoneella.

## Suorituskyky

- Kaikki toistuva (kasvit, kivet, parvet) piirretään instansoituna. Ei omaa meshiä
  jokaiselle kasville.
- Maailma on jaettu lohkoihin (lähtöarvo 64 × 64 m), jotka ladataan ja poistetaan
  etäisyyden mukaan. Lohkot generoidaan Web Workerissa, jotta liikkuminen ei nyi.
- Kasvien huojunta lasketaan shaderissa. Ei kasvikohtaista JavaScript-animaatiota.
- **Lehvästö on viidakon suurin riski**, koska päällekkäiset lehdet piirretään moneen
  kertaan. Ei läpikuultavaa sekoitusta. Leikkaava läpinäkyvyys (alpha test) on
  puhelimella itsessään kallis, joten tekotapa (alpha test vai umpinaiset lehtimuodot)
  valitaan mittaamalla. Mieluummin vähän isoja lehtipintoja kuin paljon pieniä
  päällekkäin. Kaukana latvusto on umpinainen.
- Näkyvyyttä rajataan sumulla, udulla ja maastonmuodoilla, jotta kaukaista
  kasvillisuutta ei tarvitse piirtää.
- Kevyt malliversio ja kaukaisten kasvien tasokuvat tehdään vasta, kun mittaus osoittaa
  tarpeen. Sumu rajaa näkyvyyden ensin.
- Luurankoanimaatio on kallis. Profiili rajaa luurankoanimoitujen eläinten määrän.
  Parvet ja pienet eläimet (kalat, perhoset) animoidaan shaderissa.
- Vain lähellä olevilla eläimillä on täysi käyttäytymislogiikka. Kaukana logiikka on
  kevyt ja animaatio päivittyy harvemmin.
- Varjot lasketaan vain kulkijan lähellä. Muualla varjostus lasketaan kerran
  generoinnin yhteydessä.
- Ei muistinvarauksia ruudunpäivityssilmukassa.
- Mallit pakataan (meshopt). Tyylitelty ilme tehdään ensisijaisesti verteksiväreillä.
  Yli 256 px tekstuurit pakataan KTX2-muotoon. `low`-tason tekstuurit ovat enintään 512 px.
- Maaston muodot ja kasvien paikat lasketaan vain kokonaislukuhajautuksella ja
  peruslaskutoimituksilla (`src/engine/world/noise.ts`), ei `Math.sin`/`exp`/`pow`-
  funktioilla, koska niiden tulos voi vaihdella selaimittain.

## Ilme

- Ilmeen arvot ovat sisällössä: maailman värit, pilvet, vaahto ja valon väreily
  (`world.json`), alueen maan sävy ja valoläikät (`ground`), kasvin `translucency`
  ja `aquatic`. Skeema (`src/engine/content/schema.ts`) antaa oletukset.
- Yhteiset valaistusarvot ja valon väreily veden alla ovat tiedostossa
  `src/engine/env/look.ts`. Pintakuviot luetaan yhdestä pienestä kohinakuvasta
  (`detail-texture.ts`); uusi efekti käyttää sitä eikä tuo omaa tekstuuria.
- Vedenpinta lukee syvyyden rantakartasta (`shore-map.ts`), ei syvyyspuskurista.
- Jälkikäsittely (`src/engine/post.ts`) on päällä vain, kun profiilin `bloom` > 0.

## Toiveiden kolme tasoa

Valitse aina kevyin taso, jolla toive toteutuu.

1. **Olemassa oleva eläin uuteen paikkaan.** Muutos alueen tiedostoon.
2. **Muunnelma.** Väri, koko, määrä, nopeus tai eri käyttäytyminen annetaan alueen
   tiedostossa eläimen `overrides`-kentässä. Esimerkiksi "yksi apinoista on sininen"
   tai "lentävä norsu" (norsun malli ja käyttäytyminen `fly`) eivät tarvitse uutta mallia.
3. **Kokonaan uusi eläin.** Alla oleva resepti.

## Uuden eläimen lisääminen

1. Katso, onko malli jo kansiossa `assets/models/`.
2. Jos ei ole, hae CC0-lisensoitu malli (Quaternius, Kenney, Poly Pizzan CC0-mallit)
   ja kirjaa lähde tiedostoon `assets/CREDITS.md`. Käytä vain CC0-malleja tai itse tehtyjä.
3. Jos sopivaa mallia ei löydy, tee yksinkertainen tyylitelty malli skriptillä
   kansiossa `tools/` niin, että tuloksena on `.glb`. Kerro, että malli on väliaikainen.
4. Luo `content/animals/<eläin>.json` ja valitse käyttäytyminen olemassa olevista
   (lista: `src/engine/behaviors/README.md`).
5. Lisää eläin haluttuun alueeseen tiedostossa `content/regions/<alue>.json`.
6. Aja tarkistukset ja katso eläintä selaimessa `low`- ja `ultra`-tasolla.

## Komennot

- `npm run dev` käynnistää kehityspalvelimen osoitteeseen `http://localhost:5173`.
  Tailscale jakaa sen osoitteeseen `http://claude-samuli:5173` (puhelin Tailscalessa).
  WebGPU toimii puhelimessa vain HTTPS:llä: `https://claude-samuli.tail7d7425.ts.net:8443`
  (portti 443 on koneen Caddyn käytössä). Pelkällä HTTP:llä puhelin käyttää WebGL 2:ta.
  Sisältötiedoston tallennus päivittää maailman selaimessa heti ilman uudelleenlatausta,
  ja kulkija pysyy paikallaan. Virheellinen tiedosto näyttää suomenkielisen ilmoituksen.
- `npm run check` ajaa tyyppitarkistuksen ja sisällön tarkistuksen.
- `npm run build` tekee julkaistavan version (`dist/`).
- Näppäimet: H mittarit, 1–9 `world.json`:n näkökohdat.
- `?bench=1` lentää vakioreitin maailman läpi ja näyttää kuvataajuuden ja piirtomäärät.
  `&device=nimi` nimeää laitteen, `&loops=3` toistaa reitin (noin 5 min lämpenemistesti).
  Tulos näyttää kuvataajuuden myös reitin kymmenelle osuudelle. Tulos tallentuu
  tiedostoon `bench/results.jsonl`.
- `?leaves=solid|cutout` vaihtaa lehtien tekotavan vertailua varten.

## Ennen kuin sanot, että on valmista

- `npm run check` menee läpi.
- Selaimen konsolissa ei ole virheitä, ja muutos näkyy tasoilla `low` ja `ultra`.
  Kehityskoneessa ei ole näytönohjainta: siellä tarkistetaan kuva ja konsoli
  (`?webgl=1`), kuvataajuus mitataan oikeilla laitteilla.
- Jos muutos lisää piirrettävää, aja `?bench=1&quality=low` ja vertaa edelliseen tulokseen.
- Tee jokaisesta toiveesta oma commit suomenkielisellä viestillä (esim. "Lisää tukaanit
  latvustoon"). Jos aikuinen sanoo "peru edellinen", peru viimeisin commit.

## Tämän tiedoston ylläpito

Pidä tämä tiedosto ajan tasalla. Kun komento, kansio tai sääntö muuttuu, päivitä se
tänne samassa commitissa. Pidä tiedosto lyhyenä.
