import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { logger } from '../utils/logger';

export interface CacheCleanResult {
  success: boolean;
  bytesFreed: number;
  formattedFreed: string;
  clearedTargets: string[];
}

const DISPOSABLE_CACHE_SUBPATHS = [
  path.join('Default', 'Cache'),
  path.join('Default', 'Code Cache'),
  path.join('Default', 'GPUCache'),
  path.join('Default', 'DawnCache'),
  path.join('Default', 'GrShaderCache'),
  path.join('Default', 'ShaderCache'),
  path.join('Default', 'Service Worker', 'CacheStorage'),
  path.join('Default', 'Service Worker', 'ScriptCache'),
  path.join('Default', 'File System'),
  path.join('Crashpad'),
  path.join('BrowserMetrics'),
  path.join('logs'),
] as const;

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.floor(Math.log(bytes) / Math.log(1024));
  const normalizedIndex = Math.min(index, units.length - 1);
  const value = bytes / (1024 ** normalizedIndex);
  return `${value.toFixed(value < 10 && normalizedIndex > 0 ? 1 : 0)} ${units[normalizedIndex]}`;
}

async function getPathSize(targetPath: string): Promise<number> {
  try {
    const stat = await fs.stat(targetPath);
    if (stat.isFile()) return stat.size;
    if (!stat.isDirectory()) return 0;

    let total = 0;
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    for (const entry of entries) {
      const childPath = path.join(targetPath, entry.name);
      if (entry.isDirectory()) {
        total += await getPathSize(childPath);
      } else if (entry.isFile()) {
        const fileStat = await fs.stat(childPath).catch(() => null);
        if (fileStat) total += fileStat.size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

export class DiskCacheCleanerService {
  /**
   * Identifies all candidate root directories for a given GoLogin profile.
   */
  static getProfileDirectories(gologinProfileId: string): string[] {
    if (!/^[A-Za-z0-9_-]+$/.test(gologinProfileId)) {
      throw new Error('Invalid GoLogin profile id');
    }

    const homeDir = os.homedir();
    const tempDir = os.tmpdir();

    return [
      path.resolve(homeDir, '.gologin', 'profiles', gologinProfileId),
      path.resolve(tempDir, `gologin_profile_${gologinProfileId}`),
      path.resolve(tempDir, `gologin-manager-${gologinProfileId}`),
    ];
  }

  /**
   * Identifies temporary zip archives associated with a profile.
   */
  static getTemporaryZipTargets(gologinProfileId: string): string[] {
    if (!/^[A-Za-z0-9_-]+$/.test(gologinProfileId)) {
      throw new Error('Invalid GoLogin profile id');
    }

    const tempDir = os.tmpdir();
    return [
      path.resolve(tempDir, `gologin_${gologinProfileId}.zip`),
      path.resolve(tempDir, `gologin_${gologinProfileId}_upload.zip`),
    ];
  }

  /**
   * Purges non-essential cache subdirectories for a specific profile while
   * strictly safeguarding cookies, localStorage, indexedDB, and preferences.
   */
  static async purgeProfileCache(gologinProfileId: string): Promise<CacheCleanResult> {
    if (!/^[A-Za-z0-9_-]+$/.test(gologinProfileId)) {
      throw new Error('Invalid GoLogin profile id');
    }

    let totalBytesFreed = 0;
    const clearedTargets: string[] = [];

    // 1. Clean disposable cache subfolders inside profile directories
    const profileDirs = this.getProfileDirectories(gologinProfileId);
    for (const profileDir of profileDirs) {
      try {
        const dirStat = await fs.stat(profileDir).catch(() => null);
        if (!dirStat || !dirStat.isDirectory()) continue;

        for (const subpath of DISPOSABLE_CACHE_SUBPATHS) {
          const targetDir = path.resolve(profileDir, subpath);
          // Directory traversal defense
          if (!targetDir.startsWith(`${profileDir}${path.sep}`)) continue;

          const targetStat = await fs.stat(targetDir).catch(() => null);
          if (targetStat) {
            const size = await getPathSize(targetDir);
            await fs.rm(targetDir, { recursive: true, force: true }).catch(() => undefined);
            totalBytesFreed += size;
            clearedTargets.push(targetDir);
          }
        }
      } catch (err: unknown) {
        logger.warn('[CacheCleaner] Error cleaning profile directory', {
          profileDir,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 2. Remove residual temporary zip files
    const zipTargets = this.getTemporaryZipTargets(gologinProfileId);
    for (const zipPath of zipTargets) {
      try {
        const zipStat = await fs.stat(zipPath).catch(() => null);
        if (zipStat && zipStat.isFile()) {
          totalBytesFreed += zipStat.size;
          await fs.rm(zipPath, { force: true }).catch(() => undefined);
          clearedTargets.push(zipPath);
        }
      } catch {
        // Ignored if missing
      }
    }

    logger.info('[CacheCleaner] Purge completed', {
      gologinProfileId,
      bytesFreed: totalBytesFreed,
      targetsCount: clearedTargets.length,
    });

    return {
      success: true,
      bytesFreed: totalBytesFreed,
      formattedFreed: formatBytes(totalBytesFreed),
      clearedTargets,
    };
  }

  /**
   * Purges disposable caches for all inactive profiles on this desktop worker.
   */
  static async purgeAllInactiveProfilesCache(
    allGologinProfileIds: string[],
    activeGologinIds: string[],
  ): Promise<CacheCleanResult> {
    const activeSet = new Set(activeGologinIds);
    const candidateIds = allGologinProfileIds.filter((id) => !activeSet.has(id));

    let totalBytesFreed = 0;
    const allClearedTargets: string[] = [];

    for (const gologinId of candidateIds) {
      try {
        const result = await this.purgeProfileCache(gologinId);
        totalBytesFreed += result.bytesFreed;
        allClearedTargets.push(...result.clearedTargets);
      } catch (err: unknown) {
        logger.warn('[CacheCleaner] Failed purging single profile in bulk operation', {
          gologinId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      success: true,
      bytesFreed: totalBytesFreed,
      formattedFreed: formatBytes(totalBytesFreed),
      clearedTargets: allClearedTargets,
    };
  }
}
