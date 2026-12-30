#!/bin/zsh
set -euo pipefail
umask 077
cd "${0:A:h}/../.."
source .local/mderk/env.zsh
export ORCA_BACKGROUND_LAUNCH=1 CI=1 EXPO_NO_TELEMETRY=1 RAYON_NUM_THREADS=2 GOMAXPROCS=2 CMAKE_BUILD_PARALLEL_LEVEL=2
root=$PWD
rev="$(git rev-parse --verify "${1:-integration}^{commit}")"
git merge-base --is-ancestor "$rev" integration
code="${2:?Provide the next Android versionCode}"
[[ "$code" =~ ^[1-9][0-9]{1,8}$ ]]
output="$HOME/.cache/orca-fork/android"
mkdir -p "$output"
apk="$output/Orca-0.1.$code.apk"
[[ ! -e "$apk" ]]
work="$(mktemp -d "$output/build.XXXXXXXX")"
trap 'if [[ -d "$work" && "$work" == "$output"/build.???????? ]]; then /usr/local/bin/python3 -I -c "import shutil,sys;shutil.rmtree(sys.argv[1])" "$work"; fi' EXIT
git clone --quiet --no-checkout --local -- "$root" "$work"
cd "$work"
git switch --quiet --detach "$rev"
pnpm install --frozen-lockfile
cd mobile
pnpm install --frozen-lockfile
export NODE_ENV=production
node ../fork/android/prepare.mjs "$code"
pnpm exec expo prebuild --platform android --no-install
cd android
grep -q "applicationId 'io.github.mderk.orca'" app/build.gradle
nice -n 10 ./gradlew :app:assembleRelease --max-workers=2 -PreactNativeArchitectures=arm64-v8a,x86_64 \
  -Dorg.gradle.jvmargs="-Xmx4096m -XX:MaxMetaspaceSize=768m" --console=plain
cd "$root"
/usr/local/bin/python3 -I fork/android/sign.py "$work/mobile/android/app/build/outputs/apk/release/app-release.apk" "$apk"
shasum -a 256 "$apk"
