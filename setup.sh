#!/usr/bin/env bash
# OneDesk first-time setup. Run from Git Bash or WSL on Windows.
#
#   ./setup.sh              .env + links, start Postgres (docker), migrate, seed
#   ./setup.sh --no-docker  use your own Postgres: runs db:init (needs DATABASE_ADMIN_URL)
#
# Safe to run again.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

USE_DOCKER=1
for arg in "$@"; do
  case "$arg" in
    --no-docker) USE_DOCKER=0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() { printf '\n==> %s\n' "$1"; }

# 1. .env ------------------------------------------------------------------------------
step "Environment file"
if [ -f .env ]; then
  echo ".env exists. ✅"
else
  cp .env.example .env
  # A fresh AES-256 key for stored secrets (32 random bytes, base64).
  key="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))")"
  sed -i.bak "s#^ENCRYPTION_KEY=REPLACE_WITH_32_RANDOM_BYTES_BASE64#ENCRYPTION_KEY=${key}#" .env && rm -f .env.bak
  echo "Created .env from .env.example with a new ENCRYPTION_KEY."
  echo "Fill in the Clerk values marked REQUIRED (see README.md, Connecting services)."
fi

# 2. Link .env into every app and package (each one loads its own .env) -------------------
step "Linking .env into apps/* and packages/*"
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) export MSYS=winsymlinks:nativestrict ;; # real symlinks on Windows
esac
for dir in apps/* packages/*; do
  [ -d "$dir" ] || continue
  target="$dir/.env"
  if [ -L "$target" ] && [ "$(readlink "$target")" = "$ROOT/.env" ]; then
    continue
  fi
  if [ -e "$target" ] && [ ! -L "$target" ]; then
    echo "Skipping $target: a separate file exists (delete it to use the shared .env)."
    continue
  fi
  if ! ln -sfn "$ROOT/.env" "$target" 2>/dev/null; then
    cp "$ROOT/.env" "$target"
    echo "Copied (no symlink permission) → $target. Re-run ./setup.sh after editing .env," \
      "or enable Windows Developer Mode for real links."
  fi
done
echo "Done."

# 3. Postgres -------------------------------------------------------------------------
if [ "$USE_DOCKER" = 1 ]; then
  step "Starting Postgres 17 + pgvector (docker compose)"
  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker is not installed or not on PATH. Install Docker Desktop, or run ./setup.sh --no-docker" >&2
    exit 1
  fi
  docker compose up -d --wait postgresdb
  echo "Postgres is healthy. Roles and extensions were created on its first start."
else
  step "Creating roles and extensions in your own Postgres (db:init)"
  pnpm --filter @repo/database db:init
fi

# 4. Migrate + seed --------------------------------------------------------------------
step "Running migrations"
pnpm --filter @repo/database db:migrate

step "Seeding reference data"
pnpm --filter @repo/database db:seed

step "Ready. Start everything with: pnpm dev"
