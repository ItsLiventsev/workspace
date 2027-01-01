# itsnotes

Заметки, сканы и рисунки от руки — в одном приложении. Ваши данные — открытые `.md`-файлы в вашей папке; синхронизация — через Яндекс.Диск / Google Диск или WebDAV.

## Статус

- **WP1 — скелет** — готов (2027-01-01)
- Дальше: WP2 блочный редактор → WP3 канвас → WP4 стор `.md` → WP5 поиск/темы/навигация → WP6 экспорт/снапшоты → WP7 WebDAV → WP8 Electron → WP9 Android

ТЗ: [docs/TZ.md](docs/TZ.md)

## Быстрый старт

```powershell
npm install
npm run build          # → dist/itsnotes.html (один файл, открывается в браузере)
npm run dev            # watch-сборка при изменении src/
npm test               # vitest
npm run typecheck      # tsc --noEmit
```

Сборка — `node build.mjs`: esbuild собирает `src/main.tsx` в IIFE, CSS и шрифты (dataurl) встраиваются в один HTML.

## Структура

```
src/
  index.html          — HTML-шаблон (маркеры /*__CSS__*/, /*__JS__*/, <!--FAVICON-->)
  main.tsx            — точка входа (Preact render)
  app.tsx             — стартовая страница + переключатель темы
  favicon.svg         — иконка «its» надстрочным + «n»
  core/
    theme.ts          — типы/логика темы (light/dark/system)
    theme.test.ts     — тесты
  styles/
    tokens.css        — дизайн-токены (design-code.json), светлая/тёмная
    app.css           — стили стартовой страницы
  assets/fonts/       — Golos Text, Unbounded, JetBrains Mono (woff2)
build.mjs             — сборка в один HTML
docs/TZ.md            — техническое задание
```

## Решения (из ТЗ §10)

| Тема | Решение |
|---|---|
| Формат | гибрид: HTML-ядро + открытые `.md`-файлы в папке-сторежке |
| Оболочки записи | Electron (Windows), Capacitor (Android), браузер — fallback |
| Тема | светлая/тёмная/системная в настройках |
| Иконка | favicon: «its» надстрочным + «n» |
| Стек | TypeScript + Preact + esbuild, без CDN |
