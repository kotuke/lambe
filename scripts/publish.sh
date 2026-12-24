#!/bin/bash
# Выпускает текущую версию: сборка и заверение у Apple, GitHub, Chrome Web Store.
# Прерванный выпуск можно запустить ещё раз: готовые шаги пропускаются.
set -euo pipefail
cd "$(dirname "$0")/.."
fail() { echo "$1" >&2; exit 1; }

version=$(plutil -extract version raw -o - extension/chrome-manifest.json)
[ "$(plutil -extract version raw -o - extension/manifest.json)" = "$version" ] || fail "Версии в manifest.json и chrome-manifest.json разные."
[ "$(plutil -extract version raw -o - "app/Lambe iOS Extension/manifest.json")" = "$version" ] || fail "Версия в manifest.json для iOS не $version."
[ "$(grep -o '"MARKETING_VERSION": "[^"]*"' app/Lambe.xcodeproj/project.xcproj | sort -u)" = "\"MARKETING_VERSION\": \"$version\"" ] \
  || fail "Версия приложения в project.xcproj не $version."
notes=$(awk -v head="## $version" '$0 == head { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md)
[ -n "${notes//[[:space:]]/}" ] || fail "В CHANGELOG.md нет раздела $version."
[ -z "$(git status --porcelain)" ] || fail "Есть незакоммиченные правки."
git fetch -q origin main --tags
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || fail "Выпускать нужно с последней версии main."

if gh release view "v$version" >/dev/null 2>&1; then
  echo "Выпуск $version на GitHub уже есть."
  git diff --quiet "v$version" -- extension || fail "После выпуска $version расширение изменилось. Поднимите версию."
else
  node --test test/markup.test.mjs test/phrases.test.mjs test/store.test.mjs test/appcast.test.mjs >/dev/null || fail "Тесты не прошли: node --test test/markup.test.mjs test/phrases.test.mjs test/store.test.mjs test/appcast.test.mjs"
  node test/chrome.mjs || fail "Проверка в Chrome не прошла."
  NOTARY_PROFILE="${NOTARY_PROFILE:-kotuke-notary}" scripts/release.sh
  # Отсюда установленные приложения узнают о новой версии.
  node scripts/appcast.mjs "build/release/Lambe-$version.dmg" > build/release/appcast.xml
  gh release create "v$version" "build/release/Lambe-$version.dmg" build/release/appcast.xml --target "$(git rev-parse HEAD)" --title "Lambe $version" --notes "$notes

**Установка:** скачайте \`Lambe-$version.dmg\` и перетащите Lambe в «Программы» (Applications). Нужны Mac с Apple Silicon и macOS 15.4 или новее."
  git fetch -q origin --tags
fi

if [ -f store/account.json ]; then
  node store/publish.mjs "$@"
else
  echo "Chrome Web Store пропущен: нет store/account.json."
fi
