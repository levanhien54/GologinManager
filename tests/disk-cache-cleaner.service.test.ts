import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  DiskCacheCleanerService,
  formatBytes,
} from '../src/desktop/main/services/disk-cache-cleaner.service';

describe('DiskCacheCleanerService', () => {
  let testTempDir: string;

  beforeEach(async () => {
    testTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cache-cleaner-test-'));
  });

  afterEach(async () => {
    await fs.rm(testTempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  describe('formatBytes helper', () => {
    it('formats various byte sizes accurately', () => {
      expect(formatBytes(0)).toBe('0 B');
      expect(formatBytes(512)).toBe('512 B');
      expect(formatBytes(1024)).toBe('1.0 KB');
      expect(formatBytes(1024 * 1024 * 5)).toBe('5.0 MB');
      expect(formatBytes(1024 * 1024 * 1024 * 2.5)).toBe('2.5 GB');
    });
  });

  describe('Security & Path Traversal Guards', () => {
    it('rejects invalid GoLogin profile ids with traversal characters', () => {
      expect(() => DiskCacheCleanerService.getProfileDirectories('../../etc/passwd')).toThrow(
        'Invalid GoLogin profile id',
      );
      expect(() => DiskCacheCleanerService.getProfileDirectories('profile;rm -rf /')).toThrow(
        'Invalid GoLogin profile id',
      );
      expect(() => DiskCacheCleanerService.getTemporaryZipTargets('../invalid')).toThrow(
        'Invalid GoLogin profile id',
      );
    });

    it('accepts valid alphanumeric profile ids', () => {
      const dirs = DiskCacheCleanerService.getProfileDirectories('test_profile-123');
      expect(dirs.length).toBeGreaterThan(0);
      expect(dirs[0]).toContain('test_profile-123');
    });
  });

  describe('Purge Logic & File Preservation', () => {
    it('purges disposable cache directories while preserving essential cookies and localStorage', async () => {
      const profileId = 'test_purge_profile_abc';
      // Create test profile directory in tmp
      const profileDir = path.join(os.tmpdir(), `gologin_profile_${profileId}`);
      await fs.mkdir(profileDir, { recursive: true });

      try {
        // Setup disposable cache targets
        const cacheDir = path.join(profileDir, 'Default', 'Cache');
        const codeCacheDir = path.join(profileDir, 'Default', 'Code Cache', 'js');
        const gpuCacheDir = path.join(profileDir, 'Default', 'GPUCache');
        const crashpadDir = path.join(profileDir, 'Crashpad');

        await fs.mkdir(cacheDir, { recursive: true });
        await fs.mkdir(codeCacheDir, { recursive: true });
        await fs.mkdir(gpuCacheDir, { recursive: true });
        await fs.mkdir(crashpadDir, { recursive: true });

        await fs.writeFile(path.join(cacheDir, 'data_0'), 'cached network data 1234567890');
        await fs.writeFile(path.join(codeCacheDir, 'bytecode.bin'), 'compiled javascript bytecode');
        await fs.writeFile(path.join(gpuCacheDir, 'shader.bin'), 'gpu shader cache');
        await fs.writeFile(path.join(crashpadDir, 'dump.dmp'), 'crash dump data');

        // Setup PROTECTED files
        const defaultDir = path.join(profileDir, 'Default');
        const localStorageDir = path.join(defaultDir, 'Local Storage', 'leveldb');
        await fs.mkdir(localStorageDir, { recursive: true });

        const cookieFilePath = path.join(defaultDir, 'Cookies');
        const localStorageFilePath = path.join(localStorageDir, '000001.log');
        const preferencesFilePath = path.join(defaultDir, 'Preferences');

        await fs.writeFile(cookieFilePath, 'CRITICAL_COOKIE_DATABASE_SQLITE');
        await fs.writeFile(localStorageFilePath, 'CRITICAL_LOCAL_STORAGE_LEVELDB');
        await fs.writeFile(preferencesFilePath, JSON.stringify({ profileName: 'Test Profile' }));

        // Setup temporary zip archive
        const zipPath = path.join(os.tmpdir(), `gologin_${profileId}.zip`);
        await fs.writeFile(zipPath, 'temporary zip payload data');

        // Execute Purge
        const result = await DiskCacheCleanerService.purgeProfileCache(profileId);

        expect(result.success).toBe(true);
        expect(result.bytesFreed).toBeGreaterThan(0);
        expect(result.formattedFreed).toBeDefined();

        // Verify disposable cache directories were deleted
        const cacheExists = await fs.stat(cacheDir).then(() => true).catch(() => false);
        const codeCacheExists = await fs.stat(codeCacheDir).then(() => true).catch(() => false);
        const gpuCacheExists = await fs.stat(gpuCacheDir).then(() => true).catch(() => false);
        const crashpadExists = await fs.stat(crashpadDir).then(() => true).catch(() => false);
        const zipExists = await fs.stat(zipPath).then(() => true).catch(() => false);

        expect(cacheExists).toBe(false);
        expect(codeCacheExists).toBe(false);
        expect(gpuCacheExists).toBe(false);
        expect(crashpadExists).toBe(false);
        expect(zipExists).toBe(false);

        // Verify PROTECTED identity files remain 100% intact
        const cookieContent = await fs.readFile(cookieFilePath, 'utf8');
        const storageContent = await fs.readFile(localStorageFilePath, 'utf8');
        const preferencesContent = await fs.readFile(preferencesFilePath, 'utf8');

        expect(cookieContent).toBe('CRITICAL_COOKIE_DATABASE_SQLITE');
        expect(storageContent).toBe('CRITICAL_LOCAL_STORAGE_LEVELDB');
        expect(JSON.parse(preferencesContent)).toEqual({ profileName: 'Test Profile' });
      } finally {
        await fs.rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
      }
    });

    it('bulk purges only inactive profiles and respects active session exclusions', async () => {
      const activeId = 'active_profile_111';
      const inactiveId1 = 'inactive_profile_222';
      const inactiveId2 = 'inactive_profile_333';

      const dir1 = path.join(os.tmpdir(), `gologin_profile_${inactiveId1}`);
      const dir2 = path.join(os.tmpdir(), `gologin_profile_${inactiveId2}`);
      const activeDir = path.join(os.tmpdir(), `gologin_profile_${activeId}`);

      try {
        await fs.mkdir(path.join(dir1, 'Default', 'Cache'), { recursive: true });
        await fs.writeFile(path.join(dir1, 'Default', 'Cache', 'data'), 'cache 1');

        await fs.mkdir(path.join(dir2, 'Default', 'Cache'), { recursive: true });
        await fs.writeFile(path.join(dir2, 'Default', 'Cache', 'data'), 'cache 2');

        await fs.mkdir(path.join(activeDir, 'Default', 'Cache'), { recursive: true });
        await fs.writeFile(path.join(activeDir, 'Default', 'Cache', 'data'), 'active cache');

        const result = await DiskCacheCleanerService.purgeAllInactiveProfilesCache(
          [activeId, inactiveId1, inactiveId2],
          [activeId], // active exclusion
        );

        expect(result.success).toBe(true);

        const inactive1CacheExists = await fs.stat(path.join(dir1, 'Default', 'Cache')).then(() => true).catch(() => false);
        const inactive2CacheExists = await fs.stat(path.join(dir2, 'Default', 'Cache')).then(() => true).catch(() => false);
        const activeCacheExists = await fs.stat(path.join(activeDir, 'Default', 'Cache')).then(() => true).catch(() => false);

        expect(inactive1CacheExists).toBe(false);
        expect(inactive2CacheExists).toBe(false);
        // Active profile cache must remain untouched
        expect(activeCacheExists).toBe(true);
      } finally {
        await fs.rm(dir1, { recursive: true, force: true }).catch(() => undefined);
        await fs.rm(dir2, { recursive: true, force: true }).catch(() => undefined);
        await fs.rm(activeDir, { recursive: true, force: true }).catch(() => undefined);
      }
    });
  });
});
