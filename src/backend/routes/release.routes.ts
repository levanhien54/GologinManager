import { Router, type Response } from 'express';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { authGuard, type AuthenticatedRequest } from '../middleware/auth.guard';
import { rbacGuard } from '../middleware/rbac.guard';
import {
  type ReleaseManifest,
  type CheckUpdateResult,
  compareSemVer,
} from '@shared/types/updater.types';

export const releaseRouter = Router();

// In-memory or persisted release manifest store
let currentManifest: ReleaseManifest = {
  version: '1.1.0',
  releaseDate: new Date().toISOString(),
  minSupportedVersion: '1.0.0',
  downloadUrl: '/api/v1/releases/download/GologinManager-Setup-1.1.0.exe',
  fileName: 'GologinManager-Setup-1.1.0.exe',
  releaseNotes: [
    'Bổ sung Bảng điều khiển Đồng bộ Chuột & Bàn phím thời gian thực (Multi-Browser Live Synchronizer Panel)',
    'Bổ sung Công cụ Quản lý & Chuyển đổi Cookies đa định dạng (Netscape cookies.txt, JSON RFC 6265, Base64)',
    'Nâng cấp Modal Cấu hình Hàng loạt Batch Config (Gán Proxy, Nhóm, Nhãn Tags, Đổi Vân Tay)',
    'Tối ưu hóa khả năng dọn dẹp Cache ổ cứng và thu hồi khóa phiên zombie',
  ],
  mandatory: false,
};

const publishReleaseSchema = z.object({
  version: z.string().trim().min(1).max(50),
  releaseDate: z.string().optional(),
  minSupportedVersion: z.string().optional(),
  downloadUrl: z.string().trim().min(1).max(1000),
  fileName: z.string().trim().min(1).max(200),
  sha512: z.string().optional(),
  releaseNotes: z.array(z.string().trim().min(1)).min(1),
  mandatory: z.boolean().optional(),
});

/**
 * GET /api/v1/releases/latest
 * Trả về thông tin bản phát hành mới nhất
 */
releaseRouter.get('/latest', (_req, res: Response) => {
  res.json({
    success: true,
    data: currentManifest,
  });
});

/**
 * GET /api/v1/releases/check-update?currentVersion=x.y.z
 * Kiểm tra xem có phiên bản cập nhật mới không
 */
releaseRouter.get('/check-update', (req, res: Response) => {
  const currentVersion = String(req.query.currentVersion || '1.0.0');
  const hasUpdate = compareSemVer(currentManifest.version, currentVersion) > 0;
  const isMandatory =
    currentManifest.mandatory ||
    (Boolean(currentManifest.minSupportedVersion) &&
      compareSemVer(currentManifest.minSupportedVersion!, currentVersion) > 0);

  const result: CheckUpdateResult = {
    hasUpdate,
    currentVersion,
    latestVersion: currentManifest.version,
    releaseNotes: currentManifest.releaseNotes,
    downloadUrl: currentManifest.downloadUrl,
    fileName: currentManifest.fileName,
    sha512: currentManifest.sha512,
    mandatory: isMandatory,
  };

  res.json({
    success: true,
    data: result,
  });
});

/**
 * POST /api/v1/releases/publish
 * Phát hành bản cập nhật mới (Yêu cầu quyền ADMIN)
 */
releaseRouter.post(
  '/publish',
  authGuard,
  rbacGuard([UserRole.ADMIN]),
  (req: AuthenticatedRequest, res: Response) => {
    const validation = publishReleaseSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({
        success: false,
        message: 'Dữ liệu phát hành không hợp lệ',
        errors: validation.error.flatten(),
      });
      return;
    }

    const data = validation.data;
    currentManifest = {
      version: data.version,
      releaseDate: data.releaseDate || new Date().toISOString(),
      minSupportedVersion: data.minSupportedVersion || '1.0.0',
      downloadUrl: data.downloadUrl,
      fileName: data.fileName,
      sha512: data.sha512,
      releaseNotes: data.releaseNotes,
      mandatory: Boolean(data.mandatory),
    };

    res.json({
      success: true,
      message: `Đã phát hành phiên bản v${currentManifest.version} thành công`,
      data: currentManifest,
    });
  },
);
