# Flitscript

Captions, stijlen en exports voor korte video's, per klant. Een werkruimte heeft klanten, een klant heeft video's, stijlen en een woordenlijst, en een video heeft versies.

- **App:** Vite, React 19, TypeScript strict, TanStack Router en Query, Tailwind 4. Werkt alleen in Chrome op een computer.
- **Data en login:** Supabase (Postgres met row level security, inloggen met een code per mail).
- **Bestanden:** Cloudflare R2. De browser praat er rechtstreeks mee via tijdelijke links.
- **Server:** kleine Vercel Functions in `api/`, met de logica in `server/`.
- **Beeld en geluid:** voorbereiden en exporteren gebeurt in de browser (WebCodecs via Mediabunny). Een export stopt als je het tabblad sluit.

Keuzes en metingen staan in [DECISIONS.md](DECISIONS.md), de opdracht in [docs/v2/HANDOFF.md](docs/v2/HANDOFF.md).

## Lokaal werken

Nodig: Node 24, Docker en de Supabase CLI 2.x. CLI 3 weigert `[inbucket]` in `supabase/config.toml`.

```bash
npm install
npm run services      # lokale Supabase
npm run dev           # http://localhost:5173
```

Maak `.env.development.local` met de sleutels die `supabase status` toont; de lokale opslag van Supabase kan R2 vervangen (`R2_ENDPOINT` op het S3-adres, `R2_REGION=local`). Inlogcodes van de lokale omgeving vind je op http://127.0.0.1:54324.

## Controles

```bash
npm run verify:quick  # types en unit tests
npm run test:db       # toegangsregels in de database (services moeten draaien)
npm run build
```

## Livegang

Doe dit één keer, in deze volgorde. Sleutels zet je zelf in Vercel, nooit in de code of een chat.

### 1. Supabase

1. Maak een project in een EU-regio, of hervat het bestaande.
2. Draai de migraties: `supabase link` en daarna `supabase db push`. Staat er al data van de oude tool in, maak dan eerst een back-up. Klanten en woordenlijsten verhuizen automatisch naar een werkruimte "Flits Digital"; oude projecten blijven in de database staan, maar zijn niet zichtbaar in de nieuwe app.
3. **Authentication → Hooks:** zet *Before User Created* uit als `hook_flits_only_signup` daar aanstaat. Anders kunnen klanten geen account maken.
4. **Authentication → SMTP:** stel een eigen mailserver in. De ingebouwde van Supabase verstuurt maar een paar mails per uur. Doe dit eerst: op het gratis abonnement kun je de mailteksten anders niet aanpassen.
5. **Authentication → Emails:** gebruik de inhoud van `supabase/templates/code.html` voor *Magic link* én *Confirm signup*. Zonder `{{ .Token }}` krijgt niemand een code.
6. **Authentication → Providers → Email:** signups aan, *Confirm email* aan, code van 6 cijfers die 10 minuten geldig is, en minstens 60 seconden tussen twee mails.
7. **Authentication → URL Configuration:** alleen het exacte productiedomein. Geen wildcards zoals `*.vercel.app`; daarmee kan iemand een inloglink naar een eigen site laten sturen.

### 2. Cloudflare R2

1. Maak een bucket met jurisdictie EU. Houd hem privé.
2. Maak een API-token met lezen en schrijven voor alleen deze bucket.
3. Zet CORS op de bucket. `ETag` moet leesbaar zijn, anders mislukken grote uploads:

```json
[
  {
    "AllowedOrigins": ["https://JOUW-DOMEIN"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
    "MaxAgeSeconds": 3600
  }
]
```

4. Voeg een lifecycle-regel toe die onafgemaakte multipart-uploads na 7 dagen opruimt.
5. Gebruik voor elke omgeving een eigen bucket. De nachtelijke controle verwijdert bestanden waarvan de video niet in de gekoppelde database staat.

### 3. Stripe (nu niet nodig)

De app is voorlopig gratis en toont geen prijzen. De servercode voor Stripe staat er nog; het scherm Abonnement staat in de geschiedenis van git (vóór 23 december 2026). Pas als je gaat verkopen:

1. Maak drie producten met een maandprijs in euro, exclusief btw: Solo € 29, Team € 79, Bureau € 199.
2. Koppel de prijzen in de SQL-editor van Supabase. Test- en live-modus hebben elk eigen id's:

```sql
update plans set stripe_price_id = 'price_…' where id = 'solo';
update plans set stripe_price_id = 'price_…' where id = 'team';
update plans set stripe_price_id = 'price_…' where id = 'bureau';
```

3. Zet **Stripe Tax** aan met je btw-registratie. Zonder dit weigert de betaalpagina.
4. **Customer portal:** sta opzeggen, betaalgegevens wijzigen en facturen toe, en *plan wijzigen* voor de drie prijzen.
5. Maak een webhook naar `https://JOUW-DOMEIN/api/stripe-webhook` met `customer.subscription.created`, `.updated` en `.deleted`.
6. Stel in wat er gebeurt na herhaald mislukte betalingen: abonnement opzeggen. Bij de status `past_due` blijft de werkruimte werken met een melding.

Wil je een prijs, minuten, opslag of plekken wijzigen? Pas de tabel `plans` aan én de prijs in Stripe.

### 4. Vercel

1. Importeer de repository. `vercel.json` regelt de routes, de regio (Frankfurt) en de beveiligingsheaders. Voor commercieel gebruik is een Pro-abonnement nodig.
2. Vul alle variabelen uit [.env.example](.env.example) in.
3. De nachtelijke controle van de opslag (`api/sweep`) staat al in `vercel.json`. Kijk na de eerste nacht bij *Schedules* of hij heeft gedraaid.
4. Zet in de Firewall een limiet per IP op `/api/*`, als extra rem op misbruik.
5. Gebruik je een eigen domein voor Supabase of R2? Voeg dat toe aan `Content-Security-Policy` in `vercel.json`, anders blokkeert de browser het.

### 5. Uitgavenlimieten

Stel bij ElevenLabs en Anthropic een maandelijks maximum in. De app begrenst het verbruik per werkruimte, maar iemand kan met veel mailadressen veel gratis werkruimtes maken.

### 6. Proefronde

Loop dit door op het echte domein:

- account maken, werkruimte aanmaken, collega uitnodigen;
- een iPhone-video in HDR en een video met variabele framerate uploaden, knippen, exporteren en naast het origineel leggen;
- een upload halverwege afbreken en hervatten (dit test ook of R2 de ondertekende bestandsgrootte accepteert);
- werkruimte en account verwijderen.

Nog zelf te regelen: algemene voorwaarden en een privacyverklaring (zet de adressen in `VITE_TERMS_URL` en `VITE_PRIVACY_URL`, dan staan ze op het inlogscherm; noem daarin dat na het verwijderen van een account een versleutelde vorm van het mailadres bewaard blijft, om steeds opnieuw gratis minuten te voorkomen) en verwerkersovereenkomsten met Supabase, Cloudflare, Vercel, Stripe, ElevenLabs en Anthropic.
