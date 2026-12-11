#!/usr/bin/env bash
# Spúšťa Supabase CLI v pripnutej verzii, bez inštalácie do systému.
# Použitie: scripts/db.sh start | stop | status | db reset | ...
# Vyžaduje bežiaci Docker (Docker Desktop, OrbStack alebo Colima).
set -euo pipefail
cd "$(dirname "$0")/.."

SUPABASE_CLI_VERSION="2.122.1"

# Docker Desktop na Macu nemusí mať príkaz `docker` v PATH každého terminálu.
export PATH="$PATH:/usr/local/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"

if ! command -v docker >/dev/null 2>&1; then
  echo "Chýba Docker. Nainštaluj Docker Desktop (docker.com) a spusti ho." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker nebeží. Spusti aplikáciu Docker Desktop a počkaj, kým sa naštartuje." >&2
  exit 1
fi

# `npm exec` robí to isté čo `npx`, ale `npx` nemusí byť v PATH.
exec npm exec --yes --package="supabase@${SUPABASE_CLI_VERSION}" -- supabase "$@"
