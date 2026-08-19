import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const validChannels = [
  'app:version',
  'profile:launchLocal',
  'profile:stopLocal',
  'profile:launchMany',
  'profile:stopMany',
  'profile:clearCache',
  'profile:purgeAllCache',
  'orbita:checkStatus',
  'auth:login',
  'auth:refresh',
  'auth:logout',
  'worker:arrangeGrid',
  'worker:minimizeAll',
  'worker:setSynchronizerMaster',
  'worker:stopSynchronizer',
  'worker:getSynchronizerStatus',
  'worker:synchronizerNavigateUrl',
  'worker:synchronizerBroadcastText',
  'worker:synchronizerBroadcastScroll',
  'worker:synchronizerReloadAll',
  'worker:getSystemMetrics',
  'worker:optimizeMemory',
  'worker:auditSnapshots',
  'worker:getTotpCode',
  'worker:autoFillTotp',
  'worker:inspectEgressIp',
  'worker:getDisplays',
  'updater:checkForUpdates',
  'updater:startDownload',
  'updater:installAndRestart',
  'updater:getStatus',
] as const;

interface TikTokStatsUpdatedEvent {
  profileId: string;
  stats: Record<string, unknown>;
}

interface UpdaterAvailableEvent {
  version: string;
  releaseDate?: string;
}

const electronApi = {
  invoke: (channel: string, data?: unknown) => {
    if ((validChannels as readonly string[]).includes(channel)) {
      return ipcRenderer.invoke(channel, data);
    }
    return Promise.reject(new Error(`Invalid IPC channel: ${channel}`));
  },
  onTikTokStatsUpdated: (listener: (payload: TikTokStatsUpdatedEvent) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: unknown) => {
      if (
        typeof payload === 'object' &&
        payload !== null &&
        typeof (payload as { profileId?: unknown }).profileId === 'string' &&
        typeof (payload as { stats?: unknown }).stats === 'object' &&
        (payload as { stats?: unknown }).stats !== null
      ) {
        listener(payload as TikTokStatsUpdatedEvent);
      }
    };
    ipcRenderer.on('tiktok:statsUpdated', wrapped);
    return () => ipcRenderer.removeListener('tiktok:statsUpdated', wrapped);
  },
  onEmergencyStop: (listener: () => void) => {
    const wrapped = (_event: IpcRendererEvent) => {
      listener();
    };
    ipcRenderer.on('app:emergencyStop', wrapped);
    return () => ipcRenderer.removeListener('app:emergencyStop', wrapped);
  },
  onUpdaterAvailable: (listener: (info: UpdaterAvailableEvent) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: unknown) => {
      if (
        typeof payload === 'object' &&
        payload !== null &&
        typeof (payload as { version?: unknown }).version === 'string'
      ) {
        listener(payload as UpdaterAvailableEvent);
      }
    };
    ipcRenderer.on('updater:available', wrapped);
    return () => ipcRenderer.removeListener('updater:available', wrapped);
  },
  onUpdaterStatusChanged: (listener: (state: unknown) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: unknown) => {
      listener(payload);
    };
    ipcRenderer.on('updater:statusChanged', wrapped);
    return () => ipcRenderer.removeListener('updater:statusChanged', wrapped);
  },
  onUpdaterDownloadProgress: (listener: (progress: unknown) => void) => {
    const wrapped = (_event: IpcRendererEvent, payload: unknown) => {
      listener(payload);
    };
    ipcRenderer.on('updater:downloadProgress', wrapped);
    return () => ipcRenderer.removeListener('updater:downloadProgress', wrapped);
  },
};

export type ElectronApi = typeof electronApi;

contextBridge.exposeInMainWorld('electronAPI', electronApi);
