---
id: T-001
nazov: Supabase projekt a databázová schéma
stav: review
faza: 1
zavisi-od: []
vetva: tiket/T-001-supabase-schema
---

## Kontext

Základ fázy 1: databáza, v ktorej má každý používateľ uložené svoje prejdené úseky. Návrh je v `specifikacia.md` kap. 7 (dátový model) a kap. 8 (API).

Rozhodnutie vlastníka projektu: **v databáze je celá sieť úsekov** (tabuľka `segments`, asi 41 000 riadkov pre SK + CZ) a označenia používateľov (`user_segments`) na ňu odkazujú cez ID úseku. Geometria sa pri označení neukladá. Dôvod: klient má geometriu len z vektorových dlaždíc, kde je úsek rozrezaný na hraniciach dlaždíc a zjednodušený.

Supabase projekt existuje od 16. 11. 2026 (založený podľa návodu v T-002, prihlásenie cez Google funguje, databáza je zatiaľ prázdna). Prevádzka má zostať na bezplatnom pláne. Na skúšanie slúži lokálna testovacia kópia v Dockeri (`supabase/config.toml`, postup v `CLAUDE.md`).

## Rozsah

**Áno:**
- SQL migrácia v `supabase/migrations/`: PostGIS, tabuľky `segments` a `user_segments`, indexy, oprávnenia, RLS politiky,
- RPC `my_walked_segments()` (kap. 8),
- lokálna testovacia kópia Supabase už je pripravená (`supabase/config.toml`, `scripts/db.sh`, `scripts/local-env.sh`, `pipeline/.env.example`), zatiaľ nespustená: chýba Docker,
- skript `pipeline/import_db.py`, ktorý nahrá úseky z `pipeline/data/segments.geojsonl` do tabuľky `segments`,
- návod pre vlastníka projektu: spustenie migrácie a importu (nižšie).

**Nie (mimo tohto tiketu):**
- zmeny v `apps/web/` (ukladanie označení z mapy je T-003, vrstva prejdených úsekov T-004),
- tabuľka `segment_remap` a prenos označení pri aktualizácii dát (kap. 6, bod 6): urobí sa pred prvou aktualizáciou OSM dát,
- stĺpec `country` v `segments`: pipeline krajinu úseku zatiaľ nevypisuje, doplní sa so štatistikami vo fáze 2,
- automatické spúšťanie migrácií alebo importu v CI,
- zmazanie účtu (T-006).

## Technické riešenie

### Postup práce s databázou

- **Najprv lokálna testovacia kópia** (Docker, `supabase/config.toml`, postup v `CLAUDE.md`, časť „Testovacia databáza“): migrácia sa overí cez `scripts/db.sh db reset`, import a všetky SQL testy z časti „Overenie“ bežia proti nej.
- **Potom skutočný projekt:** migráciu spúšťa vlastník projektu ručne, obsah SQL súboru vloží do *Supabase → SQL Editor* a spustí.
- Import úsekov sa pripája priamo na Postgres cez pripojovací reťazec v `pipeline/.env` (premenná `SUPABASE_DB_URL`, vzor v `pipeline/.env.example`: lokálna kópia alebo skutočný projekt). Súbor je v `.gitignore` (pravidlo `.env`), do gitu sa nedostane.
- **Import ani pipeline sa nespúšťajú automaticky.** Implementujúci model ich spustí, len ak o to vlastník projektu výslovne požiada.

### Súbor `supabase/migrations/20261116000000_schema.sql`

Jedna migrácia, dá sa spustiť naraz v SQL Editore. Komentáre v SQL po slovensky.

```sql
create extension if not exists postgis with schema extensions;

-- Celá sieť úsekov (plní ju pipeline/import_db.py).
create table public.segments (
  id            text primary key,                              -- sid z pipeline (deterministický hash)
  geom          extensions.geometry(LineString, 4326) not null,
  length_m      integer not null,
  colors        text not null,                                 -- napr. 'blue,red', rovnaký tvar ako v dlaždiciach
  routes        jsonb not null,                                -- [{osm_id, name, ref, color, network}]
  data_version  integer not null
);
create index segments_geom_idx on public.segments using gist (geom);

-- Prejdené úseky používateľov.
create table public.user_segments (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  segment_id  text not null references public.segments (id),
  created_at  timestamptz not null default now(),
  primary key (user_id, segment_id)
);

alter table public.segments enable row level security;
alter table public.user_segments enable row level security;

-- Oprávnenia: neprihlásený (anon) nemá prístup k ničomu.
revoke all on public.segments, public.user_segments from anon, authenticated;
grant select on public.segments to authenticated;
grant select, insert, delete on public.user_segments to authenticated;

create policy segments_select on public.segments
  for select to authenticated using (true);

create policy user_segments_select on public.user_segments
  for select to authenticated using ((select auth.uid()) = user_id);
create policy user_segments_insert on public.user_segments
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy user_segments_delete on public.user_segments
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Moje prejdené úseky ako GeoJSON FeatureCollection.
create function public.my_walked_segments()
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'geometry', st_asgeojson(st_simplify(s.geom, 0.00003), 6)::jsonb,
      'properties', jsonb_build_object('sid', s.id, 'colors', s.colors, 'len', s.length_m)
    )), '[]'::jsonb)
  )
  from public.user_segments us
  join public.segments s on s.id = us.segment_id
  where us.user_id = (select auth.uid());
$$;

revoke all on function public.my_walked_segments() from public, anon;
grant execute on function public.my_walked_segments() to authenticated;
```

Poznámky:
- Zápis do `segments` nemá žiadna politika, takže cez API doň nezapíše nikto. Import zapisuje priamym pripojením na Postgres.
- `user_id` má predvolenú hodnotu `auth.uid()`, klient ho pri vkladaní nemusí posielať.
- Tolerancia `st_simplify` 0,00003° je približne 3 m. T-004 ju môže doladiť novou migráciou.
- Názvy vlastností v GeoJSON (`sid`, `colors`, `len`) sú rovnaké ako vo vektorových dlaždiciach (`pipeline/segment.py`, funkcia `main`), aby T-004 mohol použiť rovnaké výrazy pre farbu ako `apps/web/src/mapStyle.ts`.

### Súbor `pipeline/import_db.py`

- Použitie: `.venv/bin/python import_db.py data/segments.geojsonl --data-version 1`.
- `SUPABASE_DB_URL` číta z prostredia, ak tam nie je, z `pipeline/.env`. Ak chýba, skončí s chybou „Chýba SUPABASE_DB_URL (pozri pipeline/.env.example).“
- Do `pipeline/requirements.txt` pridaj `psycopg[binary]>=3.1`.
- Vstup je výstup `segment.py`: jeden GeoJSON Feature na riadok, vlastnosti `sid`, `len`, `colors`, `routes` (`routes` je JSON zapísaný ako reťazec).
- Postup v jednej transakcii:
  1. dočasná tabuľka (`id text, geom_json text, length_m integer, colors text, routes jsonb`) a nahratie riadkov cez `COPY`,
  2. `insert into public.segments … select id, ST_SetSRID(ST_GeomFromGeoJSON(geom_json), 4326), … on conflict (id) do update set geom, length_m, colors, routes, data_version`.
- Úseky, ktoré v súbore nie sú, **nemaže** (môžu na ne odkazovať označenia, rieši budúci remap).
- Opakované spustenie je bezpečné (upsert). Na konci vypíše počet riadkov v súbore a počet riadkov v `segments`.

### Súlad s dlaždicami

ID úsekov v databáze musia pochádzať z **toho istého behu pipeline** ako nasadený `apps/web/public/trails.pmtiles`, inak časť úsekov na mape nebude v databáze. Súbor `pipeline/data/segments.geojsonl` nie je v gite, takže pred prvým importom treba spustiť `pipeline/run.sh` (vznikne nový `trails.pmtiles` aj `segments.geojsonl`) a nový `trails.pmtiles` commitnúť spolu s touto zmenou.

### Návod: čo urobí vlastník projektu

1. **Migrácia:** *Supabase → SQL Editor*, vložiť obsah `supabase/migrations/20261116000000_schema.sql`, spustiť.
2. **Pripojovací reťazec:** *Supabase → Connect → Session pooler*, skopírovať reťazec, doplniť heslo databázy a uložiť do `pipeline/.env` ako `SUPABASE_DB_URL=…`. Nikdy do gitu ani do chatu.
3. **Dáta:** `cd pipeline && ./run.sh` (asi 8 minút, 3 GB RAM).
4. **Import:** `cd pipeline && .venv/bin/pip install -r requirements.txt && .venv/bin/python import_db.py data/segments.geojsonl --data-version 1`.

## Akceptačné kritériá

- [x] `supabase/migrations/20261116000000_schema.sql` prebehne v SQL Editore na prázdnom projekte bez chyby. *(lokálna kópia)*
- [x] Existujú tabuľky `public.segments` a `public.user_segments`, obe majú zapnuté RLS. *(lokálna kópia)*
- [x] Po importe je v `segments` rovnaký počet riadkov ako v `segments.geojsonl` (asi 41 000) a opakovaný import počet nezmení. *(lokálna kópia, 41 065)*
- [x] Neprihlásený (rola `anon`) neprečíta `segments` ani `user_segments` a nezavolá `my_walked_segments()`. *(lokálna kópia)*
- [x] Prihlásený používateľ vloží a zmaže vlastný riadok v `user_segments`. *(lokálna kópia)*
- [x] Prihlásený používateľ nevidí riadky iného používateľa a nevloží riadok s cudzím `user_id`. *(lokálna kópia)*
- [x] Vloženie riadku s neexistujúcim `segment_id` zlyhá. *(lokálna kópia)*
- [x] `my_walked_segments()` vráti FeatureCollection len s úsekmi volajúceho, každý Feature má `sid`, `colors`, `len` a geometriu LineString. Bez označení vráti prázdny zoznam `features`. *(lokálna kópia)*
- [x] Zmazanie používateľa v *Authentication → Users* zmaže jeho riadky v `user_segments`. *(lokálna kópia, zmazaním v `auth.users`)*
- [x] Veľkosť databázy po importe je pod 100 MB (limit bezplatného plánu je 500 MB). *(lokálna kópia: 71 MB)*
- [x] V gite nie je `pipeline/.env` ani žiadny kľúč či heslo. *(overené 11. 12. 2026: v gite sú len `.env.example`, ani v histórii nie je žiadny `.env`)*
- [x] `cd apps/web && npx tsc -b && npm run build` prejde bez chýb.

## Overenie

Všetky kritériá overuje implementujúci model v lokálnej kópii (`scripts/db.sh start`, `scripts/db.sh db reset`, import so `SUPABASE_DB_URL` lokálnej kópie). Ak Docker nebeží, kritériá nechá nezaškrtnuté s poznámkou „čaká na Docker“. Skutočný projekt overuje vlastník po ručnom spustení migrácie. Testovacieho používateľa `<A>` vytvor v lokálnom Studiu (*Authentication → Users → Add user*).

V SQL Editore (lokálne Studio http://127.0.0.1:54323, alebo skutočný projekt) (`<A>` je `id` skutočného používateľa z *Authentication → Users*, `<S>` je ľubovoľné `id` zo `segments`):

```sql
select count(*) from public.segments;
select pg_size_pretty(pg_database_size(current_database()));

-- neprihlásený: obe musia skončiť chybou „permission denied“
begin; set local role anon;
select count(*) from public.segments;
rollback;
begin; set local role anon;
select public.my_walked_segments();
rollback;

-- používateľ A: vloženie, čítanie, RPC
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<A>","role":"authenticated"}';
insert into public.user_segments (segment_id) values ('<S>');
select * from public.user_segments;                 -- 1 riadok
select public.my_walked_segments();                 -- 1 Feature
insert into public.user_segments (segment_id) values ('neexistuje');  -- chyba cudzieho kľúča
rollback;

-- iný používateľ: nevidí riadky A a nevloží riadok za A
begin;
insert into public.user_segments (user_id, segment_id) values ('<A>', '<S>');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select count(*) from public.user_segments;          -- 0
select public.my_walked_segments();                 -- prázdne features
insert into public.user_segments (user_id, segment_id) values ('<A>', '<S>');  -- chyba RLS
rollback;
```

## Otvorené otázky

žiadne

## Výsledok implementácie

Rozpracované 16. 11. 2026 spolu s vlastníkom projektu, krok za krokom (nie cez `/implement`). Commitnuté 11. 12. 2026 na vetve `tiket/T-001-supabase-schema`.

- [x] Krok 1: napísané `supabase/migrations/20261116000000_schema.sql`, `pipeline/import_db.py`, do `pipeline/requirements.txt` pridané `psycopg[binary]>=3.1`. Skontrolovaná len syntax Pythonu, proti databáze ešte nič nebežalo.
- [x] Krok 2: Docker Desktop 29.9.3 nainštalovaný, `scripts/db.sh start` prebehol (Postgres 17.11, PostGIS 3.3.7 v schéme `extensions`). Migrácia `20261116000000` sa pri štarte použila bez chyby: obe tabuľky existujú a majú zapnuté RLS, funkcia `my_walked_segments` existuje. Oprava `scripts/db.sh`: `npm exec` namiesto `npx` (na Macu vlastníka nie je `npx` v PATH) a doplnená cesta k `docker`.
- [x] Krok 3: SQL testy v lokálnej kópii (v transakcii s `rollback`, s dvoma testovacími používateľmi a dvoma testovacími úsekmi), všetko podľa očakávania:
  - `anon`: `permission denied` pre `segments`, `user_segments` aj `my_walked_segments()`,
  - používateľ A: číta `segments`, vloží a zmaže vlastný riadok, RPC bez označení vráti prázdne `features`, s označením jeden Feature (`sid`, `colors`, `len`, LineString),
  - A: neexistujúci `segment_id` zlyhá na cudzom kľúči, zápis do `segments` a `update` v `user_segments` sú zamietnuté, vloženie riadku za B zlyhá na RLS,
  - používateľ B: nevidí riadky A (0), RPC vráti prázdne `features`, zmazanie cudzieho riadku zmaže 0 riadkov, vloženie za A zlyhá na RLS,
  - zmazanie používateľa v `auth.users` zmaže jeho riadky v `user_segments`.
- [x] Krok 4: `pipeline/.venv` (systémový Python 3.9.6, osmium 4.3.2, shapely 2.0.7, psycopg 3.2.13), tippecanoe 2.79.0 skompilovaný v `pipeline/.tippecanoe-src`. Beh `pipeline/run.sh` na žiadosť vlastníka (OSM dáta zo 16. 11. 2026): 8 660 trás, **41 065 úsekov**, spolu 63 316 km, medián 730 m. Trval 31 minút (z toho asi 22 minút sťahovanie), špička pamäte 3,2 GB. Nový `apps/web/public/trails.pmtiles` (45,4 MB).
- [x] Krok 5: import do lokálnej kópie trvá asi 3 sekundy. V `segments` je 41 065 riadkov (rovnako ako v súbore), všetky ID jedinečné, žiadna neplatná geometria, SRID 4326. Opakovaný import počet ani veľkosť nezmení. Veľkosť: tabuľka s indexmi 53 MB, celá databáza 71 MB. RPC s 1 000 označenými úsekmi vráti 1 000 Features (694 kB) za 86 ms. Adresa `https://…` namiesto `postgresql://…` skončí zrozumiteľnou hláškou. `tsc -b` a `vite build` prešli.
  - Úprava oproti tiketu: upsert neprepisuje nezmenené riadky (`where … is distinct from …`). Bez toho opakovaný import zdvojil miesto (105 MB namiesto 53 MB).
- [x] Krok 6 (11. 12. 2026): migrácia v skutočnom projekte už bola použitá (spustil ju vlastník v SQL Editore, opakované spustenie skončilo `relation "segments" already exists`). Kontrola v SQL Editore: obe tabuľky so stĺpcami podľa migrácie, RLS zapnuté, 4 politiky, funkcia `my_walked_segments`. Vlastník zmenil heslo databázy (staré v `pipeline/.env` už neplatilo).
  - Import `import_db.py data/segments.geojsonl --data-version 1`: 41 065 riadkov (rovnako ako v súbore), 76 s cez session pooler. Všetky ID jedinečné, žiadna neplatná geometria, databáza 72 MB.
  - Kontrola v skutočnom projekte (transakcie s `rollback`): `anon` dostane `permission denied` pre `segments`, `user_segments` aj `my_walked_segments()`; prihlásený používateľ číta 41 065 úsekov, RPC bez označení vráti prázdne `features`, zápis do `segments` je zamietnutý.
- [ ] Krok 7: revízia vlastníkom a merge do `dev`. *(commit hotový)*

