const { contextBridge, ipcRenderer } = require('electron');

/**
 * Подписка на IPC-событие канала main → renderer.
 * Возвращает функцию отписки; ошибки обработчика не ломают канал.
 */
function subscribe(channel, callback, transform) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => {
    try {
      const value = transform ? transform(payload) : payload;
      if (value !== undefined) callback(value);
    } catch {
      /* ошибки подписчика не должны влиять на IPC */
    }
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

function normalizeVaultEvent(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const files = Array.isArray(p.files) ? p.files.filter((f) => typeof f === 'string') : [];
  const event = { files, at: typeof p.at === 'number' ? p.at : 0 };
  if (p.unknown === true) event.unknown = true;
  return event;
}

function subscribeMenuAction(callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, message) => {
    try {
      if (!message || typeof message !== 'object') return;
      if (typeof message.action !== 'string' || !message.action) return;
      callback(message.action, message.payload);
    } catch {
      /* ошибки подписчика не должны влиять на IPC */
    }
  };
  ipcRenderer.on('itsnotes:menuAction', listener);
  return () => {
    ipcRenderer.removeListener('itsnotes:menuAction', listener);
  };
}

contextBridge.exposeInMainWorld('itsnotes', {
  chooseFolder: () => ipcRenderer.invoke('itsnotes:chooseFolder'),
  readFile: (filePath) => ipcRenderer.invoke('itsnotes:readFile', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('itsnotes:writeFile', filePath, content),
  listDir: (dirPath) => ipcRenderer.invoke('itsnotes:listDir', dirPath),
  removeFile: (filePath) => ipcRenderer.invoke('itsnotes:removeFile', filePath),

  secretStore: {
    get: (key) => ipcRenderer.invoke('itsnotes:secretGet', key),
    set: (key, value) => ipcRenderer.invoke('itsnotes:secretSet', key, value),
    delete: (key) => ipcRenderer.invoke('itsnotes:secretDelete', key),
  },
  secretBackend: () => ipcRenderer.invoke('itsnotes:secretBackend'),

  watchVault: (root) => ipcRenderer.invoke('itsnotes:watchVault', root),
  getVaultRoot: () => ipcRenderer.invoke('itsnotes:getVaultRoot'),
  getAppVersion: () => ipcRenderer.invoke('itsnotes:getAppVersion'),
  openUserData: () => ipcRenderer.invoke('itsnotes:openUserData'),
  onVaultChanged: (callback) =>
    subscribe('itsnotes:vaultChanged', callback, normalizeVaultEvent),
  onMenuAction: (callback) => subscribeMenuAction(callback),
});
