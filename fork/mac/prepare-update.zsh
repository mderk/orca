#!/bin/zsh
set -euo pipefail
umask 077
cd "${0:A:h}/../.."
source .local/mderk/env.zsh
export RAYON_NUM_THREADS=2 GOMAXPROCS=2 ORCA_BACKGROUND_LAUNCH=1
root=$PWD
rev="$(git rev-parse --verify "${1:-integration}^{commit}")"
cache="$HOME/.cache/orca-fork"
mkdir -p "$cache"
work="$(mktemp -d "$cache/source.XXXXXXXX")"
trap 'if [[ -d "$work" && "$work" == "$cache"/source.???????? ]]; then /usr/local/bin/python3 -I -c "import shutil,sys;shutil.rmtree(sys.argv[1])" "$work"; fi' EXIT
git clone --quiet --no-checkout --local -- "$root" "$work"
cd "$work"
git switch --quiet --detach "$rev"
printf '\n/.local/mderk/\n' >> .git/info/exclude
mkdir -p .local/mderk
for f in env.zsh build-in-checkout.zsh mac-prepare.cjs mac-template.cjs mac-verify-update.cjs mac.cjs primary-profile.cjs mac-sign.zsh voice-isolated.patch; do
  if [[ "$f" == env.zsh ]]; then
    cp "$root/.local/mderk/$f" .local/mderk/
  else
    cp "fork/mac/$f" .local/mderk/
  fi
done
ln -s "$root/.local/mderk/toolchain" .local/mderk/toolchain
git apply --check .local/mderk/voice-isolated.patch
[[ "$(git rev-parse HEAD)" == "$rev" ]]
if [[ "${2:-}" == '--verify-source' ]]; then
  git apply .local/mderk/voice-isolated.patch
  git apply -R .local/mderk/voice-isolated.patch
  git diff --exit-code HEAD
  echo "Source and isolated voice overlay OK $rev"
  exit 0
fi
pnpm install --frozen-lockfile
(cd mobile && pnpm install --frozen-lockfile)
zsh .local/mderk/build-in-checkout.zsh
