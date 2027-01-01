const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'dist', 'itsnotes.html'));
}

ipcMain.handle('itsnotes:chooseFolder', async () => {
  if (!win) return null;
  const res = await dialog.showOpenDialog(win, {
    title: 'Папка для заметок (vault)',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

ipcMain.handle('itsnotes:readFile', async (_e, filePath) => {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
});

ipcMain.handle('itsnotes:writeFile', async (_e, filePath, content) => {
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content, 'utf8');
    return true;
  } catch (err) {
    console.error('writeFile error', filePath, err);
    return false;
  }
});

ipcMain.handle('itsnotes:listDir', async (_e, dirPath) => {
  try {
    const items = await fs.readdir(dirPath, { withFileTypes: true });
    const out = [];
    for (const it of items) {
      try {
        const st = await fs.stat(path.join(dirPath, it.name));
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

ipcMain.handle('itsnotes:removeFile', async (_e, filePath) => {
  try {
    await fs.rm(filePath, { force: true });
    return true;
  } catch {
    return false;
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
