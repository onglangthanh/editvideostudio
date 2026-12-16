import {
  SuperBrandVoiceConfig,
  SuperContentOptions,
  SuperMessageGoal,
  SuperPlatformId,
  SuperPlatformPost,
} from './types';

export interface SuperEditorServerStatus {
  geminiConfigured: boolean;
  model: string;
}

export async function fetchSuperEditorServerStatus(): Promise<SuperEditorServerStatus> {
  const res = await fetch('/api/super-editor/status');
  if (!res.ok) {
    throw new Error('Không thể kiểm tra trạng thái AI trên máy chủ.');
  }
  return (await res.json()) as SuperEditorServerStatus;
}

export async function ingestKnowledgeSourceOnServer(payload: {
  mode: 'text' | 'url' | 'docx' | 'pdf';
  title?: string;
  url?: string;
  fileName?: string;
  contentBase64?: string;
  rawText?: string;
  isWritingStyleGuide?: boolean;
}): Promise<{
  title: string;
  sourceUrl?: string;
  summary: string;
  keyFacts: string[];
  keywords: string[];
  toneNotes: string;
  rawExcerpt: string;
}> {
  const res = await fetch('/api/super-editor/knowledge/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    title?: string;
    sourceUrl?: string;
    summary?: string;
    keyFacts?: string[];
    keywords?: string[];
    toneNotes?: string;
    rawExcerpt?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không thể phân tích tài liệu qua AI.');
  }
  return {
    title: data.title || payload.title || payload.fileName || 'Tài liệu mới',
    sourceUrl: data.sourceUrl,
    summary: data.summary || '',
    keyFacts: Array.isArray(data.keyFacts) ? data.keyFacts : [],
    keywords: Array.isArray(data.keywords) ? data.keywords : [],
    toneNotes: data.toneNotes || '',
    rawExcerpt: data.rawExcerpt || '',
  };
}

export async function suggestMessagesFromKnowledgeOnServer(payload: {
  goal: SuperMessageGoal;
  audienceHint: string;
  count: number;
  brandVoice: SuperBrandVoiceConfig;
  knowledgeSnippets: Array<{
    id: string;
    title: string;
    summary: string;
    keyFacts: string[];
  }>;
}): Promise<
  Array<{
    title: string;
    coreMessage: string;
    targetAudience: string;
    cta: string;
    titleLine1: string;
    titleLine2: string;
    tags: string[];
    preferredArcPreset: string;
  }>
> {
  const res = await fetch('/api/super-editor/messages/suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    items?: Array<{
      title: string;
      coreMessage: string;
      targetAudience: string;
      cta: string;
      titleLine1: string;
      titleLine2: string;
      tags: string[];
      preferredArcPreset: string;
    }>;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không thể gợi ý thông điệp từ AI.');
  }
  return Array.isArray(data.items) ? data.items : [];
}

export async function generateMultiPlatformPostsOnServer(payload: {
  brandVoice: SuperBrandVoiceConfig;
  platforms: SuperPlatformId[];
  contentOptions?: SuperContentOptions;
  items: Array<{
    planId: string;
    outputName: string;
    messageTitle: string;
    coreMessage: string;
    messageGoal: string;
    targetAudience: string;
    cta: string;
    durationSec: number;
    scenesSummary: string;
    relevantFacts: string[];
  }>;
}): Promise<
  Array<{
    planId: string;
    posts: SuperPlatformPost[];
  }>
> {
  const res = await fetch('/api/super-editor/content/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    results?: Array<{
      planId: string;
      posts: SuperPlatformPost[];
    }>;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không thể tạo nội dung đa nền tảng.');
  }
  return Array.isArray(data.results) ? data.results : [];
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không đọc được nội dung file trên trình duyệt.'));
    reader.readAsDataURL(file);
  });
}
