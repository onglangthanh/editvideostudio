import express, { type NextFunction, type Request, type Response } from 'express';
import { verifySessionToken, type VerifiedSessionUser } from './authStore.ts';
import {
  bulkToggleAdminTransitions,
  getAdminTransitionGovernance,
  getPublicTransitionGovernance,
  recordAdminFfmpegCompatibility,
  resetAdminTransitionConfig,
  updateAdminTransitionGovernance,
  validateUserTransitionSelection,
} from './transitionStore.ts';

function extractBearerToken(req: Request): string | null {
  const authHeader = req.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    return token || null;
  }
  return null;
}

function extractVerifiedUser(req: Request): VerifiedSessionUser | null {
  const bearer = extractBearerToken(req);
  if (bearer) {
    return verifySessionToken(bearer);
  }
  return null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = extractVerifiedUser(req);
  if (!user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập Admin.',
    });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({
      code: 'ADMIN_REQUIRED',
      error: 'Từ chối truy cập: Chỉ Quản trị viên (Admin) mới có quyền quản lý Transition Manager.',
    });
    return;
  }
  (req as Request & { studioUser?: VerifiedSessionUser }).studioUser = user;
  next();
}

function getReqUser(req: Request): VerifiedSessionUser | null {
  return (
    (req as Request & { studioUser?: VerifiedSessionUser }).studioUser ??
    extractVerifiedUser(req)
  );
}

export function registerTransitionRoutes(app: express.Express): void {
  const jsonParser = express.json({ limit: '1mb' });

  // Public read: returns ONLY Admin-enabled transitions & default settings
  app.get('/api/transitions/public', (_req: Request, res: Response) => {
    const config = getPublicTransitionGovernance();
    res.json({ ok: true, config });
  });

  // Validate requested effect IDs against Admin allowlist (blocks custom FFmpeg identifier injection)
  app.post('/api/transitions/validate-selection', jsonParser, (req: Request, res: Response) => {
    const body = (req.body || {}) as { effectIds?: unknown };
    const effectIds = Array.isArray(body.effectIds)
      ? body.effectIds.map((x) => String(x || ''))
      : [];
    const result = validateUserTransitionSelection(effectIds);
    if (!result.valid) {
      res.status(403).json({
        ok: false,
        code: 'TRANSITION_ACCESS_DENIED',
        error: 'Một số hiệu ứng chuyển cảnh chưa được Admin cấp phép hoặc không hợp lệ.',
        ...result,
      });
      return;
    }
    res.json({ ok: true, ...result });
  });

  // Admin full view (includes disabled & unsupported entries + audit logs)
  app.get('/api/transitions/admin', requireAdmin, (_req: Request, res: Response) => {
    const data = getAdminTransitionGovernance();
    res.json({ ok: true, ...data });
  });

  // Admin full config update (toggle, reorder, duration, default, recommended)
  app.put('/api/transitions/admin/config', jsonParser, requireAdmin, (req: Request, res: Response) => {
    try {
      const user = getReqUser(req)!;
      const body = (req.body || {}) as Record<string, unknown>;
      const updated = updateAdminTransitionGovernance(user, body);
      res.json({ ok: true, config: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể lưu cấu hình Transition Manager.',
      });
    }
  });

  // Admin batch enable/disable
  app.post(
    '/api/transitions/admin/bulk-toggle',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const body = (req.body || {}) as { ids?: unknown; enabled?: unknown };
        const ids = Array.isArray(body.ids) ? body.ids.map((x) => String(x || '')) : [];
        if (ids.length === 0) {
          res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 hiệu ứng.' });
          return;
        }
        const updated = bulkToggleAdminTransitions(user, ids, Boolean(body.enabled));
        res.json({ ok: true, config: updated });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể cập nhật hàng loạt.',
        });
      }
    }
  );

  // Admin save live FFmpeg.wasm compatibility probe
  app.post(
    '/api/transitions/admin/compatibility',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const body = (req.body || {}) as {
          supportedXfadeNames?: unknown;
          coreVersionHint?: unknown;
        };
        const names = Array.isArray(body.supportedXfadeNames)
          ? body.supportedXfadeNames.map((x) => String(x || ''))
          : [];
        const updated = recordAdminFfmpegCompatibility(
          user,
          names,
          typeof body.coreVersionHint === 'string' ? body.coreVersionHint : undefined
        );
        res.json({ ok: true, config: updated });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể lưu kết quả kiểm tra FFmpeg.',
        });
      }
    }
  );

  // Admin restore defaults
  app.post('/api/transitions/admin/reset', requireAdmin, (req: Request, res: Response) => {
    const user = getReqUser(req)!;
    const updated = resetAdminTransitionConfig(user);
    res.json({ ok: true, config: updated });
  });
}
