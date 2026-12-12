# Prejdené trasy

Webová appka: interaktívna turistická mapa (podklad Mapy.com), na ktorej si používateľ označuje prejdené úseky trás. Hlavný produkt je web, neskôr sa bude predávať (predplatné cez Paddle). Celý návrh je v [specifikacia.md](specifikacia.md), aktuálne fázy v kap. 11, cesta k spusteniu v kap. 14.

## Štruktúra

- `apps/web/`: React 18 + TypeScript + Vite 5 + MapLibre GL JS 4 + pmtiles
  - `index.html` + `src/landing/`: úvodná stránka s cenníkom (`/`), bez MapLibre v bundli
  - `app/index.html`: vstup mapovej appky (`/app/`)
  - `src/mapStyle.ts`: zdroje a vrstvy mapy, farby trás
  - `src/App.tsx`: mapa, výber a označovanie úsekov, UI
  - `src/AuthGate.tsx`, `src/LoginScreen.tsx`, `src/auth.ts`, `src/supabase.ts`: prihlásenie cez Google (Supabase Auth), mapa sa načíta až po prihlásení
  - `public/trails.pmtiles`: vektorové dlaždice úsekov (generuje pipeline)
- `pipeline/`: Python (pyosmium) + tippecanoe. `segment.py` delí OSM trasy na úseky, `run.sh` celý beh.
- `tickets/`: tikety (pozri nižšie)
- `.github/workflows/pages.yml`: build a deploy webu na GitHub Pages pri pushi do `main`

## Príkazy

```bash
cd apps/web && npm run dev             # http://localhost:5173, pozícia mapy v URL: #zoom/lat/lon
cd apps/web && npx tsc -b && npm run build
cd pipeline && ./run.sh                # IBA na výslovnú žiadosť vlastníka projektu
```

## Testovacia databáza (lokálna kópia Supabase v Dockeri)

Na skúšanie schémy, RLS a importu bez zásahu do skutočného projektu. Konfigurácia je v `supabase/config.toml`, migrácie v `supabase/migrations/`.

```bash
scripts/db.sh start          # spustí lokálnu kópiu (prvýkrát sťahuje obrazy, niekoľko minút)
scripts/db.sh db reset       # zmaže lokálnu DB a znova použije všetky migrácie
scripts/db.sh status         # adresy a kľúče lokálnej kópie
scripts/db.sh stop           # zastaví kópiu
scripts/local-env.sh         # zapíše apps/web/.env.testdb.local
cd apps/web && npm run dev:testdb   # web proti lokálnej kópii (Mapy.com kľúč z .env.local)
```

- Vyžaduje bežiaci Docker (Docker Desktop). `scripts/db.sh` spúšťa Supabase CLI cez `npm exec` v pripnutej verzii.
- Studio (SQL Editor, tabuľky, používatelia): http://127.0.0.1:54323. Postgres: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
- Postup zmien v DB: najprv migrácia a test v lokálnej kópii, až potom vlastník projektu spustí rovnaké SQL v skutočnom projekte (SQL Editor).
- Google prihlásenie je v lokálnej kópii vypnuté. Pri `npm run dev:testdb` je na prihlasovacej obrazovke tlačidlo „Prihlásiť ako testovací používateľ“ (`test@example.com`, heslom; ak účet neexistuje, založí ho). Po zmene `supabase/config.toml` treba kópiu reštartovať (`scripts/db.sh stop && scripts/db.sh start`). RLS sa testuje v SQL s podvrhnutým používateľom (`set local role authenticated` + `request.jwt.claims`). Kto chce Google aj lokálne: do Google OAuth klienta pridať redirect `http://127.0.0.1:54321/auth/v1/callback`, do `supabase/.env` dať `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` a `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` a v `config.toml` zapnúť `[auth.external.google]` s `client_id = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"`, `secret = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)"`.

## Pravidlá projektu

- **Dátová pipeline sa nikdy nespúšťa automaticky** (žiadny cron, žiadny CI trigger). Len keď o to vlastník projektu výslovne požiada.
- **Appka je iba online.** Nijako necachovať dlaždice Mapy.com ani odpovede API (žiadny service worker cache, žiadne offline packy). Zakazujú to podmienky Mapy.com.
- **API kľúče nikdy do gitu.** Lokálne sú v `apps/web/.env.local`, v CI sú v GitHub secrets. `.env.example` obsahuje len názvy premenných bez hodnôt.
- Povinná atribúcia na mape: logo Mapy.com (min. 30 px, odkaz na mapy.com), „© Seznam.cz a.s. and others“, „© OpenStreetMap contributors“.
- **Texty v UI a komentáre v kóde sú po slovensky**, identifikátory v kóde po anglicky.
- Prejdené úseky sa kreslia vo farbe svojej trasy (priorita červená → modrá → zelená → žltá) hrubou čiarou s bielym okrajom.
- **Pokrytie je zatiaľ iba Slovensko a Česko.** Dáta trás sú len pre SK + CZ, ďalšie krajiny až neskôr (fáza 6). Vo funkciách, textoch a marketingu nesľubuj viac.
- Neprepisuj veci mimo rozsahu úlohy. Ak niečo treba rozhodnúť, opýtaj sa.

## Tikety

- Každá väčšia funkcia má tiket v `tickets/T-xxx-*.md` podľa šablóny `tickets/TEMPLATE.md`, prehľad je v `tickets/README.md`.
- Stavy: `draft` → `ready` → `in-progress` → `review` → `done`.
- `/ticket`: zapíše výsledok diskusie do tiketu.
- `/implement T-xxx`: implementuje tiket na vetve `tiket/T-xxx-…` založenej z `dev`. Nemerguje ani nepushuje.
- Pri zmene stavu tiketu aktualizuj aj `tickets/README.md`.

## Git

- `main` je nasadená verzia: pri každom pushi sa nasadzuje na GitHub Pages. Do `main` sa nič nepridáva priamo, len merge z `dev` na výslovnú žiadosť vlastníka projektu.
- `dev` je pracovná vetva: tu vznikajú a spravujú sa tikety (`/ticket`) a sem sa merguje hotová práca z vetiev tiketov.
- Vetvy tiketov: `tiket/T-xxx-slug`, zakladajú sa z `dev` a po revízii sa mergujú späť do `dev`.
- Commit správa pri tikete: `T-xxx: názov tiketu`.

## Overenie UI v prehliadači

Headless Chrome je na `/usr/bin/google-chrome`. Na klikanie a snímky použi `puppeteer-core` nainštalovaný v dočasnom priečinku (nie v projekte):

```js
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
```

- Skúšobné miesto s trasou: `http://localhost:5173/app/#15/49.1208467/20.0605401` (Štrbské pleso). Klik na stred (640,400) pri okne 1280×800 vyberie úsek magistrály.
- Úseky sú klikateľné od zoomu 12.
- Mapa je za prihlásením (Google cez Supabase). Bez `VITE_SUPABASE_URL` a `VITE_SUPABASE_ANON_KEY` sa zobrazí chyba, bez relácie prihlasovacia obrazovka. V headless teste sa relácia dá podvrhnúť: pred načítaním stránky vložiť do `localStorage` kľúč `sb-<ref projektu>-auth-token` s JSON reláciou (`access_token` v tvare JWT s `exp` v budúcnosti, `refresh_token`, `expires_at`, `user`).
- Prostredie: Node 18 (preto Vite 5), Python 3.12, venv v `pipeline/.venv`.
