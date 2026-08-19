import { ipcMain } from 'electron';
import { assertTrustedSender } from './trusted-sender';
import { autoUpdaterService } from '../services/auto-updater.service';

export function registerUpdaterIpcHandlers(): void {
  ipcMain.handle('updater:checkForUpdates', async (event, gatewayUrl?: string) => {
    assertTrustedSender(event);
    return await autoUpdaterService.checkForUpdates(gatewayUrl);
  });

  ipcMain.handle('updater:startDownload', async (event, gatewayUrl?: string) => {
    assertTrustedSender(event);
    return await autoUpdaterService.startDownload(gatewayUrl);
  });

  ipcMain.handle('updater:installAndRestart', async (event) => {
    assertTrustedSender(event);
    return autoUpdaterService.installAndRestart();
  });

  ipcMain.handle('updater:getStatus', (event) => {
    assertTrustedSender(event);
    return autoUpdaterService.getStatus();
  });
}
