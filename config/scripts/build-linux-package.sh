#!/usr/bin/env bash
# Build the Linux distribution packages (AppImage, deb, rpm) for Orca.
#
# Wraps the canonical `pnpm build:linux` pipeline:
#   build:desktop (typecheck + desktop assets) -> ensure:electron-runtime -> electron-builder
#
# Usage:
#   bash config/scripts/build-linux-package.sh
#   ORCA_LINUX_BUILD_ARCH=arm64 bash config/scripts/build-linux-package.sh
#   ORCA_LINUX_BUILD_NO_INSTALL=1 bash config/scripts/build-linux-package.sh   # skip auto-install
#
# After a successful build the deb matching the host arch is auto-installed via
# apt-get (or dpkg). Set ORCA_LINUX_BUILD_NO_INSTALL=1 to keep the build only.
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

# Install the deb built for this host, unless the caller opted out.
if [[ "${ORCA_LINUX_BUILD_NO_INSTALL:-0}" == "1" ]]; then
  echo "[linux-build] skipping auto-install (ORCA_LINUX_BUILD_NO_INSTALL=1)"
  exit 0
fi

case "$(uname -m)" in
  x86_64 | amd64) HOST_ARCH="x64" ;;
  aarch64 | arm64) HOST_ARCH="arm64" ;;
  *) HOST_ARCH="" ;;
esac

DEB=""
if [[ -n "$HOST_ARCH" ]]; then
  DEB="$(find dist -maxdepth 1 -type f -name "orca-ide_*_${HOST_ARCH}.deb" | sort | tail -n 1)"
fi

if [[ -z "$DEB" ]]; then
  echo "[linux-build] no matching deb for host arch (${HOST_ARCH:-unknown}); nothing to install"
  exit 0
fi

if ! command -v sudo >/dev/null 2>&1; then
  echo "[linux-build] sudo not found; skipping auto-install of $DEB" >&2
  exit 0
fi

echo "[linux-build] installing: $DEB"
if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get install -y --no-install-recommends "$DEB"
else
  sudo dpkg -i "$DEB"
fi
echo "[linux-build] installed: $DEB"

cd /home/lianglongqun/demo-java/apps-hairou/host-mgr/hairou
./deploy-app.sh orca-ide

