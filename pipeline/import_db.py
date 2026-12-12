#!/usr/bin/env python3
"""Nahrá úseky zo segments.geojsonl (výstup segment.py) do tabuľky public.segments.

Použitie:
    .venv/bin/python import_db.py data/segments.geojsonl --data-version 1

Pripojenie berie z premennej SUPABASE_DB_URL (prostredie alebo pipeline/.env).
Opakované spustenie je bezpečné (upsert). Úseky, ktoré v súbore nie sú, nemaže.
Spúšťa sa iba na výslovnú žiadosť vlastníka projektu.
"""
import argparse
import json
import os
import sys
from pathlib import Path

import psycopg


def db_url() -> str:
    url = os.environ.get("SUPABASE_DB_URL", "").strip()
    env_file = Path(__file__).with_name(".env")
    if not url and env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("SUPABASE_DB_URL="):
                url = line.split("=", 1)[1].strip().strip("\"'")
    if not url:
        sys.exit("Chýba SUPABASE_DB_URL (pozri pipeline/.env.example).")
    if not url.startswith(("postgresql://", "postgres://")):
        sys.exit(
            "SUPABASE_DB_URL musí byť pripojovací reťazec databázy (začína sa postgresql://), "
            "nie adresa https://… projektu."
        )
    return url


def read_rows(path: Path):
    """Vráti riadky (id, geometria ako GeoJSON text, dĺžka, farby, trasy ako JSON text)."""
    with path.open(encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            feat = json.loads(line)
            p = feat["properties"]
            geom = feat["geometry"]
            if geom["type"] != "LineString":
                sys.exit(f"Riadok {n}: očakávaný LineString, je {geom['type']}.")
            yield (p["sid"], json.dumps(geom), int(p["len"]), p["colors"], p["routes"])


def main():
    ap = argparse.ArgumentParser(description="Import úsekov do public.segments")
    ap.add_argument("geojsonl", type=Path, help="výstup segment.py (GeoJSON Lines)")
    ap.add_argument("--data-version", type=int, required=True, help="číslo verzie dát, napr. 1")
    args = ap.parse_args()

    if not args.geojsonl.exists():
        sys.exit(f"Súbor {args.geojsonl} neexistuje. Najprv treba spustiť pipeline (run.sh).")

    # Jedna transakcia: pri chybe sa nezapíše nič.
    with psycopg.connect(db_url()) as conn, conn.cursor() as cur:
        cur.execute("set local search_path = public, extensions")
        cur.execute(
            """
            create temporary table tmp_segments (
              id text, geom_json text, length_m integer, colors text, routes jsonb
            ) on commit drop
            """
        )
        in_file = 0
        with cur.copy("copy tmp_segments (id, geom_json, length_m, colors, routes) from stdin") as copy:
            for row in read_rows(args.geojsonl):
                copy.write_row(row)
                in_file += 1

        cur.execute(
            """
            insert into public.segments (id, geom, length_m, colors, routes, data_version)
            select id, st_setsrid(st_geomfromgeojson(geom_json), 4326), length_m, colors, routes, %s
            from tmp_segments
            on conflict (id) do update set
              geom = excluded.geom,
              length_m = excluded.length_m,
              colors = excluded.colors,
              routes = excluded.routes,
              data_version = excluded.data_version
            -- Nezmenené riadky sa neprepisujú, inak by každý opakovaný import zdvojil miesto v DB.
            where (segments.geom, segments.length_m, segments.colors, segments.routes, segments.data_version)
              is distinct from
                  (excluded.geom, excluded.length_m, excluded.colors, excluded.routes, excluded.data_version)
            """,
            (args.data_version,),
        )
        cur.execute("select count(*) from public.segments")
        in_db = cur.fetchone()[0]

    print(f"riadkov v súbore: {in_file}")
    print(f"riadkov v public.segments: {in_db}")


if __name__ == "__main__":
    main()
