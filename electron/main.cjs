const { app, BrowserWindow, Menu, desktopCapturer, ipcMain, session } = require('electron');
const path = require('path');
const { FfmpegStreamManager } = require('./stream-manager.cjs');

// Allow Web Audio SFX, background music, and voiceovers to play automatically without extra clicks
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Maximize 2D Canvas & compositor performance in packaged .exe builds
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');

let mainWindow = null;

const streamManager = new FfmpegStreamManager((status) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('stream:status-changed', status);
  }
});

function createWindow() {
  Menu.setApplicationMenu(null);

  const win = new BrowserWindow({
    width: 540,
    height: 960,
    minWidth: 360,
    minHeight: 640,
    backgroundColor: '#171228',
    title: 'Flight of Nations',
    autoHideMenuBar: true,
    useContentSize: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  mainWindow = win;

  // Strictly lock window to 9:16 portrait ratio when resized
  win.setAspectRatio(9 / 16);

  // Stop any active FFmpeg live stream if the window closes
  win.on('closed', () => {
    streamManager.stop();
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  // Load built Vite bundle using relative paths so all flags, SFX, music & sprites work offline
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

ipcMain.handle('stream:status', () => streamManager.getStatus());
ipcMain.handle('stream:start', (_event, config) => streamManager.start(config));
ipcMain.handle('stream:stop', () => streamManager.stop());
ipcMain.on('stream:chunk', (_event, chunk) => streamManager.writeChunk(chunk));

app.whenReady().then(() => {
  // Automatically allow capturing this app's own 9:16 window for native FFmpeg live streaming
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 0, height: 0 },
      });
      const targetId = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getMediaSourceId() : null;
      const matched =
        (targetId && sources.find((s) => s.id === targetId)) ||
        sources.find((s) => s.name === 'Flight of Nations' || s.name.includes('Flight of Nations')) ||
        sources[0];

      if (matched) {
        callback({ video: matched });
      } else {
        callback({});
      }
    } catch {
      callback({});
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  streamManager.stop();
});

app.on('window-all-closed', () => {
  streamManager.stop();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
