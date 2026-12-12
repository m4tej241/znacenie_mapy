-- T-001: sieť úsekov, prejdené úseky používateľov, prístupové pravidlá a RPC.
-- Lokálne sa použije cez `scripts/db.sh db reset`.
-- V skutočnom projekte ju spúšťa vlastník projektu ručne v Supabase → SQL Editor.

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

-- Sieť úsekov číta každý prihlásený. Zápis nemá žiadnu politiku,
-- takže cez API do nej nezapíše nikto (import ide priamym pripojením na Postgres).
create policy segments_select on public.segments
  for select to authenticated using (true);

-- Označenia: každý vidí, vkladá a maže len svoje riadky.
create policy user_segments_select on public.user_segments
  for select to authenticated using ((select auth.uid()) = user_id);
create policy user_segments_insert on public.user_segments
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy user_segments_delete on public.user_segments
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Moje prejdené úseky ako GeoJSON FeatureCollection.
-- Geometria je zjednodušená (0,00003° je približne 3 m).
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
