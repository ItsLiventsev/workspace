const { Menu, nativeImage } = require('electron');
const zlib = require('node:zlib');

// ——— Иконка приложения и трея (рисуется в коде, без внешних ассетов) ———

let crcTable = null;

function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function insideRoundedRect(u, v, x0, y0, x1, y1, r) {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  const dx = u - cx;
  const dy = v - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Один слой иконки: тёмный скруглённый квадрат и три светлые строки-заметки. */
function sampleIcon(u, v) {
  if (insideRoundedRect(u, v, 0.05, 0.05, 0.95, 0.95, 0.2)) {
    if (insideRoundedRect(u, v, 0.27, 0.29, 0.73, 0.4, 0.055)) return 'fg';
    if (insideRoundedRect(u, v, 0.27, 0.445, 0.58, 0.555, 0.055)) return 'fg';
    if (insideRoundedRect(u, v, 0.27, 0.6, 0.66, 0.71, 0.055)) return 'fg';
    return 'bg';
  }
  return null;
}

/** PNG-буфер иконки itsnotes заданного размера (RGBA, 8 бит). */
function pngIconBuffer(size = 32) {
  const s = Math.max(8, Math.round(size));
  const bg = [22, 22, 22];
  const fg = [244, 244, 241];
  const rgba = Buffer.alloc(s * s * 4);
  const sub = 4;
  const samples = sub * sub;

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let aSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const u = (x + (sx + 0.5) / sub) / s;
          const v = (y + (sy + 0.5) / sub) / s;
          const layer = sampleIcon(u, v);
          if (!layer) continue;
          const col = layer === 'fg' ? fg : bg;
          rSum += col[0];
          gSum += col[1];
          bSum += col[2];
          aSum += 1;
        }
      }
      const i = (y * s + x) * 4;
      if (aSum > 0) {
        rgba[i] = Math.round(rSum / aSum);
        rgba[i + 1] = Math.round(gSum / aSum);
        rgba[i + 2] = Math.round(bSum / aSum);
        rgba[i + 3] = Math.round((aSum / samples) * 255);
      }
    }
  }

  const stride = s * 4 + 1;
  const raw = Buffer.alloc(stride * s);
  for (let y = 0; y < s; y++) {
    raw[y * stride] = 0; // фильтр None
    rgba.copy(raw, y * stride + 1, y * s * 4, (y + 1) * s * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0);
  ihdr.writeUInt32BE(s, 4);
  ihdr[8] = 8; // глубина цвета
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** NativeImage с иконкой приложения (для окна и трея). */
function createAppIcon(size = 32) {
  try {
    return nativeImage.createFromBuffer(pngIconBuffer(size));
  } catch {
    return nativeImage.createEmpty();
  }
}

// ——— Меню приложения ———

/**
 * Строит русское меню приложения.
 * opts: { sendAction, openVault, revealVault, openUserData, showAbout, getWindow, quit, showWindow, hideWindow }
 * Команды, которые уже обрабатываются в renderer (Ctrl+P/Ctrl+K/Ctrl+F/Ctrl+Z/Ctrl+Shift+B/D),
 * показывают подсказку клавиш, но не перехватывают клавиатуру (registerAccelerator: false).
 */
function buildAppMenu(opts) {
  const send = (action, payload) => {
    if (typeof opts.sendAction === 'function') opts.sendAction(action, payload);
  };
  const getWindow = () => (typeof opts.getWindow === 'function' ? opts.getWindow() : null);
  const toggleDevTools = () => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.toggleDevTools();
  };
  const reloadWindow = () => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.reload();
  };

  const template = [
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Новая страница',
          accelerator: 'CmdOrCtrl+N',
          click: () => send('new-page'),
        },
        {
          label: 'Поиск по заметкам',
          accelerator: 'CmdOrCtrl+P',
          registerAccelerator: false,
          click: () => send('search'),
        },
        { type: 'separator' },
        {
          label: 'Открыть папку-vault…',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => {
            if (typeof opts.openVault === 'function') opts.openVault();
          },
        },
        {
          label: 'Показать папку-vault в проводнике',
          click: () => {
            if (typeof opts.revealVault === 'function') opts.revealVault();
          },
        },
        { type: 'separator' },
        {
          label: 'Синхронизировать',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send('sync-now'),
        },
        {
          label: 'Обновить',
          accelerator: 'CmdOrCtrl+R',
          click: reloadWindow,
        },
        { type: 'separator' },
        {
          label: 'Настройки',
          accelerator: 'CmdOrCtrl+,',
          click: () => send('settings'),
        },
        { type: 'separator' },
        {
          label: 'Выход',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            if (typeof opts.quit === 'function') opts.quit();
          },
        },
      ],
    },
    {
      label: 'Правка',
      submenu: [
        {
          label: 'Отменить',
          accelerator: 'CmdOrCtrl+Z',
          registerAccelerator: false,
          click: () => send('undo'),
        },
        {
          label: 'Повторить',
          accelerator: 'CmdOrCtrl+Shift+Z',
          registerAccelerator: false,
          click: () => send('redo'),
        },
        { type: 'separator' },
        { label: 'Вырезать', role: 'cut' },
        { label: 'Копировать', role: 'copy' },
        { label: 'Вставить', role: 'paste' },
        { label: 'Выделить всё', role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Найти…',
          accelerator: 'CmdOrCtrl+F',
          registerAccelerator: false,
          click: () => send('find'),
        },
        {
          label: 'Палитра команд',
          accelerator: 'CmdOrCtrl+K',
          registerAccelerator: false,
          click: () => send('palette'),
        },
      ],
    },
    {
      label: 'Вид',
      submenu: [
        {
          label: 'Показать/скрыть левую панель',
          accelerator: 'CmdOrCtrl+Shift+B',
          registerAccelerator: false,
          click: () => send('toggle-sidebar'),
        },
        {
          label: 'Показать/скрыть правую панель',
          accelerator: 'CmdOrCtrl+Shift+D',
          registerAccelerator: false,
          click: () => send('toggle-dock'),
        },
        { type: 'separator' },
        {
          label: 'Увеличить',
          role: 'zoomIn',
          accelerator: 'CmdOrCtrl+Plus',
        },
        {
          label: 'Уменьшить',
          role: 'zoomOut',
          accelerator: 'CmdOrCtrl+-',
        },
        {
          label: 'Сбросить масштаб',
          role: 'resetZoom',
          accelerator: 'CmdOrCtrl+0',
        },
        { type: 'separator' },
        {
          label: 'Обновить интерфейс',
          role: 'reload',
          accelerator: 'CmdOrCtrl+Shift+R',
        },
        {
          label: 'Полноэкранный режим',
          role: 'togglefullscreen',
          accelerator: 'F11',
        },
        { type: 'separator' },
        {
          label: 'Инструменты разработчика',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: toggleDevTools,
        },
      ],
    },
    {
      label: 'Окно',
      submenu: [
        {
          label: 'Показать окно',
          click: () => {
            if (typeof opts.showWindow === 'function') opts.showWindow();
          },
        },
        { label: 'Свернуть', role: 'minimize' },
        {
          label: 'Свернуть в трей',
          accelerator: 'CmdOrCtrl+Shift+W',
          click: () => {
            if (typeof opts.hideWindow === 'function') opts.hideWindow();
          },
        },
        { type: 'separator' },
        { label: 'Закрыть окно', role: 'close' },
      ],
    },
    {
      label: 'Справка',
      submenu: [
        {
          label: 'Горячие клавиши',
          accelerator: 'F1',
          click: () => send('help'),
        },
        {
          label: 'Открыть папку данных',
          click: () => {
            if (typeof opts.openUserData === 'function') opts.openUserData();
          },
        },
        { type: 'separator' },
        {
          label: 'О программе itsnotes',
          click: () => {
            if (typeof opts.showAbout === 'function') opts.showAbout();
          },
        },
      ],
    },
  ];

  return Menu.buildFromTemplate(template);
}

/** Контекстное меню трея: «Показать/Скрыть», выбор папки-vault, «Выход». */
function buildTrayMenu(opts) {
  const visible = typeof opts.isWindowVisible === 'function' ? opts.isWindowVisible() : false;
  return Menu.buildFromTemplate([
    {
      label: visible ? 'Скрыть' : 'Показать',
      click: () => {
        if (typeof opts.toggleWindow === 'function') opts.toggleWindow();
      },
    },
    {
      label: 'Открыть папку-vault…',
      click: () => {
        if (typeof opts.openVault === 'function') opts.openVault();
      },
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => {
        if (typeof opts.quit === 'function') opts.quit();
      },
    },
  ]);
}

module.exports = {
  buildAppMenu,
  buildTrayMenu,
  createAppIcon,
  pngIconBuffer,
};
