import express, { type NextFunction, type Request, type Response } from 'express';
import { verifySessionToken, type VerifiedSessionUser } from './authStore.ts';
import {
  deleteAdminMotionTemplate,
  getAdminMotionTemplatesPayload,
  getPublicMotionTemplatesPayload,
  importAdminMotionTemplates,
  reorderAdminMotionTemplates,
  toggleAdminMotionTemplate,
  upsertAdminMotionTemplate,
  type ServerMotionGroup,
  type ServerMotionStatus,
} from './motionTemplateStore.ts';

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
      error: 'Từ chối truy cập: Chỉ Quản trị viên (Admin) mới được chỉnh sửa thư viện Motion Templates.',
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

export function registerMotionTemplateRoutes(app: express.Express): void {
  const jsonParser = express.json({ limit: '12mb' });

  // Public read: overrides that are active + enabled + deletedIds
  app.get('/api/motion-templates/public', (_req: Request, res: Response) => {
    const payload = getPublicMotionTemplatesPayload();
    res.json({ ok: true, ...payload });
  });

  // Admin full read: all overrides, deletedIds, version snapshots, audit logs
  app.get('/api/motion-templates/admin', requireAdmin, (_req: Request, res: Response) => {
    const payload = getAdminMotionTemplatesPayload();
    res.json({ ok: true, ...payload });
  });

  // Admin create or update a Motion Template
  app.post('/api/motion-templates/admin/save', jsonParser, requireAdmin, (req: Request, res: Response) => {
    try {
      const user = getReqUser(req)!;
      const body = (req.body || {}) as {
        template?: unknown;
        note?: unknown;
        bumpVersion?: unknown;
      };
      const result = upsertAdminMotionTemplate(
        user,
        body.template,
        typeof body.note === 'string' ? body.note : undefined,
        body.bumpVersion !== false
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể lưu cấu hình Motion Template.',
      });
    }
  });

  // Admin toggle active/disabled/draft/testing status
  app.post('/api/motion-templates/admin/toggle', jsonParser, requireAdmin, (req: Request, res: Response) => {
    try {
      const user = getReqUser(req)!;
      const body = (req.body || {}) as {
        template?: unknown;
        enabled?: unknown;
        status?: unknown;
      };
      const updated = toggleAdminMotionTemplate(
        user,
        body.template,
        Boolean(body.enabled),
        typeof body.status === 'string' ? (body.status as ServerMotionStatus) : undefined
      );
      res.json({ ok: true, template: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể thay đổi trạng thái mẫu Motion.',
      });
    }
  });

  // Admin reorder or move groups
  app.post('/api/motion-templates/admin/reorder', jsonParser, requireAdmin, (req: Request, res: Response) => {
    try {
      const user = getReqUser(req)!;
      const body = (req.body || {}) as {
        items?: Array<{ id: string; sortOrder: number; group?: ServerMotionGroup }>;
      };
      const items = Array.isArray(body.items) ? body.items : [];
      const overrides = reorderAdminMotionTemplates(user, items);
      res.json({ ok: true, overrides });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể sắp xếp thứ tự mẫu.',
      });
    }
  });

  // Admin batch import JSON
  app.post('/api/motion-templates/admin/import', jsonParser, requireAdmin, (req: Request, res: Response) => {
    try {
      const user = getReqUser(req)!;
      const body = (req.body || {}) as {
        templates?: unknown;
        note?: unknown;
      };
      const templates = Array.isArray(body.templates) ? body.templates : [];
      if (templates.length === 0) {
        res.status(400).json({ error: 'Danh sách template JSON cần nhập đang trống.' });
        return;
      }
      const imported = importAdminMotionTemplates(
        user,
        templates,
        typeof body.note === 'string' ? body.note : undefined
      );
      res.json({ ok: true, templates: imported });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể nhập JSON Motion Templates.',
      });
    }
  });

  // Admin delete template
  app.delete('/api/motion-templates/admin/:id', requireAdmin, (req: Request, res: Response) => {
    try {
      const user = getReqUser(req)!;
      const id = String(req.params.id || '').trim();
      deleteAdminMotionTemplate(user, id);
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể xóa Motion Template.',
      });
    }
  });
}
