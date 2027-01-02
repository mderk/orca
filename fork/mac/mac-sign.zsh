set -eu
app="$MDERK_OUTPUT/mac/$FORK_DISPLAY_NAME.app"
[[ -d "$app" && "$CSC_NAME" == '-' && "$ORCA_COMPUTER_MACOS_SIGN_IDENTITY" == '-' ]]
[[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" == io.github.mderk.orca ]]
for f in "$app"/Contents/Frameworks/*.framework; do
  codesign --force --deep --sign - --timestamp=none "$f"
done
for f in "$app"/Contents/Frameworks/*.app; do
  codesign --force --sign - --timestamp=none "$f"
done
codesign --force --sign - --timestamp=none --entitlements resources/build/entitlements.mac.plist "$app"
codesign --verify --deep --strict --verbose=1 "$app"
codesign --display --verbose=2 "$app" 2>&1 | grep -E '^(Identifier|Signature|TeamIdentifier)='
