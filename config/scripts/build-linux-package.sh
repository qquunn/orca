#!/usr/bin/env bash
# Build the Linux distribution packages (AppImage, deb, rpm) for Orca.
#
# Wraps the canonical `pnpm build:linux` pipeline:
#   build:desktop (typecheck + desktop assets) -> ensure:electron-runtime -> electron-builder
#
# Usage:
#   bash config/scripts/build-linux-package.sh
#   ORCA_LINUX_BUILD_ARCH=arm64 bash config/scripts/build-linux-package.sh
#
# Output artifacts land in dist/:
#   orca-linux.AppImage, orca-ide_<version>_<arch>.deb, orca-ide-<version>.<arch>.rpm
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

fail() {
  echo "error: $*" >&2
  exit 1
}

command -v node >/dev/null 2>&1 || fail "node not found"
command -v pnpm >/dev/null 2>&1 || fail "pnpm not found"

# The build requires Node 24: node:sqlite (a bare builtin in the packaged main
# bundle) only resolves on Node >=22.5, and the repo engines field pins 24.
# verifyPackagedMainRuntimeDeps treats node:sqlite as a missing external dep
# on older Node, failing the afterPack step.
# nvm is a shell function, not a binary, so source it directly rather than
# testing `command -v nvm` (which always fails in a non-interactive shell).
NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 || true
  nvm use 24 >/dev/null 2>&1 || true
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [[ "$NODE_MAJOR" != "24" ]]; then
  fail "Node 24 is required (current: node $(node -v)). Activate it with: nvm use 24"
fi

ARCH="${ORCA_LINUX_BUILD_ARCH:-}"
if [[ -n "$ARCH" && "$ARCH" != "x64" && "$ARCH" != "arm64" ]]; then
  fail "ORCA_LINUX_BUILD_ARCH must be x64 or arm64 (got: $ARCH)"
fi

echo "[linux-build] architecture: ${ARCH:-<host default>}"
echo "[linux-build] running: pnpm run build:linux"

pnpm run build:linux

echo "[linux-build] produced artifacts:"
find dist -maxdepth 1 -type f \( -name '*.AppImage' -o -name '*.deb' -o -name '*.rpm' \) \
  -printf '  %f  %s bytes\n' | sort
