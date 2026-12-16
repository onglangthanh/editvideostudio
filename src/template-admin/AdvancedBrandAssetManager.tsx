import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  Clapperboard,
  Clock,
  Download,
  Film,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Music,
  Pencil,
  Play,
  Plus,
  Search,
  Shapes,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  AudienceScope,
  BrandAssetCategory,
  BrandAssetFolder,
  BrandAssetFolderIconKey,
  BrandAssetItem,
  DEFAULT_BRAND_ASSET_FOLDERS,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  ResourceAccessRule,
  TitleTemplateAccessConfig,
  defaultCategoryForBrandFolder,
  resolveBrandAssetFolderId,
} from '../types/template';
import {
  StudioAccountPublic,
  repoListAccountsForAdmin,
} from '../template-studio/templateRepository';
import {
  deriveFontFamilyName,
  detectFontFormat,
  verifyAndRegisterBrandFont,
} from '../utils/brandFontRegistry';
import {
  RESOURCE_SCOPE_META,
  getEffectiveBrandAssetRule,
  normalizeTitleTemplateAccessConfig,
} from '../utils/fontAccessControl';
import { formatFileSize, formatTimecode, generateId } from '../utils/timecode';
import { AudienceRuleEditor } from './AudienceRuleEditor';

interface AdvancedBrandAssetManagerProps {
  assets: BrandAssetItem[];
  folders?: BrandAssetFolder[];
  accessConfig?: TitleTemplateAccessConfig;
  onUpdateAccessConfig?: (next: Partial<TitleTemplateAccessConfig>) => Promise<void>;
  onSaveAsset: (asset: BrandAssetItem) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onSaveFolders?: (folders: BrandAssetFolder[]) => Promise<void>;
  onInsertAssetToTimeline: (asset: BrandAssetItem) => void;
  hasSelectedTextComponent?: boolean;
  wideLayout?: boolean;
}

function sanitizeSvgMarkup(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

async function probeImageDimensions(
  blob: Blob
): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({
          width: img.naturalWidth || 400,
          height: img.naturalHeight || 400,
        });
      img.onerror = () => resolve({ width: 400, height: 400 });
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideoMeta(
  blob: Blob
): Promise<{ width: number; height: number; duration: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () =>
        resolve({
          width: vid.videoWidth || 1920,
          height: vid.videoHeight || 1080,
          duration: Number.isFinite(vid.duration) ? vid.duration : 5,
        });
      vid.onerror = () => resolve({ width: 1920, height: 1080, duration: 5 });
      vid.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeAudioDuration(blob: Blob): Promise<number> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<number>((resolve) => {
      const aud = document.createElement('audio');
      aud.preload = 'metadata';
      aud.onloadedmetadata = () =>
        resolve(Number.isFinite(aud.duration) && aud.duration > 0 ? aud.duration : 5);
      aud.onerror = () => resolve(5);
      aud.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function isFontFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    /\.(ttf|otf|woff2?|eot)$/i.test(lower) ||
    file.type.includes('font') ||
    file.type === 'application/font-woff' ||
    file.type === 'application/x-font-ttf' ||
    file.type === 'application/x-font-opentype'
  );
}

function FolderGlyph({
  iconKey,
  className = 'w-6 h-6',
}: {
  iconKey: BrandAssetFolderIconKey;
  className?: string;
}) {
  switch (iconKey) {
    case 'logo':
      return <Award className={className} />;
    case 'intro':
      return <Clapperboard className={className} />;
    case 'outro':
      return <Film className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'sound':
      return <Volume2 className={className} />;
    case 'font':
      return <Type className={className} />;
    case 'picture':
      return <ImageIcon className={className} />;
    case 'graphic':
      return <Shapes className={className} />;
    case 'folder':
    default:
      return <Folder className={className} />;
  }
}

const FONT_ACCEPT_ATTR =
  '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,font/*,application/font-woff,application/x-font-ttf,application/x-font-opentype,application/font-sfnt';

const DEFAULT_SYSTEM_FOLDER_IDS = new Set([
  'folder_logo',
  'folder_intro',
  'folder_outro',
  'folder_music',
  'folder_sound',
  'folder_font',
  'folder_picture',
  'folder_graphic',
]);

interface AssetTransferQueueItem {
  id: string;
  direction: 'upload' | 'download';
  name: string;
  size: number;
  status: 'pending' | 'processing' | 'done' | 'error';
  percent: number;
  error?: string;
}

interface AssetTransferSummary {
  direction: 'upload' | 'download';
  current: number;
  total: number;
  percent: number;
  message: string;
  done: boolean;
}

function getFolderAcceptAttr(folderId: string | null): string {
  switch (folderId) {
    case 'folder_font':
      return FONT_ACCEPT_ATTR;
    case 'folder_music':
    case 'folder_sound':
      return 'audio/*,.mp3,.wav,.ogg,.m4a,.aac';
    case 'folder_intro':
    case 'folder_outro':
      return 'video/mp4,video/webm,video/quicktime,image/*,.svg';
    case 'folder_logo':
    case 'folder_picture':
    case 'folder_graphic':
      return 'image/*,.svg';
    default:
      return `image/*,.svg,video/mp4,video/webm,audio/*,.mp3,.wav,.ogg,.m4a,${FONT_ACCEPT_ATTR}`;
  }
}

function getFolderUploadHint(folderId: string): string {
  switch (folderId) {
    case 'folder_logo':
      return 'PNG trong suốt, SVG Vector, WebP';
    case 'folder_intro':
    case 'folder_outro':
      return 'Video MP4, WebM hoặc ảnh nền Intro/Outro';
    case 'folder_music':
      return 'Nhạc nền MP3, WAV, OGG, M4A';
    case 'folder_sound':
      return 'Hiệu ứng âm thanh SFX (MP3, WAV, OGG)';
    case 'folder_font':
      return 'Tải bộ font .TTF, .OTF, .WOFF, .WOFF2 (chọn nhiều file cùng lúc)';
    case 'folder_picture':
      return 'Ảnh thương hiệu JPG, PNG, WebP';
    case 'folder_graphic':
      return 'Vector SVG, khung Overlay, Icon & Badge';
    default:
      return 'Hỗ trợ Logo, Video, Audio, Font chữ, Ảnh & Đồ họa';
  }
}

export const AdvancedBrandAssetManager: React.FC<AdvancedBrandAssetManagerProps> = ({
  assets,
  folders: externalFolders,
  accessConfig = DEFAULT_TITLE_TEMPLATE_ACCESS,
  onUpdateAccessConfig,
  onSaveAsset,
  onDeleteAsset,
  onSaveFolders,
  onInsertAssetToTimeline,
  hasSelectedTextComponent = false,
  wideLayout = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);

  const folders = useMemo(
    () =>
      externalFolders && externalFolders.length > 0
        ? externalFolders
        : DEFAULT_BRAND_ASSET_FOLDERS,
    [externalFolders]
  );

  const normalizedAccessConfig = useMemo(
    () => normalizeTitleTemplateAccessConfig(accessConfig),
    [accessConfig]
  );

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [uploadTargetFolderId, setUploadTargetFolderId] = useState<string>('folder_logo');
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all_scopes' | AudienceScope>('all_scopes');
  const [accounts, setAccounts] = useState<StudioAccountPublic[]>([]);
  const [savingRule, setSavingRule] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [transferSummary, setTransferSummary] = useState<AssetTransferSummary | null>(null);
  const [transferQueue, setTransferQueue] = useState<AssetTransferQueueItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  // Create / Rename folder state
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIcon, setNewFolderIcon] = useState<BrandAssetFolderIconKey>('folder');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Preview Modal state
  const [previewAsset, setPreviewAsset] = useState<BrandAssetItem | null>(null);
  const [previewBg, setPreviewBg] = useState<'checker' | 'dark' | 'light'>('checker');
  const [fontTestText, setFontTestText] = useState(
    'Ván ép công nghiệp Thiện Linh Plywood — 0123456789'
  );
  const [fontPreviewSize, setFontPreviewSize] = useState(28);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    repoListAccountsForAdmin()
      .then((list) => {
        if (active) setAccounts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleUpdateAssetRule = async (
    item: BrandAssetItem,
    nextRule: ResourceAccessRule
  ) => {
    if (!onUpdateAccessConfig) return;
    setSavingRule(true);
    try {
      const rulePayload: ResourceAccessRule = {
        ...nextRule,
        updatedAt: Date.now(),
      };
      const nextAssetRules = {
        ...(normalizedAccessConfig.assetAccessRules ?? {}),
        [item.id]: rulePayload,
      };
      if (item.mediaType === 'font') {
        const fam = (item.fontFamily || deriveFontFamilyName(item.name)).trim();
        const nextFontRules = {
          ...(normalizedAccessConfig.fontAccessRules ?? {}),
          ...(fam ? { [fam]: rulePayload } : {}),
        };
        await onUpdateAccessConfig({
          assetAccessRules: nextAssetRules,
          fontAccessRules: nextFontRules,
        });
      } else {
        await onUpdateAccessConfig({
          assetAccessRules: nextAssetRules,
        });
      }
    } finally {
      setSavingRule(false);
    }
  };

  const activeFolder = useMemo(
    () => folders.find((f) => f.id === activeFolderId) ?? null,
    [folders, activeFolderId]
  );

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of folders) map.set(f.id, 0);
    for (const a of assets) {
      const fid = resolveBrandAssetFolderId(a);
      map.set(fid, (map.get(fid) ?? 0) + 1);
    }
    return map;
  }, [assets, folders]);

  const displayedAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      const fid = resolveBrandAssetFolderId(a);
      if (activeFolderId && fid !== activeFolderId) return false;
      if (scopeFilter !== 'all_scopes') {
        const rule = getEffectiveBrandAssetRule(a, normalizedAccessConfig);
        if (rule.scope !== scopeFilter) return false;
      }
      if (q) {
        const hay = `${a.name} ${a.fontFamily || ''} ${a.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, activeFolderId, search, scopeFilter, normalizedAccessConfig]);

  const processUploadFiles = async (files: File[], targetFolderId: string) => {
    if (files.length === 0) return;
    setErrorMsg(null);
    setUploading(true);

    const queue: AssetTransferQueueItem[] = files.map((f, idx) => ({
      id: `up_${idx}_${Date.now()}_${f.name}`,
      direction: 'upload',
      name: f.name,
      size: f.size,
      status: 'pending',
      percent: 0,
    }));
    setTransferQueue(queue);
    setTransferSummary({
      direction: 'upload',
      current: 0,
      total: files.length,
      percent: 5,
      message: `Đang chuẩn bị tải lên ${files.length} tệp...`,
      done: false,
    });

    let successCount = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const rowId = queue[i].id;
        const lower = file.name.toLowerCase();

        setTransferQueue((prev) =>
          prev.map((row) =>
            row.id === rowId ? { ...row, status: 'processing', percent: 25 } : row
          )
        );
        setTransferSummary({
          direction: 'upload',
          current: i + 1,
          total: files.length,
          percent: Math.round(((i + 0.35) / files.length) * 100),
          message: `Đang xử lý & nạp tệp (${i + 1}/${files.length}): ${file.name}`,
          done: false,
        });

        try {
          if (lower.endsWith('.eot')) {
            throw new Error(
              `Định dạng "${file.name}" (.eot) không được trình duyệt hỗ trợ. Vui lòng dùng .TTF, .OTF, .WOFF hoặc .WOFF2.`
            );
          }

          const isSvg = lower.endsWith('.svg') || file.type.includes('svg');
          const isFont = isFontFile(file);
          const isAudio =
            file.type.startsWith('audio/') ||
            /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(lower);
          const isVideo =
            file.type.startsWith('video/') ||
            /\.(mp4|webm|mov|m4v)$/i.test(lower);

          let resolvedFolderId = targetFolderId;
          if (isFont) {
            resolvedFolderId =
              targetFolderId && !DEFAULT_SYSTEM_FOLDER_IDS.has(targetFolderId)
                ? targetFolderId
                : 'folder_font';
          } else if (
            isAudio &&
            targetFolderId !== 'folder_music' &&
            targetFolderId !== 'folder_sound'
          ) {
            resolvedFolderId = 'folder_music';
          }

          const category: BrandAssetCategory = defaultCategoryForBrandFolder(resolvedFolderId);

          if (isFont) {
            const family = deriveFontFamilyName(file.name);
            const format = detectFontFormat(file.name);
            const item: BrandAssetItem = {
              id: generateId('ba_font'),
              name: file.name,
              category: 'brand_font',
              folderId: resolvedFolderId,
              mimeType: file.type || 'font/ttf',
              mediaType: 'font',
              width: 0,
              height: 0,
              size: file.size,
              blob: file,
              objectUrl: URL.createObjectURL(file),
              fontFamily: family,
              fontFormat: format,
              tags: ['font', format.toLowerCase(), family.toLowerCase()],
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            const verification = await verifyAndRegisterBrandFont(item);
            if (!verification.ok) {
              URL.revokeObjectURL(item.objectUrl);
              throw new Error(verification.error || `Không thể nạp font "${file.name}".`);
            }
            setTransferQueue((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, percent: 75 } : row
              )
            );
            await onSaveAsset(item);
          } else if (isSvg) {
            const rawSvg = await file.text();
            const cleanSvg = sanitizeSvgMarkup(rawSvg);
            const svgBlob = new Blob([cleanSvg], { type: 'image/svg+xml' });
            const dims = await probeImageDimensions(svgBlob);
            const item: BrandAssetItem = {
              id: generateId('ba'),
              name: file.name,
              category:
                resolvedFolderId === 'folder_logo' ? 'company_logo' : 'svg_vector',
              folderId: resolvedFolderId,
              mimeType: 'image/svg+xml',
              mediaType: 'image',
              width: dims.width,
              height: dims.height,
              size: svgBlob.size,
              blob: svgBlob,
              objectUrl: URL.createObjectURL(svgBlob),
              svgSource: cleanSvg,
              tags: ['svg', 'vector'],
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            setTransferQueue((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, percent: 75 } : row
              )
            );
            await onSaveAsset(item);
          } else if (isAudio) {
            const duration = await probeAudioDuration(file);
            const item: BrandAssetItem = {
              id: generateId('ba_aud'),
              name: file.name,
              category:
                resolvedFolderId === 'folder_sound' ? 'sound_sfx' : 'music_bgm',
              folderId: resolvedFolderId,
              mimeType: file.type || 'audio/mpeg',
              mediaType: 'audio',
              width: 0,
              height: 0,
              duration,
              size: file.size,
              blob: file,
              objectUrl: URL.createObjectURL(file),
              tags: [resolvedFolderId === 'folder_sound' ? 'sound' : 'music', 'audio'],
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            setTransferQueue((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, percent: 75 } : row
              )
            );
            await onSaveAsset(item);
          } else if (isVideo) {
            const meta = await probeVideoMeta(file);
            const item: BrandAssetItem = {
              id: generateId('ba_vid'),
              name: file.name,
              category:
                resolvedFolderId === 'folder_outro' ? 'outro_video' : 'intro_video',
              folderId: resolvedFolderId,
              mimeType: file.type || 'video/mp4',
              mediaType: 'video',
              width: meta.width,
              height: meta.height,
              duration: meta.duration,
              size: file.size,
              blob: file,
              objectUrl: URL.createObjectURL(file),
              tags: [resolvedFolderId],
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            setTransferQueue((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, percent: 75 } : row
              )
            );
            await onSaveAsset(item);
          } else if (file.type.startsWith('image/')) {
            const dims = await probeImageDimensions(file);
            const item: BrandAssetItem = {
              id: generateId('ba'),
              name: file.name,
              category,
              folderId: resolvedFolderId,
              mimeType: file.type || 'image/png',
              mediaType: 'image',
              width: dims.width,
              height: dims.height,
              size: file.size,
              blob: file,
              objectUrl: URL.createObjectURL(file),
              tags: [category],
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            setTransferQueue((prev) =>
              prev.map((row) =>
                row.id === rowId ? { ...row, percent: 75 } : row
              )
            );
            await onSaveAsset(item);
          } else {
            throw new Error(
              `Định dạng "${file.name}" chưa hỗ trợ. Chọn Ảnh/SVG, Video MP4/WebM, Âm thanh MP3/WAV hoặc Font TTF/OTF/WOFF2.`
            );
          }

          successCount += 1;
          setTransferQueue((prev) =>
            prev.map((row) =>
              row.id === rowId ? { ...row, status: 'done', percent: 100 } : row
            )
          );
          setTransferSummary({
            direction: 'upload',
            current: i + 1,
            total: files.length,
            percent: Math.round(((i + 1) / files.length) * 100),
            message:
              i + 1 === files.length
                ? `Hoàn tất tải lên ${successCount}/${files.length} tệp vào Kho Brand Assets`
                : `Đã lưu (${i + 1}/${files.length}): ${file.name}`,
            done: i + 1 === files.length,
          });
        } catch (fileErr) {
          const msg =
            fileErr instanceof Error ? fileErr.message : `Lỗi nạp "${file.name}"`;
          errors.push(msg);
          setTransferQueue((prev) =>
            prev.map((row) =>
              row.id === rowId
                ? { ...row, status: 'error', percent: 100, error: msg }
                : row
            )
          );
        }
      }

      if (errors.length > 0) {
        setErrorMsg(errors[0]);
      }
      if (successCount > 0) {
        setTransferSummary({
          direction: 'upload',
          current: files.length,
          total: files.length,
          percent: 100,
          message:
            errors.length > 0
              ? `Hoàn tất ${successCount}/${files.length} tệp (${errors.length} lỗi)`
              : `Hoàn tất tải lên ${successCount}/${files.length} tệp vào Kho Brand Assets`,
          done: true,
        });
      } else if (errors.length > 0) {
        setTransferSummary(null);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await processUploadFiles(files, uploadTargetFolderId);
  };

  const handleFontInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await processUploadFiles(files, 'folder_font');
  };

  const triggerUploadForFolder = (folderId: string) => {
    setUploadTargetFolderId(folderId);
    window.setTimeout(() => {
      fileInputRef.current?.click();
    }, 0);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = newFolderName.trim().replace(/\s+/g, ' ');
    if (!raw || !onSaveFolders) return;
    const cleanName = raw.slice(0, 32);
    if (folders.some((f) => f.name.toLowerCase() === cleanName.toLowerCase())) {
      setErrorMsg(`Thư mục "${cleanName}" đã tồn tại.`);
      return;
    }
    const created: BrandAssetFolder = {
      id: generateId('fld'),
      name: cleanName,
      iconKey: newFolderIcon,
      isSystem: false,
      createdAt: Date.now(),
    };
    await onSaveFolders([...folders, created]);
    setNewFolderName('');
    setNewFolderIcon('folder');
    setIsCreatingFolder(false);
    setActiveFolderId(created.id);
    setUploadTargetFolderId(created.id);
  };

  const handleRenameCustomFolder = async (folderId: string) => {
    const clean = renameValue.trim().replace(/\s+/g, ' ').slice(0, 32);
    if (!clean || !onSaveFolders) {
      setRenamingFolderId(null);
      return;
    }
    const next = folders.map((f) =>
      f.id === folderId && !f.isSystem ? { ...f, name: clean } : f
    );
    await onSaveFolders(next);
    setRenamingFolderId(null);
  };

  const handleDeleteCustomFolder = async (folderId: string) => {
    if (!onSaveFolders) return;
    // Move existing items inside this folder safely to Picture folder
    const itemsInside = assets.filter((a) => resolveBrandAssetFolderId(a) === folderId);
    for (const item of itemsInside) {
      await onSaveAsset({ ...item, folderId: 'folder_picture' });
    }
    await onSaveFolders(folders.filter((f) => f.id !== folderId));
    if (activeFolderId === folderId) setActiveFolderId(null);
  };

  const handleMoveAssetToFolder = async (
    asset: BrandAssetItem,
    nextFolderId: string
  ) => {
    const updated: BrandAssetItem = {
      ...asset,
      folderId: nextFolderId,
      updatedAt: Date.now(),
    };
    await onSaveAsset(updated);
    if (previewAsset?.id === asset.id) {
      setPreviewAsset(updated);
    }
  };

  const handleDownloadAsset = async (asset: BrandAssetItem) => {
    const dlId = `dl_${asset.id}_${Date.now()}`;
    setTransferQueue([
      {
        id: dlId,
        direction: 'download',
        name: asset.name,
        size: asset.size || 0,
        status: 'processing',
        percent: 25,
      },
    ]);
    setTransferSummary({
      direction: 'download',
      current: 0,
      total: 1,
      percent: 25,
      message: `Đang chuẩn bị tải xuống "${asset.name}"...`,
      done: false,
    });
    try {
      let downloadUrl = asset.objectUrl;
      let tempUrlToRevoke: string | null = null;
      if (asset.blob && asset.blob.size > 0) {
        tempUrlToRevoke = URL.createObjectURL(asset.blob);
        downloadUrl = tempUrlToRevoke;
      }
      setTransferSummary({
        direction: 'download',
        current: 1,
        total: 1,
        percent: 85,
        message: `Đang lưu tệp "${asset.name}"...`,
        done: false,
      });
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = asset.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (tempUrlToRevoke) {
        window.setTimeout(() => URL.revokeObjectURL(tempUrlToRevoke!), 3000);
      }
      setTransferQueue([
        {
          id: dlId,
          direction: 'download',
          name: asset.name,
          size: asset.size || 0,
          status: 'done',
          percent: 100,
        },
      ]);
      setTransferSummary({
        direction: 'download',
        current: 1,
        total: 1,
        percent: 100,
        message: `Đã tải xuống "${asset.name}" (${formatFileSize(asset.size || 0)})`,
        done: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi tải xuống tệp.';
      setErrorMsg(msg);
      setTransferQueue([
        {
          id: dlId,
          direction: 'download',
          name: asset.name,
          size: asset.size || 0,
          status: 'error',
          percent: 100,
          error: msg,
        },
      ]);
      setTransferSummary(null);
    }
  };

  const isSearchingAtRoot = !activeFolder && search.trim().length > 0;

  return (
    <div className="p-3.5 space-y-3 overflow-y-auto h-full text-xs">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={getFolderAcceptAttr(activeFolderId ?? uploadTargetFolderId)}
        onChange={handleFileInputChange}
        className="hidden"
      />
      <input
        ref={fontInputRef}
        type="file"
        multiple
        accept={FONT_ACCEPT_ATTR}
        onChange={handleFontInputChange}
        className="hidden"
      />

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-200/80 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {(transferSummary || transferQueue.length > 0) && (
        <div
          className={`p-2.5 rounded-xl border space-y-2 ${
            transferSummary?.done
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
              : transferSummary?.direction === 'download'
                ? 'bg-sky-500/10 border-sky-500/35 text-[#F5F5F7]'
                : 'bg-[#D4A359]/10 border-[#D4A359]/35 text-[#F5F5F7]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {transferSummary?.done ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Loader2
                  className={`w-3.5 h-3.5 animate-spin shrink-0 ${
                    transferSummary?.direction === 'download' ? 'text-sky-400' : 'text-[#D4A359]'
                  }`}
                />
              )}
              <span className="text-[11px] font-semibold truncate">
                {transferSummary?.message || 'Đang xử lý tệp...'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {transferSummary && (
                <span className="text-[10.5px] font-mono-tabular font-bold text-[#E8C587]">
                  {transferSummary.total > 0 && `${transferSummary.current}/${transferSummary.total} · `}
                  {transferSummary.percent}%
                </span>
              )}
              {!uploading && (
                <button
                  type="button"
                  onClick={() => {
                    setTransferSummary(null);
                    setTransferQueue([]);
                  }}
                  aria-label="Đóng tiến trình"
                  className="text-white/70 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {transferSummary && (
            <div className="w-full h-1.5 rounded-full bg-black/45 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  transferSummary.done
                    ? 'bg-emerald-400'
                    : transferSummary.direction === 'download'
                      ? 'bg-sky-400'
                      : 'bg-[#D4A359]'
                }`}
                style={{ width: `${Math.max(5, Math.min(100, transferSummary.percent))}%` }}
              />
            </div>
          )}

          {transferQueue.length > 0 && (
            <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
              {transferQueue.map((row) => (
                <div
                  key={row.id}
                  className="px-2 py-1.5 rounded-lg bg-[#0B0C0E]/90 border border-white/8 space-y-1 text-[10.5px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {row.status === 'done' ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : row.status === 'error' ? (
                        <AlertCircle className="w-3 h-3 text-red-400 shrink-0" />
                      ) : row.status === 'processing' ? (
                        <Loader2 className="w-3 h-3 text-[#D4A359] animate-spin shrink-0" />
                      ) : (
                        <Clock className="w-3 h-3 text-[#9CA3AF] shrink-0" />
                      )}
                      <span className="truncate text-[#F5F5F7] font-medium">{row.name}</span>
                    </div>
                    <span className="font-mono-tabular text-[#9CA3AF] shrink-0">
                      {row.status === 'done'
                        ? 'Xong'
                        : row.status === 'error'
                          ? 'Lỗi'
                          : `${row.percent}%`}
                    </span>
                  </div>
                  {row.error && <div className="text-[10px] text-red-300">{row.error}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Top Header + Search + Quick Font Upload */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          {activeFolder ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => setActiveFolderId(null)}
                className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#E5E7EB] flex items-center gap-1 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Thư mục</span>
              </button>
              <span className="text-[#6B7280]">/</span>
              <span className="font-display font-bold text-[#F5F5F7] truncate">
                {activeFolder.name}
              </span>
              <span className="text-[11px] font-mono-tabular text-[#9CA3AF] shrink-0">
                ({displayedAssets.length})
              </span>
            </div>
          ) : (
            <div className="min-w-0">
              <div className="font-display font-bold text-[#F5F5F7] truncate">
                Kho Brand Assets
              </div>
              <div className="text-[11px] text-[#9CA3AF] font-mono-tabular">
                {folders.length} thư mục · {assets.length} tệp
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            {!activeFolder && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => fontInputRef.current?.click()}
                title="Tải nhanh tệp Font (.ttf, .otf, .woff, .woff2) vào thư mục Font"
                className="min-h-[34px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-[11px] font-bold text-[#0B0C0E] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Type className="w-3.5 h-3.5" />
                <span>Tải Font</span>
              </button>
            )}
            {!activeFolder && onSaveFolders && (
              <button
                type="button"
                onClick={() => setIsCreatingFolder((v) => !v)}
                title="Tạo thư mục mới"
                className="min-h-[34px] px-2.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Tạo thư mục</span>
              </button>
            )}

            {activeFolder && (
              <button
                type="button"
                disabled={uploading}
                onClick={() =>
                  activeFolder.id === 'folder_font'
                    ? fontInputRef.current?.click()
                    : triggerUploadForFolder(activeFolder.id)
                }
                className="min-h-[34px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploading
                    ? 'Đang tải...'
                    : activeFolder.id === 'folder_font'
                    ? 'Tải Font'
                    : 'Tải lên'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Permission Filter bar */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeFolder
                  ? `Tìm trong ${activeFolder.name}...`
                  : 'Tìm logo, intro, music, sound, font...'
              }
              className="w-full min-h-[36px] pl-8 pr-7 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Xóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onUpdateAccessConfig && (
            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
              <select
                value={scopeFilter}
                onChange={(e) =>
                  setScopeFilter(e.target.value as 'all_scopes' | AudienceScope)
                }
                aria-label="Lọc tài nguyên theo quyền"
                className="min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#E5E7EB]"
              >
                <option value="all_scopes">Mọi mức quyền</option>
                <option value="all">Chỉ Mọi người</option>
                <option value="pro">Chỉ Nhóm Pro</option>
                <option value="custom_users">Chỉ Chỉ định tài khoản</option>
                <option value="admin_only">Chỉ Admin</option>
              </select>

              <label className="min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 flex items-center gap-1.5 text-[11px]">
                <span className="text-[#9CA3AF] whitespace-nowrap">Mặc định tệp mới:</span>
                <select
                  value={normalizedAccessConfig.defaultAssetScope ?? 'all'}
                  onChange={(e) =>
                    void onUpdateAccessConfig({
                      defaultAssetScope: e.target.value as AudienceScope,
                    })
                  }
                  className="bg-transparent font-semibold text-[#E8C587] focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[#14161B]">
                    Mọi người
                  </option>
                  <option value="pro" className="bg-[#14161B]">
                    Nhóm Pro
                  </option>
                  <option value="admin_only" className="bg-[#14161B]">
                    Chỉ Admin
                  </option>
                </select>
              </label>
            </div>
          )}
        </div>

        {/* Create Custom Folder Inline Bar */}
        {isCreatingFolder && !activeFolder && (
          <form
            onSubmit={handleCreateFolder}
            className="p-3 rounded-xl bg-[#0B0C0E] border border-[#D4A359]/40 space-y-2"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'folder', label: 'Thư mục' },
                  { id: 'picture', label: 'Ảnh' },
                  { id: 'intro', label: 'Video' },
                  { id: 'music', label: 'Nhạc' },
                  { id: 'graphic', label: 'Đồ họa' },
                  { id: 'logo', label: 'Logo' },
                ] as const
              ).map((ic) => (
                <button
                  key={ic.id}
                  type="button"
                  onClick={() => setNewFolderIcon(ic.id)}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-medium flex items-center gap-1 cursor-pointer ${
                    newFolderIcon === ic.id
                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359] font-bold'
                      : 'bg-[#14161B] text-[#9CA3AF] border-white/10 hover:text-[#F5F5F7]'
                  }`}
                >
                  <FolderGlyph iconKey={ic.id} className="w-3 h-3" />
                  <span>{ic.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Tên thư mục (VD: Video Nhà Máy, Banner Tết...)"
                maxLength={32}
                autoFocus
                className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              />
              <button
                type="submit"
                className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-bold cursor-pointer whitespace-nowrap"
              >
                Tạo
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingFolder(false);
                  setNewFolderName('');
                }}
                className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] text-[#9CA3AF] cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ROOT VIEW: Single-Word Icon Folder Grid */}
      {!activeFolder && !isSearchingAtRoot && scopeFilter === 'all_scopes' && (
        <div className="space-y-3">
          <div
            className={
              wideLayout
                ? 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5'
                : 'grid grid-cols-3 gap-2'
            }
          >
            {folders.map((folder) => {
              const count = folderCounts.get(folder.id) ?? 0;
              const isDragTarget = dragOverFolderId === folder.id;

              if (renamingFolderId === folder.id) {
                return (
                  <div
                    key={folder.id}
                    className="p-2 rounded-xl bg-[#0B0C0E] border border-[#D4A359] flex flex-col justify-center gap-1.5 min-h-[96px]"
                  >
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      maxLength={32}
                      autoFocus
                      className="w-full px-2 py-1 rounded bg-[#14161B] border border-white/15 text-[11px] text-center text-[#F5F5F7]"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRenameCustomFolder(folder.id);
                        if (e.key === 'Escape') setRenamingFolderId(null);
                      }}
                    />
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => handleRenameCustomFolder(folder.id)}
                        className="flex-1 py-1 rounded bg-[#D4A359] text-[#0B0C0E] text-[10px] font-bold cursor-pointer"
                      >
                        Lưu
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingFolderId(null)}
                        className="px-1.5 py-1 rounded bg-[#1B1E25] text-[#9CA3AF] text-[10px] cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={folder.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverFolderId(folder.id);
                  }}
                  onDragLeave={() => setDragOverFolderId(null)}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDragOverFolderId(null);
                    const files = Array.from(e.dataTransfer.files || []);
                    if (files.length > 0) {
                      await processUploadFiles(files, folder.id);
                      setActiveFolderId(folder.id);
                    }
                  }}
                  className={`group relative rounded-xl border transition-colors ${
                    isDragTarget
                      ? 'bg-[#D4A359]/18 border-[#D4A359]'
                      : 'bg-[#0B0C0E] border-white/10 hover:border-[#D4A359]/50 hover:bg-[#111317]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveFolderId(folder.id)}
                    className="w-full min-h-[96px] p-2.5 flex flex-col items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="absolute top-1.5 right-2 text-[10px] font-mono-tabular text-[#9CA3AF]">
                      {count}
                    </span>
                    <div className="w-10 h-10 rounded-xl bg-[#181B22] border border-white/8 flex items-center justify-center text-[#D4A359] group-hover:scale-105 transition-transform">
                      <FolderGlyph iconKey={folder.iconKey} className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold text-[#F5F5F7] truncate max-w-full whitespace-nowrap">
                      {folder.name}
                    </span>
                  </button>

                  {!folder.isSystem && onSaveFolders && (
                    <div className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-0.5 transition-opacity">
                      <button
                        type="button"
                        title="Đổi tên thư mục"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingFolderId(folder.id);
                          setRenameValue(folder.name);
                        }}
                        className="w-6 h-6 rounded bg-[#1B1E25] hover:bg-[#252A34] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Xóa thư mục"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomFolder(folder.id);
                        }}
                        className="w-6 h-6 rounded bg-[#1B1E25] hover:bg-red-500/25 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* INSIDE FOLDER OR SEARCH RESULTS: Asset Icon Grid (Click to Preview) */}
      {(activeFolder || isSearchingAtRoot || scopeFilter !== 'all_scopes') && (
        <div className="space-y-3">
          {activeFolder && (
            <div className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/10 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#9CA3AF] truncate">
                {getFolderUploadHint(activeFolder.id)}
              </span>
              <button
                type="button"
                disabled={uploading}
                onClick={() =>
                  activeFolder.id === 'folder_font'
                    ? fontInputRef.current?.click()
                    : triggerUploadForFolder(activeFolder.id)
                }
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{activeFolder.id === 'folder_font' ? 'Tải bộ font' : 'Thêm tệp'}</span>
              </button>
            </div>
          )}

          {displayedAssets.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#0B0C0E] border border-dashed border-white/15 text-center space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#14161B] border border-white/10 flex items-center justify-center mx-auto text-[#D4A359]">
                {activeFolder ? (
                  <FolderGlyph iconKey={activeFolder.iconKey} className="w-5 h-5" />
                ) : (
                  <Search className="w-5 h-5" />
                )}
              </div>
              <div className="text-xs font-semibold text-[#F5F5F7]">
                {isSearchingAtRoot || scopeFilter !== 'all_scopes'
                  ? 'Không tìm thấy tài nguyên phù hợp'
                  : `Thư mục ${activeFolder?.name} đang trống`}
              </div>
              {activeFolder && (
                <button
                  type="button"
                  onClick={() =>
                    activeFolder.id === 'folder_font'
                      ? fontInputRef.current?.click()
                      : triggerUploadForFolder(activeFolder.id)
                  }
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {activeFolder.id === 'folder_font'
                      ? 'Tải lên bộ Font chữ'
                      : `Tải vào ${activeFolder.name}`}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div
              className={
                wideLayout
                  ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5'
                  : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5'
              }
            >
              {displayedAssets.map((item) => {
                const fid = resolveBrandAssetFolderId(item);
                const folderName = folders.find((f) => f.id === fid)?.name || '';
                const assetRule = getEffectiveBrandAssetRule(item, normalizedAccessConfig);
                const scopeLabel =
                  assetRule.scope === 'custom_users'
                    ? `${(assetRule.allowedUsernames ?? []).length} TK`
                    : RESOURCE_SCOPE_META[assetRule.scope].shortLabel;
                return (
                  <div
                    key={item.id}
                    className="group rounded-xl bg-[#0B0C0E] border border-white/10 hover:border-[#D4A359]/60 overflow-hidden flex flex-col transition-colors"
                  >
                    {/* Clickable Icon / Thumbnail -> Opens Preview */}
                    <button
                      type="button"
                      onClick={() => setPreviewAsset(item)}
                      className="relative h-24 w-full bg-[#14161B] border-b border-white/8 flex items-center justify-center p-2 overflow-hidden cursor-pointer"
                      title="Bấm để xem preview & phân quyền"
                    >
                      {item.mediaType === 'image' ? (
                        <img
                          src={item.objectUrl}
                          alt={item.name}
                          className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform"
                        />
                      ) : item.mediaType === 'video' ? (
                        <div className="w-full h-full relative flex items-center justify-center bg-[#0B0C0E]">
                          <video
                            src={item.objectUrl}
                            muted
                            preload="metadata"
                            className="w-full h-full object-cover opacity-80"
                          />
                          <span className="absolute inset-0 flex items-center justify-center">
                            <span className="w-8 h-8 rounded-full bg-black/70 border border-[#D4A359]/60 flex items-center justify-center text-[#D4A359]">
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            </span>
                          </span>
                        </div>
                      ) : item.mediaType === 'audio' ? (
                        <div className="flex flex-col items-center justify-center gap-1 text-[#D4A359]">
                          {fid === 'folder_sound' ? (
                            <Volume2 className="w-7 h-7" />
                          ) : (
                            <Music className="w-7 h-7" />
                          )}
                          <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            {formatTimecode(item.duration ?? 0, false)}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1">
                          <span
                            style={{
                              fontFamily: item.fontFamily
                                ? `"${item.fontFamily}", sans-serif`
                                : undefined,
                            }}
                            className="text-3xl leading-none text-[#F5F5F7]"
                          >
                            Aa
                          </span>
                          <span className="text-[10px] font-mono-tabular text-[#D4A359]">
                            {item.fontFormat || 'FONT'}
                          </span>
                        </div>
                      )}
                    </button>

                    {/* Caption + Permission summary + Quick Insert */}
                    <div className="p-2 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewAsset(item)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-[11px] font-semibold text-[#F5F5F7] truncate">
                          {item.mediaType === 'font' && item.fontFamily
                            ? item.fontFamily
                            : item.name}
                        </div>
                        <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                          {isSearchingAtRoot || scopeFilter !== 'all_scopes'
                            ? `${folderName} · `
                            : ''}
                          {item.mediaType === 'image' && item.width > 0
                            ? `${item.width}×${item.height}`
                            : item.mediaType === 'video'
                            ? `${(item.duration ?? 0).toFixed(1)}s`
                            : item.mediaType === 'audio'
                            ? `${(item.duration ?? 0).toFixed(1)}s`
                            : formatFileSize(item.size)}
                          {onUpdateAccessConfig && (
                            <>
                              {' · '}
                              <span className={RESOURCE_SCOPE_META[assetRule.scope].toneClass}>
                                {scopeLabel}
                              </span>
                            </>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onInsertAssetToTimeline(item)}
                        title={
                          item.mediaType === 'font'
                            ? 'Áp dụng font chữ'
                            : 'Chèn vào Timeline'
                        }
                        className="min-w-[28px] min-h-[28px] rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/30 border border-[#D4A359]/35 text-[#E8C587] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ASSET PREVIEW LIGHTBOX MODAL */}
      {previewAsset && (
        <div
          className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => {
            setPreviewAsset(null);
            setConfirmDeleteId(null);
          }}
        >
          <div
            className="w-full max-w-2xl bg-[#14161B] border border-white/12 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                  {previewAsset.mediaType === 'font' && previewAsset.fontFamily
                    ? previewAsset.fontFamily
                    : previewAsset.name}
                </h3>
                <div className="text-[11px] text-[#9CA3AF] font-mono-tabular truncate">
                  {folders.find((f) => f.id === resolveBrandAssetFolderId(previewAsset))?.name}
                  {' · '}
                  {previewAsset.mediaType === 'font'
                    ? `${previewAsset.fontFormat || 'FONT'} · ${formatFileSize(previewAsset.size)}`
                    : previewAsset.mediaType === 'audio'
                    ? `${(previewAsset.duration ?? 0).toFixed(1)}s · ${formatFileSize(previewAsset.size)}`
                    : `${previewAsset.width}×${previewAsset.height} · ${formatFileSize(previewAsset.size)}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewAsset(null);
                  setConfirmDeleteId(null);
                }}
                aria-label="Đóng xem trước"
                className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Interactive Preview Stage */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {previewAsset.mediaType === 'image' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-end gap-1">
                    {(
                      [
                        { id: 'checker', label: 'Caro' },
                        { id: 'dark', label: 'Nền tối' },
                        { id: 'light', label: 'Nền sáng' },
                      ] as const
                    ).map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => setPreviewBg(bg.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                          previewBg === bg.id
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                  <div
                    className={`h-64 sm:h-72 rounded-xl border border-white/10 flex items-center justify-center p-4 overflow-hidden ${
                      previewBg === 'light'
                        ? 'bg-[#F3F4F6]'
                        : previewBg === 'dark'
                        ? 'bg-[#0B0C0E]'
                        : 'bg-[linear-gradient(45deg,#181A20_25%,transparent_25%),linear-gradient(-45deg,#181A20_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#181A20_75%),linear-gradient(-45deg,transparent_75%,#181A20_75%)] bg-[length:20px_20px] bg-[position:0_0,0_10px,10px_-10px,-10px_0] bg-[#111317]'
                    }`}
                  >
                    <img
                      src={previewAsset.objectUrl}
                      alt={previewAsset.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </div>
              )}

              {previewAsset.mediaType === 'video' && (
                <div className="rounded-xl overflow-hidden bg-[#0B0C0E] border border-white/10">
                  <video
                    key={previewAsset.id}
                    src={previewAsset.objectUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    className="w-full max-h-[360px] object-contain mx-auto"
                  />
                </div>
              )}

              {previewAsset.mediaType === 'audio' && (
                <div className="p-5 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-[#D4A359]/15 border border-[#D4A359]/35 flex items-center justify-center text-[#D4A359] shrink-0">
                      {resolveBrandAssetFolderId(previewAsset) === 'folder_sound' ? (
                        <Volume2 className="w-6 h-6" />
                      ) : (
                        <Music className="w-6 h-6" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                        {previewAsset.name}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        Thời lượng: {formatTimecode(previewAsset.duration ?? 0, false)}
                      </div>
                    </div>
                  </div>
                  <audio
                    key={previewAsset.id}
                    src={previewAsset.objectUrl}
                    controls
                    autoPlay
                    className="w-full"
                  />
                </div>
              )}

              {previewAsset.mediaType === 'font' && (
                <div className="space-y-3">
                  <div className="p-5 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-4">
                    <div
                      style={{
                        fontFamily: previewAsset.fontFamily
                          ? `"${previewAsset.fontFamily}", sans-serif`
                          : undefined,
                        fontSize: `${fontPreviewSize}px`,
                      }}
                      className="text-[#F5F5F7] leading-snug break-words min-h-[84px]"
                    >
                      {fontTestText || 'Ván ép công nghiệp Thiện Linh Plywood'}
                    </div>

                    <div
                      style={{
                        fontFamily: previewAsset.fontFamily
                          ? `"${previewAsset.fontFamily}", sans-serif`
                          : undefined,
                      }}
                      className="pt-3 border-t border-white/10 text-sm text-[#D4A359] tracking-wide"
                    >
                      Ă Â Đ Ê Ô Ơ Ư · á à ả ã ạ · ABCDEFGHIJKLMNOPQRSTUVWXYZ · 0123456789
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="sm:col-span-2 block">
                      <span className="text-[10px] text-[#9CA3AF] block mb-1">
                        Nhập chữ thử nghiệm tiếng Việt
                      </span>
                      <input
                        type="text"
                        value={fontTestText}
                        onChange={(e) => setFontTestText(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-1">
                        <span>Cỡ chữ xem thử</span>
                        <span className="font-mono-tabular">{fontPreviewSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={16}
                        max={64}
                        value={fontPreviewSize}
                        onChange={(e) => setFontPreviewSize(Number(e.target.value))}
                        className="studio-slider w-full mt-2"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Folder Reassignment Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-[#9CA3AF]">Thư mục:</span>
                  <select
                    value={resolveBrandAssetFolderId(previewAsset)}
                    onChange={(e) =>
                      handleMoveAssetToFolder(previewAsset, e.target.value)
                    }
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                  >
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => void handleDownloadAsset(previewAsset)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-sky-500/20 border border-white/10 text-xs text-[#E5E7EB] hover:text-sky-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải xuống</span>
                </button>
              </div>

              {/* Per-Asset 4-Way Permission Editor (Synced with Font Rules for Font Files) */}
              {onUpdateAccessConfig && (
                <div className="p-3.5 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#F5F5F7]">
                      <ShieldCheck className="w-4 h-4 text-[#D4A359] shrink-0" />
                      <span>Phân quyền sử dụng tệp</span>
                    </div>
                    {previewAsset.mediaType === 'font' && (
                      <span className="text-[10.5px] text-[#E8C587]">
                        Đồng bộ cùng mục Phân quyền Font
                      </span>
                    )}
                  </div>
                  <AudienceRuleEditor
                    rule={getEffectiveBrandAssetRule(previewAsset, normalizedAccessConfig)}
                    resourceLabel={
                      previewAsset.mediaType === 'font' && previewAsset.fontFamily
                        ? previewAsset.fontFamily
                        : previewAsset.name
                    }
                    accounts={accounts}
                    saving={savingRule}
                    onChangeRule={(nextRule) =>
                      void handleUpdateAssetRule(previewAsset, nextRule)
                    }
                  />
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2">
              {confirmDeleteId === previewAsset.id ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteAsset(previewAsset.id);
                      setConfirmDeleteId(null);
                      setPreviewAsset(null);
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-red-500 hover:bg-red-600 text-xs font-bold text-white cursor-pointer"
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] text-xs text-[#9CA3AF] cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(previewAsset.id)}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-red-500/20 border border-white/10 text-xs text-[#9CA3AF] hover:text-red-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa tệp</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onInsertAssetToTimeline(previewAsset);
                  setPreviewAsset(null);
                }}
                className="min-h-[38px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
              >
                {previewAsset.mediaType === 'font' ? (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {hasSelectedTextComponent
                        ? 'Áp dụng Font cho Text đang chọn'
                        : 'Tạo lớp Chữ với Font này'}
                    </span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Chèn vào Timeline</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
