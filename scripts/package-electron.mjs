// Упаковка переносной Electron-сборки itsnotes из установленного node_modules/electron.
// Используется локально (npm run package:electron) и в release-workflow CI.
//
// Результат: out/itsnotes-electron-<platform>-<arch>/ (папка с исполняемым файлом и resources/app).
// Архивацию в ZIP выполняет CI/пользователь вручную.

import { access, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));

const platform = process.platform;
const arch = process.arch;
const platformLabel = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : platform;

const electronDir = path.join(ROOT, 'node_modules', 'electron');
const electronDist = path.join(electronDir, 'dist');
try {
  await access(electronDist);
} catch {
  // Electron 45+ не скачивает бинарник в postinstall — запускаем установщик явно.
  const installer = path.join(electronDir, 'install.js');
  try {
    await access(installer);
  } catch {
    throw new Error('Electron не установлен: выполните npm install перед упаковкой');
  }
  console.log('Бинарник Electron не найден — загружаю...');
  const result = spawnSync(process.execPath, [installer], { cwd: electronDir, stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error('Не удалось загрузить бинарник Electron: запустите npx install-electron');
  }
  try {
    await access(electronDist);
  } catch {
    throw new Error('Electron установлен не полностью: отсутствует node_modules/electron/dist');
  }
}

const outRoot = path.join(ROOT, 'out');
const outDir = path.join(outRoot, `itsnotes-electron-${platformLabel}-${arch}`);
await mkdir(outRoot, { recursive: true });
await rm(outDir, { recursive: true, force: true });

// Копируем рантайм Electron.
await cp(electronDist, outDir, { recursive: true });

// Переименовываем исполняемый файл.
if (platform === 'win32') {
  await rename(path.join(outDir, 'electron.exe'), path.join(outDir, 'itsnotes.exe'));
} else if (platform === 'darwin') {
  const appDir = path.join(outDir, 'Electron.app');
  const target = path.join(outDir, 'itsnotes.app');
  try {
    await rename(appDir, target);
  } catch {
    /* структура рантайма может отличаться */
  }
} else {
  try {
    await rename(path.join(outDir, 'electron'), path.join(outDir, 'itsnotes'));
  } catch {
    /* ignore */
  }
}

// Загружаем приложение в resources/app.
const resourcesDir = path.join(outDir, 'resources');
const appDir = path.join(resourcesDir, 'app');
await rm(path.join(resourcesDir, 'default_app.asar'), { force: true }).catch(() => {});
await mkdir(path.join(appDir, 'dist'), { recursive: true });
await cp(path.join(ROOT, 'electron'), path.join(appDir, 'electron'), { recursive: true });
await cp(path.join(ROOT, 'dist'), path.join(appDir, 'dist'), { recursive: true });
await cp(path.join(ROOT, 'LICENSE'), path.join(appDir, 'LICENSE')).catch(() => {});

const appPackage = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  main: 'electron/main.cjs',
  author: pkg.author,
  license: pkg.license,
};
await writeFile(path.join(appDir, 'package.json'), JSON.stringify(appPackage, null, 2), 'utf8');

console.log(`Electron portable готов: ${outDir}`);
