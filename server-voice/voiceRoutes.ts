import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  GEMINI_PREBUILT_VOICES,
  GEMINI_TTS_MODELS,
  type VoiceConfigurationSnapshot,
  type VoicePronunciationConfig,
  type VoiceStatus,
} from '../src/voice-tts/types.ts';
import {
  adminDeleteServerAccount,
  adminUpsertServerAccount,
  authenticateServerAccount,
  authenticateServerAdminPin,
  changeServerOwnPassword,
  listServerAccountsPublic,
  registerServerMemberAccount,
  signSessionToken,
  verifySessionToken,
  type VerifiedSessionUser,
} from './authStore.ts';
import {
  appendVoiceAuditLog,
  approveVoiceRecord,
  archiveVoiceRecord,
  createVoiceRecord,
  loadVoiceDb,
  parseWavMetadata,
  resolveSafeAudioFilePath,
  restoreVoiceRecord,
  saveOutputWavFile,
  saveSampleWavFile,
  saveVoiceDb,
  setGlobalDefaultVoice,
  setProjectDefaultVoice,
  suspendVoiceRecord,
  updateVoiceRecord,
  type DefaultConflictErrorPayload,
} from './voiceStore.ts';

const SESSION_COOKIE_NAME = 'tl_studio_session';

function getGeminiApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return '';
  return key;
}

let cachedTtsKey = '';
let cachedTtsClient: GoogleGenAI | null = null;
function getTtsGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (cachedTtsClient && cachedTtsKey === apiKey) return cachedTtsClient;
  cachedTtsKey = apiKey;
  cachedTtsClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedTtsClient;
}

let cachedTextKey = '';
let cachedTextClient: GoogleGenAI | null = null;
function getTextGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (cachedTextClient && cachedTextKey === apiKey) return cachedTextClient;
  cachedTextKey = apiKey;
  cachedTextClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedTextClient;
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto.split(',')[0].trim() === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = 60 * 60 * 24;
  const attrs = isHttpsRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; ${attrs}`
  );
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = isHttpsRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${attrs}`
  );
}

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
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

function requireAuthenticated(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const user = extractVerifiedUser(req);
  if (!user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Vui lòng đăng nhập tài khoản để thực hiện thao tác này.',
    });
    return;
  }
  (req as Request & { studioUser?: VerifiedSessionUser }).studioUser = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = extractVerifiedUser(req);
  if (!user) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại bằng tài khoản Admin.',
    });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({
      code: 'ADMIN_REQUIRED',
      error: 'Từ chối truy cập: Chỉ Quản trị viên (Admin) mới có quyền quản trị Voice Library.',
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

function applyPronunciationGlossary(
  text: string,
  pronunciationConfig?: VoicePronunciationConfig
): string {
  if (!pronunciationConfig || !Array.isArray(pronunciationConfig.glossary)) {
    return text;
  }
  let out = text;
  for (const rule of pronunciationConfig.glossary) {
    const term = (rule.term || '').trim();
    const spoken = (rule.spokenForm || '').trim();
    if (!term || !spoken) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu');
    out = out.replace(regex, spoken);
  }
  return out;
}

function buildEffectiveStylePrompt(
  baseStyle: string,
  customNote: string | undefined,
  speakingRate: number
): string {
  const parts: string[] = [];
  if (baseStyle.trim()) parts.push(baseStyle.trim());
  if (customNote && customNote.trim()) parts.push(customNote.trim());
  if (Math.abs(speakingRate - 1) >= 0.05) {
    if (speakingRate < 0.9) {
      parts.push(`Đọc chậm rãi, rõ từng chữ (tốc độ khoảng ${speakingRate.toFixed(2)}x).`);
    } else if (speakingRate > 1.1) {
      parts.push(`Đọc nhịp nhanh hơn, dứt khoát (tốc độ khoảng ${speakingRate.toFixed(2)}x).`);
    }
  }
  return parts.join(' ').trim();
}

function mapTtsError(
  err: unknown,
  modelId: string,
  voiceId: string
): { status: number; code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      code: 'TTS_PERMISSION_DENIED',
      message: `API Key hiện tại không có quyền gọi model "${modelId}" hoặc bị từ chối quyền. Kiểm tra GEMINI_API_KEY trong Settings > Secrets.`,
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      code: 'TTS_QUOTA_EXCEEDED',
      message: `Gemini TTS API (${modelId}) đang chạm giới hạn lượt gọi (429). Vui lòng thử lại sau ít giây hoặc kiểm tra hạn mức tài khoản.`,
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      code: 'TTS_MODEL_OR_VOICE_NOT_FOUND',
      message: `Model "${modelId}" hoặc Voice ID "${voiceId}" không tồn tại hoặc tài khoản hiện tại chưa được cấp quyền sử dụng. Hệ thống không tự thay thế bằng giọng khác.`,
    };
  }
  if (lower.includes('invalid_argument') || lower.includes('400')) {
    return {
      status: 400,
      code: 'TTS_INVALID_ARGUMENT',
      message: `Cấu hình giọng (Model: "${modelId}", Voice ID: "${voiceId}") không hợp lệ hoặc không được API hỗ trợ: ${raw}`,
    };
  }
  return {
    status: 502,
    code: 'TTS_PROVIDER_ERROR',
    message: `Không thể tạo âm thanh từ Gemini TTS (${modelId} · ${voiceId}): ${raw}`,
  };
}

async function synthesizeSpeechWav(params: {
  modelId: string;
  voiceId: string;
  text: string;
  stylePrompt?: string;
  pronunciationConfig?: VoicePronunciationConfig;
  speakingRate?: number;
}): Promise<Buffer> {
  const ttsAi = getTtsGeminiClient();
  if (!ttsAi) {
    const err = new Error(
      'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets trên máy chủ.'
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'MISSING_GEMINI_API_KEY';
    throw err;
  }

  const processedText = applyPronunciationGlossary(
    params.text.trim(),
    params.pronunciationConfig
  );
  if (!processedText) {
    const err = new Error('Văn bản đầu vào đang trống.') as Error & {
      status?: number;
      code?: string;
    };
    err.status = 400;
    err.code = 'EMPTY_TEXT';
    throw err;
  }

  const effectiveStyle = buildEffectiveStylePrompt(
    params.stylePrompt || '',
    undefined,
    params.speakingRate ?? 1
  );

  const partPayload: {
    text: string;
    speechMetadata?: { style: string };
  } = {
    text: processedText,
  };
  if (effectiveStyle) {
    partPayload.speechMetadata = { style: effectiveStyle };
  }

  const response = await ttsAi.models.generateContent({
    model: params.modelId,
    contents: [
      {
        role: 'user',
        parts: [partPayload],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voiceId,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => Boolean(p.inlineData?.data));
  const base64Audio = audioPart?.inlineData?.data;
  if (!base64Audio) {
    throw new Error(
      `Gemini TTS (${params.modelId} · ${params.voiceId}) không trả về dữ liệu âm thanh.`
    );
  }
  return Buffer.from(base64Audio, 'base64');
}

export function registerVoiceAndAuthRoutes(app: express.Express): void {
  const jsonParser = express.json({ limit: '4mb' });

  // ---------- Auth Routes (Server-Verified RBAC + Bearer Token) ----------

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const bearerUser = extractVerifiedUser(req);
    if (bearerUser) {
      res.json({
        authenticated: true,
        user: bearerUser,
        token: extractBearerToken(req),
      });
      return;
    }
    const cookies = parseCookies(req);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    const cookieUser = verifySessionToken(cookieToken);
    if (!cookieUser) {
      res.json({ authenticated: false, user: null, token: null });
      return;
    }
    res.json({
      authenticated: true,
      user: cookieUser,
      token: cookieToken,
    });
  });

  app.post('/api/auth/login', jsonParser, (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as { identifier?: string; password?: string };
      const result = authenticateServerAccount(
        String(body.identifier || ''),
        String(body.password || '')
      );
      if (!result.ok) {
        res.status(401).json({ ok: false, message: result.message });
        return;
      }
      setSessionCookie(req, res, result.token);
      res.json({
        ok: true,
        token: result.token,
        user: {
          userId: result.account.id,
          username: result.account.username,
          displayName: result.account.displayName,
          role: result.account.role,
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Lỗi máy chủ khi đăng nhập.',
      });
    }
  });

  app.post('/api/auth/pin', jsonParser, (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as { pin?: string; operatorName?: string };
      const result = authenticateServerAdminPin(
        String(body.pin || ''),
        typeof body.operatorName === 'string' ? body.operatorName : undefined
      );
      if (!result.ok) {
        res.status(401).json({ ok: false, message: result.message });
        return;
      }
      setSessionCookie(req, res, result.token);
      res.json({
        ok: true,
        token: result.token,
        user: {
          userId: result.account.id,
          username: result.account.username,
          displayName: result.account.displayName,
          role: result.account.role,
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Lỗi máy chủ khi xác thực PIN.',
      });
    }
  });

  app.post('/api/auth/register', jsonParser, (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      username?: string;
      displayName?: string;
      password?: string;
    };
    const result = registerServerMemberAccount(
      String(body.username || ''),
      String(body.displayName || ''),
      String(body.password || '')
    );
    if (!result.ok) {
      res.status(400).json({ ok: false, message: result.message });
      return;
    }
    setSessionCookie(req, res, result.token);
    res.json({
      ok: true,
      token: result.token,
      user: {
        userId: result.account.id,
        username: result.account.username,
        displayName: result.account.displayName,
        role: result.account.role,
      },
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const hasCustomHeader = req.get('x-requested-with') === 'XMLHttpRequest';
    const hasBearer = Boolean(extractBearerToken(req));
    if (!hasCustomHeader && !hasBearer) {
      res.status(403).json({ ok: false, error: 'Missing required CSRF protection header.' });
      return;
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/change-password',
    jsonParser,
    requireAuthenticated,
    (req: Request, res: Response) => {
      const user = getReqUser(req)!;
      const body = (req.body || {}) as { currentPassword?: string; newPassword?: string };
      const result = changeServerOwnPassword(
        user.userId,
        String(body.currentPassword || ''),
        String(body.newPassword || '')
      );
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true });
    }
  );

  app.get('/api/auth/accounts', requireAdmin, (_req: Request, res: Response) => {
    res.json({ ok: true, accounts: listServerAccountsPublic() });
  });

  app.post(
    '/api/auth/accounts',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      const body = (req.body || {}) as {
        id?: string;
        username?: string;
        displayName?: string;
        role?: 'admin' | 'editor';
        password?: string;
      };
      const result = adminUpsertServerAccount({
        id: body.id,
        username: String(body.username || ''),
        displayName: String(body.displayName || ''),
        role: body.role === 'admin' ? 'admin' : 'editor',
        password: body.password,
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/auth/accounts/:id',
    requireAdmin,
    (req: Request, res: Response) => {
      const user = getReqUser(req)!;
      const result = adminDeleteServerAccount(String(req.params.id || ''), user.userId);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------- Voice Library: Public / Standard User Query (Approved ONLY) ----------

  app.get('/api/voice-library', (req: Request, res: Response) => {
    const db = loadVoiceDb();
    const projectId = String(req.query.projectId || '').trim();
    // Standard users ONLY receive approved voices! Never expose testing or archived records here.
    const approvedVoices = db.voices.filter((v) => v.status === 'approved');

    // Provide minimal status hints for defaults if a configured default was archived/suspended
    const globalDefVoice = db.defaults.globalDefaultVoiceLibraryId
      ? db.voices.find((v) => v.voiceLibraryId === db.defaults.globalDefaultVoiceLibraryId)
      : undefined;
    const projectDefRecord = projectId ? db.defaults.projectDefaults[projectId] : undefined;
    const projectDefVoice = projectDefRecord
      ? db.voices.find((v) => v.voiceLibraryId === projectDefRecord.voiceLibraryId)
      : undefined;

    res.json({
      ok: true,
      voices: approvedVoices,
      defaults: db.defaults,
      defaultDiagnostics: {
        globalDefaultStatus: globalDefVoice?.status ?? null,
        globalDefaultAvailable: globalDefVoice?.isAvailable ?? null,
        projectDefaultStatus: projectDefVoice?.status ?? null,
        projectDefaultAvailable: projectDefVoice?.isAvailable ?? null,
      },
    });
  });

  // ---------- Voice Library: Admin Queries & Management (Strictly Admin Only) ----------

  app.get('/api/voice-library/admin', requireAdmin, (_req: Request, res: Response) => {
    const db = loadVoiceDb();
    res.json({
      ok: true,
      voices: db.voices,
      defaults: db.defaults,
      auditLogs: db.auditLogs,
    });
  });

  app.get('/api/tts/capabilities', requireAdmin, async (_req: Request, res: Response) => {
    const ttsAi = getTtsGeminiClient();
    const geminiConfigured = Boolean(ttsAi);
    const models = await Promise.all(
      GEMINI_TTS_MODELS.map(async (spec) => {
        if (!ttsAi) {
          return {
            modelId: spec.id,
            label: spec.label,
            available: false,
            description: spec.summary,
            errorMessage: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets.',
          };
        }
        try {
          await ttsAi.models.get({ model: spec.id });
          return {
            modelId: spec.id,
            label: spec.label,
            available: true,
            description: spec.summary,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            modelId: spec.id,
            label: spec.label,
            available: false,
            description: spec.summary,
            errorMessage: msg,
          };
        }
      })
    );

    res.json({
      geminiConfigured,
      checkedAt: Date.now(),
      models,
      prebuiltVoices: GEMINI_PREBUILT_VOICES,
      supportsCustomVoices: false,
      customVoiceNote:
        'Tài khoản Gemini API tiêu chuẩn sử dụng các giọng dựng sẵn của Google (Prebuilt Voices) kết hợp cấu hình phong cách đọc (Style Prompt) theo từng model. Nếu tài khoản có Custom Voice Resource ID riêng, Admin có thể khai báo mã tài nguyên để tham chiếu.',
    });
  });

  app.post('/api/voice-library', jsonParser, requireAdmin, (req: Request, res: Response) => {
    const user = getReqUser(req)!;
    const body = (req.body || {}) as {
      displayName?: string;
      description?: string;
      provider?: 'google_gemini';
      voiceSourceType?: 'prebuilt' | 'custom';
      providerResourceId?: string;
      modelId?: string;
      voiceId?: string;
      language?: string;
      approvedStylePrompt?: string;
      pronunciationConfig?: VoicePronunciationConfig;
      supportedParams?: Record<string, unknown>;
      approveImmediately?: boolean;
    };

    if (!String(body.displayName || '').trim()) {
      res.status(400).json({ error: 'Vui lòng nhập tên hiển thị cho giọng đọc.' });
      return;
    }
    if (!String(body.modelId || '').trim() || !String(body.voiceId || '').trim()) {
      res.status(400).json({ error: 'Bắt buộc phải có Model ID và Voice ID chính xác.' });
      return;
    }

    const created = createVoiceRecord(user, {
      displayName: String(body.displayName),
      description: body.description,
      provider: body.provider || 'google_gemini',
      voiceSourceType: body.voiceSourceType === 'custom' ? 'custom' : 'prebuilt',
      providerResourceId: body.providerResourceId,
      modelId: String(body.modelId),
      voiceId: String(body.voiceId),
      language: body.language || 'vi-VN',
      approvedStylePrompt: body.approvedStylePrompt,
      pronunciationConfig: body.pronunciationConfig,
      supportedParams: body.supportedParams as never,
      approveImmediately: Boolean(body.approveImmediately),
    });

    res.status(201).json({ ok: true, voice: created });
  });

  app.patch(
    '/api/voice-library/:voiceLibraryId',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const voiceLibraryId = String(req.params.voiceLibraryId || '').trim();
        const body = (req.body || {}) as Record<string, unknown>;
        const updated = updateVoiceRecord(user, voiceLibraryId, {
          displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          modelId: typeof body.modelId === 'string' ? body.modelId : undefined,
          voiceId: typeof body.voiceId === 'string' ? body.voiceId : undefined,
          voiceSourceType:
            body.voiceSourceType === 'custom'
              ? 'custom'
              : body.voiceSourceType === 'prebuilt'
              ? 'prebuilt'
              : undefined,
          providerResourceId:
            typeof body.providerResourceId === 'string' ? body.providerResourceId : undefined,
          language: typeof body.language === 'string' ? body.language : undefined,
          approvedStylePrompt:
            typeof body.approvedStylePrompt === 'string' ? body.approvedStylePrompt : undefined,
          pronunciationConfig: body.pronunciationConfig as VoicePronunciationConfig | undefined,
          supportedParams: body.supportedParams as never,
          isAvailable: typeof body.isAvailable === 'boolean' ? body.isAvailable : undefined,
          unavailableReason:
            typeof body.unavailableReason === 'string' ? body.unavailableReason : undefined,
          versionNote: typeof body.versionNote === 'string' ? body.versionNote : undefined,
        });
        res.json({ ok: true, voice: updated });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể cập nhật cấu hình giọng.',
        });
      }
    }
  );

  app.post(
    '/api/voice-library/:voiceLibraryId/approve',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const voice = approveVoiceRecord(user, String(req.params.voiceLibraryId || '').trim());
        res.json({ ok: true, voice });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể phê duyệt giọng đọc.',
        });
      }
    }
  );

  app.post(
    '/api/voice-library/:voiceLibraryId/suspend',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const voice = suspendVoiceRecord(user, String(req.params.voiceLibraryId || '').trim());
        res.json({ ok: true, voice });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể tạm ngừng giọng đọc.',
        });
      }
    }
  );

  app.post(
    '/api/voice-library/:voiceLibraryId/archive',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const body = (req.body || {}) as {
          confirmArchive?: boolean;
          replacementVoiceLibraryId?: string | null;
        };
        const result = archiveVoiceRecord(
          user,
          String(req.params.voiceLibraryId || '').trim(),
          {
            confirmArchive: Boolean(body.confirmArchive),
            replacementVoiceLibraryId: body.replacementVoiceLibraryId ?? null,
          }
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        const conflict =
          typeof err === 'object' && err !== null && 'conflictPayload' in err
            ? (err as { conflictPayload?: DefaultConflictErrorPayload }).conflictPayload
            : undefined;
        if (conflict) {
          res.status(409).json(conflict);
          return;
        }
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể lưu trữ giọng đọc.',
        });
      }
    }
  );

  app.post(
    '/api/voice-library/:voiceLibraryId/restore',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const body = (req.body || {}) as { targetStatus?: VoiceStatus };
        const targetStatus: 'testing' | 'approved' =
          body.targetStatus === 'approved' ? 'approved' : 'testing';
        const voice = restoreVoiceRecord(
          user,
          String(req.params.voiceLibraryId || '').trim(),
          targetStatus
        );
        res.json({ ok: true, voice });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể khôi phục giọng đọc.',
        });
      }
    }
  );

  app.post(
    '/api/voice-library/default/global',
    jsonParser,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const body = (req.body || {}) as { voiceLibraryId?: string | null };
        const defaults = setGlobalDefaultVoice(
          user,
          body.voiceLibraryId ? String(body.voiceLibraryId).trim() : null
        );
        res.json({ ok: true, defaults });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Không thể cập nhật giọng mặc định chung.',
        });
      }
    }
  );

  // Project-specific default (requires authenticated user: Admin or Member with project edit permission)
  app.post(
    '/api/voice-library/default/project',
    jsonParser,
    requireAuthenticated,
    (req: Request, res: Response) => {
      try {
        const user = getReqUser(req)!;
        const body = (req.body || {}) as {
          projectId?: string;
          projectName?: string;
          voiceLibraryId?: string | null;
        };
        const defaults = setProjectDefaultVoice(
          user,
          String(body.projectId || ''),
          String(body.projectName || ''),
          body.voiceLibraryId ? String(body.voiceLibraryId).trim() : null
        );
        res.json({ ok: true, defaults });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Không thể cập nhật giọng mặc định riêng của dự án.',
        });
      }
    }
  );

  // Admin sandbox TTS test & sample generator
  app.post('/api/tts/admin/test', jsonParser, requireAdmin, async (req: Request, res: Response) => {
    const user = getReqUser(req)!;
    const body = (req.body || {}) as {
      voiceLibraryId?: string;
      modelId?: string;
      voiceId?: string;
      text?: string;
      stylePrompt?: string;
      pronunciationConfig?: VoicePronunciationConfig;
      speakingRate?: number;
      saveAsSample?: boolean;
    };

    const db = loadVoiceDb();
    const linkedVoice = body.voiceLibraryId
      ? db.voices.find((v) => v.voiceLibraryId === body.voiceLibraryId)
      : undefined;

    const modelId = (body.modelId || linkedVoice?.modelId || '').trim();
    const voiceId = (body.voiceId || linkedVoice?.voiceId || '').trim();
    const text = String(body.text || '').trim();

    if (!modelId || !voiceId || !text) {
      res.status(400).json({
        error: 'Cần nhập đầy đủ Model ID, Voice ID và văn bản thử nghiệm.',
      });
      return;
    }

    try {
      const wavBuffer = await synthesizeSpeechWav({
        modelId,
        voiceId,
        text,
        stylePrompt:
          body.stylePrompt !== undefined ? body.stylePrompt : linkedVoice?.approvedStylePrompt,
        pronunciationConfig:
          body.pronunciationConfig ?? linkedVoice?.pronunciationConfig,
        speakingRate: body.speakingRate ?? linkedVoice?.supportedParams.speakingRate ?? 1,
      });
      const wavMeta = parseWavMetadata(wavBuffer);

      let audioUrl = '';
      let updatedVoice = linkedVoice;

      if (body.saveAsSample && linkedVoice) {
        const savedSample = saveSampleWavFile(linkedVoice.voiceLibraryId, wavBuffer);
        audioUrl = savedSample.audioUrl;
        const freshDb = loadVoiceDb();
        const idx = freshDb.voices.findIndex(
          (v) => v.voiceLibraryId === linkedVoice.voiceLibraryId
        );
        if (idx >= 0) {
          freshDb.voices[idx] = {
            ...freshDb.voices[idx],
            sampleAudioUrl: savedSample.audioUrl,
            sampleText: text,
            sampleDurationSec: wavMeta.durationSec,
            sampleGeneratedAt: Date.now(),
            isAvailable: true,
            unavailableReason: undefined,
          };
          updatedVoice = freshDb.voices[idx];
          appendVoiceAuditLog(
            freshDb,
            user,
            'generate_sample',
            `Tạo & lưu file mẫu cho giọng "${updatedVoice.displayName}" (${modelId} · ${voiceId})`,
            { voiceLibraryId: updatedVoice.voiceLibraryId }
          );
          saveVoiceDb(freshDb);
        }
      } else {
        const testId = `test_${crypto.randomUUID().slice(0, 10)}`;
        const savedOut = saveOutputWavFile(testId, wavBuffer);
        audioUrl = savedOut.audioUrl;
        const freshDb = loadVoiceDb();
        appendVoiceAuditLog(
          freshDb,
          user,
          'test_tts',
          `Thử nghiệm giọng ${modelId} · ${voiceId}${
            linkedVoice ? ` (${linkedVoice.displayName})` : ''
          }`,
          { voiceLibraryId: linkedVoice?.voiceLibraryId }
        );
        saveVoiceDb(freshDb);
      }

      res.json({
        ok: true,
        audioUrl,
        durationSec: wavMeta.durationSec,
        sampleRateHz: wavMeta.sampleRateHz,
        sizeBytes: wavMeta.sizeBytes,
        modelId,
        voiceId,
        voice: updatedVoice,
      });
    } catch (err) {
      const mapped = mapTtsError(err, modelId, voiceId);
      res.status(mapped.status).json({
        error: mapped.message,
        code: mapped.code,
      });
    }
  });

  // ---------- Super Editor Text-to-Speech Module Routes ----------

  app.post('/api/tts/prepare-text', jsonParser, async (req: Request, res: Response) => {
    const ai = getTextGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets để chuẩn bị văn bản đọc.',
      });
      return;
    }

    const body = (req.body || {}) as {
      rawText?: string;
      brandName?: string;
      language?: string;
      voiceLibraryId?: string;
    };
    const rawText = String(body.rawText || '').trim();
    if (!rawText) {
      res.status(400).json({ error: 'Văn bản đầu vào đang trống.' });
      return;
    }

    const db = loadVoiceDb();
    const voice = body.voiceLibraryId
      ? db.voices.find((v) => v.voiceLibraryId === body.voiceLibraryId && v.status === 'approved')
      : undefined;
    const glossaryLines =
      voice?.pronunciationConfig?.glossary
        ?.map((g) => `- "${g.term}" -> đọc thành "${g.spokenForm}"${g.note ? ` (${g.note})` : ''}`)
        .join('\n') || '';

    try {
      const systemInstruction =
        'Bạn là chuyên gia biên tập lời bình (Voice-over Script Editor) cho hệ thống đọc Text-to-Speech.\n' +
        'NHIỆM VỤ:\n' +
        '1. Điều chỉnh dấu câu (dấu phẩy, dấu chấm, xuống dòng) để tạo nhịp nghỉ tự nhiên khi đọc thành tiếng.\n' +
        '2. Chuyển các con số, đơn vị kỹ thuật (mm, m², %, kg, độ C, x, /...), ký hiệu và chữ viết tắt phổ biến thành cách đọc tự nhiên bằng chữ (ví dụ: "18mm" -> "18 mi-li-mét", "QC" -> "kiểm định chất lượng QC" hoặc theo từ điển phát âm).\n' +
        '3. Xử lý tên riêng, tên thương hiệu và thuật ngữ kỹ thuật cho trôi chảy.\n' +
        '4. TUYỆT ĐỐI KHÔNG làm sai lệch ý nghĩa, KHÔNG thay đổi số liệu, thông số kỹ thuật hay thông điệp gốc.\n' +
        '5. Liệt kê ngắn gọn các điểm đã điều chỉnh và đề xuất cách đọc cho từ khó/thuật ngữ nếu có.';

      const prompt =
        `Thương hiệu: ${body.brandName || 'Thiện Linh Plywood'}\n` +
        `Ngôn ngữ đích: ${body.language || voice?.language || 'vi-VN'}\n` +
        (glossaryLines
          ? `Từ điển phát âm riêng của giọng đang chọn:\n${glossaryLines}\n`
          : '') +
        `\nVĂN BẢN GỐC CẦN CHUẨN BỊ ĐỌC:\n${rawText.slice(0, 12000)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              preparedText: { type: Type.STRING },
              changeNotes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              hardWordsSuggestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    term: { type: Type.STRING },
                    suggestedReading: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['term', 'suggestedReading', 'reason'],
                },
              },
            },
            required: ['preparedText', 'changeNotes', 'hardWordsSuggestions'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        preparedText?: string;
        changeNotes?: string[];
        hardWordsSuggestions?: Array<{
          term: string;
          suggestedReading: string;
          reason: string;
        }>;
      };

      res.json({
        ok: true,
        preparedText: String(parsed.preparedText || rawText).trim(),
        changeNotes: Array.isArray(parsed.changeNotes) ? parsed.changeNotes.slice(0, 10) : [],
        hardWordsSuggestions: Array.isArray(parsed.hardWordsSuggestions)
          ? parsed.hardWordsSuggestions.slice(0, 12)
          : [],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi chuẩn bị văn bản đọc.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/tts/generate', jsonParser, async (req: Request, res: Response) => {
    const user = getReqUser(req);
    const body = (req.body || {}) as {
      voiceLibraryId?: string;
      projectId?: string;
      projectName?: string;
      planId?: string;
      contentRef?: string;
      inputText?: string;
      preparedText?: string;
      customStyleNote?: string;
      speakingRate?: number;
      sceneSegments?: VoiceConfigurationSnapshot['sceneSegments'];
    };

    const voiceLibraryId = String(body.voiceLibraryId || '').trim();
    if (!voiceLibraryId) {
      res.status(400).json({
        code: 'VOICE_SELECTION_REQUIRED',
        error: 'Vui lòng chọn một giọng đọc đã được phê duyệt từ Voice Library.',
      });
      return;
    }

    const db = loadVoiceDb();
    // STRICT RULE: Lookup strictly by immutable voiceLibraryId, NEVER by displayName
    const voice = db.voices.find((v) => v.voiceLibraryId === voiceLibraryId);
    if (!voice) {
      res.status(404).json({
        code: 'VOICE_NOT_FOUND',
        error: `Không tìm thấy giọng đọc với mã định danh "${voiceLibraryId}". Hệ thống không tự thay thế bằng giọng khác.`,
      });
      return;
    }

    if (voice.status !== 'approved') {
      res.status(403).json({
        code: 'VOICE_NOT_APPROVED',
        error: `Giọng "${voice.displayName}" (${voice.voiceLibraryId}) hiện ở trạng thái "${
          voice.status === 'archived' ? 'Đã lưu trữ' : 'Thử nghiệm'
        }" và không được phép sử dụng để tạo âm thanh. Vui lòng chọn giọng đã phê duyệt khác.`,
      });
      return;
    }

    if (!voice.isAvailable) {
      res.status(400).json({
        code: 'VOICE_UNAVAILABLE',
        error:
          voice.unavailableReason ||
          `Giọng "${voice.displayName}" (${voice.voiceLibraryId}) hiện được đánh dấu không khả dụng.`,
      });
      return;
    }

    const inputText = String(body.inputText || '').trim();
    const preparedText = String(body.preparedText || inputText).trim();
    if (!preparedText) {
      res.status(400).json({ error: 'Văn bản cần đọc đang trống.' });
      return;
    }

    const effectiveCustomStyle = voice.supportedParams.allowStyleOverride
      ? String(body.customStyleNote || '').trim()
      : '';
    const requestedRate =
      typeof body.speakingRate === 'number' && Number.isFinite(body.speakingRate)
        ? Math.max(0.7, Math.min(1.4, body.speakingRate))
        : voice.supportedParams.speakingRate;

    const effectiveStylePrompt = buildEffectiveStylePrompt(
      voice.approvedStylePrompt,
      effectiveCustomStyle,
      requestedRate
    );

    const snapshotId = `ttssnap_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const now = Date.now();
    const actorName = user?.displayName || 'Thành viên Workspace';

    try {
      const wavBuffer = await synthesizeSpeechWav({
        modelId: voice.modelId,
        voiceId: voice.voiceId,
        text: preparedText,
        stylePrompt: effectiveStylePrompt,
        pronunciationConfig: voice.pronunciationConfig,
        speakingRate: requestedRate,
      });
      const wavMeta = parseWavMetadata(wavBuffer);
      const savedOut = saveOutputWavFile(snapshotId, wavBuffer);

      const snapshot: VoiceConfigurationSnapshot = {
        snapshotId,
        projectId: String(body.projectId || 'default_super_project').trim(),
        projectName: String(body.projectName || 'Super Editor').trim(),
        planId: body.planId ? String(body.planId) : undefined,
        contentRef: body.contentRef ? String(body.contentRef) : undefined,
        voiceLibraryId: voice.voiceLibraryId,
        voiceDisplayNameAtCreation: voice.displayName,
        provider: voice.provider,
        voiceSourceType: voice.voiceSourceType,
        providerResourceId: voice.providerResourceId,
        modelId: voice.modelId,
        voiceId: voice.voiceId,
        configVersion: voice.configVersion,
        approvedStylePromptUsed: voice.approvedStylePrompt,
        customStyleNoteUsed: effectiveCustomStyle || undefined,
        pronunciationConfigUsed: voice.pronunciationConfig,
        paramsUsed: {
          speakingRate: requestedRate,
          pitch: voice.supportedParams.pitch,
          volumeGainDb: voice.supportedParams.volumeGainDb,
        },
        inputText,
        preparedText,
        sceneSegments: Array.isArray(body.sceneSegments) ? body.sceneSegments : undefined,
        createdAt: now,
        createdBy: actorName,
        result: {
          status: 'success',
          format: 'wav',
          sampleRateHz: wavMeta.sampleRateHz,
          durationSec: wavMeta.durationSec,
          sizeBytes: wavMeta.sizeBytes,
          audioUrl: savedOut.audioUrl,
        },
      };

      const freshDb = loadVoiceDb();
      freshDb.snapshots = [snapshot, ...freshDb.snapshots].slice(0, 200);
      saveVoiceDb(freshDb);

      res.json({ ok: true, snapshot });
    } catch (err) {
      const mapped = mapTtsError(err, voice.modelId, voice.voiceId);
      const errSnapshot: VoiceConfigurationSnapshot = {
        snapshotId,
        projectId: String(body.projectId || 'default_super_project').trim(),
        projectName: String(body.projectName || 'Super Editor').trim(),
        planId: body.planId ? String(body.planId) : undefined,
        contentRef: body.contentRef ? String(body.contentRef) : undefined,
        voiceLibraryId: voice.voiceLibraryId,
        voiceDisplayNameAtCreation: voice.displayName,
        provider: voice.provider,
        voiceSourceType: voice.voiceSourceType,
        providerResourceId: voice.providerResourceId,
        modelId: voice.modelId,
        voiceId: voice.voiceId,
        configVersion: voice.configVersion,
        approvedStylePromptUsed: voice.approvedStylePrompt,
        customStyleNoteUsed: effectiveCustomStyle || undefined,
        pronunciationConfigUsed: voice.pronunciationConfig,
        paramsUsed: {
          speakingRate: requestedRate,
          pitch: voice.supportedParams.pitch,
          volumeGainDb: voice.supportedParams.volumeGainDb,
        },
        inputText,
        preparedText,
        createdAt: now,
        createdBy: actorName,
        result: {
          status: 'error',
          format: 'wav',
          errorMessage: mapped.message,
        },
      };
      const freshDb = loadVoiceDb();
      freshDb.snapshots = [errSnapshot, ...freshDb.snapshots].slice(0, 200);
      saveVoiceDb(freshDb);

      res.status(mapped.status).json({
        error: mapped.message,
        code: mapped.code,
        snapshot: errSnapshot,
      });
    }
  });

  app.get('/api/tts/snapshots', (req: Request, res: Response) => {
    const projectId = String(req.query.projectId || '').trim();
    const db = loadVoiceDb();
    const list = projectId
      ? db.snapshots.filter((s) => s.projectId === projectId)
      : db.snapshots;
    res.json({ ok: true, snapshots: list });
  });

  app.get('/api/tts/audio/:kind/:filename', (req: Request, res: Response) => {
    const kind = req.params.kind === 'sample' ? 'sample' : req.params.kind === 'output' ? 'output' : null;
    if (!kind) {
      res.status(400).json({ error: 'Invalid audio kind' });
      return;
    }
    try {
      const filePath = resolveSafeAudioFilePath(kind, String(req.params.filename || ''));
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Không tìm thấy file âm thanh.' });
        return;
      }
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (req.query.download === '1') {
        const dlName = String(req.query.name || path.basename(filePath)).replace(
          /[^a-zA-Z0-9_.-]/g,
          '_'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${dlName.endsWith('.wav') ? dlName : `${dlName}.wav`}"`
        );
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Đường dẫn tệp không hợp lệ.',
      });
    }
  });
}
