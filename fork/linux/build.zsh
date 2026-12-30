#!/bin/zsh
set -euo pipefail
cd "${0:A:h}/../.."
source .local/mderk/env.zsh
mkdir -p .local/mderk
node_modules/.bin/esbuild fork/linux/upgrade.mjs --bundle --platform=node --format=cjs --target=node24 --alias:#shared=./src/shared --outfile=.local/mderk/orca-upgrade.cjs
