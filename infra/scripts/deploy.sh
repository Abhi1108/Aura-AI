#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env.v2 ] && [ ! -f .env ]; then
  echo "Error: .env.v2 (or .env) not found in $ROOT_DIR"
  exit 1
fi

echo "==> Installing workspace dependencies"
PNPM_CONFIG_MINIMUM_RELEASE_AGE=0 pnpm install --frozen-lockfile

echo "==> Applying Drizzle MySQL migrations"
pnpm --filter @aura/db db:migrate

echo "==> Building Next.js production bundle"
pnpm --filter @aura/web build

echo "==> Reloading PM2 services"
pm2 startOrReload infra/ecosystem.config.cjs --update-env
pm2 save

echo "==> Verifying local service health"
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:5001/healthz >/dev/null 2>&1 && curl -fsS http://127.0.0.1:3000/login >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "Services did not become ready in time. Recent PM2 logs:"
    pm2 logs --nostream --lines 40
    exit 1
  fi
  sleep 1
done

curl -fsS http://127.0.0.1:5001/healthz
echo ""
curl -fsS http://127.0.0.1:5001/readyz
echo ""
curl -fsSI http://127.0.0.1:3000/login | head -n 1

echo "Deploy complete."
