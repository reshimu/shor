#!/bin/sh
# Regenerates the Python package from the TypeScript source.
# Needs Node 22 and `npm ci`. Run from anywhere: sh scripts/python-port/build.sh
set -e
cd "$(dirname "$0")/../.."
node scripts/python-port/gen-tables.cjs . > python/reshimu_shor/_unicode.py
node scripts/python-port/ts2py.cjs . python/reshimu_shor scripts/python-port/config.json
