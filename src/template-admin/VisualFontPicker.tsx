import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  Search,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  BrandAssetItem,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleTemplateAccessConfig,
} from '../types/template';
import {
  listBrandAssetsFromDb,
  subscribeBrandAssetsChange,
} from '../project-manager/indexedDbStorage';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import {
  DEFAULT_STUDIO_FONTS,
  detectFontFormat,
  deriveFontFamilyName,
  getRegisteredBrandFontFamilies,
  registerBrandFontAsset,
  subscribeBrandFonts,
  verifyAndRegisterBrandFont,
} from '../utils/brandFontRegistry';
import {
  FONT_SCOPE_META,
  evaluateFontAccess,
} from '../utils/fontAccessControl';

interface VisualFontPickerProps {
  value: string;
  sampleText?: string;
  brandAssets?: BrandAssetItem[];
  extraFonts?: string[];
  accessConfig?: TitleTemplateAccessConfig;
  isAdmin?: boolean;
  disabled?: boolean;
  compact?: boolean;
  onChange: (fontFamily: string) => void;
  onUploadFontAsset?: (asset: BrandAssetItem) => Promise<void>;
}

interface FontOptionItem {
  family: string;
  source: 'asset' | 'system';
  formatLabel: string;
  assetName?: string;
}

const FONT_STYLE_HINTS: Record<string, string> = {
  'Be Vietnam Pro': 'Hiện đại · Dễ đọc tiếng Việt',
  'Plus Jakarta Sans': 'Hình học · Doanh nghiệp',
  Montserrat: 'Tiêu đề hiện đại · Mạnh mẽ',
  Roboto: 'Phổ thông · Rõ nét',
  Inter: 'Tối giản · Sắc nét',
  Oswald: 'Nén cao · Tiêu đề nổi bật',
  'Playfair Display': 'Có chân · Sang trọng',
  Lora: 'Có chân · Thanh lịch',
  'Dancing Script': 'Viết tay · Mềm mại',
  'JetBrains Mono': 'Đơn cách · Kỹ thuật',
};

export const VisualFontPicker: React.FC<VisualFontPickerProps> = ({
  value,
  sampleText,
  brandAssets,
  extraFonts = [],
  accessConfig,
  isAdmin,
  disabled = false,
  compact = false,
  onChange,
  onUploadFontAsset,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'asset' | 'system'>('all');
  const [, setFontTick] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    current: number;
    total: number;
    fileName: string;
    percent: number;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const [loadedBrandAssets, setLoadedBrandAssets] = useState<BrandAssetItem[]>([]);
  const [loadedAccessConfig, setLoadedAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [sessionInfo, setSessionInfo] = useState(() => getStudioSessionInfo());
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeBrandFonts(() => setFontTick((v) => v + 1));
  }, []);

  useEffect(() => {
    setSessionInfo(getStudioSessionInfo());
    return subscribeStudioSession((next) => setSessionInfo(next));
  }, []);

  useEffect(() => {
    if (accessConfig) return;
    let active = true;
    repoGetTitleTemplateAccessConfig()
      .then((cfg) => {
        if (active) setLoadedAccessConfig(cfg);
      })
      .catch(() => {});
    const unsub = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active) setLoadedAccessConfig(cfg);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [accessConfig, isOpen]);

  const effectiveAccessConfig = accessConfig ?? loadedAccessConfig;
  const effectiveIsAdmin = isAdmin ?? sessionInfo.isAdmin;

  // Load Brand Font assets automatically when not explicitly supplied by Admin parent
  useEffect(() => {
    if (brandAssets) return;
    let active = true;
    const refreshFonts = () => {
      listBrandAssetsFromDb()
        .then((items) => {
          if (!active) return;
          const fontsOnly = items.filter((a) => a.mediaType === 'font');
          setLoadedBrandAssets(fontsOnly);
          for (const asset of fontsOnly) {
            void registerBrandFontAsset(asset);
          }
        })
        .catch(() => {});
    };
    refreshFonts();
    const unsub = subscribeBrandAssetsChange(refreshFonts);
    return () => {
      active = false;
      unsub();
    };
  }, [brandAssets, isOpen]);

  const effectiveAssets = brandAssets ?? loadedBrandAssets;

  const fontAssets = useMemo(
    () => effectiveAssets.filter((a) => a.mediaType === 'font'),
    [effectiveAssets]
  );

  // Ensure every font from Brand Assets is registered in document.fonts for live preview
  useEffect(() => {
    for (const asset of fontAssets) {
      void registerBrandFontAsset(asset);
    }
  }, [fontAssets]);

  useEffect(() => {
    if (!isOpen) return;
    setPermissionNotice(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const options = useMemo<FontOptionItem[]>(() => {
    const map = new Map<string, FontOptionItem>();
    for (const asset of fontAssets) {
      const fam = (asset.fontFamily || deriveFontFamilyName(asset.name)).trim();
      if (!fam || map.has(fam)) continue;
      map.set(fam, {
        family: fam,
        source: 'asset',
        formatLabel: asset.fontFormat || detectFontFormat(asset.name),
        assetName: asset.name,
      });
    }
    for (const regFam of getRegisteredBrandFontFamilies()) {
      const fam = regFam.trim();
      if (!fam || map.has(fam)) continue;
      map.set(fam, {
        family: fam,
        source: 'asset',
        formatLabel: 'Brand Font',
      });
    }
    for (const sys of DEFAULT_STUDIO_FONTS) {
      if (map.has(sys)) continue;
      map.set(sys, {
        family: sys,
        source: 'system',
        formatLabel: FONT_STYLE_HINTS[sys] || 'Hệ thống',
      });
    }
    for (const extra of extraFonts) {
      const fam = extra.trim();
      if (!fam || map.has(fam)) continue;
      map.set(fam, {
        family: fam,
        source: 'system',
        formatLabel: FONT_STYLE_HINTS[fam] || 'Danh sách Admin',
      });
    }
    if (value && !map.has(value)) {
      map.set(value, {
        family: value,
        source: 'system',
        formatLabel: 'Đang dùng',
      });
    }
    return Array.from(map.values());
  }, [fontAssets, extraFonts, value]);

  const evaluatedOptions = useMemo(() => {
    const list = options.map((opt) => ({
      ...opt,
      access: evaluateFontAccess(opt.family, effectiveAccessConfig, {
        isAdmin: effectiveIsAdmin,
        username: sessionInfo.username,
      }),
    }));
    // Keep permitted fonts first for non-admin clarity
    if (!effectiveIsAdmin) {
      list.sort((a, b) => Number(b.access.allowed) - Number(a.access.allowed));
    }
    return list;
  }, [options, effectiveAccessConfig, effectiveIsAdmin, sessionInfo.username]);

  const adminAssetFontCount = useMemo(
    () => evaluatedOptions.filter((o) => o.source === 'asset').length,
    [evaluatedOptions]
  );

  const allowedCount = useMemo(
    () => evaluatedOptions.filter((o) => o.access.allowed).length,
    [evaluatedOptions]
  );

  const lockedCount = evaluatedOptions.length - allowedCount;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return evaluatedOptions.filter((opt) => {
      if (sourceFilter !== 'all' && opt.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        opt.family.toLowerCase().includes(q) ||
        opt.formatLabel.toLowerCase().includes(q) ||
        (opt.assetName || '').toLowerCase().includes(q)
      );
    });
  }, [evaluatedOptions, query, sourceFilter]);

  const previewPhrase = useMemo(() => {
    const clean = (sampleText || '').replace(/\s+/g, ' ').trim();
    if (clean.length > 0) return clean.slice(0, 34);
    return 'Thiện Linh Plywood · 2026';
  }, [sampleText]);

  const activeMeta = evaluatedOptions.find((o) => o.family === value);

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !onUploadFontAsset) return;
    setUploading(true);
    setUploadError(null);
    let lastUploadedFamily: string | null = null;
    const errors: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadStatus({
          current: i + 1,
          total: files.length,
          fileName: file.name,
          percent: Math.max(10, Math.round(((i + 0.35) / files.length) * 100)),
        });
        const now = Date.now();
        const family = deriveFontFamilyName(file.name);
        const format = detectFontFormat(file.name);
        const item: BrandAssetItem = {
          id: `ba_font_${now}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          category: 'brand_font',
          folderId: 'folder_font',
          mediaType: 'font',
          mimeType: file.type || 'font/ttf',
          size: file.size,
          width: 0,
          height: 0,
          blob: file,
          objectUrl: URL.createObjectURL(file),
          fontFamily: family,
          fontFormat: format,
          tags: ['font', format.toLowerCase(), family.toLowerCase()],
          createdAt: now,
          updatedAt: now,
        };
        const res = await verifyAndRegisterBrandFont(item);
        if (!res.ok) {
          URL.revokeObjectURL(item.objectUrl);
          errors.push(res.error || `Không thể nạp font "${file.name}".`);
          continue;
        }
        await onUploadFontAsset(item);
        lastUploadedFamily = res.family;
        setUploadStatus({
          current: i + 1,
          total: files.length,
          fileName: file.name,
          percent: Math.round(((i + 1) / files.length) * 100),
        });
      }

      if (errors.length > 0) {
        setUploadError(errors[0]);
      }
      if (lastUploadedFamily) {
        onChange(lastUploadedFamily);
        if (errors.length === 0) {
          setIsOpen(false);
        }
      }
    } finally {
      setUploading(false);
      setUploadStatus(null);
    }
  };

  const modalOverlay =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
            onClick={() => setIsOpen(false)}
          >
            <div
              className="w-full max-w-2xl max-h-[86vh] bg-[#14161B] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-4 py-3 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Type className="w-4 h-4 text-[#D4A359] shrink-0" />
                  <div className="min-w-0">
                    <h4 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                      Chọn Phông Chữ Trực Quan
                    </h4>
                    <p className="text-[11px] text-[#9CA3AF] truncate font-mono-tabular">
                      {allowedCount} font khả dụng
                      {lockedCount > 0 ? ` · ${lockedCount} font bị giới hạn quyền` : ''}
                      {adminAssetFontCount > 0 ? ` · ${adminAssetFontCount} font Admin` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onUploadFontAsset && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => uploadInputRef.current?.click()}
                      className="min-h-[36px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploading ? 'Đang nạp...' : 'Tải Font'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Đóng chọn font"
                    className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Search & Filter Segmented Bar */}
              <div className="p-3 border-b border-white/8 space-y-2.5 bg-[#111317]/60">
                {permissionNotice && (
                  <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-400/40 text-xs text-amber-200 flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <span className="flex-1">{permissionNotice}</span>
                    <button
                      type="button"
                      onClick={() => setPermissionNotice(null)}
                      className="text-amber-200/80 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {uploadError && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span className="flex-1">{uploadError}</span>
                    <button
                      type="button"
                      onClick={() => setUploadError(null)}
                      className="text-red-200/80 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {uploadStatus && (
                  <div className="p-2.5 rounded-xl bg-[#D4A359]/12 border border-[#D4A359]/35 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#E8C587]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span className="truncate">
                          Đang nạp font ({uploadStatus.current}/{uploadStatus.total}): {uploadStatus.fileName}
                        </span>
                      </div>
                      <span className="font-mono-tabular font-bold shrink-0">
                        {uploadStatus.percent}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-black/45 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#D4A359] transition-all duration-150"
                        style={{ width: `${uploadStatus.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm tên font hoặc phong cách..."
                    autoFocus
                    className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:border-[#D4A359] focus:outline-none"
                  />
                </div>

                {adminAssetFontCount > 0 && (
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0C0E] border border-white/8">
                    {(
                      [
                        { id: 'all', label: `Tất cả (${evaluatedOptions.length})` },
                        { id: 'asset', label: `Font Admin (${adminAssetFontCount})` },
                        { id: 'system', label: `Thông dụng (${DEFAULT_STUDIO_FONTS.length})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSourceFilter(tab.id)}
                        className={`flex-1 min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                          sourceFilter === tab.id
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Visual 2-Column Font Card Grid */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3">
                {filtered.length === 0 ? (
                  <div className="py-10 text-center space-y-2 text-xs text-[#9CA3AF]">
                    <div>Không tìm thấy phông chữ phù hợp.</div>
                    {sourceFilter === 'asset' && onUploadFontAsset && (
                      <button
                        type="button"
                        onClick={() => uploadInputRef.current?.click()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#D4A359] text-[#0B0C0E] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Tải tệp Font (.ttf, .otf, .woff) vào Assets</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {filtered.map((opt) => {
                      const isSelected = opt.family === value;
                      const isLocked = !opt.access.allowed;
                      const scopeMeta = FONT_SCOPE_META[opt.access.rule.scope];
                      return (
                        <button
                          key={opt.family}
                          type="button"
                          onClick={() => {
                            if (isLocked) {
                              setPermissionNotice(
                                opt.access.reason ||
                                  `Font "${opt.family}" hiện chưa được Admin cấp quyền cho tài khoản của bạn.`
                              );
                              return;
                            }
                            setPermissionNotice(null);
                            onChange(opt.family);
                            setIsOpen(false);
                          }}
                          title={isLocked ? opt.access.reason : opt.family}
                          className={`w-full p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2.5 ${
                            isLocked
                              ? 'bg-[#090A0D] border-white/6 opacity-55 cursor-not-allowed'
                              : isSelected
                              ? 'bg-[#D4A359]/14 border-[#D4A359] ring-1 ring-[#D4A359]/40 cursor-pointer'
                              : 'bg-[#0B0C0E] hover:bg-[#171A21] border-white/10 hover:border-white/25 cursor-pointer'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div
                              className="text-[19px] text-[#F5F5F7] leading-snug truncate"
                              style={{
                                fontFamily: `"${opt.family}", "Be Vietnam Pro", sans-serif`,
                              }}
                            >
                              {previewPhrase}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10.5px] text-[#9CA3AF] truncate">
                              <span
                                className="font-semibold text-[#E8C587] truncate"
                                style={{
                                  fontFamily: `"${opt.family}", "Be Vietnam Pro", sans-serif`,
                                }}
                              >
                                {opt.family}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{opt.formatLabel}</span>
                              {opt.access.rule.scope !== 'all' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={scopeMeta.toneClass}>
                                    {scopeMeta.shortLabel}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          {isLocked ? (
                            <div className="w-6 h-6 rounded-full bg-white/5 border border-white/10 text-[#9CA3AF] flex items-center justify-center shrink-0">
                              <Lock className="w-3 h-3" />
                            </div>
                          ) : (
                            isSelected && (
                              <div className="w-6 h-6 rounded-full bg-[#D4A359] text-[#0B0C0E] flex items-center justify-center shrink-0">
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            )
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative">
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,font/*,application/font-woff,application/x-font-ttf,application/x-font-opentype,application/font-sfnt"
        className="hidden"
        onChange={handleUploadFiles}
      />

      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setIsOpen((v) => !v);
        }}
        className={`w-full ${
          compact ? 'min-h-[34px] px-2.5 py-1' : 'min-h-[46px] px-3 py-2'
        } rounded-lg bg-[#0B0C0E] hover:bg-[#12151B] border border-white/12 hover:border-[#D4A359]/50 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        <div className="min-w-0 flex-1">
          <div
            className={`${
              compact ? 'text-xs' : 'text-sm'
            } font-semibold text-[#F5F5F7] truncate leading-tight`}
            style={{ fontFamily: `"${value}", "Be Vietnam Pro", sans-serif` }}
          >
            {value || 'Chọn phông chữ'}
          </div>
          {!compact && (
            <div className="text-[10px] text-[#9CA3AF] truncate mt-0.5">
              {activeMeta?.source === 'asset'
                ? `Font từ Assets · ${activeMeta.formatLabel}`
                : activeMeta?.formatLabel || 'Phông thông dụng'}
            </div>
          )}
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#D4A359] shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {modalOverlay}
    </div>
  );
};
