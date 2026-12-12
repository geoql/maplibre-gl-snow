#!/usr/bin/env bash
# Every gate, in the order a commit has to pass them.
#
# The last one needs a real WebGPU adapter: the browser suite asserts that the
# layer draws, and a runner without an adapter draws nothing (correctly). CI has
# no adapter, so the suite is skipped there — loudly, with the reason on screen,
# never as a silent pass.
set -u

failed=0
step() {
  local name=$1
  shift
  echo
  echo "== $name"
  if "$@"; then
    echo "-- $name ok"
  else
    echo "-- $name FAILED"
    failed=1
  fi
}

step "format" pnpm format
step "lint" pnpm lint
step "typecheck" pnpm typecheck
step "unit tests" pnpm test
step "build" pnpm build

echo
echo "== browser tests"
if ! node scripts/has-webgpu.mjs; then
  echo
  echo "**********************************************************************"
  echo "SKIPPED: browser tests. This machine has no WebGPU adapter, so the"
  echo "layer draws nothing and every anchoring assertion would fail for the"
  echo "wrong reason. CI is in that position; run 'pnpm test:e2e' on a machine"
  echo "with a GPU."
  echo "**********************************************************************"
else
  # A port of its own: another checkout of another project may hold 4199.
  step "browser tests" env SNOW_PORT=44199 pnpm test:e2e
fi

echo
if [ "$failed" -ne 0 ]; then
  echo "gate: FAILED"
  exit 1
fi
echo "gate: all green"
