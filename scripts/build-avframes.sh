#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
avframes_arch=$(uname -m)
swiftc -O -target "${avframes_arch}-apple-macosx13.0" -suppress-warnings -module-cache-path "${TMPDIR:-/tmp}/graphx-swift-module-cache" engine/avframes.swift -o build/graphx-avframes
codesign --force --sign - build/graphx-avframes
