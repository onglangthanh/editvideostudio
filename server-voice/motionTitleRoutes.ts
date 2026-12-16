import express, { type NextFunction, type Request, type Response } from 'express';
import { verifySessionToken, type VerifiedSessionUser } from './authStore.ts';
import {
  deleteAdminMotionTitle,
  getAdminMotionTitlesPayload,
  getPublicMotionTitlesPayload,
  importAdminMotionTitles,
  upsertAdminMotionTitle,
} from './motionTitleStore.ts';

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
  return bearer ? verifySessionToken(bearer) : null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = extractVerifiedUser(req);
  if (!user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Vui lòng đăng nhập tài khoản Admin để quản lý Motion Title Studio.',
    });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({
      code: 'ADMIN_REQUIRED',
      error: 'Chỉ Admin mới được chỉnh sửa cấu trúc và khóa thuộc tính Motion Title.',
    });
    return;
  }
  (req as Request & { studioUser?: VerifiedSessionUser }).studioUser = user;
  next();
}

export function registerMotionTitleRoutes(app: express.Express): void {
  const jsonParser = express.json({ limit: '16mb' });

  app.get('/api/motion-title-templates/public', (_req: Request, res: Response) => {
    const payload = getPublicMotionTitlesPayload();
    res.json({ ok: true, ...payload });
  });

  app.get('/api/motion-title-templates/admin', requireAdmin, (_req: Request, res: Response) => {
    const payload = getAdminMotionTitlesPayload();
    res.json({ ok: true, ...payload });
  });

  app.post(
    '/api/motion-title-templates/admin/save',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = (req as Request & { studioUser?: VerifiedSessionUser }).studioUser!;
        const body = (req.body || {}) as {
          template?: unknown;
          note?: unknown;
          bumpVersion?: unknown;
        };
        const result = upsertAdminMotionTitle(
          user,
          body.template,
          typeof body.note === 'string' ? body.note : undefined,
          body.bumpVersion !== false
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể lưu Motion Title Template.',
        });
      }
    }
  );

  app.post(
    '/api/motion-title-templates/admin/import',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = (req as Request & { studioUser?: VerifiedSessionUser }).studioUser!;
        const body = (req.body || {}) as {
          templates?: unknown;
          note?: unknown;
        };
        const templates = Array.isArray(body.templates) ? body.templates : [];
        if (templates.length === 0) {
          res.status(400).json({ error: 'Danh sách JSON cần nhập đang trống.' });
          return;
        }
        const imported = importAdminMotionTitles(
          user,
          templates,
          typeof body.note === 'string' ? body.note : undefined
        );
        res.json({ ok: true, templates: imported });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể nhập JSON Motion Title.',
        });
      }
    }
  );

  app.delete(
    '/api/motion-title-templates/admin/:id',
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = (req as Request & { studioUser?: VerifiedSessionUser }).studioUser!;
        const id = String(req.params.id || '').trim();
        deleteAdminMotionTitle(user, id);
        res.json({ ok: true, id });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể xóa Motion Title Template.',
        });
      }
    }
  );
}
