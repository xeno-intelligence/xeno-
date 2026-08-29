#!/usr/bin/env bash
# xeno build script — bundles server + client and stages vendor files.
# The Scramjet core itself is NOT rebuilt or modified: official npm dists
# are copied as-is into public/.
set -euo pipefail
cd "$(dirname "$0")/.."

ESBUILD="./node_modules/.bin/esbuild"

echo "[1/4] bundling server (node, cjs)..."
$ESBUILD src/server.cjs \
	--bundle \
	--platform=node \
	--format=cjs \
	--target=node18 \
	--external:bufferutil \
	--external:utf-8-validate \
	--outfile=server.cjs

echo "[2/4] bundling client app (browser, iife)..."
$ESBUILD src/app.ts \
	--bundle \
	--format=iife \
	--target=es2022 \
	--outfile=public/app.js

echo "[3/4] staging official scramjet + controller dists..."
rm -rf public/scramjet public/controller
mkdir -p public/scramjet public/controller
cp node_modules/@mercuryworkshop/scramjet/dist/scramjet.js public/scramjet/
cp node_modules/@mercuryworkshop/scramjet/dist/scramjet.js.map public/scramjet/ 2>/dev/null || true
cp node_modules/@mercuryworkshop/scramjet/dist/scramjet.wasm public/scramjet/
cp node_modules/@mercuryworkshop/scramjet-controller/dist/controller.api.js public/controller/
cp node_modules/@mercuryworkshop/scramjet-controller/dist/controller.api.js.map public/controller/ 2>/dev/null || true
cp node_modules/@mercuryworkshop/scramjet-controller/dist/controller.sw.js public/controller/
cp node_modules/@mercuryworkshop/scramjet-controller/dist/controller.sw.js.map public/controller/ 2>/dev/null || true
cp node_modules/@mercuryworkshop/scramjet-controller/dist/controller.inject.js public/controller/
cp node_modules/@mercuryworkshop/scramjet-controller/dist/controller.inject.js.map public/controller/ 2>/dev/null || true

echo "[4/4] done. run: node server.cjs"
