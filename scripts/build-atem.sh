#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sdk="${GRAPHX_ATEM_SDK:-/Applications/Blackmagic ATEM Switchers/Developer SDK/Mac OS X/include}"
mkdir -p build
clang++ -std=c++17 -O2 -fobjc-arc -mmacosx-version-min=12.0 -I"$sdk" engine/atem-observe.mm "$sdk/BMDSwitcherAPIDispatch.cpp" -framework CoreFoundation -framework Foundation -o build/graphx-atem-observe
codesign --force --sign - build/graphx-atem-observe
clang++ -std=c++17 -O2 -fobjc-arc -mmacosx-version-min=12.0 -I"$sdk" engine/atem-cut.mm "$sdk/BMDSwitcherAPIDispatch.cpp" -framework CoreFoundation -framework Foundation -o build/graphx-atem-cut
codesign --force --sign - build/graphx-atem-cut
