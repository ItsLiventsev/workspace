const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  Menu,
  Tray,
  safeStorage,
  session,
  shell,
  screen,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { buildAppMenu, buildTrayMenu, createAppIcon } = require('./menu.cjs');
const {
  normalizeVaultRoot,
  resolveInsideRoot,
  isSameRoot,
  normalizeSecretKey,
  writeFileAtomic,
} = require('./security.cjs');

const APP_ID = 'ru.itsliventsev.itsnotes';
const WATCH_DEBOUNCE_MS = 300;
const WINDOW_SAVE_DEBOUNCE_MS = 250;
const MIN_WINDOW_WIDTH = 720;
const MIN_WINDOW_HEIGHT = 480;

let win = null;
let tray = null;
let isQuitting = false;

let vaultWatcher = null;
let vaultRoot = null;
let pendingWatchFiles = new Set();
let pendingWatchUnknown = false;
let watchTimer = null;

let saveWindowTimer = null;

// ——— Файлы состояния в userData ———

function userDataFile(name) {
  return path.join(app.getPath('userData'), name);
}

function windowStateFile() {
  return userDataFile('window-state.json');
}

function vaultStateFile() {
  return userDataFile('vault.json');
}

function secretsFile() {
  return userDataFile('secrets.json');
}

function readJsonSafe(file) {
  try {
    const raw = fsSync.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeJsonSafe(file, data, mode) {
  try {
    fsSync.mkdirSync(path.dirname(file), { recursive: true });
    fsSync.writeFileSync(
      file,
      JSON.stringify(data, null, 2),
      mode ? { encoding: 'utf8', mode } : 'utf8',
    );
    return true;
  } catch (err) {
    console.error('itsnotes: state write failed', err && err.code ? err.code : 'unknown');
    return false;
  }
}

// ——— Геометрия окна ———

function loadWindowState() {
  const state = {
    width: 1200,
    height: 820,
    maximized: false,
  };
  const raw = readJsonSafe(windowStateFile());
  if (!raw) return state;
  if (Number.isFinite(raw.width)) state.width = Math.max(MIN_WINDOW_WIDTH, Math.round(raw.width));
  if (Number.isFinite(raw.height)) state.height = Math.max(MIN_WINDOW_HEIGHT, Math.round(raw.height));
  if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
    state.x = Math.round(raw.x);
    state.y = Math.round(raw.y);
  }
  state.maximized = raw.maximized === true;
  return state;
}

function isWindowStateVisible(state) {
  if (!Number.isFinite(state.x) || !Number.isFinite(state.y)) return false;
  try {
    return screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      const margin = 80;
      return (
        state.x + state.width > area.x + margin &&
        state.x < area.x + area.width - margin &&
        state.y + state.height > area.y + margin &&
        state.y < area.y + area.height - margin
      );
    });
  } catch {
    return false;
  }
}

function clampWindowSizeToDisplay(state) {
  try {
    const work = screen.getPrimaryDisplay().workAreaSize;
    state.width = Math.min(state.width, Math.max(MIN_WINDOW_WIDTH, work.width));
    state.height = Math.min(state.height, Math.max(MIN_WINDOW_HEIGHT, work.height));
  } catch {
    /* экран ещё недоступен — оставляем как есть */
  }
}

function captureWindowState() {
  if (!win || win.isDestroyed() || win.isMinimized()) return null;
  const maximized = win.isMaximized();
  const bounds = maximized ? win.getNormalBounds() : win.getBounds();
  if (!bounds || !bounds.width || !bounds.height) return null;
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    maximized,
  };
}

function saveWindowState() {
  if (saveWindowTimer) {
    clearTimeout(saveWindowTimer);
    saveWindowTimer = null;
  }
  const state = captureWindowState();
  if (state) writeJsonSafe(windowStateFile(), state);
}

function scheduleSaveWindowState() {
  if (saveWindowTimer) clearTimeout(saveWindowTimer);
  saveWindowTimer = setTimeout(() => {
    saveWindowTimer = null;
    saveWindowState();
  }, WINDOW_SAVE_DEBOUNCE_MS);
}

// ——— Безопасное открытие внешних ссылок ———

function openExternalSafe(url) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    shell.openExternal(url).catch(() => {
      /* внешний браузер недоступен — молча пропускаем */
    });
  }
}

// ——— Разрешения Electron (P2-9) ———
// Приложение не использует камеру, микрофон, геолокацию и веб-уведомления
// (getUserMedia/Notification/geolocation в renderer отсутствуют), поэтому все
// запросы разрешений по умолчанию отклоняются. Исключение — буфер обмена:
// renderer использует navigator.clipboard.readText/writeText.
const ALLOWED_PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write']);

function configurePermissions() {
  try {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission));
    });
  } catch (err) {
    console.warn(
      'itsnotes: permission request handler failed',
      err && err.message ? err.message : 'error',
    );
  }
}

// ——— Окно ———

function createWindow() {
  const saved = loadWindowState();
  clampWindowSizeToDisplay(saved);

  const options = {
    width: saved.width,
    height: saved.height,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    backgroundColor: '#ffffff',
    autoHideMenuBar: false,
    show: false,
    icon: createAppIcon(64),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  };
  if (isWindowStateVisible(saved)) {
    options.x = saved.x;
    options.y = saved.y;
  }

  win = new BrowserWindow(options);

  if (saved.maximized) win.maximize();

  win.once('ready-to-show', () => {
    if (win && !win.isDestroyed()) win.show();
  });
  win.once('closed', () => {
    win = null;
  });

  win.on('resize', scheduleSaveWindowState);
  win.on('move', scheduleSaveWindowState);
  win.on('maximize', scheduleSaveWindowState);
  win.on('unmaximize', scheduleSaveWindowState);

  // Закрытие окна прячет его в трей; реальный выход — через меню «Выход»/трей.
  win.on('close', (event) => {
    saveWindowState();
    if (!isQuitting && tray) {
      event.preventDefault();
      win.hide();
      updateTrayMenu();
    }
  });
  win.on('show', updateTrayMenu);
  win.on('hide', updateTrayMenu);

  // Безопасность: не пускаем навигацию наружу и новые окна, внешние ссылки — в браузер.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const current = win && !win.isDestroyed() ? win.webContents.getURL() : '';
    if (url !== current) {
      event.preventDefault();
      openExternalSafe(url);
    }
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  // F12 — инструменты разработчика, F5 — перезагрузка интерфейса.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') {
      event.preventDefault();
      if (win && !win.isDestroyed()) win.webContents.toggleDevTools();
    } else if (input.key === 'F5') {
      event.preventDefault();
      if (win && !win.isDestroyed()) win.webContents.reload();
    }
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'itsnotes.html'));
  updateTrayMenu();
}

function showMainWindow() {
  if (!win || win.isDestroyed()) {
    if (app.isReady()) createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  updateTrayMenu();
}

function hideMainWindow() {
  if (win && !win.isDestroyed()) {
    win.hide();
    updateTrayMenu();
  }
}

function toggleMainWindow() {
  if (!win || win.isDestroyed()) {
    showMainWindow();
    return;
  }
  if (win.isVisible() && !win.isMinimized()) hideMainWindow();
  else showMainWindow();
}

function quitApp() {
  isQuitting = true;
  app.quit();
}

// ——— Трей ———

function isMainWindowVisible() {
  return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized());
}

function trayMenuOptions() {
  return {
    isWindowVisible: isMainWindowVisible,
    toggleWindow: toggleMainWindow,
    openVault: () => {
      void chooseVaultFolder();
    },
    quit: quitApp,
  };
}

function createTray() {
  try {
    const icon = createAppIcon(16);
    if (!icon || icon.isEmpty()) return;
    tray = new Tray(icon);
    tray.setToolTip('itsnotes — заметки');
    tray.setContextMenu(buildTrayMenu(trayMenuOptions()));
    tray.on('click', toggleMainWindow);
  } catch (err) {
    console.error('itsnotes: tray init failed', err && err.message ? err.message : 'error');
    tray = null;
  }
}

function updateTrayMenu() {
  if (!tray) return;
  try {
    tray.setContextMenu(buildTrayMenu(trayMenuOptions()));
  } catch {
    /* трей уже уничтожен */
  }
}

// ——— Команды меню в renderer ———

function sendMenuAction(action, payload) {
  if (!win || win.isDestroyed()) return;
  const message = payload === undefined ? { action } : { action, payload };
  win.webContents.send('itsnotes:menuAction', message);
}

// ——— Папка-vault и наблюдатель за файлами ———

function isDirectory(dir) {
  try {
    return fsSync.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function readPersistedVaultRoot() {
  const raw = readJsonSafe(vaultStateFile());
  return raw && typeof raw.root === 'string' ? normalizeVaultRoot(raw.root) : null;
}

function hasPersistedVaultState() {
  const raw = readJsonSafe(vaultStateFile());
  return !!(raw && typeof raw.root === 'string' && raw.root.trim());
}

function persistVaultRoot(root) {
  if (root) {
    writeJsonSafe(vaultStateFile(), { root });
    return;
  }
  try {
    fsSync.rmSync(vaultStateFile(), { force: true });
  } catch {
    /* файла нет — и не надо */
  }
}

function isIgnoredWatchPath(rel) {
  if (!rel) return false;
  const base = rel.split('/').pop() || '';
  if (base.startsWith('~$') || base.startsWith('.#') || base.endsWith('~')) return true;
  if (/\.(tmp|swp|swx|part|crdownload)$/i.test(base)) return true;
  if (/(^|\/)(\.git|node_modules)(\/|$)/i.test(rel)) return true;
  return false;
}

function stopVaultWatcher() {
  if (watchTimer) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
  pendingWatchFiles.clear();
  pendingWatchUnknown = false;
  if (vaultWatcher) {
    try {
      vaultWatcher.close();
    } catch {
      /* уже закрыт */
    }
    vaultWatcher = null;
  }
}

function scheduleVaultChange() {
  if (watchTimer) clearTimeout(watchTimer);
  watchTimer = setTimeout(flushVaultChange, WATCH_DEBOUNCE_MS);
}

function flushVaultChange() {
  watchTimer = null;
  if (!pendingWatchFiles.size && !pendingWatchUnknown) return;
  const files = Array.from(pendingWatchFiles).sort();
  const unknown = pendingWatchUnknown;
  pendingWatchFiles.clear();
  pendingWatchUnknown = false;
  if (!win || win.isDestroyed()) return;
  const payload = unknown ? { files, at: Date.now(), unknown: true } : { files, at: Date.now() };
  win.webContents.send('itsnotes:vaultChanged', payload);
}

function startVaultWatcher(root) {
  stopVaultWatcher();
  if (!root) return false;
  let watcher;
  try {
    watcher = fsSync.watch(root, { recursive: true }, (_eventType, filename) => {
      if (filename) {
        const rel = String(filename).replace(/\\/g, '/');
        if (!isIgnoredWatchPath(rel)) pendingWatchFiles.add(rel);
      } else {
        pendingWatchUnknown = true;
      }
      scheduleVaultChange();
    });
  } catch (err) {
    console.error('itsnotes: vault watch failed', err && err.code ? err.code : 'unknown');
    return false;
  }
  watcher.on('error', (err) => {
    console.error('itsnotes: vault watcher error', err && err.code ? err.code : 'unknown');
    if (vaultWatcher === watcher) stopVaultWatcher();
  });
  vaultWatcher = watcher;
  return true;
}

function setVaultRoot(root) {
  const next = normalizeVaultRoot(root);
  if (!next || !isDirectory(next)) return false;
  vaultRoot = next;
  persistVaultRoot(next);
  return startVaultWatcher(next);
}

// watchVault из renderer: не даём переназначить vault на произвольный путь.
//  - null/'' — только остановить watcher (vaultRoot и vault.json сохраняются);
//  - совпадение с сохранённым vault.json — перезапустить watcher;
//  - vault.json ещё нет, но папка существует — принять (первый запуск/миграция).
function acceptWatchedVaultRoot(root) {
  const next = normalizeVaultRoot(root);
  if (!next || !isDirectory(next)) return false;
  if (hasPersistedVaultState()) {
    const persisted = readPersistedVaultRoot();
    if (!persisted || !isSameRoot(persisted, next)) return false;
    vaultRoot = next;
    return startVaultWatcher(next);
  }
  vaultRoot = next;
  persistVaultRoot(next);
  return startVaultWatcher(next);
}

async function chooseVaultFolder() {
  if (!win || win.isDestroyed()) return null;
  if (!win.isVisible()) showMainWindow();
  const res = await dialog.showOpenDialog(win, {
    title: 'Папка для заметок (vault)',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const root = res.filePaths[0];
  setVaultRoot(root);
  sendMenuAction('open-vault', root);
  return root;
}

async function revealVault() {
  const root = vaultRoot && isDirectory(vaultRoot) ? vaultRoot : readPersistedVaultRoot();
  if (root && isDirectory(root)) {
    try {
      await shell.openPath(root);
      return;
    } catch {
      /* проводник недоступен — покажем подсказку ниже */
    }
  }
  const options = {
    type: 'info',
    title: 'Папка-vault',
    message: 'Папка-vault ещё не выбрана',
    detail: 'Выберите папку для заметок в меню «Файл → Открыть папку-vault…».',
    buttons: ['OK'],
  };
  if (win && !win.isDestroyed()) dialog.showMessageBox(win, options);
  else dialog.showMessageBox(options);
}

// ——— Секреты (safeStorage + fallback в userData) ———
// Ключи нормализуются через normalizeSecretKey из security.cjs.
// Значения секретов никогда не логируются.

let secretEntries = null; // Map<string, { enc: 'safe' | 'plain', data: string }>

function loadSecrets() {
  if (secretEntries) return secretEntries;
  secretEntries = new Map();
  const raw = readJsonSafe(secretsFile());
  const entries = raw && raw.entries && typeof raw.entries === 'object' ? raw.entries : null;
  if (entries) {
    for (const [k, v] of Object.entries(entries)) {
      const key = normalizeSecretKey(k);
      if (!key || !v || typeof v !== 'object') continue;
      const enc = v.enc === 'safe' ? 'safe' : v.enc === 'plain' ? 'plain' : null;
      if (!enc || typeof v.data !== 'string') continue;
      secretEntries.set(key, { enc, data: v.data });
    }
  }
  return secretEntries;
}

function saveSecrets() {
  const entries = {};
  for (const [k, v] of loadSecrets()) entries[k] = v;
  const file = secretsFile();
  const ok = writeJsonSafe(file, { version: 1, entries }, 0o600);
  if (ok) {
    // writeJsonSafe с mode не меняет права уже существующего файла:
    // настраиваем права явно (chmod ограничен на Windows — не страшно).
    try {
      fsSync.chmodSync(file, 0o600);
    } catch {
      /* Windows: chmod может быть недоступен, права по ACL и так привязаны к владельцу */
    }
  }
  return ok;
}

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable() === true;
  } catch {
    return false;
  }
}

function hasAsyncSafeStorage() {
  return (
    typeof safeStorage.encryptStringAsync === 'function' &&
    typeof safeStorage.decryptStringAsync === 'function'
  );
}

async function encryptionAvailableAsync() {
  try {
    if (typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
      return (await safeStorage.isAsyncEncryptionAvailable()) === true;
    }
  } catch {
    /* переходим к синхронной проверке */
  }
  return encryptionAvailable();
}

async function getSecretBackendStatus() {
  let available = false;
  try {
    if (typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
      available = (await safeStorage.isAsyncEncryptionAvailable()) === true;
    } else {
      available = encryptionAvailable();
    }
  } catch {
    available = encryptionAvailable();
  }
  let backend = null;
  try {
    if (typeof safeStorage.getSelectedStorageBackend === 'function') {
      const selected = safeStorage.getSelectedStorageBackend();
      if (typeof selected === 'string' && selected) backend = selected;
    }
  } catch {
    backend = null;
  }
  // basic_text — обычный текст без шифрования ОС, считаем небезопасным.
  const secure = available && backend !== 'basic_text';
  return { available, secure, backend };
}

async function secretGet(key) {
  const k = normalizeSecretKey(key);
  if (!k) return null;
  const entry = loadSecrets().get(k);
  if (!entry) return null;
  if (entry.enc === 'plain') return entry.data;
  const encrypted = Buffer.from(entry.data, 'base64');

  if (hasAsyncSafeStorage()) {
    try {
      const decrypted = await safeStorage.decryptStringAsync(encrypted);
      const text = decrypted && typeof decrypted === 'object' ? decrypted.result : decrypted;
      if (typeof text === 'string') return text;
    } catch {
      /* пробуем синхронный вариант ниже */
    }
  }
  if (!encryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(encrypted);
  } catch {
    console.error('itsnotes: secret decrypt failed');
    return null;
  }
}

async function secretSet(key, value) {
  const k = normalizeSecretKey(key);
  if (!k || typeof value !== 'string') return false;
  let entry = null;
  const available = await encryptionAvailableAsync();

  if (available) {
    if (hasAsyncSafeStorage()) {
      try {
        const encrypted = await safeStorage.encryptStringAsync(value);
        entry = { enc: 'safe', data: encrypted.toString('base64') };
      } catch {
        entry = null;
      }
    }
    if (!entry && encryptionAvailable()) {
      try {
        entry = { enc: 'safe', data: safeStorage.encryptString(value).toString('base64') };
      } catch {
        entry = null;
      }
    }
    if (!entry) {
      console.error('itsnotes: secret encryption failed, using file fallback');
    }
  }
  if (!entry) {
    entry = { enc: 'plain', data: value };
    console.warn(
      'itsnotes: safeStorage недоступен — секреты сохраняются в открытом виде (plaintext) в secrets.json; включите шифрование ОС или не храните чувствительные данные',
    );
  }

  loadSecrets().set(k, entry);
  return saveSecrets();
}

function secretDelete(key) {
  const k = normalizeSecretKey(key);
  if (!k) return false;
  const map = loadSecrets();
  if (!map.has(k)) return true;
  map.delete(k);
  return saveSecrets();
}

// ——— IPC ———

function isTrustedSender(event) {
  if (!win || win.isDestroyed()) return false;
  if (!event || event.sender !== win.webContents) return false;
  try {
    const frameUrl = event.senderFrame && event.senderFrame.url;
    const url = typeof frameUrl === 'string' && frameUrl ? frameUrl : event.sender.getURL();
    return typeof url === 'string' && url.startsWith('file://');
  } catch {
    return false;
  }
}

function handle(channel, fallback, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedSender(event)) return fallback;
    try {
      return await handler(event, ...args);
    } catch (err) {
      console.error(
        `itsnotes: ${channel} failed`,
        err && err.code ? err.code : err && err.message ? err.message : 'error',
      );
      return fallback;
    }
  });
}

// Имя пути для логов: только относительный путь внутри vault, без абсолютных путей.
function safeLogName(target) {
  if (!vaultRoot || !target) return '';
  try {
    const rel = path.relative(vaultRoot, target);
    if (!rel || rel === '.') return '.';
    if (rel.startsWith('..') || path.isAbsolute(rel)) return path.basename(target);
    return rel.split(path.sep).join('/');
  } catch {
    return path.basename(target);
  }
}

handle('itsnotes:chooseFolder', null, async () => {
  if (!win) return null;
  const res = await dialog.showOpenDialog(win, {
    title: 'Папка для заметок (vault)',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const chosen = res.filePaths[0];
  setVaultRoot(chosen);
  const normalized = normalizeVaultRoot(chosen);
  return normalized || chosen;
});

handle('itsnotes:readFile', null, async (_e, filePath) => {
  if (!vaultRoot) return null;
  const target = resolveInsideRoot(vaultRoot, filePath);
  if (!target) return null;
  try {
    return await fs.readFile(target, 'utf8');
  } catch {
    return null;
  }
});

handle('itsnotes:writeFile', false, async (_e, filePath, content) => {
  if (!vaultRoot || typeof content !== 'string') return false;
  const target = resolveInsideRoot(vaultRoot, filePath);
  if (!target) return false;
  try {
    await writeFileAtomic(target, content);
    return true;
  } catch (err) {
    console.error(
      'itsnotes: writeFile failed',
      err && err.code ? err.code : 'unknown',
      safeLogName(target),
    );
    return false;
  }
});

handle('itsnotes:listDir', [], async (_e, dirPath) => {
  if (!vaultRoot) return [];
  const target = resolveInsideRoot(vaultRoot, dirPath);
  if (!target) return [];
  try {
    const items = await fs.readdir(target, { withFileTypes: true });
    const out = [];
    for (const it of items) {
      try {
        const st = await fs.stat(path.join(target, it.name));
        out.push({ name: it.name, isDir: it.isDirectory(), mtime: st.mtimeMs });
      } catch {
        /* пропускаем */
      }
    }
    return out;
  } catch {
    return [];
  }
});

handle('itsnotes:removeFile', false, async (_e, filePath) => {
  if (!vaultRoot) return false;
  const target = resolveInsideRoot(vaultRoot, filePath);
  if (!target) return false;
  if (isSameRoot(target, vaultRoot)) return false;
  try {
    await fs.rm(target, { force: true });
    return true;
  } catch {
    return false;
  }
});

handle('itsnotes:secretGet', null, (_e, key) => secretGet(key));
handle('itsnotes:secretSet', false, (_e, key, value) => secretSet(key, value));
handle('itsnotes:secretDelete', false, (_e, key) => secretDelete(key));
handle('itsnotes:secretBackend', { available: false, secure: false, backend: null }, () =>
  getSecretBackendStatus(),
);

handle('itsnotes:watchVault', false, (_e, root) => {
  // null/'' — только остановить watcher, не сбрасывая vaultRoot и vault.json.
  if (root === null || root === undefined || root === '') {
    stopVaultWatcher();
    return true;
  }
  return acceptWatchedVaultRoot(root);
});

handle('itsnotes:getVaultRoot', null, () => {
  if (vaultRoot && isDirectory(vaultRoot)) return vaultRoot;
  const persisted = readPersistedVaultRoot();
  if (persisted && isDirectory(persisted)) {
    vaultRoot = persisted;
    return persisted;
  }
  return null;
});

handle('itsnotes:getAppVersion', null, () => app.getVersion());
handle('itsnotes:openUserData', false, () => {
  void shell.openPath(app.getPath('userData'));
  return true;
});

// ——— «О программе» ———

function showAboutDialog() {
  if (win && !win.isDestroyed() && !win.isVisible()) showMainWindow();
  const detail = [
    'Заметки, доски и рисунки от руки в одном офлайн-приложении.',
    `Версия ${app.getVersion()}`,
    `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
  ].join('\n');
  const options = {
    type: 'info',
    title: 'О программе itsnotes',
    message: 'itsnotes',
    detail,
    buttons: ['OK'],
  };
  if (win && !win.isDestroyed()) dialog.showMessageBox(win, options);
  else dialog.showMessageBox(options);
}

// ——— Запуск ———

app.setName('itsnotes');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

    configurePermissions();

    Menu.setApplicationMenu(
      buildAppMenu({
        sendAction: sendMenuAction,
        openVault: () => {
          void chooseVaultFolder();
        },
        revealVault: () => {
          void revealVault();
        },
        openUserData: () => {
          void shell.openPath(app.getPath('userData'));
        },
        showAbout: showAboutDialog,
        getWindow: () => win,
        quit: quitApp,
        showWindow: showMainWindow,
        hideWindow: hideMainWindow,
      }),
    );

    createWindow();
    createTray();

    const persisted = readPersistedVaultRoot();
    if (persisted && isDirectory(persisted)) {
      vaultRoot = persisted;
      startVaultWatcher(persisted);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    saveWindowState();
    stopVaultWatcher();
  });

  app.on('will-quit', () => {
    stopVaultWatcher();
    if (tray) {
      try {
        tray.destroy();
      } catch {
        /* уже уничтожен */
      }
      tray = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      isQuitting = true;
      app.quit();
    }
  });
}
