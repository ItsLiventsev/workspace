const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('itsnotes', {
  chooseFolder: () => ipcRenderer.invoke('itsnotes:chooseFolder'),
  readFile: (filePath) => ipcRenderer.invoke('itsnotes:readFile', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('itsnotes:writeFile', filePath, content),
  listDir: (dirPath) => ipcRenderer.invoke('itsnotes:listDir', dirPath),
  removeFile: (filePath) => ipcRenderer.invoke('itsnotes:removeFile', filePath),
});
