import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Loader2,
  Lock,
  Music,
  Shield,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  BrandQuickAssetSummary,
  createUserPhotoInputFromFile,
} from '../motionAssetAdapter';
import {
  MOTION_ASPECT_SPECS,
  MotionAspectRatio,
  MotionTemplateDefinition,
  MotionUserInputs,
  MotionUserPhotoInput,
} from '../types';

interface MotionUserInputFormProps {
  template: MotionTemplateDefinition;
  inputs: MotionUserInputs;
  brandAssets: BrandQuickAssetSummary;
  onChangeInputs: (updater: (prev: MotionUserInputs) => MotionUserInputs) => void;
  onNotify?: (msg: string) => void;
}

export const MotionUserInputForm: React.FC<MotionUserInputFormProps> = ({
  template,
  inputs,
  brandAssets,
  onChangeInputs,
  onNotify,
}) => {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [isImportingPhotos, setIsImportingPhotos] = useState(false);

  const unlockedTextFields = template.textFields.filter((f) => !f.locked);
  const lockedCount = template.textFields.length - unlockedTextFields.length;
  const maxPhotos = template.photoSlots.maxCount;
  const minPhotos = template.photoSlots.minCount;

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, maxPhotos - inputs.photos.length);
    if (remainingSlots <= 0) {
      onNotify?.(`Mẫu này chỉ nhận tối đa ${maxPhotos} ảnh.`);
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
      onChangeInputs((prev) => ({
        ...prev,
        photos: [...prev.photos, ...loaded].slice(0, maxPhotos),
      }));
    }
  };

  const handleRemovePhoto = (id: string) => {
    onChangeInputs((prev) => {
      const target = prev.photos.find((p) => p.id === id);
      if (target?.objectUrl) {
        URL.revokeObjectURL(target.objectUrl);
      }
      return {
        ...prev,
        photos: prev.photos.filter((p) => p.id !== id),
      };
    });
  };

  const handleMovePhoto = (index: number, delta: -1 | 1) => {
    onChangeInputs((prev) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= prev.photos.length) return prev;
      const next = [...prev.photos];
      const [item] = next.splice(index, 1);
      next.splice(targetIdx, 0, item);
      return { ...prev, photos: next };
    });
  };

  const handleCustomAudioSelected = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    onChangeInputs((prev) => ({
      ...prev,
      useAudio: true,
      audioAssetId: null,
      customAudioFile: file,
    }));
  };

  return (
    <div className="space-y-4">
      {/* 1. Aspect Ratio Picker */}
      <section className="rounded-2xl bg-[#14161B] border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E8C587]">
            1. Tỷ lệ video đầu ra
          </h3>
          <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
            Thời lượng {template.durationSec}s
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {template.supportedAspectRatios.map((ratio: MotionAspectRatio) => {
            const active = inputs.aspectRatio === ratio;
            return (
              <button
                key={ratio}
                type="button"
                onClick={() =>
                  onChangeInputs((prev) => ({
                    ...prev,
                    aspectRatio: ratio,
                  }))
                }
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  active
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                    : 'bg-[#0B0C0E] border-white/10 text-[#E5E7EB] hover:border-white/25'
                }`}
              >
                <span className="font-mono-tabular font-bold">{ratio}</span>
                <span className={`text-[10px] ${active ? 'text-[#0B0C0E]/80' : 'text-[#9CA3AF]'}`}>
                  {MOTION_ASPECT_SPECS[ratio].label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Photo Upload Slots */}
      <section className="rounded-2xl bg-[#14161B] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#E8C587]">
              2. Tải ảnh trình chiếu ({inputs.photos.length}/{maxPhotos})
            </h3>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5">
              Cần tối thiểu {minPhotos} ảnh · Khuyên dùng {template.photoSlots.recommendedCount} ảnh.{' '}
              {template.photoSlots.aspectHint}
            </p>
          </div>
          <button
            type="button"
            disabled={isImportingPhotos || inputs.photos.length >= maxPhotos}
            onClick={() => photoInputRef.current?.click()}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {isImportingPhotos ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ImagePlus className="w-4 h-4" />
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
            className="w-full py-8 rounded-xl border border-dashed border-white/20 hover:border-[#D4A359]/60 bg-[#0B0C0E]/60 flex flex-col items-center justify-center gap-2 text-xs text-[#9CA3AF] hover:text-[#F5F5F7] cursor-pointer transition-colors"
          >
            <Upload className="w-6 h-6 text-[#D4A359]" />
            <span>Chạm để chọn {minPhotos}–{maxPhotos} ảnh từ điện thoại hoặc máy tính</span>
          </button>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
            {inputs.photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="relative group rounded-xl overflow-hidden border border-white/15 bg-[#0B0C0E] aspect-[3/4]"
              >
                <img
                  src={photo.objectUrl}
                  alt={photo.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular font-bold text-[#E8C587]">
                  #{idx + 1}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemovePhoto(photo.id)}
                  aria-label={`Xóa ảnh ${idx + 1}`}
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-black/75 hover:bg-red-500 text-white flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMovePhoto(idx, -1)}
                    aria-label="Đưa ảnh lên trước"
                    className="w-6 h-6 rounded bg-black/75 disabled:opacity-30 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === inputs.photos.length - 1}
                    onClick={() => handleMovePhoto(idx, 1)}
                    aria-label="Đưa ảnh ra sau"
                    className="w-6 h-6 rounded bg-black/75 disabled:opacity-30 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Unlocked Text Fields */}
      <section className="rounded-2xl bg-[#14161B] border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E8C587] flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5" />
            <span>3. Nội dung văn bản</span>
          </h3>
          {lockedCount > 0 && (
            <span className="text-[11px] text-[#9CA3AF] flex items-center gap-1">
              <Lock className="w-3 h-3" />
              <span>{lockedCount} trường cố định bởi Admin</span>
            </span>
          )}
        </div>

        {unlockedTextFields.length === 0 ? (
          <p className="text-xs text-[#9CA3AF]">
            Mẫu này sử dụng toàn bộ nội dung chữ cố định theo bộ nhận diện thương hiệu.
          </p>
        ) : (
          <div className="space-y-3">
            {unlockedTextFields.map((field) => {
              const val = inputs.textValues[field.id] ?? field.defaultValue;
              return (
                <label key={field.id} className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#E5E7EB]">
                      {field.label}
                      {field.required && <span className="text-[#D4A359] ml-1">*</span>}
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                      {val.length}/{field.maxLength}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={field.maxLength}
                    value={val}
                    placeholder={field.placeholder}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      onChangeInputs((prev) => ({
                        ...prev,
                        textValues: {
                          ...prev.textValues,
                          [field.id]: nextVal,
                        },
                      }));
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/12 focus:border-[#D4A359] focus:outline-none text-sm text-[#F5F5F7]"
                  />
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Optional Brand Logo & Music */}
      {(template.logo.allowedForUser || template.audio.allowUserChange) && (
        <section className="rounded-2xl bg-[#14161B] border border-white/10 p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E8C587]">
            4. Nhạc nền & Logo thương hiệu
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {template.audio.allowUserChange && (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Nhạc nền MP4</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={inputs.useAudio}
                    onChange={(e) =>
                      onChangeInputs((prev) => ({ ...prev, useAudio: e.target.checked }))
                    }
                    className="accent-[#D4A359] w-4 h-4 cursor-pointer"
                  />
                </div>
                {inputs.useAudio && (
                  <div className="space-y-2">
                    <select
                      value={inputs.customAudioFile ? '__custom__' : inputs.audioAssetId || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          audioInputRef.current?.click();
                        } else {
                          onChangeInputs((prev) => ({
                            ...prev,
                            audioAssetId: val || null,
                            customAudioFile: null,
                          }));
                        }
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#14161B] border border-white/12 text-xs text-[#F5F5F7]"
                    >
                      <option value="">Không dùng nhạc từ kho</option>
                      {brandAssets.audios.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                      {inputs.customAudioFile && (
                        <option value="__custom__">
                          Tệp đã chọn: {inputs.customAudioFile.name}
                        </option>
                      )}
                    </select>
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="w-full min-h-[36px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#E5E7EB] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Tải file nhạc từ máy</span>
                    </button>
                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        handleCustomAudioSelected(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {template.logo.allowedForUser && (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Chèn Logo góc</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={inputs.useLogo}
                    onChange={(e) =>
                      onChangeInputs((prev) => ({ ...prev, useLogo: e.target.checked }))
                    }
                    className="accent-[#D4A359] w-4 h-4 cursor-pointer"
                  />
                </div>
                {inputs.useLogo && (
                  <select
                    value={inputs.logoAssetId || ''}
                    onChange={(e) =>
                      onChangeInputs((prev) => ({
                        ...prev,
                        logoAssetId: e.target.value || null,
                      }))
                    }
                    className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#14161B] border border-white/12 text-xs text-[#F5F5F7]"
                  >
                    <option value="">Chọn logo thương hiệu...</option>
                    {brandAssets.logos.map((logo) => (
                      <option key={logo.id} value={logo.id}>
                        {logo.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
