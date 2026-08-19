import { ipcMain } from 'electron';
import { isAxiosError } from 'axios';
import { z } from 'zod';
import { sessionLifecycleManager } from '../services/session-lifecycle.manager';
import { OrbitaDownloaderService } from '../services/orbita-downloader';
import { assertTrustedSender } from './trusted-sender';

const launchSchema = z.object({
  profileId: z.string().trim().min(1).max(200),
});

const profileSchema = z.object({
  profileId: z.string().trim().min(1).max(200),
});

const cacheSchema = z.object({
  gologinProfileId: z.string().trim().min(1).max(200),
});

const purgeAllSchema = z.object({
  gologinProfileIds: z.array(z.string().trim().min(1).max(200)).default([]),
});

const batchSchema = z.object({
  profileIds: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
  delaySeconds: z.number().min(0).max(60).default(2.5),
});

const arrangeGridSchema = z.object({
  mode: z.enum(['auto', '2x2', '2x3', '3x3', '4x4', 'cascade']).optional(),
  display: z.object({
    id: z.number().int().optional(),
    bounds: z.object({
      x: z.number().int().min(-10000).max(100000),
      y: z.number().int().min(-10000).max(100000),
      width: z.number().int().min(100).max(20000),
      height: z.number().int().min(100).max(20000),
    }),
  }).optional(),
});

const setSynchronizerMasterSchema = z.object({
  masterProfileId: z.string().trim().min(1).max(200),
  slaveProfileIds: z.array(z.string().trim().min(1).max(200)).optional(),
});

const synchronizerNavigateUrlSchema = z.object({
  url: z.string().trim().min(1).max(2000),
});

const synchronizerBroadcastTextSchema = z.object({
  text: z.string().max(5000),
});

const synchronizerBroadcastScrollSchema = z.object({
  deltaY: z.number().min(-10000).max(10000),
});

const optimizeMemorySchema = z.object({
  activeProfileId: z.string().trim().min(1).max(200).optional(),
});

const getTotpCodeSchema = z.object({
  secret: z.string().trim().min(1).max(500),
});

const autoFillTotpSchema = z.object({
  profileId: z.string().trim().min(1).max(200),
  secret: z.string().trim().min(1).max(500),
});

const inspectEgressIpSchema = z.object({
  proxyConfig: z.object({
    mode: z.enum(['http', 'https', 'socks4', 'socks5', 'direct']),
    serverUrl: z.string().trim().max(1000).optional(),
    auth: z.object({
      username: z.string().trim().max(500),
      password: z.string().trim().max(500),
    }).optional(),
  }).nullable(),
});

function safeError(error: unknown): { message: string; status?: number; code?: string } {
  if (isAxiosError<{ message?: string; error?: string }>(error)) {
    return {
      message: error.response?.data?.message || error.response?.data?.error || error.message,
      status: error.response?.status,
      code: error.code,
    };
  }
  return { message: error instanceof Error ? error.message : 'Unexpected desktop error' };
}

export function registerProfileIpcHandlers(): void {
  ipcMain.handle('profile:launchLocal', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = launchSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid profile launch request' };
    try {
      return await sessionLifecycleManager.launchProfile(parsed.data.profileId);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('profile:stopLocal', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid profile stop request' };
    try {
      return await sessionLifecycleManager.stopProfile(parsed.data.profileId);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('profile:launchMany', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = batchSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid batch launch request', results: [] };

    const delayMs = Math.floor((parsed.data.delaySeconds ?? 2.5) * 1000);
    const results: Array<{ profileId: string; success: boolean; message: string }> = [];

    for (let i = 0; i < parsed.data.profileIds.length; i++) {
      const profileId = parsed.data.profileIds[i];
      try {
        const result = await sessionLifecycleManager.launchProfile(profileId);
        results.push({ profileId, ...result });
      } catch (error: unknown) {
        results.push({ profileId, success: false, message: safeError(error).message });
      }

      // Apply staggered delay before launching the next profile (except after the last item)
      if (i < parsed.data.profileIds.length - 1 && delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return { success: results.every((result) => result.success), results };
  });

  ipcMain.handle('profile:stopMany', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = batchSchema.pick({ profileIds: true }).safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid batch stop request', results: [] };
    const results = await Promise.all(parsed.data.profileIds.map(async (profileId) => {
      try {
        const result = await sessionLifecycleManager.stopProfile(profileId);
        return { profileId, ...result };
      } catch (error: unknown) {
        return { profileId, success: false, message: safeError(error).message };
      }
    }));
    return { success: results.every((result) => result.success), results };
  });

  ipcMain.handle('profile:clearCache', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = cacheSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid cache cleanup request' };
    try {
      const result = await sessionLifecycleManager.clearProfileCache(parsed.data.gologinProfileId);
      return {
        success: true,
        bytesFreed: result.bytesFreed,
        formattedFreed: result.formattedFreed,
      };
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('profile:purgeAllCache', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = purgeAllSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid bulk cache purge request' };
    try {
      const result = await sessionLifecycleManager.purgeAllInactiveProfilesCache(parsed.data.gologinProfileIds);
      return {
        success: true,
        bytesFreed: result.bytesFreed,
        formattedFreed: result.formattedFreed,
      };
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('orbita:checkStatus', (event) => {
    assertTrustedSender(event);
    return { isInstalled: OrbitaDownloaderService.isOrbitaInstalled() };
  });

  // ─── PRO WORKER SUITE V3.0 IPC HANDLERS ──────────────────

  ipcMain.handle(
    'worker:arrangeGrid',
    async (event, input: unknown) => {
      assertTrustedSender(event);
      const parsed = arrangeGridSchema.safeParse(input);
      if (!parsed.success) return { success: false, message: 'Invalid window layout request' };
      try {
        const { WindowGridLayoutService } = await import('../services/window-grid-layout.service');
        const activeSessions = sessionLifecycleManager.getActiveSessionsMap();
        const sessionsMap = new Map();
        for (const [id, s] of activeSessions.entries()) {
          sessionsMap.set(id, { browser: s.browser, page: s.page });
        }
        return await WindowGridLayoutService.applyLayout(
          sessionsMap,
          parsed.data.display?.bounds,
          parsed.data.mode || 'auto',
        );
      } catch (error: unknown) {
        return { success: false, ...safeError(error) };
      }
    },
  );

  ipcMain.handle('worker:minimizeAll', async (event) => {
    assertTrustedSender(event);
    try {
      const { WindowGridLayoutService } = await import('../services/window-grid-layout.service');
      const activeSessions = sessionLifecycleManager.getActiveSessionsMap();
      const sessionsMap = new Map();
      for (const [id, s] of activeSessions.entries()) {
        sessionsMap.set(id, { browser: s.browser, page: s.page });
      }
      return await WindowGridLayoutService.minimizeAll(sessionsMap);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:setSynchronizerMaster', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = setSynchronizerMasterSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid synchronizer master request' };
    try {
      const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
      const activeSessions = sessionLifecycleManager.getActiveSessionsMap();
      const masterSession = activeSessions.get(parsed.data.masterProfileId);
      if (!masterSession) return { success: false, message: 'Master profile session not found' };

      const slavesMap = new Map();
      for (const [id, s] of activeSessions.entries()) {
        if (id !== parsed.data.masterProfileId) {
          slavesMap.set(id, s.page);
        }
      }
      const status = await browserSynchronizerService.setMaster(
        parsed.data.masterProfileId,
        masterSession.page,
        slavesMap,
        parsed.data.slaveProfileIds,
      );
      return { success: true, status };
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:stopSynchronizer', async (event) => {
    assertTrustedSender(event);
    try {
      const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
      const status = await browserSynchronizerService.stop();
      return { success: true, status };
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:synchronizerNavigateUrl', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = synchronizerNavigateUrlSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid URL navigate request' };
    try {
      const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
      return await browserSynchronizerService.broadcastUrl(parsed.data.url);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:synchronizerBroadcastText', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = synchronizerBroadcastTextSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid broadcast text request' };
    try {
      const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
      return await browserSynchronizerService.broadcastText(parsed.data.text);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:synchronizerBroadcastScroll', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = synchronizerBroadcastScrollSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid broadcast scroll request' };
    try {
      const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
      return await browserSynchronizerService.broadcastScroll(parsed.data.deltaY);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:synchronizerReloadAll', async (event) => {
    assertTrustedSender(event);
    try {
      const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
      return await browserSynchronizerService.reloadAll();
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:getSynchronizerStatus', async (event) => {
    assertTrustedSender(event);
    const { browserSynchronizerService } = await import('../services/browser-synchronizer.service');
    return browserSynchronizerService.getStatus();
  });

  ipcMain.handle('worker:getSystemMetrics', async (event) => {
    assertTrustedSender(event);
    const { ResourceThrottlerService } = await import('../services/resource-throttler.service');
    return ResourceThrottlerService.getMetrics();
  });

  ipcMain.handle('worker:optimizeMemory', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = optimizeMemorySchema.safeParse(input ?? {});
    if (!parsed.success) return { success: false, message: 'Invalid memory optimization request' };
    try {
      const { ResourceThrottlerService } = await import('../services/resource-throttler.service');
      const activeSessions = sessionLifecycleManager.getActiveSessionsMap();
      const sessionsMap = new Map();
      for (const [id, s] of activeSessions.entries()) {
        sessionsMap.set(id, { page: s.page });
      }
      return await ResourceThrottlerService.optimizeAllSessions(sessionsMap, parsed.data.activeProfileId);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  ipcMain.handle('worker:auditSnapshots', async (event) => {
    assertTrustedSender(event);
    try {
      const { SessionActivityAuditorService } = await import('../services/session-activity-auditor.service');
      const activeSessions = sessionLifecycleManager.getActiveSessionsMap();
      const sessionsMap = new Map();
      for (const [id, s] of activeSessions.entries()) {
        sessionsMap.set(id, { page: s.page });
      }
      return await SessionActivityAuditorService.auditAllSessions(sessionsMap);
    } catch (error: unknown) {
      return { success: false, ...safeError(error) };
    }
  });

  // ─── 2FA TOTP AUTO-FILL & GENERATOR ─────────────────────

  ipcMain.handle('worker:getTotpCode', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = getTotpCodeSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid TOTP request' };
    try {
      const { TotpGeneratorService } = await import('../services/totp-generator.service');
      return { success: true, ...TotpGeneratorService.generateTotp(parsed.data.secret) };
    } catch {
      return { success: false, message: 'TOTP generation failed' };
    }
  });

  ipcMain.handle('worker:autoFillTotp', async (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = autoFillTotpSchema.safeParse(input);
    if (!parsed.success) return { success: false, message: 'Invalid TOTP auto-fill request' };
    let cdp: import('puppeteer-core').CDPSession | null = null;
    try {
      const { TotpGeneratorService } = await import('../services/totp-generator.service');
      const { code } = TotpGeneratorService.generateTotp(parsed.data.secret);

      const activeSessions = sessionLifecycleManager.getActiveSessionsMap();
      const session = activeSessions.get(parsed.data.profileId);
      if (!session) {
        return { success: false, message: 'Profile không trong trạng thái đang chạy' };
      }

      cdp = await session.page.target().createCDPSession();
      await cdp.send('Input.insertText', { text: code });
      return { success: true, code };
    } catch {
      return { success: false, message: 'TOTP auto-fill failed' };
    } finally {
      if (cdp) await cdp.detach().catch(() => {});
    }
  });

  // ─── REAL EGRESS IP & LEAK CHECKER ─────────────────────

  ipcMain.handle(
    'worker:inspectEgressIp',
    async (event, input: unknown) => {
      assertTrustedSender(event);
      const parsed = inspectEgressIpSchema.safeParse(input);
      if (!parsed.success) return { success: false, message: 'Invalid egress inspection request' };
      try {
        const { EgressIpInspectorService } = await import('../services/egress-ip-inspector.service');
        const p = parsed.data.proxyConfig;
        const proxyConfig = p ? {
          mode: p.mode,
          serverUrl: p.serverUrl || '',
          auth: p.auth,
        } as Parameters<typeof EgressIpInspectorService.inspectEgressIp>[0] : undefined;
        return await EgressIpInspectorService.inspectEgressIp(proxyConfig);
      } catch (error: unknown) {
        return { success: false, ...safeError(error) };
      }
    },
  );

  // ─── MULTI-MONITOR SCREEN ENUMERATION ───────────────────

  ipcMain.handle('worker:getDisplays', async (event) => {
    assertTrustedSender(event);
    try {
      const { screen } = await import('electron');
      const displays = screen.getAllDisplays().map((d, index) => ({
        id: d.id,
        index,
bounds: d.bounds,
        workArea: d.workArea,
        isPrimary: d.bounds.x === 0 && d.bounds.y === 0,
      }));
      return { success: true, displays };
    } catch {
      return { success: false, displays: [] };
    }
  });
}
