---
id: T-003
nazov: Ukladanie označení do databázy
stav: review
faza: 1
zavisi-od: [T-001, T-002]
vetva: tiket/T-003-ukladanie-oznaceni
---

## Kontext

Dnes sa označenia držia len v pamäti prehliadača (`apps/web/src/App.tsx`, stav `walked`) a po obnovení stránky zmiznú. Majú sa ukladať do tabuľky `public.user_segments` v Supabase (`specifikacia.md` kap. 7 a 8) s optimistickým updatom podľa kap. 9.2.

Databáza je hotová z T-001 (`supabase/migrations/20261116000000_schema.sql`): `user_segments (user_id default auth.uid(), segment_id → segments.id, created_at)`, RLS dovoľuje prihlásenému čítať, vkladať a mazať len svoje riadky. Prihlásenie je hotové z T-002: `App` sa vykreslí len pri platnej relácii (`apps/web/src/AuthGate.tsx`), klient Supabase je v `apps/web/src/supabase.ts`.

Mapa je celá za prihlásením, takže označenia pred prihlásením neexistujú a nič sa s nimi nerieši.

## Rozsah

**Áno:**
- prechod z dočasných numerických `id` vo feature-state na stabilné `sid` úseku,
- načítanie mojich označení po otvorení mapy, označovanie zablokované, kým sa nenačítajú,
- označenie a odznačenie úseku zapíše alebo zmaže riadok v `user_segments`,
- optimistický update a vrátenie zmeny pri chybe s hláškou,
- počítadlo „Prejdené: N“ podľa uložených označení.

**Nie (mimo tohto tiketu):**
- vykresľovanie prejdených úsekov z GeoJSON cez RPC `my_walked_segments()` a ich viditeľnosť na všetkých zoomoch (T-004); prejdené úseky sa naďalej kreslia cez feature-state na vrstvách `trails-walked-casing` a `trails-walked`,
- undo a hlásenie pri výpadku internetu (T-005),
- zmeny v databázovej schéme ani v skutočnom Supabase projekte,
- beh pipeline (`pipeline/run.sh`) a nové dlaždice.

## Technické riešenie

### 1. Stabilné ID úseku vo feature-state (`apps/web/src/mapStyle.ts`, `apps/web/src/App.tsx`)

- Vo vektorovom zdroji `[TRAILS_SOURCE]` v `buildStyle()` pridať `promoteId: 'sid'`. Feature-state a `feature.id` sú potom reťazec `sid` (napr. `06cfb5ac33180592`), rovnaký ako `segments.id` v databáze. Dlaždice ani pipeline sa nemenia.
- V `App.tsx` odstrániť `fid` z typu `Segment` a všade (hover, výber, označenie, `toSegment`) používať `sid: string`. Premenné `hovered` a `selectedFid` budú `string | null`.

### 2. Nový modul `apps/web/src/walked.ts`

Volania Supabase pre označenia, bez Reactu:

```ts
import { supabase } from './supabase'

const PAGE = 1000 // Supabase vracia najviac 1000 riadkov na jednu požiadavku

/** Všetky moje označené úseky (RLS vráti len riadky prihláseného používateľa). */
export async function loadWalked(): Promise<Set<string>> {
  // po stránkach cez .range(from, from + PAGE - 1), zoradené podľa segment_id,
  // kým nepríde menej ako PAGE riadkov; pri chybe vyhodí výnimku
}

/** Označí úsek. Idempotentné: opakované označenie nie je chyba. */
export async function markWalked(sid: string): Promise<void> {
  // supabase.from('user_segments').upsert({ segment_id: sid }, { onConflict: 'user_id,segment_id', ignoreDuplicates: true })
  // user_id doplní databáza (default auth.uid()); pri chybe vyhodí výnimku
}

/** Zruší označenie úseku. Idempotentné. */
export async function unmarkWalked(sid: string): Promise<void> {
  // supabase.from('user_segments').delete().eq('segment_id', sid); pri chybe vyhodí výnimku
}
```

`supabase` môže byť `null` (typ z `supabase.ts`), ale `App` sa bez neho nevykreslí. Vo funkciách stačí `if (!supabase) throw new Error(...)`.

### 3. Správanie v `App.tsx`

- **Stav:** `walked: Set<string>`, `loadState: 'loading' | 'ready' | 'error'`, ref `pending: Set<string>` (úseky, ktorých uloženie práve beží).
- **Načítanie:** pri pripojení komponentu zavolať `loadWalked()`. Po úspechu `loadState = 'ready'` a pre každé `sid` nastaviť feature-state `{ walked: true }`. `map.setFeatureState` sa dá volať až po udalosti `load` mapy, takže feature-state sa nastaví vtedy, keď je hotové načítanie označení **aj** mapy (v ľubovoľnom poradí). Pri chybe `loadState = 'error'`.
- **Kým `loadState !== 'ready'`:** tlačidlo v paneli je `disabled` a kliknutia v rýchlom režime nič neprepnú (výber úseku a panel fungujú normálne).
- **Prepnutie úseku** (`toggleWalked(sid)`): ak je `sid` v `pending` alebo `loadState !== 'ready'`, nerobiť nič. Inak:
  1. pridať `sid` do `pending`, hneď zmeniť `walked` a feature-state (optimisticky),
  2. zavolať `markWalked` alebo `unmarkWalked`,
  3. po skončení odobrať `sid` z `pending`,
  4. pri chybe vrátiť `walked` aj feature-state do pôvodného stavu a zobraziť hlášku.
- **Počítadlo** v toolbare: počas načítania text `Načítavam prejdené úseky…`, inak `Prejdené: {walked.size}` ako doteraz.

### 4. Texty a hlášky v UI

- Načítanie zlyhalo: hláška `Prejdené úseky sa nepodarilo načítať.` s tlačidlom `Skúsiť znova`, ktoré zopakuje `loadWalked()` (počas opakovania znova `Načítavam prejdené úseky…`). Hláška zostane, kým sa načítanie nepodarí.
- Uloženie zlyhalo: `Úsek sa nepodarilo uložiť. Skús to znova.` Zmizne sama po 5 s alebo po kliknutí na ×. Nová chyba nahradí predchádzajúcu.
- Nová trieda `.toast` v `apps/web/src/styles.css`: biely rámček dole v strede nad mapou (nad mierkou a atribúciou, nesmie ich zakryť), farba textu `var(--danger)`. Rovnaký prvok sa použije pre obe hlášky.

## Akceptačné kritériá

- [x] Označený úsek zostane označený po obnovení stránky (F5) aj po odhlásení a novom prihlásení.
- [x] Zrušené označenie zostane zrušené po obnovení stránky.
- [x] V tabuľke `user_segments` vznikne pri označení riadok so správnym `user_id` a `segment_id` = `sid` úseku a pri zrušení zmizne.
- [x] Úsek sa zafarbí hneď po kliknutí, bez čakania na odpoveď servera.
- [x] Ak uloženie zlyhá, úsek sa vráti do pôvodného stavu, počítadlo tiež, a zobrazí sa `Úsek sa nepodarilo uložiť. Skús to znova.`
- [x] Počas načítania označení je v toolbare `Načítavam prejdené úseky…` a úsek sa nedá označiť (tlačidlo je neaktívne, rýchly režim nič neprepne).
- [x] Ak načítanie zlyhá, zobrazí sa `Prejdené úseky sa nepodarilo načítať.` a `Skúsiť znova` po obnovení spojenia načíta označenia.
- [x] Opakované rýchle kliky na ten istý úsek počas ukladania nezmenia jeho stav, kým sa uloženie neskončí.
- [x] `Prejdené: N` po obnovení stránky ukazuje počet riadkov používateľa v `user_segments`.
- [x] Viac ako 1000 označení sa načíta celé (stránkovanie).
- [x] Hover, výber úseku a panel s detailom fungujú ako predtým (s `sid` namiesto numerického ID).
- [x] `cd apps/web && npx tsc -b && npm run build` prejde bez chýb.

## Overenie

Overuje sa **proti lokálnej testovacej kópii Supabase** (návod v `CLAUDE.md`, časť „Testovacia databáza“), nie proti skutočnému projektu. Vyžaduje bežiaci Docker Desktop.

1. **Lokálna databáza s úsekmi.** Vlastník projektu dovolil v tomto tikete spustiť import úsekov **iba do lokálnej kópie**, z existujúceho súboru (pipeline sa nespúšťa, skutočný projekt sa nemení):
   ```bash
   scripts/db.sh start && scripts/db.sh db reset
   cd pipeline && SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
     .venv/bin/python import_db.py data/segments.geojsonl --data-version 1
   ```
   Premenná v prostredí má prednosť pred `pipeline/.env` (tam je skutočný projekt), over vo výpise, že sa pripojenie týka `127.0.0.1`. Over, že `sid` úseku pod `http://localhost:5173/app/#15/49.1208467/20.0605401` (klik na stred) existuje v `public.segments`.
2. **Web proti lokálnej kópii:** `scripts/local-env.sh` a `cd apps/web && npm run dev:testdb`.
3. **Testovací používateľ:** Google je lokálne vypnutý. Vytvoriť používateľa v Studiu (http://127.0.0.1:54323, Authentication → Users → Add user) a reláciu podvrhnúť v headless Chrome (puppeteer, návod v `CLAUDE.md`): pred načítaním stránky vložiť do `localStorage` kľúč `sb-127-auth-token` (supabase-js berie prvú časť hostname z `VITE_SUPABASE_URL`) s reláciou, ktorej `access_token` je JWT podpísané lokálnym `JWT_SECRET` (`scripts/db.sh status -o env`) s `sub` = ID používateľa, `role` = `authenticated`, `aud` = `authenticated`, `exp` v budúcnosti.
4. **Scenáre v prehliadači** (okno 1280×800, Štrbské pleso):
   - klik na stred → `Označiť ako prejdené` → snímka (úsek zafarbený), v SQL `select * from user_segments` je riadok,
   - obnoviť stránku → úsek je stále zafarbený, `Prejdené: 1`,
   - `Zrušiť označenie` → obnoviť → úsek nie je zafarbený, riadok v DB zmizol,
   - zlyhanie uloženia: v puppeteeri zablokovať požiadavky na `/rest/v1/user_segments` s metódou POST (`page.setRequestInterception`), označiť úsek → zmena sa vráti, snímka s hláškou,
   - zlyhanie načítania: zablokovať GET na `/rest/v1/user_segments` pri načítaní stránky → snímka s hláškou a `Skúsiť znova`, potom blokovanie vypnúť, kliknúť `Skúsiť znova` → označenia sa načítajú,
   - stránkovanie: v SQL vložiť používateľovi 1500 riadkov (`insert into user_segments (user_id, segment_id) select '<id>', id from segments limit 1500`), obnoviť → `Prejdené: 1500`.
5. `cd apps/web && npx tsc -b && npm run build`.

## Otvorené otázky

žiadne

## Výsledok implementácie

Overené 12. 12. 2026 proti lokálnej kópii Supabase (import 41 065 úsekov z `pipeline/data/segments.geojsonl` do `127.0.0.1:54322`, testovací používateľ cez admin API lokálnej kópie, relácia podvrhnutá v headless Chrome).

### Zmenené súbory

- `apps/web/src/walked.ts` (nový): `loadWalked()` so stránkovaním po 1000 riadkoch, `markWalked()` (upsert s `ignoreDuplicates`), `unmarkWalked()` (delete podľa `segment_id`). Pri chybe vyhodia výnimku.
- `apps/web/src/mapStyle.ts`: `promoteId: 'sid'` vo vektorovom zdroji trás.
- `apps/web/src/App.tsx`: `fid` nahradené `sid: string` (hover, výber, rýchly režim, panel); stav `loadState`, `walked: Set<string>`, ref `pending`; načítanie označení pri otvorení mapy a feature-state až po `load` mapy aj načítaní označení; optimistický `toggleWalked` s vrátením pri chybe; počítadlo `Načítavam prejdené úseky…` / `Prejdené: N`; hlášky o chybe načítania (s `Skúsiť znova`) a uloženia (zmizne po 5 s alebo po ×); tlačidlo v paneli `disabled`, kým nie sú označenia načítané.
- `apps/web/src/styles.css`: kontajner `.bottom` dole v strede (hláška nad panelom), `.toast`, `.toast__action`, `.toast__close`, vzhľad neaktívneho tlačidla. `.panel` už nemá vlastné absolútne umiestnenie, poloha je rovnaká ako predtým (40 px odspodu, v strede).

### Overenie kritérií

- Po F5 aj po odhlásení (`Odhlásiť sa` → prihlasovacia obrazovka) a novom prihlásení: `Prejdené: 1`, úsek zafarbený (snímka).
- Zrušenie → F5: `Prejdené: 0`, úsek nezafarbený, riadok v DB zmizol.
- V `user_segments` vznikol riadok `7f35d393-… cec7b27e5667c363` (ID testovacieho používateľa, `sid` magistrály pri Štrbskom plese, existuje v `segments`).
- Pri POST oneskorenom o 2 s: 200 ms po kliku `Prejdené: 1` a úsek zafarbený, v DB ešte nič; po odpovedi riadok v DB.
- Zablokovaný POST: počítadlo späť na 0, tlačidlo znova `Označiť ako prejdené`, hláška `Úsek sa nepodarilo uložiť. Skús to znova.` (snímka), po 5 s zmizla.
- GET oneskorený o 8 s: v toolbare `Načítavam prejdené úseky…`, tlačidlo `disabled` (snímka), klik v rýchlom režime nič nezmenil (DB prázdna).
- Zablokovaný GET: po ~3,5 s (supabase-js pri sieťovej chybe sám niekoľkokrát zopakuje GET) hláška `Prejdené úseky sa nepodarilo načítať.` + `Skúsiť znova` (snímka); po odblokovaní a kliku hláška zmizla, `Prejdené: 1`.
- Tri rýchle kliky v rýchlom režime (POST oneskorený o 1,5 s): odišiel jediný POST, úsek zostal označený, `Prejdené: 1`.
- Stránkovanie: 1501 riadkov v DB → dve požiadavky (`offset=0`, `offset=1000`), `Prejdené: 1501`.
- Hover, výber úseku a panel s detailom (trasy, dĺžka, ID) fungujú s `sid`.
- `npx tsc -b && npm run build` prešlo (len známe upozornenie Vite na veľkosť chunku).

### Odchýlky

- Hláška a panel sú v spoločnom kontajneri `.bottom` (hláška nad panelom), aby hláška o chybe uloženia nezakryla tlačidlo v otvorenom paneli. Panel je na rovnakom mieste ako predtým.
- Testovací používateľ vznikol cez admin API lokálnej kópie (`/auth/v1/admin/users`) namiesto klikania v Studiu, výsledok je rovnaký.
- Na Macu nie je `/usr/bin/google-chrome`, overovalo sa v Chrome for Testing (`chrome-headless-shell`) stiahnutom do dočasného priečinka. Cesta v `CLAUDE.md` platí asi pre iné prostredie.
