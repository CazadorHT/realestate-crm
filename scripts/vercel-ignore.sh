#!/usr/bin/env bash
# Skip Vercel build (exit 0) when no runtime app files changed since the previous deployment.
# Exit non-zero (1) to proceed with build.

BASE_SHA="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"

# Fail-open: if BASE_SHA is not available in shallow clone, proceed with build
if ! git rev-parse --verify "$BASE_SHA" >/dev/null 2>&1; then
  exit 1
fi

git diff --quiet "$BASE_SHA" HEAD -- \
  app \
  components \
  features \
  hooks \
  i18n \
  lib \
  patches \
  public \
  types \
  scripts/sync-maplibre-worker.mjs \
  scripts/audit-rsc-boundaries.ts \
  proxy.ts \
  next.config.ts \
  package.json \
  pnpm-lock.yaml \
  tailwind.config.ts \
  postcss.config.mjs \
  instrumentation.ts \
  instrumentation-client.ts \
  sentry.client.config.ts \
  sentry.server.config.ts \
  sentry.edge.config.ts \
  vercel.json
