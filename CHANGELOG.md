# Changelog

Формат основан на Keep a Changelog; версии соответствуют git-тегам `vX.Y.Z`.
GitHub Releases создаются автоматически workflow `.github/workflows/release.yml` при push тега `v*`.

## [0.1.0] — 2027-01-02

### Добавлено
- Блочный офлайн-редактор заметок: Markdown-блоки, `/`-меню, теги, комментарии, свойства страницы, поиск и замена, история версий, снапшоты.
- Канвас и доски: рисование, фигуры, слои, стикеры, коннекторы, undo/redo, экспорт PNG/SVG.
- Базы данных v2: relation/lookup/formula/rating/progress, представления, CSV-импорт/экспорт, встраивания `.base` и кросс-базовые lookup.
- Синхронизация WebDAV с 3-way merge и диалогом конфликтов; локальное хранилище и папка-vault в Electron.
- ИИ-помощник с потоковым SSE-чатом, режимами Write/Review и принятием правок по одной.
- Плагины 2.0: загрузка из vault, права, менеджер плагинов, `/`-пункты и темы.
- Сниппеты: библиотека, редактор в приложении, `/`-меню, плейсхолдеры.
- Автономный HTML-экспорт, печать/PDF с пагинацией, PWA.
- Приватность: app-lock/PIN, тревожный PIN, шифрованный бэкап, `safeStorage` в Electron, Android `FLAG_SECURE`.
- Электрон-оболочка: меню, трей, watcher vault, безопасное хранение секретов.
- Android Capacitor: шаринг текста, lifecycle-события, `FLAG_SECURE`.
- i18n (RU/EN), a11y-хелперы, темы/токены, motion-система, инструменты (корзина, быстрый захват, импорт/экспорт, напоминания, шифрование заметок, презентации).
- CI (`ci.yml`) и release-workflow (`release.yml`) с артефактами: `itsnotes.html`, `itsnotes-pwa.zip`, `itsnotes-electron-win-x64.zip`, `itsnotes-android-debug.apk` (при доступности Android SDK).
- E2E-каркас Playwright + axe-аудит (`npm run e2e`).

[0.1.0]: https://github.com/ItsLiventsev/workspace/releases/tag/v0.1.0
