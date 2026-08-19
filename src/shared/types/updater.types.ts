export interface ReleaseManifest {
  version: string;
  releaseDate: string;
  minSupportedVersion?: string;
  downloadUrl: string;
  fileName: string;
  sha512?: string;
  releaseNotes: string[];
  mandatory?: boolean;
}

export interface CheckUpdateResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string[];
  downloadUrl: string;
  fileName: string;
  sha512?: string;
  mandatory: boolean;
}

export interface UpdateDownloadProgress {
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
  speedBps: number;
  formattedSpeed: string;
}

export type UpdaterStatus =
  | 'IDLE'
  | 'CHECKING'
  | 'AVAILABLE'
  | 'NOT_AVAILABLE'
  | 'DOWNLOADING'
  | 'DOWNLOADED'
  | 'ERROR';

export interface UpdaterState {
  status: UpdaterStatus;
  currentVersion: string;
  updateInfo: CheckUpdateResult | null;
  downloadProgress: UpdateDownloadProgress | null;
  downloadedFilePath: string | null;
  errorMessage: string | null;
}

/**
 * So khớp 2 phiên bản SemVer (x.y.z)
 * Trả về: 1 nếu v1 > v2, -1 nếu v1 < v2, 0 nếu bằng nhau.
 */
export function compareSemVer(v1: string, v2: string): number {
  const clean1 = v1.replace(/^v/, '').split('-')[0];
  const clean2 = v2.replace(/^v/, '').split('-')[0];

  const parts1 = clean1.split('.').map((p) => parseInt(p, 10) || 0);
  const parts2 = clean2.split('.').map((p) => parseInt(p, 10) || 0);

  const len = Math.max(parts1.length, parts2.length);
  for (let i = 0; i < len; i++) {
    const num1 = parts1[i] || 0;
    const num2 = parts2[i] || 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }
  return 0;
}
