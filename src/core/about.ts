import { tr } from './i18n';
/** Юридическая информация и сведения о приложении для раздела «О программе и право». */

export const APP_NAME = 'itsnotes';

export const LICENSE_NAME = 'MIT License';

export const LICENSE_TEXT = `MIT License

Copyright (c) 2027 ItsLiventsev

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

export interface ThirdPartyComponent {
  name: string;
  license: string;
  purpose: string;
}

export const THIRD_PARTY_COMPONENTS: readonly ThirdPartyComponent[] = [
  { name: 'Preact', license: 'MIT', purpose: tr("рендеринг интерфейса") },
  { name: 'Electron', license: 'MIT', purpose: tr("настольная оболочка (Windows)") },
  { name: 'Capacitor', license: 'MIT', purpose: tr("сборка Android") },
  { name: 'esbuild', license: 'MIT', purpose: tr("сборка (только во время разработки)") },
  { name: 'Golos Text', license: 'SIL Open Font License 1.1', purpose: tr("шрифт интерфейса") },
  { name: 'Unbounded', license: 'SIL Open Font License 1.1', purpose: tr("акцидентный шрифт") },
  { name: 'JetBrains Mono', license: 'SIL Open Font License 1.1', purpose: tr("моноширинный шрифт") },
];

export const PRIVACY_POLICY: readonly string[] = [
  tr("Заметки, страницы, базы, рисунки и настройки хранятся локально: в localStorage браузера, в выбранной папке-vault (Electron) или на указанном вами WebDAV-сервере."),
  tr("Приложение не собирает телеметрию, аналитику и не отправляет данные на серверы разработчика."),
  tr("Запросы к ИИ-помощнику уходят напрямую на выбранный вами провайдер или локальный Ollama; ключ хранится в защищённом хранилище ОС (Electron safeStorage), а в веб-версии — только в памяти страницы."),
  tr("Пароль WebDAV хранится в защищённом хранилище ОС (Electron safeStorage), в веб-версии — только в памяти страницы, и не записывается в localStorage."),
  tr("Проверка обновлений обращается к GitHub Releases API и передаёт только User-Agent и версию приложения; при выключенной проверке сетевые запросы не выполняются."),
  tr("Данные можно экспортировать (Markdown/ZIP/HTML/JSON) и удалить локально в любой момент."),
];

export interface AboutInfo {
  name: string;
  version: string;
  license: string;
  licenseText: string;
  components: readonly ThirdPartyComponent[];
  privacy: readonly string[];
}

export function aboutInfo(version: string): AboutInfo {
  return {
    name: APP_NAME,
    version: version || '0.0.0',
    license: LICENSE_NAME,
    licenseText: LICENSE_TEXT,
    components: THIRD_PARTY_COMPONENTS,
    privacy: PRIVACY_POLICY,
  };
}