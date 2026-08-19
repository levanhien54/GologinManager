import { autoUpdater } from 'electron-updater';
import log from 'electron-log';
import { BrowserWindow } from 'electron';

export function initAutoUpdater(mainWindow?: BrowserWindow) {
  autoUpdater.logger = log;
  autoUpdater.autoDownload = false;

  autoUpdater.on('checking-for-update', () => {
    log.info('[Updater] Checking for updates...');
  });

  autoUpdater.on('update-available', (info) => {
    log.info('[Updater] Update available:', info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:available', info);
    }
  });

  autoUpdater.on('update-not-available', () => {
    log.info('[Updater] Up to date.');
  });

  autoUpdater.on('error', (err) => {
    log.warn('[Updater] Error checking updates:', err.message);
  });

  // Check on startup if packaged
  if (process.env.NODE_ENV !== 'development') {
    autoUpdater.checkForUpdatesAndNotify().catch((err) => {
      log.warn('[Updater] Could not check updates:', err.message);
    });
  }
}
