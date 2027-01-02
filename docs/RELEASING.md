# Релизы и пакеты

## Что собирается

| Артефакт | Как собирается | Где появляется |
|---|---|---|
| `itsnotes.html` | `npm run build` | `dist/itsnotes.html`, вложения GitHub Release |
| `itsnotes-pwa.zip` | содержимое `dist/` | вложения GitHub Release |
| `itsnotes-electron-win-x64.zip` | `npm run package:electron` + ZIP | вложения GitHub Release |
| `itsnotes-android-debug.apk` | `npx cap sync android` + Gradle `assembleDebug` | вложения GitHub Release (если сборка Android прошла) |

## Автоматический релиз

1. Убедитесь, что `version` в `package.json` соответствует тегу (например, `0.1.0` ↔ `v0.1.0`).
2. Обновите `CHANGELOG.md`.
3. Закоммитьте изменения и запушьте `main`.
4. Создайте и запушьте тег:

```powershell
git tag v0.1.0
git push origin main
git push origin v0.1.0
```

Push тега `v*` запускает `.github/workflows/release.yml`:
- `web` — typecheck, тесты, сборка, PWA-архив;
- `windows` — сборка и упаковка переносного Electron (скрипт сам загружает бинарник Electron, если `node_modules/electron/dist` ещё нет);
- `android` — сборка debug APK на Node 24 (job помечен `continue-on-error`);
- `release` — прикрепляет доступные артефакты к GitHub Release и генерирует release notes.

`workflow_dispatch` позволяет запустить сборку вручную; если указать вход `tag` (например, `v0.1.0`), release-job обновит существующий релиз этим тегом. Без `tag` релиз не создаётся.

## Локальная проверка

```powershell
npm ci
npm run verify          # typecheck + тесты + build
npm run package:electron
Get-ChildItem out\itsnotes-electron-win-x64
```

E2E:

```powershell
npm run build
npx playwright install chromium   # один раз
npm run e2e
# или локально без скачивания Chromium:
$env:PLAYWRIGHT_CHANNEL = "msedge"
npm run e2e
```

## Требования к репозиторию

- В настройках GitHub Actions разрешить `Read and write permissions` для `GITHUB_TOKEN` (или политика репозитория должна разрешать `contents: write`, указанное в workflow).
- Для Android-сборки в раннере ставятся Node 24, JDK 21 и Android SDK (`platforms;android-37.0`, `build-tools;36.0.0`); если версии SDK поменяются, обновите шаг `Install Android SDK components` в `release.yml`.
- Обновление приложения — только проверка GitHub Releases (`src/core/updater.ts`) и ссылка на релиз; автоустановка не реализуется.
