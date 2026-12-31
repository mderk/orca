#!/bin/zsh
set -euo pipefail
umask 077
cd "${0:A:h}/../.."
source .local/mderk/env.zsh
for name in ${(k)parameters[(I)ORCA_*]}; do
  if [[ "$name" != ORCA_BACKGROUND_LAUNCH ]]; then unset "$name"; fi
done
unset CSC_LINK CSC_KEY_PASSWORD APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID
export ORCA_BACKGROUND_LAUNCH=1 DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
export CSC_IDENTITY_AUTO_DISCOVERY=false CSC_NAME=- ORCA_COMPUTER_MACOS_SIGN_IDENTITY=-
export ORCA_COMPUTER_MACOS_BUNDLE_ID=io.github.mderk.orca.computer-use
export ORCA_REUSE_PREPARED_NATIVE_RUNTIME=1 ORCA_LOCAL_VOICE_STORAGE=1 ORCA_BUILD_OUTPUT_CACHE=0
export RAYON_NUM_THREADS=2 GOMAXPROCS=2
export ORCA_BUILD_COMMIT="$(git rev-parse HEAD)"
[[ "$(uname -sm)" == 'Darwin x86_64' && -z "$(git status --porcelain)" ]] || { echo 'Requires clean Intel Mac checkout'; exit 1; }
version="$(node -p "require('./package.json').version")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
release="$(git rev-parse "v$version^{commit}")"
git merge-base --is-ancestor "$release" HEAD
[[ "$(gh api "repos/stablyai/orca/commits/v$version" --jq .sha)" == "$release" ]]
cache="$HOME/.cache/orca-fork/$version"
mkdir -p "$cache"
destination="$cache/$ORCA_BUILD_COMMIT"
export ORCA_UPSTREAM_APP="$cache/upstream/Orca.app"
if [[ ! -e "$ORCA_UPSTREAM_APP" ]]; then
  asset="Orca-$version-mac.zip"
  digest="$(gh api "repos/stablyai/orca/releases/tags/v$version" | jq -er --arg file "$asset" '.assets[]|select(.name==$file)|.digest')"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
  if [[ ! -f "$cache/$asset" ]]; then
    gh release download "v$version" --repo stablyai/orca --pattern "$asset" --dir "$cache"
  fi
  [[ "sha256:$(shasum -a 256 "$cache/$asset" | cut -d' ' -f1)" == "$digest" ]]
  ditto -x -k "$cache/$asset" "$cache/upstream"
fi
[[ ! -e "$destination" && ! -L "$destination" && ! -e out/orcad-template && ! -e out/main/primary-profile.cjs && ! -e config/.mderk.local.cjs ]] || { echo "Existing build output; inspect before retrying."; exit 1; }
git apply --check .local/mderk/voice-isolated.patch
node .local/mderk/mac-prepare.cjs
tempdir="$(mktemp -d "$PWD/.local/mderk/work.XXXXXXXX")"
export MDERK_OUTPUT="$tempdir/package"
patched=0
cleanup() {
  if ((patched)); then git apply -R .local/mderk/voice-isolated.patch; fi
  if [[ -e out/orcad-template ]]; then mv out/orcad-template "$tempdir/"; fi
  if [[ -e out/main/primary-profile.cjs ]]; then mv out/main/primary-profile.cjs "$tempdir/"; fi
  if [[ -e config/.mderk.local.cjs ]]; then mv config/.mderk.local.cjs "$tempdir/"; fi
}
trap cleanup EXIT
nice -n 10 pnpm run build:native
[[ -x "native/menu-bar-macos/.build/release/Orca Menu Bar.app/Contents/MacOS/orca-menu-bar" ]]
git apply .local/mderk/voice-isolated.patch
patched=1
node fork/mac/channel-overlay.mjs
nice -n 10 pnpm run build:desktop:assets
node fork/mac/channel-overlay.mjs --restore
git apply -R .local/mderk/voice-isolated.patch
patched=0
[[ "$(git rev-parse HEAD)" == "$ORCA_BUILD_COMMIT" ]]
git diff --exit-code HEAD -- .
cp -cR "$ORCA_UPSTREAM_APP/Contents/Resources/orcad-template" out/orcad-template
nice -n 10 pnpm exec electron-builder --config .local/mderk/mac.cjs --mac --x64 --dir --publish never
zsh .local/mderk/mac-sign.zsh
node .local/mderk/mac-verify-update.cjs
[[ ! -e "$destination" && ! -L "$destination" ]]
mv "$MDERK_OUTPUT" "$destination"
printf 'Prepared %s at %s. No install or restart.\n' "$version" "$destination"
