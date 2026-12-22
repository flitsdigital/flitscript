# Handoff: Descript-clone voor Flits Digital

> Voor Claude Code. Lees dit hele document en de bestanden in `design/` voordat je iets bouwt. Maak daarna een plan per fase en wacht op akkoord voordat je begint.

## 1. Wat we bouwen

Een interne web-app waarmee ons team short-form video's (TikTok, Reels, Shorts) van captions voorziet en exporteert. Hij werkt zoals Descript, maar dan alleen met wat wij gebruiken. Geen AI-tools zoals Underlord, Overdub, Studio Sound, Eye Contact of avatars.

De drie dingen die het allerbelangrijkst zijn:

1. **Goede Nederlandse transcriptie**, met tijd per woord en een woordenlijst per klant.
2. **Caption styles die je per klant opslaat** en met één klik op een video zet.
3. **Een export zonder bugs**: wat je in de preview ziet, staat precies zo in de MP4.

De UI is volledig in het Nederlands.

### Opbouw

```
Werkruimte (Flits Digital)
└── Klant (bv. Booton)
    ├── Caption styles (meerdere, één is de standaard)
    ├── Woordenlijst (namen, merken, vaktermen)
    ├── Media (logo's, fonts, b-roll, muziek)
    └── Video (project)
        ├── Bronclips (1 of meer opnames)
        ├── Transcript (woorden met tijd, gedeeld door alle versies)
        └── Versies (bv. "Lang", "Kort · hook A", "Feed 4:5")
            ├── formaat, caption style, knippen, verborgen captions
            └── exports
```

### Belangrijkste afwijking van Descript

In Descript knip je de video als je tekst weghaalt. **Dat willen wij standaard niet.**

- **Standaard** (schakelaar "Video meeknippen" uit): tekst weghalen in het script verbergt alleen de caption. Die tekst wordt doorgestreept en is met één klik terug te zetten. De video blijft staan. Een typfout verbeteren past alleen de caption-tekst aan, niet de timing.
- **Met de schakelaar aan**: tekst weghalen of verplaatsen knipt ook de video, zoals Descript.
- De schakelaar geldt per versie en wordt onthouden.
- Knippen kan altijd ook via de tijdlijn (Split, trimmen).

## 2. Design

De map `design/` bevat het goedgekeurde design: 5 schermen en 1 sidebar-component.

| Bestand | Scherm |
| --- | --- |
| `design/Sidebar.dc.html` | Sidebar, gedeeld door Overzicht, Klant en Caption style |
| `design/Main.dc.html` | Overzicht |
| `design/Klant.dc.html` | Klant (tab Video's) |
| `design/Editor.dc.html` | Editor |
| `design/Stijl.dc.html` | Klant (tab Caption styles), stijl bewerken |
| `design/Export.dc.html` | Exportvenster boven de editor, plus melding als het klaar is |

**Zo lees je die bestanden:** het is HTML met inline styles. `{{naam}}` is een waarde uit `renderVals()` in het script onderaan het bestand. `<sc-for list="{{x}}" as="y">` herhaalt een blok voor elk item, `<sc-if value="{{x}}">` toont een blok alleen als de voorwaarde klopt, en `<dc-import name="Sidebar">` voegt de sidebar in. Neem het uiterlijk, de maten en de kleuren over; de templatesyntax zelf hoef je niet te gebruiken.

De voorbeeldinhoud (Booton, Growing Emmen, "Van Dijk Bouw", "Studio Noord", de videotitels) is nepdata. De kleurverlopen staan op de plek waar echte video-thumbnails komen.

### Design tokens

Donker thema, geïnspireerd op Descript, Air, Plane, Dropbox Dash en Railway. Zet deze waarden als CSS-variabelen of Tailwind-theme op één plek.

| Token | Waarde | Gebruik |
| --- | --- | --- |
| `bg` | `#0B0B0C` | App-achtergrond, sidebar |
| `panel` | `#121214` | Content-paneel naast de sidebar |
| `surface` | `#141416` | Panelen in de editor, kaarten |
| `surface-2` | `#1A1A1D` / `#1C1C1F` | Inputs, actief nav-item, kaarten in kaarten |
| `well` | `#0F0F11` | Preview-vlak, verdiepte velden |
| `border` | `#1F1F23` | Randen van panelen |
| `border-strong` | `#26262A` / `#2A2A2F` | Knoppen, inputs |
| `text` | `#EDEDEF` | Hoofdtekst |
| `text-2` | `#A9A9B1` / `#C9C9CF` | Secundair, scripttekst |
| `muted` | `#8B8B93` | Labels, meta |
| `faint` | `#6E6E76` | Hints, sectiekoppen in sidebar |
| `primary` | `#F4F4F5` met tekst `#0B0B0C` | Eén hoofdknop per scherm (Exporteren, Uploaden, Opslaan) |
| `accent` | `#4C8DFF` | Alleen voor actief/geselecteerd: gesproken woord, actief caption-blok, gekozen stijl, schakelaars |
| `accent-bg` | `#15213A`, rand `#2B4F95`, tekst `#9CC1FF` | Geselecteerde staat van knoppen en blokken |
| `success` | `#3DD68C` | Export klaar |
| waveform | `#7F8CFF` | Audiogolf in de tijdlijn |

- **Font:** Inter. Gebruik tabular numbers voor tijden.
- **Radius:** 14px voor panelen, 12px voor kaarten, 8–10px voor knoppen en inputs. Hoofdknoppen en de zoekbalk zijn pillen (volle radius).
- **Spacing:** panelen in de editor staan 8px uit elkaar op de zwarte achtergrond. Het content-paneel naast de sidebar heeft 8px marge.
- **Schaduwen:** alleen op zwevende dingen (dialoog, popover, melding).
- **Kleur per klant:** elke klant heeft een eigen kleur voor zijn icoontje (oranje, groen, blauw, paars, wit). Die is in te stellen en wordt verder nergens gebruikt.

## 3. Schermen

Elk scherm heeft één taak. Laat weg wat niet bij die taak hoort.

### Sidebar
Bovenaan staan de wisselaar voor de werkruimte en zoeken (⌘K opent een zoekvenster over alles: klanten, video's en gesproken tekst). Daaronder Overzicht en Exports, met een label "1 bezig" alleen als er iets loopt. Dan de lijst met klanten, elk met een gekleurd icoontje en het aantal video's, plus "+" om een klant toe te voegen. Onderaan Instellingen en de ingelogde gebruiker. In de editor staat geen sidebar, alleen een terugknop naar de klant.

### Overzicht
- Begroeting met de naam van de gebruiker en een grote, ronde zoekbalk met de knop "Video uploaden" erin. Bij uploaden vanaf hier kies je eerst een klant.
- Snelkoppelingen naar de meest gebruikte klanten.
- "Verder waar je was": de laatst bewerkte versies als 9:16-thumbnails, met titel, klant en versienaam. Een klik opent de editor op die versie.
- "Bezig": uploads, transcripties en exports die lopen, elk met een voortgangsbalk. Het blok verdwijnt als er niets loopt.

### Klant
- Kop met het icoontje, de naam, het aantal video's en de standaardstijl. Knop "Video uploaden". Slepen op de pagina werkt ook.
- Tabbladen: Video's (standaard), Caption styles, Woordenlijst, Media.
- Video's: een raster met 9:16-thumbnails. Een status staat er alleen op zolang een video nog niet klaar is ("Uploaden 30%", "Uitschrijven 64%"). Een klik opent de editor op de laatst bewerkte versie.
- Woordenlijst: een lijst met termen, toevoegen en verwijderen. Media: uploaden, raster, fonts apart.

### Editor
- **Bovenbalk:** terug naar de klant, de videotitel, tabbladen voor de versies met een "+" (nieuwe versie als kopie van de huidige), avatar en de witte knop "Exporteren".
- **Links, het script:** het transcript als lopende tekst.
  - Het woord dat nu gesproken wordt, is blauw gemarkeerd.
  - Verborgen captions zijn doorgestreept.
  - Woorden die met de woordenlijst zijn verbeterd, hebben een stippellijn eronder.
  - Klik op een woord: de video springt naar dat moment.
  - Selecteer je woorden, dan verschijnt een klein zwart menu: Accent, Verbergen, + Woordenlijst.
  - Bovenaan staan zoeken/vervangen en de schakelaar "Video meeknippen".
- **Midden, de preview:** de video met captions erop, op uitvoerformaat.
  - Rechtsboven: formaat (9:16, 1:1, 4:5, 16:9), safe zones aan/uit (standaard TikTok) en Lagen (volgorde, zichtbaarheid, vergrendelen).
  - Sleep je de caption, dan verandert de positie alleen voor deze versie.
- **Rechts, de caption style:** de stijlen van de klant als kleine voorbeelden met een ster bij de standaard. Een klik zet die stijl op de versie. Daaronder de knop "Stijl aanpassen", die naar de stijl-editor gaat.
- **Onder, de tijdlijn:**
  - Een afspeelknop, de tijd, Split en zoomen.
  - Drie sporen: caption-blokken met woordgrenzen erin (randen verslepen om de timing aan te passen, blokken splitsen en samenvoegen), video-clips (trimmen en splitsen) en de audiogolf.
  - Snappen staat altijd aan.

### Caption style
- Links de stijlen van de klant en "+ Nieuwe stijl". Een nieuwe stijl begin je vanaf een voorbeeldgalerij of als kopie van een bestaande.
- Midden: een groot live-voorbeeld met de knop "Animatie afspelen". Gebruik een frame uit een echte video van de klant als die er is.
- Rechts: de naam van de stijl en een schakelaar "Standaard voor nieuwe video's". Alleen de sectie Tekst staat open; de andere secties zijn ingeklapt, elk met een korte samenvatting. Onderaan staat "Opslaan" met eronder "Wordt bijgewerkt in N versies".
- **Een opgeslagen stijl aanpassen werkt door in alle versies die die stijl gebruiken.** Dat is zo bedoeld. Exports die al gemaakt zijn, blijven zoals ze zijn.

### Export
- Een venster boven de editor. De huidige versie staat aangevinkt; andere versies van dezelfde video kun je erbij vinken (batch).
- Eén samenvattingsregel met de standaardinstellingen: "MP4 met captions · 4K · hoge kwaliteit". "Wijzigen" klapt de opties open:
  - bestand: MP4 met of zonder captions, SRT, VTT
  - resolutie: 720p, 1080p of 4K, nooit hoger dan de bron
  - kwaliteit: hoog, middel of laag
  - fps: zoals de bron
- De export loopt op de achtergrond en verschijnt onder Exports in de sidebar. Als hij klaar is, verschijnt rechtsonder een melding met een downloadknop.
- Bestandsnaam: `klant_video_versie_formaat_resolutie.mp4` (bv. `booton_motor-onderhoud_kort-hook-a_9x16_4k.mp4`).

## 4. Features

### In versie 1
**Structuur:** overzicht, klanten, video's per klant, versies per video, versie dupliceren, automatisch opslaan, versiegeschiedenis, zoeken in alle projecten (ook in gesproken tekst), teamleden en inloggen.

**Media:**
- Video uploaden, ook 4K, in stukjes en hervatbaar.
- Een lichte 720p-versie (proxy) voor het bewerken.
- Meerdere clips in één video.
- Mediabibliotheek per klant.
- Bronbestand vervangen; knippen en captions blijven dan behouden.

**Transcriptie:** Nederlands met tijd per woord, woordenlijst per klant, een controleronde op spelling en vaktermen, tekst verbeteren zonder dat de video verandert, een woord opnieuw uitlijnen of zelf verschuiven.

**Script:** doorstrepen in plaats van wissen, knippen/kopiëren/plakken (bij "Video meeknippen" aan), ongedaan maken en opnieuw, zoeken en vervangen.

**Tijdlijn:** beeld, woorden en audiogolf, woorden slepen voor de timing, splitten, trimmen, zoomen, snappen, sneltoetsen.

**Canvas:** formaat (9:16, 1:1, 4:5, 16:9), lagenpaneel, safe zones, achtergrond (kleur of blur) als een shot het frame niet vult.

**Captions:**
- Automatisch uit het transcript, altijd over de hele versie.
- Stijlen opslaan per klant, een standaardstijl per klant, wisselen in één klik, een voorbeeldgalerij.
- Uiterlijk: font, gewicht, grootte en regelhoogte; eigen fonts; uitlijning en positie; hoofdletters; vulling, stroke en schaduw; achtergrondblok.
- Woorden: active word, future en past words, accentwoorden, emoji's.
- Opbouw: maximaal aantal woorden, tekens en regels per blok; blokken handmatig aanpassen.
- Animaties per woord of regel.

**Elementen:** tekst animeren, voortgangsbalk.

**Export:** MP4 met captions, preview gelijk aan export, tot 4K, kwaliteit kiezen, zonder captions, SRT/VTT, wachtrij met melding, automatische bestandsnaam, meerdere versies tegelijk.

### Later (niet bouwen, wel rekening mee houden in het datamodel)
Rollen en rechten, tegelijk in één project werken, reviewlink voor de klant, reacties op een tijdstip, transcript exporteren, stiltes inkorten, opvulwoorden markeren, scènes, markers, meerdere sporen (b-roll, muziek), afspeelsnelheid van de preview, snelheid van een clip, resolutie en fps per versie instellen, video schalen en croppen, hulplijnen, punch-in en zoom, logo als overlay, lower thirds, vormen, overgangen, effecten, alle audiofuncties (volume, fades, loudness, ducking).

### Niet bouwen
Importeren via Drive of een link, opnemen in de app, stock, sprekerlabels, eigen script plakken en uitlijnen, vertalen, geneste tijdlijnen, layouts en templates, tekstlagen, aparte captions per spreker, alleen-audio-export, export naar Premiere of DaVinci, GIF, direct publiceren, alle AI-tools van Descript.

## 5. Techniek

### Stack
Dit sluit aan op de eerdere master prompt (oktober, de caption-tool). Wijk niet af zonder het eerst te vragen.

- **Frontend:** React + TypeScript (strict), op de Toolcraft-starter (`npx --yes @pixel-point/toolcraft create --yes`): TanStack Router, Tailwind, canvas, timeline en export-runtime. Lees eerst `AGENTS.md` en `docs/toolcraft/`. Zit Toolcraft in de weg voor de app-delen (auth, routes, lijsten), meld dat dan en stel een alternatief voor.
- **Backend:** Supabase (Postgres, Auth, Row Level Security) voor alle data behalve video. Kleine serverless functies (Vercel) voor alles met geheime sleutels.
- **Video-opslag:** Cloudflare R2. **Dit is nieuw ten opzichte van oktober:** omdat teamleden elkaars video's moeten kunnen openen, gaat de video nu wel naar de cloud. De browser uploadt direct naar R2 met presigned multipart uploads, dus nooit via onze server.
- **Transcriptie:** ElevenLabs Speech to Text (Scribe v2), taal `nl`, tijd per woord, de woordenlijst van de klant als `keyterms`. Zet het achter een `TranscriptionProvider`-interface.
- **Correctie:** Claude API via een serverless functie (zie §6).
- **Videoverwerking en export:** in de browser met WebCodecs via Mediabunny, in een Web Worker.
- **Deploy:** Vercel. API-sleutels alleen als environment variables.

### Opslag en proxy
- **Origineel:** ongewijzigd in R2. Leg resolutie, fps, codec, bitrate, HDR ja/nee, duur en een fingerprint vast in Supabase.
- **Proxy:** maak tijdens of direct na de upload in de browser een 720p H.264-proxy en zet die ook in R2. De editor speelt altijd de proxy af. **De export gebruikt altijd het origineel.**
- **Audio:** haal de audio eruit (mono, gecomprimeerd) voor de transcriptie.
- **Thumbnail:** één frame als JPEG, voor de rasters.
- **Lege kanten:** uploads die zijn afgebroken, ruim je op via een lifecycle-regel op onvoltooide multipart uploads.

### Datamodel (minimaal)
- `workspace`, `member` (gebruiker + werkruimte)
- `client`: naam, kleur, standaardstijl-id
- `glossary_term` (client), `media_item` (client: type, R2-sleutel)
- `caption_style` (client): naam, `config` (JSON, zie §7), `is_default`
- `video` (client): titel, status (`uploading` / `processing` / `transcribing` / `ready` / `error`)
- `clip` (video): volgorde, R2-sleutels van origineel en proxy, metadata
- `transcript` (video): woorden `[{id, clipId, text, start, end, confidence, correctedFrom?}]`
- `version` (video): naam, formaat, `caption_style_id`, `link_cuts` (bool), `edit` (JSON: verborgen woord-ids, knippen, aanpassingen per caption-groep, positie-override, accentwoorden, emoji's), `updated_at`
- `version_snapshot` (versiegeschiedenis), `export` (versie, instellingen, status, R2-sleutel, grootte)

**Woorden + edit + stijl zijn de bron van waarheid.** Alles wat in de preview staat of geëxporteerd wordt, is daar een pure functie van.

## 6. Transcriptie en correctie

1. Audio naar `/api/transcribe` → Scribe v2 met `keyterms` uit de woordenlijst van de klant.
2. `/api/refine` stuurt de woorden met hun index en de woordenlijst naar Claude:
   - Verbeter alleen de tekst per woord-index (spelling, verkeerd verstane namen en vaktermen).
   - Nooit tijden verzinnen. Woorden alleen samenvoegen of splitsen als dat expliciet gemeld wordt.
   - Valideer het antwoord met Zod. Is het ongeldig, gebruik dan het origineel.
   - Bewaar `correctedFrom` per woord, zodat de editor het met een stippellijn kan tonen.
3. **Opknippen in caption-blokken gebeurt in code, niet door AI.** Breek bij leestekens en pauzes (> ~250 ms) en houd je aan het maximum aantal woorden, tekens en regels uit de stijl. Laat geen los woord van één letter achter.
4. "+ Woordenlijst" in de editor voegt het geselecteerde woord toe aan de woordenlijst van de klant. Bied dan aan om andere voorkomens in dezelfde video te verbeteren.

## 7. Captions renderen en exporteren

### Eén renderfunctie
`renderFrame(ctx, time, version, transcript, style, outputSize)` wordt gebruikt door **de preview én de export**. Ze is puur en deterministisch: geen `Date.now()`, geen CSS-transitions, geen DOM per woord. Ze tekent op canvas en rendert bij export op de uitvoerresolutie. Bereken de tekstlayout één keer per caption-groep en cache die. Wacht op `document.fonts.ready` en laad fonts uit de eigen opslag.

### Stijl-config (JSON)
`font {family, weight, sizePct, lineHeight, case}`, `align`, `position {x, y in %}`, `fill`, `stroke {width, color}`, `shadow`, `box {enabled, color, radius, padding}`, `activeWord {fill, stroke, box}`, `futureWords {fill, opacity}`, `pastWords {fill}`, `accent {fill, box}`, `layout {maxWords, maxChars, maxLines, breakOnPause}`, `animation {in, out, durationMs, perWordOrLine}`.

### Animaties
Pure functies `(t, word, group) => {scale, opacity, translateY, fill, ...}`. Begin met Pop, Woord voor woord, Karaoke-highlight, Bounce en Slide-up.

### Export-eisen
- Resolutie en fps gelijk aan de bron (ook 4K, staand en liggend). Nooit opschalen.
- Bitrate minstens gelijk aan de bron bij "hoog". H.264 standaard; HEVC als de browser het ondersteunt (`VideoEncoder.isConfigSupported`).
- Audio ongewijzigd doorkopiëren (passthrough). Bij meerdere clips of knippen alleen opnieuw encoderen waar het moet, met korte fades op de knippen tegen klikjes.
- **Frame-exact:** decoderen → tekenen → encoderen. Geen realtime opname.
- Variable frame rate: houd de bron-timestamps aan, zodat beeld en geluid in sync blijven.
- **iPhone-HDR (HLG / Dolby Vision, 10-bit):** detecteer het. De export mag er niet uitgewassen of te fel uitzien. Kies een aanpak, leg die vast in `DECISIONS.md` en test met een echt iPhone-bestand. Dit is waarschijnlijk het lastigste stuk.
- Draai de export in een Web Worker, met voortgang, geschatte resterende tijd en annuleren. Geef `VideoFrame`s direct vrij.
- De export staat in een wachtrij en gaat door als je naar een ander scherm in de app gaat. Het resultaat gaat naar R2, met een downloadlink in de melding en onder Exports.
- SRT en VTT worden uit dezelfde caption-groepen gemaakt.

## 8. Interactie

- **Automatisch opslaan:** debounced, geen opslaan-knop. Alleen een melding als het misgaat.
- **Ongedaan maken en opnieuw** voor alles in de editor (⌘Z, ⇧⌘Z).
- **Sneltoetsen:** spatie (afspelen/pauzeren), J/K/L, ←/→ (één frame), S (split), ⌘K (zoeken), Delete (verbergen of knippen, afhankelijk van de schakelaar).
- Klik op een woord, caption-blok of plek in de tijdlijn: de afspeelpositie springt erheen. Het script scrolt mee met het afspelen.
- **Safe zones** per platform (TikTok, Reels, Shorts). Standaard TikTok aan.
- **Lege staten:** een klant zonder video's toont een groot sleepvlak. Een video die nog wordt verwerkt, toont de stappen (uploaden, proxy, uitschrijven, controle).

## 9. Fases

Werk fase voor fase. Na elke fase: checks draaien, testen in de browser met een echte video, en het resultaat aan mij laten zien.

1. **Fundament:** de app-shell met sidebar en routes, Supabase Auth (alleen ons domein), werkruimte, klanten aanmaken, design tokens.
2. **Upload:** multipart naar R2, metadata, proxy, thumbnail, status op de klantpagina en in "Bezig".
3. **Transcriptie:** ElevenLabs, woordenlijst, de controleronde, het script in de editor, klik-om-te-springen.
4. **Captions:** opknippen, de renderfunctie, stijlen per klant (opslaan, standaard, wisselen), de stijl-editor, animaties.
5. **Editor:** versies, verbergen en doorstrepen, de schakelaar "Video meeknippen", tijdlijn (split, trim, timing slepen), lagen, safe zones, undo/redo, sneltoetsen.
6. **Export:** de frame-exacte export met alle eisen uit §7, wachtrij, meldingen, SRT/VTT, batch. Test met 4K iPhone HDR, 1080p SDR en een bestand met variabele framerate. Rapporteer resolutie, bitrate, duur en sync van invoer en uitvoer.
7. **Afronden:** overzicht (verder waar je was, bezig), zoeken met ⌘K, mediabibliotheek, versiegeschiedenis, bestand vervangen, deploy.

## 10. Kwaliteitsregels

- Geen API-sleutels in de frontend. RLS op elke tabel.
- TypeScript strict, geen `any` zonder reden.
- Elke functie die tijd omzet naar beeld (renderen, opknippen, animaties) heeft unit tests.
- Werkt iets uit dit document niet zoals beschreven, of zie je een betere aanpak: stop en meld het, in plaats van eromheen te bouwen.
- Houd `DECISIONS.md` bij met de belangrijke keuzes en waarom.

## 11. Open punten om eerst met mij af te stemmen

1. Toolcraft of een eigen opzet voor de app-delen (zie §5).
2. Hoe lang we originelen in R2 bewaren nadat een video klaar is (kosten tegenover opnieuw kunnen exporteren).
3. De aanpak voor HDR: omzetten naar SDR, of HDR behouden waar het kan.
4. Welke fonts we standaard meeleveren (de huisstijlfonts van klanten worden geüpload).
