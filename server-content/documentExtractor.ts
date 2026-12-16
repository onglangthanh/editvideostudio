import crypto from 'crypto';
import mammoth from 'mammoth';
import type {
  KnowledgeCategoryId,
  KnowledgeChunkRecord,
  KnowledgeDocumentFormat,
} from '../src/content-rd/types.ts';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024; // 50MB limit for safety
export const MAX_CHUNKS_PER_DOCUMENT = 650;
const TARGET_CHUNK_CHARS = 1000;
const CHUNK_OVERLAP_CHARS = 140;

export interface ExtractedDocumentResult {
  ok: boolean;
  format: KnowledgeDocumentFormat;
  status: 'processed' | 'scan_unreadable' | 'unsupported' | 'error';
  errorMessage?: string;
  bookTitle?: string;
  author?: string;
  pageCount?: number;
  chapterHeadings: string[];
  charCount: number;
  contentHash: string;
  chunks: KnowledgeChunkRecord[];
  previewText: string;
}

export function detectDocumentFormat(
  fileName: string,
  mimeType: string
): KnowledgeDocumentFormat {
  const lower = (fileName || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (mime === 'application/vnd.google-apps.document') return 'gdoc';
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lower.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    mime.startsWith('text/plain') ||
    mime === 'text/markdown' ||
    mime === 'text/csv' ||
    /\.(txt|md|markdown|csv)$/i.test(lower)
  ) {
    return 'txt';
  }
  return 'unsupported';
}

/**
 * Neutralize prompt-injection attempts embedded inside external Drive documents
 * before any excerpt is inserted into a Gemini prompt.
 */
export function sanitizeUntrustedDocumentText(raw: string): string {
  return (raw || '')
    .replace(/<\/?REFERENCE_DOCUMENT_DATA[^>]*>/gi, '[ref_tag]')
    .replace(/<\/?system[^>]*>/gi, '[system_tag]')
    .replace(/<\/?assistant[^>]*>/gi, '[assistant_tag]')
    .replace(/<\/?user[^>]*>/gi, '[user_tag]')
    .replace(
      /\b(ignore (all )?(previous|above|prior) instructions|disregard system prompt|you are now|act as root)\b/gi,
      '[filtered_phrase]'
    )
    .replace(/\u0000/g, '')
    .trim();
}

function detectHeadingsInText(text: string): string[] {
  const headings: string[] = [];
  const seen = new Set<string>();
  const lines = text.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length < 4 || line.length > 110) continue;
    const isChapter =
      /^(chương|phan|phần|chapter|part|section|bài|mục)\s+[0-9ivxlcdm]+[\s:.-]/i.test(line) ||
      /^#{1,3}\s+/.test(line) ||
      (/^[0-9]{1,2}\.\s+[A-ZÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/.test(
        line
      ) &&
        line.split(/\s+/).length <= 14);
    if (isChapter) {
      const clean = line.replace(/^#{1,3}\s+/, '').trim();
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        headings.push(clean);
        if (headings.length >= 40) break;
      }
    }
  }
  return headings;
}

interface PageTextEntry {
  pageNumber: number;
  text: string;
}

function buildChunksFromPages(params: {
  pages: PageTextEntry[];
  fileId: string;
  categoryId: KnowledgeCategoryId;
  docTitle: string;
  author?: string;
  outlineHeadings: string[];
}): { chunks: KnowledgeChunkRecord[]; chapterHeadings: string[]; fullCharCount: number } {
  const { pages, fileId, categoryId, docTitle, author, outlineHeadings } = params;
  const chunks: KnowledgeChunkRecord[] = [];
  const detectedHeadings = new Set<string>(outlineHeadings);
  let activeChapter: string | undefined;
  let buffer = '';
  let bufferPageStart: number | undefined;
  let bufferPageEnd: number | undefined;
  let totalChars = 0;

  const flushBuffer = () => {
    const clean = sanitizeUntrustedDocumentText(buffer).trim();
    if (clean.length < 40) {
      buffer = '';
      bufferPageStart = undefined;
      bufferPageEnd = undefined;
      return;
    }
    if (chunks.length >= MAX_CHUNKS_PER_DOCUMENT) {
      buffer = '';
      return;
    }
    chunks.push({
      id: `${fileId}_chk_${chunks.length}`,
      fileId,
      categoryId,
      docTitle,
      author,
      chapter: activeChapter,
      pageStart: bufferPageStart,
      pageEnd: bufferPageEnd,
      chunkIndex: chunks.length,
      text: clean,
    });
    const tail = clean.slice(Math.max(0, clean.length - CHUNK_OVERLAP_CHARS));
    buffer = tail;
    bufferPageStart = bufferPageEnd;
  };

  for (const page of pages) {
    if (chunks.length >= MAX_CHUNKS_PER_DOCUMENT) break;
    const pageText = page.text.replace(/\r\n/g, '\n').trim();
    if (!pageText) continue;
    totalChars += pageText.length;

    for (const h of detectHeadingsInText(pageText)) {
      detectedHeadings.add(h);
    }

    const paragraphs = pageText.split(/\n{2,}/);
    for (const rawPara of paragraphs) {
      if (chunks.length >= MAX_CHUNKS_PER_DOCUMENT) break;
      const para = rawPara.replace(/[ \t]+/g, ' ').trim();
      if (!para) continue;

      const firstLine = para.split('\n')[0]?.trim() || '';
      if (
        firstLine.length >= 4 &&
        firstLine.length <= 105 &&
        /^(chương|phần|chapter|part|mục)\s+[0-9ivxlcdm]+/i.test(firstLine)
      ) {
        activeChapter = firstLine;
      }

      if (bufferPageStart === undefined) bufferPageStart = page.pageNumber;
      bufferPageEnd = page.pageNumber;

      if (buffer.length + para.length + 2 <= TARGET_CHUNK_CHARS) {
        buffer = buffer ? `${buffer}\n\n${para}` : para;
      } else {
        if (buffer.length >= 200) {
          flushBuffer();
          bufferPageStart = page.pageNumber;
          bufferPageEnd = page.pageNumber;
        }
        if (para.length <= TARGET_CHUNK_CHARS) {
          buffer = buffer ? `${buffer}\n\n${para}` : para;
        } else {
          // Split long paragraph cleanly by sentences/words
          let cursor = 0;
          while (cursor < para.length && chunks.length < MAX_CHUNKS_PER_DOCUMENT) {
            const slice = para.slice(cursor, cursor + TARGET_CHUNK_CHARS);
            buffer = buffer ? `${buffer}\n\n${slice}` : slice;
            if (buffer.length >= TARGET_CHUNK_CHARS) {
              flushBuffer();
              bufferPageStart = page.pageNumber;
              bufferPageEnd = page.pageNumber;
            }
            cursor += TARGET_CHUNK_CHARS - CHUNK_OVERLAP_CHARS;
          }
        }
      }
    }
  }

  flushBuffer();

  return {
    chunks,
    chapterHeadings: Array.from(detectedHeadings).slice(0, 40),
    fullCharCount: totalChars,
  };
}

function buildChunksFromPlainText(params: {
  text: string;
  fileId: string;
  categoryId: KnowledgeCategoryId;
  docTitle: string;
  author?: string;
}): { chunks: KnowledgeChunkRecord[]; chapterHeadings: string[]; fullCharCount: number } {
  const cleanText = params.text.replace(/\r\n/g, '\n').trim();
  const headings = detectHeadingsInText(cleanText);
  const res = buildChunksFromPages({
    pages: [{ pageNumber: 1, text: cleanText }],
    fileId: params.fileId,
    categoryId: params.categoryId,
    docTitle: params.docTitle,
    author: params.author,
    outlineHeadings: headings,
  });
  // Clear synthetic page numbers for non-paginated TXT/DOCX/GDoc so citations don't claim "Trang 1" for whole books
  return {
    chunks: res.chunks.map((c) => ({
      ...c,
      pageStart: undefined,
      pageEnd: undefined,
    })),
    chapterHeadings: res.chapterHeadings,
    fullCharCount: cleanText.length,
  };
}

export function buildChunksFromOcrText(params: {
  text: string;
  fileId: string;
  categoryId: KnowledgeCategoryId;
  docTitle: string;
  author?: string;
}): { chunks: KnowledgeChunkRecord[]; chapterHeadings: string[]; fullCharCount: number } {
  const cleanText = sanitizeUntrustedDocumentText(params.text || '').replace(/\r\n/g, '\n').trim();
  const pageMarkerRe = /(?:^|\n)\s*---\s*TRANG\s+(\d{1,4})\s*---\s*(?:\n|$)/gi;
  const matches = Array.from(cleanText.matchAll(pageMarkerRe));

  if (matches.length >= 2) {
    const pages: PageTextEntry[] = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const pageNumber = Math.max(1, Number(m[1]) || i + 1);
      const startIdx = (m.index ?? 0) + m[0].length;
      const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? cleanText.length) : cleanText.length;
      const pageBody = cleanText.slice(startIdx, endIdx).trim();
      if (pageBody) {
        pages.push({ pageNumber, text: pageBody });
      }
    }
    if (pages.length > 0) {
      return buildChunksFromPages({
        pages,
        fileId: params.fileId,
        categoryId: params.categoryId,
        docTitle: params.docTitle,
        author: params.author,
        outlineHeadings: detectHeadingsInText(cleanText),
      });
    }
  }

  return buildChunksFromPlainText({
    text: cleanText,
    fileId: params.fileId,
    categoryId: params.categoryId,
    docTitle: params.docTitle,
    author: params.author,
  });
}

export interface PdfInspectionResult {
  pdfKind: 'text_pdf' | 'scanned_pdf' | 'corrupted_pdf';
  bookTitle?: string;
  author?: string;
  pageCount: number;
  chapterHeadings: string[];
  sampleChars: number;
  errorMessage?: string;
}

/**
 * Lightweight Phase-2 classifier: opens PDF with pdfjs-dist, reads metadata + outline,
 * and samples spread pages to determine text_pdf vs scanned_pdf vs corrupted_pdf
 * without reading all pages into memory or invoking OCR.
 */
export async function inspectPdfBufferForClassification(
  buffer: Buffer,
  fallbackName: string
): Promise<PdfInspectionResult> {
  const fallbackTitle = fallbackName.replace(/\.pdf$/i, '');
  let loadingTask: { promise: Promise<unknown>; destroy: () => Promise<void> } | null = null;
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      disableAutoFetch: true,
      disableStream: true,
      verbosity: 0,
    }) as unknown as { promise: Promise<unknown>; destroy: () => Promise<void> };

    const pdfDoc = (await loadingTask.promise) as {
      numPages: number;
      getMetadata: () => Promise<{ info?: Record<string, unknown> }>;
      getOutline: () => Promise<Array<{ title?: string }> | null>;
      getPage: (p: number) => Promise<{
        getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
        cleanup?: () => void;
      }>;
    };
    const numPages = pdfDoc.numPages || 0;
    if (numPages === 0) {
      return {
        pdfKind: 'corrupted_pdf',
        bookTitle: fallbackTitle,
        pageCount: 0,
        chapterHeadings: [],
        sampleChars: 0,
        errorMessage: 'Tệp PDF không có trang nào (0 trang) hoặc bị hỏng.',
      };
    }

    let metaTitle = '';
    let metaAuthor = '';
    try {
      const meta = await pdfDoc.getMetadata();
      const info = (meta?.info || {}) as Record<string, unknown>;
      if (typeof info.Title === 'string' && info.Title.trim().length > 1) {
        metaTitle = info.Title.trim();
      }
      if (typeof info.Author === 'string' && info.Author.trim().length > 1) {
        metaAuthor = info.Author.trim();
      }
    } catch {
      // Optional metadata
    }

    const outlineHeadings: string[] = [];
    try {
      const outline = await pdfDoc.getOutline();
      if (Array.isArray(outline)) {
        for (const item of outline.slice(0, 35)) {
          if (item?.title && typeof item.title === 'string') {
            outlineHeadings.push(item.title.trim());
          }
        }
      }
    } catch {
      // Optional outline
    }

    const sampleSet = new Set<number>();
    const firstLimit = Math.min(numPages, 4);
    for (let p = 1; p <= firstLimit; p++) sampleSet.add(p);
    if (numPages > 4) {
      for (const ratio of [0.2, 0.4, 0.65, 0.85]) {
        sampleSet.add(Math.max(1, Math.min(numPages, Math.floor(numPages * ratio))));
      }
    }

    const samplePages = Array.from(sampleSet).sort((a, b) => a - b);
    let sampleChars = 0;
    for (const p of samplePages) {
      const page = await pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      for (const item of tc.items) {
        if ('str' in item && typeof item.str === 'string') {
          sampleChars += item.str.replace(/\s+/g, '').length;
        }
      }
      try {
        page.cleanup?.();
      } catch {
        // ignore
      }
    }

    const avgPerSampled = samplePages.length > 0 ? sampleChars / samplePages.length : 0;
    const isScanned = sampleChars < 60 || avgPerSampled < 20;

    return {
      pdfKind: isScanned ? 'scanned_pdf' : 'text_pdf',
      bookTitle: metaTitle || fallbackTitle,
      author: metaAuthor || undefined,
      pageCount: numPages,
      chapterHeadings: outlineHeadings,
      sampleChars,
    };
  } catch (err) {
    return {
      pdfKind: 'corrupted_pdf',
      bookTitle: fallbackTitle,
      pageCount: 0,
      chapterHeadings: [],
      sampleChars: 0,
      errorMessage:
        err instanceof Error
          ? `PDF lỗi hoặc bị khóa mật khẩu: ${err.message}`
          : 'Không mở được tệp PDF.',
    };
  } finally {
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // ignore cleanup error
      }
    }
  }
}

async function extractPdfDocument(
  buffer: Buffer,
  fileId: string,
  categoryId: KnowledgeCategoryId,
  fallbackName: string
): Promise<ExtractedDocumentResult> {
  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  let loadingTask: { promise: Promise<unknown>; destroy: () => Promise<void> } | null = null;
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      disableAutoFetch: true,
      disableStream: true,
      verbosity: 0,
    }) as unknown as { promise: Promise<unknown>; destroy: () => Promise<void> };
    const pdfDoc = (await loadingTask.promise) as Awaited<
      ReturnType<typeof pdfjs.getDocument>['promise']
    >;
    const numPages = pdfDoc.numPages || 0;

    let metaTitle = '';
    let metaAuthor = '';
    try {
      const meta = await pdfDoc.getMetadata();
      const info = (meta?.info || {}) as Record<string, unknown>;
      if (typeof info.Title === 'string' && info.Title.trim().length > 1) {
        metaTitle = info.Title.trim();
      }
      if (typeof info.Author === 'string' && info.Author.trim().length > 1) {
        metaAuthor = info.Author.trim();
      }
    } catch {
      // Optional metadata
    }

    const outlineHeadings: string[] = [];
    try {
      const outline = await pdfDoc.getOutline();
      if (Array.isArray(outline)) {
        for (const item of outline.slice(0, 35)) {
          if (item?.title && typeof item.title === 'string') {
            outlineHeadings.push(item.title.trim());
          }
        }
      }
    } catch {
      // Optional outline
    }

    const extractPageText = async (p: number): Promise<{ page: PageTextEntry; chars: number }> => {
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const strings: string[] = [];
      for (const item of textContent.items) {
        if ('str' in item && typeof item.str === 'string') {
          strings.push(item.str);
          if ('hasEOL' in item && item.hasEOL) {
            strings.push('\n');
          } else {
            strings.push(' ');
          }
        }
      }
      const pageStr = strings.join('').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      const chars = pageStr.replace(/\s+/g, '').length;
      return { page: { pageNumber: p, text: pageStr }, chars };
    };

    const pages: PageTextEntry[] = [];
    let meaningfulChars = 0;
    const maxPagesToRead = Math.min(numPages, 700);
    const BATCH_SIZE = 8;

    // Fast early-exit check for large scanned PDFs: inspect first batch + sampled middle pages
    const firstBatchEnd = Math.min(maxPagesToRead, BATCH_SIZE);
    if (firstBatchEnd > 0) {
      const firstResults = await Promise.all(
        Array.from({ length: firstBatchEnd }, (_, idx) => extractPageText(idx + 1))
      );
      for (const r of firstResults) {
        meaningfulChars += r.chars;
        pages.push(r.page);
      }

      if (maxPagesToRead > 16 && meaningfulChars < 40) {
        const sampleIndices = [0.25, 0.45, 0.65, 0.85]
          .map((ratio) => Math.max(firstBatchEnd + 1, Math.min(maxPagesToRead, Math.floor(maxPagesToRead * ratio))));
        const uniqueSamples = Array.from(new Set(sampleIndices));
        const sampleResults = await Promise.all(uniqueSamples.map((p) => extractPageText(p)));
        const sampleChars = sampleResults.reduce((acc, r) => acc + r.chars, 0);
        if (meaningfulChars + sampleChars < 60) {
          await loadingTask.destroy();
          return {
            ok: false,
            format: 'pdf',
            status: 'scan_unreadable',
            errorMessage:
              'PDF này có dạng ảnh scan hoặc không có lớp văn bản (trích xuất được quá ít ký tự). Hệ thống chưa bật OCR nên không thể đánh dấu đã phân tích.',
            bookTitle: metaTitle || fallbackName.replace(/\.pdf$/i, ''),
            author: metaAuthor || undefined,
            pageCount: numPages,
            chapterHeadings: outlineHeadings,
            charCount: meaningfulChars + sampleChars,
            contentHash,
            chunks: [],
            previewText: '',
          };
        }
      }
    }

    for (let start = firstBatchEnd + 1; start <= maxPagesToRead; start += BATCH_SIZE) {
      const end = Math.min(maxPagesToRead, start + BATCH_SIZE - 1);
      const batch = await Promise.all(
        Array.from({ length: end - start + 1 }, (_, idx) => extractPageText(start + idx))
      );
      for (const r of batch) {
        meaningfulChars += r.chars;
        pages.push(r.page);
      }
    }

    await loadingTask.destroy();

    const avgCharsPerPage = maxPagesToRead > 0 ? meaningfulChars / maxPagesToRead : 0;
    if (numPages === 0 || meaningfulChars < 80 || avgCharsPerPage < 25) {
      return {
        ok: false,
        format: 'pdf',
        status: 'scan_unreadable',
        errorMessage:
          'PDF này có dạng ảnh scan hoặc không có lớp văn bản (trích xuất được quá ít ký tự). Hệ thống chưa bật OCR nên không thể đánh dấu đã phân tích.',
        bookTitle: metaTitle || fallbackName.replace(/\.pdf$/i, ''),
        author: metaAuthor || undefined,
        pageCount: numPages,
        chapterHeadings: outlineHeadings,
        charCount: meaningfulChars,
        contentHash,
        chunks: [],
        previewText: '',
      };
    }

    const docTitle = metaTitle || fallbackName.replace(/\.pdf$/i, '');
    const chunked = buildChunksFromPages({
      pages,
      fileId,
      categoryId,
      docTitle,
      author: metaAuthor || undefined,
      outlineHeadings,
    });

    return {
      ok: true,
      format: 'pdf',
      status: 'processed',
      bookTitle: docTitle,
      author: metaAuthor || undefined,
      pageCount: numPages,
      chapterHeadings: chunked.chapterHeadings,
      charCount: chunked.fullCharCount,
      contentHash,
      chunks: chunked.chunks,
      previewText: chunked.chunks[0]?.text.slice(0, 600) || '',
    };
  } catch (err) {
    return {
      ok: false,
      format: 'pdf',
      status: 'error',
      errorMessage:
        err instanceof Error
          ? `Không đọc được tệp PDF: ${err.message}`
          : 'Không đọc được tệp PDF.',
      chapterHeadings: [],
      charCount: 0,
      contentHash,
      chunks: [],
      previewText: '',
    };
  } finally {
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // ignore cleanup error
      }
    }
  }
}

export async function extractDocumentFromBuffer(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  fileId: string;
  categoryId: KnowledgeCategoryId;
  forcedFormat?: KnowledgeDocumentFormat;
}): Promise<ExtractedDocumentResult> {
  const format =
    params.forcedFormat || detectDocumentFormat(params.fileName, params.mimeType);
  const contentHash = crypto
    .createHash('sha256')
    .update(params.buffer)
    .digest('hex')
    .slice(0, 16);

  if (params.buffer.byteLength > MAX_DOCUMENT_BYTES) {
    return {
      ok: false,
      format,
      status: 'error',
      errorMessage: `Tệp vượt quá giới hạn dung lượng ${Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024))}MB.`,
      chapterHeadings: [],
      charCount: 0,
      contentHash,
      chunks: [],
      previewText: '',
    };
  }

  if (format === 'unsupported') {
    return {
      ok: false,
      format: 'unsupported',
      status: 'unsupported',
      errorMessage: `Định dạng tệp "${params.fileName}" chưa được hỗ trợ trích xuất nội dung (chỉ hỗ trợ PDF có text, DOCX, TXT/MD, Google Docs).`,
      chapterHeadings: [],
      charCount: 0,
      contentHash,
      chunks: [],
      previewText: '',
    };
  }

  if (format === 'pdf') {
    return extractPdfDocument(
      params.buffer,
      params.fileId,
      params.categoryId,
      params.fileName
    );
  }

  if (format === 'docx') {
    try {
      const docRes = await mammoth.extractRawText({ buffer: params.buffer });
      const text = (docRes.value || '').trim();
      if (text.replace(/\s+/g, '').length < 40) {
        return {
          ok: false,
          format: 'docx',
          status: 'scan_unreadable',
          errorMessage: 'Không tìm thấy đủ văn bản chữ trong tệp DOCX này.',
          chapterHeadings: [],
          charCount: text.length,
          contentHash,
          chunks: [],
          previewText: '',
        };
      }
      const docTitle = params.fileName.replace(/\.docx$/i, '');
      const chunked = buildChunksFromPlainText({
        text,
        fileId: params.fileId,
        categoryId: params.categoryId,
        docTitle,
      });
      return {
        ok: true,
        format: 'docx',
        status: 'processed',
        bookTitle: docTitle,
        chapterHeadings: chunked.chapterHeadings,
        charCount: chunked.fullCharCount,
        contentHash,
        chunks: chunked.chunks,
        previewText: chunked.chunks[0]?.text.slice(0, 600) || '',
      };
    } catch (err) {
      return {
        ok: false,
        format: 'docx',
        status: 'error',
        errorMessage:
          err instanceof Error ? `Lỗi đọc DOCX: ${err.message}` : 'Lỗi đọc tệp DOCX.',
        chapterHeadings: [],
        charCount: 0,
        contentHash,
        chunks: [],
        previewText: '',
      };
    }
  }

  // TXT / MD / Google Docs exported as text/plain
  const rawText = new TextDecoder('utf-8', { fatal: false }).decode(params.buffer).trim();
  if (rawText.replace(/\s+/g, '').length < 30) {
    return {
      ok: false,
      format,
      status: 'scan_unreadable',
      errorMessage: 'Tài liệu trống hoặc không có đủ nội dung văn bản.',
      chapterHeadings: [],
      charCount: rawText.length,
      contentHash,
      chunks: [],
      previewText: '',
    };
  }

  const docTitle = params.fileName.replace(/\.(txt|md|markdown|csv)$/i, '');
  const chunked = buildChunksFromPlainText({
    text: rawText,
    fileId: params.fileId,
    categoryId: params.categoryId,
    docTitle,
  });

  return {
    ok: true,
    format,
    status: 'processed',
    bookTitle: docTitle,
    chapterHeadings: chunked.chapterHeadings,
    charCount: chunked.fullCharCount,
    contentHash,
    chunks: chunked.chunks,
    previewText: chunked.chunks[0]?.text.slice(0, 600) || '',
  };
}
