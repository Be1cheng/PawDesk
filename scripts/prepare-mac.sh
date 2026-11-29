#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != Darwin ]]; then
  echo 'macOS packaging requires macOS.' >&2
  exit 1
fi

swift scripts/mac-assets.swift

# npm ci installs only the host Koffi prebuild. Bundle the matching version for the other architecture too.
if [[ "$(node -p 'process.arch')" == arm64 ]]; then
  other_arch=x64
else
  other_arch=arm64
fi
koffi_version="$(npm ls koffi --depth=0 --json | node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).dependencies.koffi.version')"
koffi_package="@koromix/koffi-darwin-$other_arch"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/pawdesk-mac.XXXXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT
archive="$(npm pack --ignore-scripts --silent --pack-destination "$scratch" "$koffi_package@$koffi_version")"
destination="node_modules/$koffi_package"
mkdir -p "$destination"
tar -xzf "$scratch/$archive" --strip-components=1 -C "$destination"
