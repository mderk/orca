#!/bin/zsh
set -euo pipefail
umask 077
cd "${0:A:h}/../.."
source .local/mderk/env.zsh
export ORCA_BACKGROUND_LAUNCH=1
rev="$(git rev-parse --verify "${1:-integration}^{commit}")"
git merge-base --is-ancestor "$rev" integration
release="$(git show "$rev:package.json" | node -p "JSON.parse(require('node:fs').readFileSync(0)).version")"
[[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
dir="$HOME/.cache/orca-fork/$release/$rev"
current="$HOME/Applications/$FORK_DISPLAY_NAME.app"
next="$dir/development/$FORK_DISPLAY_NAME.app"
previous="$(node -p "require(process.argv[1]).commit" "$current/Contents/Resources/orca-local-build.json")"
if [[ "$previous" == "$rev" ]]; then
  echo "Already installed $rev"
  exit 0
fi
git merge-base --is-ancestor "$previous" "$rev"
identity=''
while read -r hash; do
  if codesign --verify --strict -R "=anchor apple generic and identifier \"io.github.mderk.orca\" and certificate leaf = H\"$hash\"" "$current" 2>/dev/null; then
    identity=$hash
    break
  fi
done < <(security find-identity -v -p codesigning | awk '/"Apple Development: /{print $2}')
[[ -n "$identity" ]] || { echo "The installed signing identity is unavailable"; exit 1; }
if [[ ! -d "$dir" ]]; then
  zsh fork/mac/prepare-update.zsh "$rev"
fi
if [[ ! -d "$next" ]]; then
  /usr/local/bin/python3 -I fork/mac/sign.py "$dir" "$identity"
fi
app_hash() {
  codesign -dvvv "$1" 2>&1 | awk -F= '/^CDHash=/{print $2}'
}
MDERK_OFFER=1 MDERK_DEV_CERT="$identity" /usr/local/bin/python3 -I fork/mac/install.py \
  "$dir" "$previous" "$rev" "$(app_hash "$current")" "$(app_hash "$next")"
