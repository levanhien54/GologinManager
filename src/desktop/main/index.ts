import { app, BrowserWindow, shell, ipcMain } from 'electron';
import { join } from 'path';
import { electronApp, optimizer, is } from '@electron-toolkit/utils';
import { registerProfileIpcHandlers } from './ipc/profile.ipc';
import { initAutoUpdater } from './updater';
import { initSystemTray } from './tray';
import { gatewayAuthService } from './services/gateway-auth.service';
import { assertTrustedSender } from './ipc/trusted-sender';
import { sessionLifecycleManager } from './services/session-lifecycle.manager';
import { sessionStopSpoolService } from './services/session-stop-spool.service';
import { createBeforeQuitHandler } from './services/shutdown-coordinator';
import { logger } from './utils/logger';

let pendingSessionStopDrain: Promise<void> = Promise.resolve();
let authOperationQueue: Promise<void> = Promise.resolve();
let authOperationsSuspended = false;

function drainPendingSessionStops(accessToken?: string): void {
  const drain = sessionStopSpoolService.drain(accessToken).then(() => undefined).catch(() => {
    logger.warn('Pending session stop drain failed', { failure: 'DRAIN_FAILED' });
  });
  pendingSessionStopDrain = drain;
  void drain;
}

function serializeAuthOperation<T>(operation: () => Promise<T>): Promise<T> {
  if (authOperationsSuspended) {
    return Promise.reject(new Error('Authentication operations are paused during application shutdown'));
  }
  const result = authOperationQueue.then(operation, operation);
  authOperationQueue = result.then(() => undefined, () => undefined);
  return result;
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: 'GologinManager Enterprise',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('ready-to-show', () => {
    mainWindow.show();
    initAutoUpdater(mainWindow);
    initSystemTray(mainWindow);
  });

  mainWindow.webContents.setWindowOpenHandler((details) => {
    const target = new URL(details.url);
    if (target.protocol === 'https:' || target.protocol === 'http:') {
      void shell.openExternal(target.toString());
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const target = new URL(url);
    const developmentOrigin = process.env.ELECTRON_RENDERER_URL
      ? new URL(process.env.ELECTRON_RENDERER_URL).origin
      : undefined;
    const allowed = target.protocol === 'file:' || (is.dev && target.origin === developmentOrigin);
    if (allowed) return;
    event.preventDefault();
    if (target.protocol === 'https:' || target.protocol === 'http:') {
      void shell.openExternal(target.toString());
    }
  });

  if (!is.dev) {
    const gatewayOrigin = new URL(gatewayAuthService.baseUrl).origin;
    mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [`default-src 'self'; connect-src 'self' ${gatewayOrigin}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; font-src 'self' data:`],
        },
      });
    });
  }

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.gologinmanager.app');

  // Dọn dẹp tiến trình Orbita và thư mục tạm mồ côi khi mở app
  try {
    const { ZombieProcessCleanerService } = await import('./services/zombie-process-cleaner');
    await ZombieProcessCleanerService.cleanupStartupZombies();
  } catch {
    // Best-effort cleanup; ignore failures silently
  }

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  // Register all IPC handlers
  ipcMain.handle('app:version', (event) => {
    assertTrustedSender(event);
    return app.getVersion();
  });
  ipcMain.handle('auth:login', async (event, input: unknown) => {
    assertTrustedSender(event);
    return serializeAuthOperation(async () => {
      sessionLifecycleManager.suspendLaunches();
      try {
        await pendingSessionStopDrain;
        await sessionLifecycleManager.stopAll();
        const result = await gatewayAuthService.login(input);
        drainPendingSessionStops(result.accessToken);
        return result;
      } finally {
        sessionLifecycleManager.resumeLaunches();
      }
    });
  });
  ipcMain.handle('auth:refresh', async (event) => {
    assertTrustedSender(event);
    return serializeAuthOperation(async () => {
      if (!gatewayAuthService.getCredentialOwnerUserId()) return null;
      const result = await gatewayAuthService.refresh();
      drainPendingSessionStops(result.accessToken);
      return result;
    });
  });
  ipcMain.handle('auth:logout', async (event) => {
    assertTrustedSender(event);
    return serializeAuthOperation(async () => {
      sessionLifecycleManager.suspendLaunches();
      try {
        await pendingSessionStopDrain;
        await sessionLifecycleManager.stopAll();
        await gatewayAuthService.logout();
        return { success: true };
      } finally {
        sessionLifecycleManager.resumeLaunches();
      }
    });
  });
  registerProfileIpcHandlers();
  const { registerUpdaterIpcHandlers } = await import('./ipc/updater.ipc');
  registerUpdaterIpcHandlers();

  drainPendingSessionStops();
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', createBeforeQuitHandler({
  suspendAuthOperations: () => {
    authOperationsSuspended = true;
  },
  resumeAuthOperations: () => {
    authOperationsSuspended = false;
  },
  waitForAuthOperations: () => authOperationQueue,
  waitForPendingSessionStops: () => pendingSessionStopDrain,
  stopAllSessions: () => sessionLifecycleManager.stopAll(),
  suspendLaunches: () => sessionLifecycleManager.suspendLaunches(),
  resumeLaunches: () => sessionLifecycleManager.resumeLaunches(),
  quit: () => app.quit(),
  reportFailure: () => {
    logger.error('Application quit blocked because session state was not durable', {
      failure: 'SESSION_SHUTDOWN_FAILED',
    });
  },
}));
