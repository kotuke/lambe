#!/bin/bash
# Собирает Lambe для других Mac: build/release/Lambe-<версия>.dmg.
# NOTARY_PROFILE=<профиль notarytool> scripts/release.sh — ещё и заверяет у Apple.
# Без NOTARY_PROFILE получается проба: на чужом Mac macOS её заблокирует.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/build/release"
rm -rf "$out"
mkdir -p "$out/dmg"

# Только Apple Silicon: на Intel перевод не проверялся.
# Xcode всегда регистрирует собранное приложение в системе. Будь внутри расширение, Safari принял бы его
# за установленное, а после сборки стёр бы разрешения и данные настоящего. Поэтому вкладываем расширение сами.
xcodebuild -project app/Lambe.xcodeproj -scheme Lambe -configuration Release -derivedDataPath "$out/derived" \
  ARCHS=arm64 CODE_SIGN_STYLE=Manual "CODE_SIGN_IDENTITY=Developer ID Application" \
  CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO OTHER_CODE_SIGN_FLAGS=--timestamp \
  "EXCLUDED_SOURCE_FILE_NAMES=*.appex" build > "$out/build.log" 2>&1 \
  || { grep -E 'error:' "$out/build.log"; exit 1; }

built="$out/derived/Build/Products/Release/Lambe.app"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$built" || true
app="$out/dmg/Lambe.app"
mv "$built" "$app"
mkdir -p "$app/Contents/PlugIns"
mv "$out/derived/Build/Products/Release/Lambe Extension.appex" "$app/Contents/PlugIns/"

# Xcode подписывает только саму Sparkle. Программы внутри неё подписываем сами, начиная с самых вложенных: иначе внешняя подпись станет недействительной.
sign() { codesign --force --sign "Developer ID Application" --options runtime --timestamp "$@"; }
sparkle="$app/Contents/Frameworks/Sparkle.framework"
sign "$sparkle/Versions/B/XPCServices/Installer.xpc"
sign "$sparkle/Versions/B/Autoupdate"
sign "$sparkle/Versions/B/Updater.app"
sign "$sparkle"
sign --preserve-metadata=entitlements,identifier "$app"
codesign --verify --deep --strict "$app"
version=$(defaults read "$app/Contents/Info" CFBundleShortVersionString)
dmg="$out/Lambe-$version.dmg"

notarize() { xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --wait; }

if [ -n "${NOTARY_PROFILE:-}" ]; then
  # Приложение заверяем отдельно: тогда оно открывается и без сети после копирования из образа.
  ditto -c -k --keepParent "$app" "$out/app.zip"
  notarize "$out/app.zip"
  xcrun stapler staple "$app"
fi

ln -s /Applications "$out/dmg/Applications"
hdiutil create -quiet -volname Lambe -srcfolder "$out/dmg" -format UDZO "$dmg"
codesign --sign "Developer ID Application" --timestamp "$dmg"

if [ -n "${NOTARY_PROFILE:-}" ]; then
  notarize "$dmg"
  xcrun stapler staple "$dmg"
  spctl -a -vv "$app"
  spctl -a -vv -t open --context context:primary-signature "$dmg"
fi
echo "$dmg"
