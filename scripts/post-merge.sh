#!/bin/bash
set -euo pipefail
pnpm install --frozen-lockfile
APP_ENV=development pnpm --filter @workspace/db run migrate:dev
pnpm run typecheck:libs
