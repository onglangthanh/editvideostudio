import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Loader2,
  Music,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { UnifiedMotionWorkbench } from '../unified-motion/editor/UnifiedMotionWorkbench';
import { motionGraphicToUniversal } from '../unified-motion/universalAdapter';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { MOTION_CATALOG_60 } from './motionCatalog60';
import {
  BrandQuickAssetSummary,
  createUserPhotoInputFromFile,
  listSelectableMotionBrandAssets,
} from './motionAssetAdapter';
import {
  listPublicActiveMotionTemplates,
  subscribeMotionTemplates,
} from './motionTemplateRepository';
import {
  MotionAspectRatio,
  MotionTemplateDefinition,
  MotionUserInputs,
  MotionUserPhotoInput,
} from './types';

interface MotionStudioWorkspaceProps {
  onNotify?: (message: string) => void;
  onOpenAdmin?: () => void;
  onBackToEditor?: () => void;
  backLabel?: string;
  isAdmin?: boolean;
  visitKey?: number;
}

function buildInitialInputsForUniversal(
  tpl: UniversalMotionTemplate,
  brandAssets: BrandQuickAssetSummary
): MotionUserInputs {
  const textValues: Record<string, string> = {};
  for (const field of tpl.editableFields) {
    if (field.type === 'text' || field.type === 'textarea') {
      textValues[field.key] = field.defaultValue;
    }
  }
  const logoCfg = tpl.composition.logoConfig;
  const audioCfg = tpl.composition.audioConfig;
  const rawAspect = tpl.canvas.defaultAspectRatio;
  const aspectRatio: MotionAspectRatio =
    rawAspect === '9:16' || rawAspect === '1:1' || rawAspect === '16:9'
      ? rawAspect
      : '9:16';
  return {
    aspectRatio,
    photos: [],
    textValues,
    logoAssetId: brandAssets.logos[0]?.id ?? null,
    useLogo: Boolean(logoCfg?.enabled && brandAssets.logos.length > 0),
    audioAssetId: audioCfg?.defaultAssetId ?? brandAssets.audios[0]?.id ?? null,
    customAudioFile: null,
    useAudio: Boolean(
      audioCfg?.enabled && (audioCfg?.defaultAssetId || brandAssets.audios.length > 0)
    ),
  };
}

export const MotionStudioWorkspace: React.FC<MotionStudioWorkspaceProps> = ({
  onNotify,
  onOpenAdmin,
  onBackToEditor,
  backLabel,
  isAdmin = false,
  visitKey,
}) => {
  const [templates, setTemplates] = useState<MotionTemplateDefinition[]>(() =>
    MOTION_CATALOG_60.filter((m) => m.status === 'active' && m.enabled)
  );
  const [loading, setLoading] = useState(true);
  const [brandAssets, setBrandAssets] = useState<BrandQuickAssetSummary>({
    logos: [],
    audios: [],
  });

  const initialUniversal = useMemo(() => {
    const first =
      templates[0] ??
      MOTION_CATALOG_60.find((m) => m.status === 'active' && m.enabled) ??
      MOTION_CATALOG_60[0];
    return motionGraphicToUniversal(first);
  }, [templates]);

  const [activeUniversalTpl, setActiveUniversalTpl] =
    useState<UniversalMotionTemplate>(initialUniversal);
  const [inputs, setInputs] = useState<MotionUserInputs>(() =>
    buildInitialInputsForUniversal(initialUniversal, { logos: [], audios: [] })
  );
  const [isImportingPhotos, setIsImportingPhotos] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const inputsPhotosRef = useRef(inputs.photos);
  inputsPhotosRef.current = inputs.photos;

  const refreshTemplates = async () => {
    try {
      const list = await listPublicActiveMotionTemplates();
      if (list.length > 0) {
        setTemplates(list);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshTemplates();
    void listSelectableMotionBrandAssets()
      .then((assets) => {
        setBrandAssets(assets);
        setInputs((prev) => ({
          ...prev,
          logoAssetId: prev.logoAssetId ?? assets.logos[0]?.id ?? null,
          useLogo:
            prev.useLogo ||
            (Boolean(activeUniversalTpl.composition.logoConfig?.enabled) &&
              assets.logos.length > 0),
          audioAssetId: prev.audioAssetId ?? assets.audios[0]?.id ?? null,
        }));
      })
      .catch(() => {});
    const unsub = subscribeMotionTemplates(() => {
      void refreshTemplates();
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      for (const p of inputsPhotosRef.current) {
        if (p.objectUrl) URL.revokeObjectURL(p.objectUrl);
      }
    };
  }, []);

  const maxPhotos = activeUniversalTpl.composition.photoSlots?.maxCount ?? 10;
  const minPhotos = activeUniversalTpl.composition.photoSlots?.minCount ?? 0;

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, maxPhotos - inputs.photos.length);
    if (remainingSlots <= 0) {
      onNotify?.(`Mẫu này nhận tối đa ${maxPhotos} ảnh.`);
      return;
    }

    setIsImportingPhotos(true);
    const chosen = Array.from(files).slice(0, remainingSlots);
    const loaded: MotionUserPhotoInput[] = [];
    for (const file of chosen) {
      try {
        const item = await createUserPhotoInputFromFile(file);
        loaded.push(item);
      } catch {
        onNotify?.(`Không đọc được ảnh "${file.name}".`);
      }
    }
    setIsImportingPhotos(false);

    if (loaded.length > 0) {
      setInputs((prev) => ({
        ...prev,
        photos: [...prev.photos, ...loaded].slice(0, maxPhotos),
      }));
    }
  };

  const handleRemovePhoto = (id: string) => {
    setInputs((prev) => {
      const target = prev.photos.find((p) => p.id === id);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      return {
        ...prev,
        photos: prev.photos.filter((p) => p.id !== id),
      };
    });
  };

  const handleMovePhoto = (index: number, delta: -1 | 1) => {
    setInputs((prev) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= prev.photos.length) return prev;
      const next = [...prev.photos];
      const [item] = next.splice(index, 1);
      next.splice(targetIdx, 0, item);
      return { ...prev, photos: next };
    });
  };

  const photosAndMediaSlot = (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-semibold text-[#E8C587]">
            Ảnh trình chiếu ({inputs.photos.length}/{maxPhotos})
          </div>
          {minPhotos > 0 && (
            <div className="text-[11px] text-[#94A3B8]">
              Khuyên dùng {minPhotos}–{maxPhotos} ảnh · Kéo thả trực tiếp hoặc chọn tệp
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={isImportingPhotos || inputs.photos.length >= maxPhotos}
          onClick={() => photoInputRef.current?.click()}
          className="min-h-[34px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 text-[11px] font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          {isImportingPhotos ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImagePlus className="w-3.5 h-3.5" />
          )}
          <span>Chọn ảnh</span>
        </button>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {inputs.photos.length === 0 ? (
        <button
          type="button"
          onClick={() => photoInputRef.current?.click()}
          className="w-full py-5 rounded-lg border border-dashed border-white/20 hover:border-[#D4A359]/60 bg-[#0B0C0E]/60 flex flex-col items-center justify-center gap-1.5 text-[11px] text-[#9CA3AF] hover:text-white cursor-pointer"
        >
          <Upload className="w-5 h-5 text-[#D4A359]" />
          <span>Tải ảnh vào Motion Graphic (hoặc dùng mẫu preview sẵn)</span>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
          {inputs.photos.map((photo, idx) => (
            <div
              key={photo.id}
              className="relative group rounded-lg overflow-hidden bg-[#0B0C0E] border border-white/10 aspect-[4/3]"
            >
              <img
                src={photo.objectUrl}
                alt={photo.name}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 p-1 bg-black/75 flex items-center justify-between gap-1">
                <span className="text-[10px] font-mono tabular-nums text-white px-1">
                  #{idx + 1}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMovePhoto(idx, -1)}
                    className="p-0.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === inputs.photos.length - 1}
                    onClick={() => handleMovePhoto(idx, 1)}
                    className="p-0.5 rounded bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(photo.id)}
                    className="p-0.5 rounded bg-rose-500/30 hover:bg-rose-500/60 text-white cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Brand Logo & Audio Bed Controls */}
      <div className="pt-2 border-t border-white/[0.08] space-y-2">
        <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" /> Hiển thị Logo thương hiệu
          </span>
          <input
            type="checkbox"
            checked={inputs.useLogo}
            onChange={(e) => setInputs((p) => ({ ...p, useLogo: e.target.checked }))}
            className="accent-[#D4A359]"
          />
        </label>

        {inputs.useLogo && brandAssets.logos.length > 0 && (
          <select
            value={inputs.logoAssetId ?? ''}
            onChange={(e) =>
              setInputs((p) => ({ ...p, logoAssetId: e.target.value || null }))
            }
            className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-[11px] text-white"
          >
            {brandAssets.logos.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}

        <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
          <span className="flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5 text-[#D4A359]" /> Nhạc nền khi xuất video
          </span>
          <input
            type="checkbox"
            checked={inputs.useAudio}
            onChange={(e) => setInputs((p) => ({ ...p, useAudio: e.target.checked }))}
            className="accent-[#D4A359]"
          />
        </label>

        {inputs.useAudio && (
          <div className="flex items-center gap-1.5">
            <select
              value={inputs.customAudioFile ? '__custom__' : (inputs.audioAssetId ?? '')}
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  setInputs((p) => ({
                    ...p,
                    audioAssetId: e.target.value || null,
                    customAudioFile: null,
                  }));
                }
              }}
              className="flex-1 h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-[11px] text-white min-w-0"
            >
              <option value="">Chọn nhạc nền...</option>
              {brandAssets.audios.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
              {inputs.customAudioFile && (
                <option value="__custom__">{inputs.customAudioFile.name}</option>
              )}
            </select>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="h-8 px-2 rounded bg-white/10 hover:bg-white/15 text-[11px] text-white cursor-pointer shrink-0"
            >
              Tải MP3
            </button>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setInputs((p) => ({
                    ...p,
                    useAudio: true,
                    audioAssetId: null,
                    customAudioFile: file,
                  }));
                }
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>
    </div>
  );

  if (loading && templates.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center bg-[#0B0C0E] text-xs text-[#94A3B8] gap-2">
        <Loader2 className="w-6 h-6 text-[#D4A359] animate-spin" />
        <span>Đang khởi tạo Motion Graphics Studio...</span>
      </div>
    );
  }

  return (
    <UnifiedMotionWorkbench
      domain="motion_graphic"
      initialTemplate={activeUniversalTpl}
      defaultAspectRatio={activeUniversalTpl.canvas.defaultAspectRatio}
      isAdmin={isAdmin}
      draftScopeKey="motion_studio_unified"
      onBackToEditor={onBackToEditor}
      backLabel={backLabel}
      onOpenLegacyAdminModal={isAdmin ? onOpenAdmin : undefined}
      legacyAdminLabel="Quản trị Catalog 60"
      onNotify={onNotify}
      motionGraphicInputs={inputs}
      motionGraphicPhotosSlot={photosAndMediaSlot}
      initialViewMode="gallery"
      visitKey={visitKey}
      onTemplateSelected={(nextTpl) => {
        setActiveUniversalTpl(nextTpl);
      }}
    />
  );
};
