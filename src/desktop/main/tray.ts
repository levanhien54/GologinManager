import { app, BrowserWindow, Menu, Tray, globalShortcut } from 'electron';
import { join } from 'path';
import { logger } from './utils/logger';

let tray: Tray | null = null;

export function initSystemTray(mainWindow: BrowserWindow) {
  // Try to create tray or skip gracefully if icon not yet rendered
  try {
    const iconPath = join(__dirname, '../../resources/icon.png');
    // Using safe dummy / blank icon if file doesn't exist
    tray = new Tray(iconPath);
  } catch {
    // If native icon not present, tray is skipped
    return;
  }

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Mở GologinManager',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
      },
    },
    { type: 'separator' },
    {
      label: 'Khóa Khẩn Cấp Mọi Profiles (Emergency Lock)',
      click: () => {
        mainWindow.webContents.send('app:emergencyStop');
      },
    },
    { type: 'separator' },
    {
      label: 'Thoát Ứng Dụng',
      click: () => {
        app.quit();
      },
    },
  ]);

  tray.setToolTip('GologinManager Enterprise');
  tray.setContextMenu(contextMenu);

  tray.on('double-click', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Global Shortcut: Ctrl+Shift+L to lock/stop all open sessions
  try {
    globalShortcut.register('CommandOrControl+Shift+L', () => {
      logger.info('Emergency stop shortcut triggered');
      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:emergencyStop');
      }
    });
  } catch (error: unknown) {
    logger.warn('Could not register global shortcut', {
      failure: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
