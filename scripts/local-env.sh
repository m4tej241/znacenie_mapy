#!/usr/bin/env bash
# Zapíše apps/web/.env.testdb.local s adresou a kľúčom lokálnej kópie Supabase.
# Spusti po `scripts/db.sh start`. Web potom pustíš cez `npm run dev:testdb`
# (kľúč Mapy.com sa berie ďalej z .env.local).
# Súbor je v .gitignore (pravidlo .env.*). Hodnoty sú len pre lokálnu kópiu.
set -euo pipefail
cd "$(dirname "$0")/.."

out="$(./scripts/db.sh status -o env)"

url="$(printf '%s\n' "$out" | sed -n 's/^API_URL="\(.*\)"$/\1/p')"
key="$(printf '%s\n' "$out" | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')"
if [ -z "$key" ]; then
  key="$(printf '%s\n' "$out" | sed -n 's/^PUBLISHABLE_KEY="\(.*\)"$/\1/p')"
fi

if [ -z "$url" ] || [ -z "$key" ]; then
  echo "Nepodarilo sa prečítať API_URL a kľúč zo 'supabase status'. Beží lokálna kópia (scripts/db.sh start)?" >&2
  exit 1
fi

target="apps/web/.env.testdb.local"
cat > "$target" <<EOF
# Vygenerované scripts/local-env.sh: lokálna testovacia kópia Supabase.
VITE_SUPABASE_URL=${url}
VITE_SUPABASE_ANON_KEY=${key}
EOF

echo "Zapísané: ${target}"
echo "Web proti testovacej databáze: cd apps/web && npm run dev:testdb"
