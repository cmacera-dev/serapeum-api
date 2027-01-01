#!/usr/bin/env bash
# Checks the migrations and the library against a real, local and disposable Supabase.
# Needs Docker. It never touches the real project: the tests set their own address and key.
set -euo pipefail
cd "$(dirname "$0")/.."

supabase() { npx --yes supabase@3.1.0 "$@"; }

trap 'supabase stop --no-backup >/dev/null 2>&1 || true' EXIT
# Start from nothing, so that the migrations are applied from scratch.
supabase stop --no-backup >/dev/null 2>&1 || true
supabase start
npx vitest run --config vitest.db.config.ts
