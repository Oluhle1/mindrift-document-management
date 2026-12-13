#!/usr/bin/env bash
set -euo pipefail

project_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
dist_root="$project_root/dist"

rm -rf "$dist_root"
mkdir -p "$dist_root/server" "$dist_root/.openai"
cat accounts.js worker/index.js ui.js > dist/server/index.js
if test -f .openai/hosting.json; then cp .openai/hosting.json dist/.openai/; else echo "{}" > dist/.openai/hosting.json; fi

echo "Built $dist_root"
cp -r drizzle dist/
