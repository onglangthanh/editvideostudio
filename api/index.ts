import type { Request, Response } from 'express';
import { createApiApp } from '../serverApp.ts';

const apiApp = createApiApp();

function normalizeVercelApiUrl(rawUrl: string | undefined): string {
  const url = rawUrl || '/api';
  const parsed = new URL(url, 'http://localhost');

  if (parsed.pathname === '/api/index' || parsed.pathname === '/api/index.ts') {
    const subPath = (parsed.searchParams.get('__path') || '').replace(/^\/+/, '');
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    return subPath ? `/api/${subPath}${qs ? `?${qs}` : ''}` : `/api${qs ? `?${qs}` : ''}`;
  }

  parsed.searchParams.delete('__path');
  const qs = parsed.searchParams.toString();

  if (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/')) {
    return `${parsed.pathname}${qs ? `?${qs}` : ''}`;
  }

  const cleanPath = parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`;
  return `/api${cleanPath}${qs ? `?${qs}` : ''}`;
}

export default function handler(req: Request, res: Response) {
  req.url = normalizeVercelApiUrl(req.url);

  const reqWithBody = req as Request & { _body?: boolean };
  if (
    !reqWithBody._body &&
    req.body !== undefined &&
    req.body !== null &&
    typeof req.body === 'object'
  ) {
    reqWithBody._body = true;
  }

  return apiApp(req, res);
}
