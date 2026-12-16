import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Film,
  Layers,
  Loader2,
  Play,
  Scissors,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import type { BrandAssetItem, RhythmProfileItem } from '../../types/template';
import {
  createDefaultEditingProfile,
  planMainBodyScenesFromProfile,
} from '../profileEngine';
import {
  loadHasProfileMigrationBackup,
  loadEditingProfilesWithMigration,
  rollbackProfileMigration,
  runIdempotentEditingProfileMigration,
  saveEditingProfiles,
  subscribeEditingProfilesChange,
} from '../profileStorage';
import {
  PROFILE_CUT_PATTERN_LABELS,
  PROFILE_FOOTAGE_GROUPS,
  PROFILE_SCENE_SEQUENCE_LABELS,
  type EditingProfile,
  type FootageGroupPriority,
  type ProfileCutPattern,
  type ProfileFootageGroupKey,
  type ProfileFootageItem,
  type ProfileMigrationReport,
  type ProfileSceneSequenceMode,
  type SceneGroupFocus,
} from '../types';
import { ProfileLibraryView } from './ProfileLibraryView';

interface ProfileStudioWorkspaceProps {
  legacyProfiles?: RhythmProfileItem[];
  brandAssets?: BrandAssetItem[];
  onSaveLegacyProfiles?: (next: RhythmProfileItem[]) => Promise<void>;
  onApplyToBatch?: (profile: EditingProfile) => void;
  onNotify?: (kind: 'ok' | 'err', msg: string) => void;
}

const GROUP_DISPLAY: Record<
  ProfileFootageGroupKey,
  { label: string; color: string; hint: string }
> = {
  brand: {
    label: 'BRAND',
    color: '#D4A359',
    hint: 'Showroom, văn phòng, nhân sự, khách hàng',
  },
  product: {
    label: 'PRODUCT',
    color: '#60A5FA',
    hint: 'Cận cảnh ván, bề mặt, cạnh ván, thành phẩm',
  },
  production: {
    label: 'PRODUCTION',
    color: '#34D399',
    hint: 'Máy móc, dây chuyền ép, kiểm tra QC, đóng gói',
  },
  broll: {
    label: 'B-ROLL',
    color: '#A78BFA',
    hint: 'Cảnh chuyển tiếp, không khí, chi tiết phụ',
  },
};

const SAMPLE_SIMULATOR_FOOTAGE: ProfileFootageItem[] = [
  { id: 'sim_brand_1', name: 'Brand_Showroom.mp4', group: 'brand', duration: 8 },
  { id: 'sim_brand_2', name: 'Brand_Team.mp4', group: 'brand', duration: 7 },
  { id: 'sim_prod_1', name: 'Product_Surface.mp4', group: 'product', duration: 6 },
  { id: 'sim_prod_2', name: 'Product_Edge.mp4', group: 'product', duration: 6 },
  { id: 'sim_prod_3', name: 'Product_Stack.mp4', group: 'product', duration: 7 },
  { id: 'sim_fac_1', name: 'Factory_Press.mp4', group: 'production', duration: 8 },
  { id: 'sim_fac_2', name: 'Factory_QC.mp4', group: 'production', duration: 6 },
  { id: 'sim_broll_1', name: 'Broll_Texture.mp4', group: 'broll', duration: 5 },
  { id: 'sim_broll_2', name: 'Broll_Forklift.mp4', group: 'broll', duration: 6 },
];

export const ProfileStudioWorkspace: React.FC<ProfileStudioWorkspaceProps> = ({
  legacyProfiles,
  onApplyToBatch,
  onNotify,
}) => {
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [viewMode, setViewMode] = useState<'library' | 'detail'>('library');
  const [profiles, setProfiles] = useState<EditingProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [migrationReport, setMigrationReport] = useState<ProfileMigrationReport | null>(null);
  const [hasLegacyBackup, setHasLegacyBackup] = useState(false);
  const [simSeed, setSimSeed] = useState(1);

  const hydrate = useCallback(async () => {
    try {
      const [{ profiles: loaded, report }, hasBackup] = await Promise.all([
        loadEditingProfilesWithMigration(legacyProfiles),
        loadHasProfileMigrationBackup(),
      ]);
      setProfiles(loaded);
      setMigrationReport(report);
      setHasLegacyBackup(hasBackup);
      setSelectedProfileId((prev) =>
        prev && loaded.some((p) => p.id === prev) ? prev : loaded[0]?.id ?? null
      );
    } finally {
      setLoading(false);
    }
  }, [legacyProfiles]);

  useEffect(() => {
    void hydrate();
    return subscribeEditingProfilesChange(() => {
      void loadEditingProfilesWithMigration(legacyProfiles).then(({ profiles: next }) => {
        setProfiles(next);
      });
    });
  }, [hydrate, legacyProfiles]);

  const persistAll = useCallback(
    async (next: EditingProfile[], notice?: string) => {
      setSaving(true);
      setProfiles(next);
      try {
        await saveEditingProfiles(next, { syncLegacyToAdmin: true });
        if (notice) onNotify?.('ok', notice);
      } catch (err) {
        onNotify?.('err', err instanceof Error ? err.message : 'Lỗi lưu Profile.');
      } finally {
        setSaving(false);
      }
    },
    [onNotify]
  );

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null,
    [profiles, selectedProfileId]
  );

  const updateSelected = useCallback(
    (updater: (prev: EditingProfile) => EditingProfile) => {
      if (!selectedProfile) return;
      const updated = updater({ ...selectedProfile, updatedAt: Date.now() });
      const nextList = profiles.map((p) => (p.id === selectedProfile.id ? updated : p));
      void persistAll(nextList);
    },
    [selectedProfile, profiles, persistAll]
  );

  const simulationPreview = useMemo(() => {
    if (!selectedProfile) return null;
    const activeRatio =
      (['9:16', '16:9', '4:5'] as const).find((r) => selectedProfile.aspectRatios[r]) ??
      '9:16';
    return planMainBodyScenesFromProfile({
      profile: selectedProfile,
      footagePool: SAMPLE_SIMULATOR_FOOTAGE,
      aspectRatio: activeRatio,
      seed: simSeed,
    });
  }, [selectedProfile, simSeed]);

  if (loading) {
    return (
      <div className="flex-1 min-h-[320px] flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
        <Loader2 className="w-4 h-4 animate-spin text-[#D4A359]" />
        <span>Đang tải thư viện Profile dựng video...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 bg-[#0B0C0E] text-[#F5F5F7]">
      <div className="max-w-7xl mx-auto space-y-4">
        {viewMode === 'library' || !selectedProfile ? (
          <ProfileLibraryView
            profiles={profiles}
            selectedProfileId={selectedProfileId}
            migrationReport={migrationReport}
            hasLegacyBackup={hasLegacyBackup}
            onSelectProfile={(id) => {
              setSelectedProfileId(id);
              setViewMode('detail');
            }}
            onCreateProfile={(name) => {
              const created = createDefaultEditingProfile({
                name,
                sortOrder: profiles.length,
              });
              const next = [...profiles, created];
              setSelectedProfileId(created.id);
              setViewMode('detail');
              void persistAll(next, `Đã tạo Profile "${created.name}".`);
            }}
            onDuplicateProfile={(id) => {
              const src = profiles.find((p) => p.id === id);
              if (!src) return;
              const now = Date.now();
              const clone: EditingProfile = {
                ...JSON.parse(JSON.stringify(src)),
                id: `prof_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                name: `${src.name} (Bản sao)`,
                sortOrder: profiles.length,
                createdAt: now,
                updatedAt: now,
              };
              delete clone.legacyMasterProfileId;
              delete clone.legacyRhythmProfileId;
              const next = [...profiles, clone];
              setSelectedProfileId(clone.id);
              void persistAll(next, `Đã nhân bản "${clone.name}".`);
            }}
            onRenameProfile={(id, nextName) => {
              const next = profiles.map((p) =>
                p.id === id ? { ...p, name: nextName, updatedAt: Date.now() } : p
              );
              void persistAll(next, 'Đã đổi tên Profile.');
            }}
            onToggleProfileActive={(id) => {
              const next = profiles.map((p) =>
                p.id === id ? { ...p, active: !p.active, updatedAt: Date.now() } : p
              );
              void persistAll(next);
            }}
            onMoveProfileOrder={(id, dir) => {
              const sorted = [...profiles].sort((a, b) => a.sortOrder - b.sortOrder);
              const idx = sorted.findIndex((p) => p.id === id);
              if (idx < 0) return;
              const target = dir === 'up' ? idx - 1 : idx + 1;
              if (target < 0 || target >= sorted.length) return;
              const [moved] = sorted.splice(idx, 1);
              sorted.splice(target, 0, moved);
              const reindexed = sorted.map((p, i) => ({ ...p, sortOrder: i }));
              void persistAll(reindexed);
            }}
            onDeleteProfile={(id) => {
              if (profiles.length <= 1) return;
              const next = profiles
                .filter((p) => p.id !== id)
                .map((p, i) => ({ ...p, sortOrder: i }));
              if (selectedProfileId === id) {
                setSelectedProfileId(next[0]?.id ?? null);
              }
              void persistAll(next, 'Đã xóa Profile.');
            }}
            onRunMigration={async () => {
              const res = await runIdempotentEditingProfileMigration(legacyProfiles);
              setProfiles(res.profiles);
              setMigrationReport(res.report);
              setHasLegacyBackup(true);
              onNotify?.(
                'ok',
                `Đồng bộ xong: +${res.report.migratedCount} mới, ${res.report.skippedCount} đã có sẵn.`
              );
            }}
            onRollbackMigration={async () => {
              const res = await rollbackProfileMigration();
              setProfiles(res.profiles);
              setSelectedProfileId(res.profiles[0]?.id ?? null);
              onNotify?.('ok', 'Đã khôi phục và chuyển đổi lại từ bản gốc.');
            }}
          />
        ) : (
          <div className="space-y-4">
            {/* Detail Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setViewMode('library')}
                  className="min-h-[36px] px-3 rounded-lg bg-[#14161B] hover:bg-[#1E222B] border border-white/12 text-xs font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Thư viện Profile</span>
                </button>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-[#F5F5F7] truncate">
                    {selectedProfile.name}
                  </h2>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Quy tắc dựng phần video chính từ kho Footage {saving ? '· Đang lưu...' : '· Tự động lưu'}
                  </p>
                </div>
              </div>

              {onApplyToBatch && (
                <button
                  type="button"
                  onClick={() => onApplyToBatch(selectedProfile)}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Dùng Profile này trong Batch</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Left: 6 Clean Rulebook Sections */}
              <div className="xl:col-span-8 space-y-3">
                {/* 1. PROFILE INFORMATION */}
                <section className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>1. Thông tin Profile</span>
                    </h3>
                    <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedProfile.active}
                        onChange={(e) =>
                          updateSelected((p) => ({ ...p, active: e.target.checked }))
                        }
                        className="accent-[#D4A359] w-4 h-4"
                      />
                      <span>Đang bật sử dụng</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Tên Profile</label>
                      <input
                        type="text"
                        value={selectedProfile.name}
                        onChange={(e) =>
                          updateSelected((p) => ({ ...p, name: e.target.value }))
                        }
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A359]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Ảnh đại diện (tuỳ chọn)</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={thumbInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              if (typeof reader.result === 'string') {
                                updateSelected((p) => ({
                                  ...p,
                                  thumbnailUrl: reader.result as string,
                                }));
                              }
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => thumbInputRef.current?.click()}
                          className="flex-1 min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 hover:border-white/25 text-xs text-[#D1D5DB] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span>{selectedProfile.thumbnailUrl ? 'Đổi ảnh' : 'Tải ảnh'}</span>
                        </button>
                        {selectedProfile.thumbnailUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSelected((p) => ({ ...p, thumbnailUrl: undefined }))
                            }
                            className="min-h-[36px] px-2 rounded-lg bg-[#1B1E25] text-[11px] text-[#9CA3AF] hover:text-white cursor-pointer"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-[#9CA3AF]">Mô tả ngắn</label>
                    <input
                      type="text"
                      value={selectedProfile.description || ''}
                      onChange={(e) =>
                        updateSelected((p) => ({ ...p, description: e.target.value }))
                      }
                      placeholder="VD: Nhịp cắt nhanh phù hợp TikTok sản phẩm ván ép..."
                      className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A359]"
                    />
                  </div>
                </section>

                {/* 2. DURATION (MAIN BODY ONLY) */}
                <section className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>2. Thời lượng phần video chính</span>
                    </h3>
                    <span className="text-[11px] text-[#9CA3AF]">
                      Chỉ tính phần thân footage · Không gồm Intro / Outro / Nhạc / Overlay
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'fixed', label: 'Thời lượng cố định (Fixed)' },
                        { id: 'range', label: 'Trong một khoảng (Range)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateSelected((p) => ({
                            ...p,
                            duration: { ...p.duration, mode: opt.id },
                          }))
                        }
                        className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                          selectedProfile.duration.mode === opt.id
                            ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#F5DFB0]'
                            : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {selectedProfile.duration.mode === 'fixed' ? (
                    <div className="max-w-xs space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">
                        Thời lượng cố định (giây)
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={240}
                        step={0.5}
                        value={selectedProfile.duration.fixedSec}
                        onChange={(e) => {
                          const v = Math.max(2, Math.min(240, Number(e.target.value) || 30));
                          updateSelected((p) => ({
                            ...p,
                            duration: { ...p.duration, fixedSec: v },
                          }));
                        }}
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 max-w-md">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#9CA3AF]">Tối thiểu (giây)</label>
                        <input
                          type="number"
                          min={2}
                          max={240}
                          step={0.5}
                          value={selectedProfile.duration.minSec}
                          onChange={(e) => {
                            const v = Math.max(2, Math.min(240, Number(e.target.value) || 20));
                            updateSelected((p) => ({
                              ...p,
                              duration: {
                                ...p.duration,
                                minSec: v,
                                maxSec: Math.max(v, p.duration.maxSec),
                              },
                            }));
                          }}
                          className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#9CA3AF]">Tối đa (giây)</label>
                        <input
                          type="number"
                          min={2}
                          max={240}
                          step={0.5}
                          value={selectedProfile.duration.maxSec}
                          onChange={(e) => {
                            const v = Math.max(
                              selectedProfile.duration.minSec,
                              Math.min(240, Number(e.target.value) || 35)
                            );
                            updateSelected((p) => ({
                              ...p,
                              duration: { ...p.duration, maxSec: v },
                            }));
                          }}
                          className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]"
                        />
                      </div>
                    </div>
                  )}
                </section>

                {/* 3. CUT RHYTHM */}
                <section className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5" />
                      <span>3. Nhịp cắt (Cut Rhythm)</span>
                    </h3>
                    <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedProfile.cutRhythm.muteOriginalAudio}
                        onChange={(e) =>
                          updateSelected((p) => ({
                            ...p,
                            cutRhythm: { ...p.cutRhythm, muteOriginalAudio: e.target.checked },
                          }))
                        }
                        className="accent-[#D4A359] w-4 h-4"
                      />
                      <span>Tắt tiếng clip gốc</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Min Cut (giây)</label>
                      <input
                        type="number"
                        min={0.25}
                        max={20}
                        step={0.05}
                        value={selectedProfile.cutRhythm.minCutSec}
                        onChange={(e) => {
                          const v = Math.max(0.25, Math.min(20, Number(e.target.value) || 0.4));
                          updateSelected((p) => ({
                            ...p,
                            cutRhythm: {
                              ...p.cutRhythm,
                              minCutSec: v,
                              maxCutSec: Math.max(v, p.cutRhythm.maxCutSec),
                            },
                          }));
                        }}
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Max Cut (giây)</label>
                      <input
                        type="number"
                        min={0.3}
                        max={30}
                        step={0.1}
                        value={selectedProfile.cutRhythm.maxCutSec}
                        onChange={(e) => {
                          const v = Math.max(
                            selectedProfile.cutRhythm.minCutSec,
                            Math.min(30, Number(e.target.value) || 2.5)
                          );
                          updateSelected((p) => ({
                            ...p,
                            cutRhythm: { ...p.cutRhythm, maxCutSec: v },
                          }));
                        }}
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Quy luật biến thiên nhịp</label>
                      <select
                        value={selectedProfile.cutRhythm.pattern}
                        onChange={(e) =>
                          updateSelected((p) => ({
                            ...p,
                            cutRhythm: {
                              ...p.cutRhythm,
                              pattern: e.target.value as ProfileCutPattern,
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A359]"
                      >
                        {(Object.keys(PROFILE_CUT_PATTERN_LABELS) as ProfileCutPattern[]).map(
                          (key) => (
                            <option key={key} value={key} className="bg-[#14161B]">
                              {PROFILE_CUT_PATTERN_LABELS[key].label}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    {PROFILE_CUT_PATTERN_LABELS[selectedProfile.cutRhythm.pattern]?.description}
                  </p>
                </section>

                {/* 4. FOOTAGE SELECTION (4 GROUPS) */}
                <section className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5" />
                      <span>4. Lựa chọn Footage từ kho 4 nhóm</span>
                    </h3>
                    <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedProfile.footageSelection.allowSmartFallback}
                        onChange={(e) =>
                          updateSelected((p) => ({
                            ...p,
                            footageSelection: {
                              ...p.footageSelection,
                              allowSmartFallback: e.target.checked,
                            },
                          }))
                        }
                        className="accent-[#D4A359] w-4 h-4"
                      />
                      <span>Tự bù nhóm khả dụng nếu thiếu clip</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PROFILE_FOOTAGE_GROUPS.map((gKey) => {
                      const rule = selectedProfile.footageSelection.groups[gKey];
                      const meta = GROUP_DISPLAY[gKey];
                      return (
                        <div
                          key={gKey}
                          className={`p-3 rounded-lg border transition-colors ${
                            rule.enabled
                              ? 'bg-[#0B0C0E] border-white/15'
                              : 'bg-[#0B0C0E]/50 border-white/6 opacity-65'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={rule.enabled}
                                onChange={(e) =>
                                  updateSelected((p) => ({
                                    ...p,
                                    footageSelection: {
                                      ...p.footageSelection,
                                      groups: {
                                        ...p.footageSelection.groups,
                                        [gKey]: { ...rule, enabled: e.target.checked },
                                      },
                                    },
                                  }))
                                }
                                className="accent-[#D4A359] w-4 h-4"
                              />
                              <span
                                className="text-xs font-bold"
                                style={{ color: meta.color }}
                              >
                                {meta.label}
                              </span>
                            </label>

                            <select
                              disabled={!rule.enabled}
                              value={rule.priority}
                              onChange={(e) =>
                                updateSelected((p) => ({
                                  ...p,
                                  footageSelection: {
                                    ...p.footageSelection,
                                    groups: {
                                      ...p.footageSelection.groups,
                                      [gKey]: {
                                        ...rule,
                                        priority: e.target.value as FootageGroupPriority,
                                      },
                                    },
                                  },
                                }))
                              }
                              className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/12 text-[11px] text-white disabled:opacity-40"
                            >
                              <option value="high">Ưu tiên Cao</option>
                              <option value="medium">Trung bình</option>
                              <option value="low">Thấp (Bổ trợ)</option>
                            </select>
                          </div>
                          <p className="text-[11px] text-[#9CA3AF] mt-1.5">{meta.hint}</p>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* 5. SCENE SEQUENCE */}
                <section className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" />
                    <span>5. Thứ tự sắp xếp phân cảnh (Scene Sequence)</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Chiến lược phân bổ</label>
                      <select
                        value={selectedProfile.sceneSequence.mode}
                        onChange={(e) =>
                          updateSelected((p) => ({
                            ...p,
                            sceneSequence: {
                              ...p.sceneSequence,
                              mode: e.target.value as ProfileSceneSequenceMode,
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white"
                      >
                        {(
                          Object.keys(PROFILE_SCENE_SEQUENCE_LABELS) as ProfileSceneSequenceMode[]
                        ).map((k) => (
                          <option key={k} value={k} className="bg-[#14161B]">
                            {PROFILE_SCENE_SEQUENCE_LABELS[k].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Cảnh mở đầu thân</label>
                      <select
                        value={selectedProfile.sceneSequence.openingFocus}
                        onChange={(e) =>
                          updateSelected((p) => ({
                            ...p,
                            sceneSequence: {
                              ...p.sceneSequence,
                              openingFocus: e.target.value as SceneGroupFocus,
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white"
                      >
                        <option value="auto">Tự động theo chiến lược</option>
                        <option value="product">Mở bằng PRODUCT</option>
                        <option value="brand">Mở bằng BRAND</option>
                        <option value="production">Mở bằng PRODUCTION</option>
                        <option value="broll">Mở bằng B-ROLL</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] text-[#9CA3AF]">Cảnh kết thân</label>
                      <select
                        value={selectedProfile.sceneSequence.endingFocus}
                        onChange={(e) =>
                          updateSelected((p) => ({
                            ...p,
                            sceneSequence: {
                              ...p.sceneSequence,
                              endingFocus: e.target.value as SceneGroupFocus,
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white"
                      >
                        <option value="auto">Tự động theo chiến lược</option>
                        <option value="brand">Kết bằng BRAND</option>
                        <option value="product">Kết bằng PRODUCT</option>
                        <option value="production">Kết bằng PRODUCTION</option>
                        <option value="broll">Kết bằng B-ROLL</option>
                      </select>
                    </div>
                  </div>
                </section>

                {/* 6. ASPECT RATIO & DUPLICATE CONTROL */}
                <section className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>6. Tỷ lệ khung cho phép & Kiểm soát trùng lặp</span>
                  </h3>

                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#9CA3AF]">
                      Tỷ lệ khung mặc định khi dùng Profile này (có thể bật/tắt nhanh khi lập Batch mà không sửa Profile gốc)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: '9:16', label: '9:16 Dọc (TikTok / Reels · Mặc định)' },
                          { id: '16:9', label: '16:9 Ngang (YouTube / Facebook)' },
                          { id: '4:5', label: '4:5 Dọc ngắn (Feed)' },
                        ] as const
                      ).map((r) => {
                        const checked = Boolean(selectedProfile.aspectRatios[r.id]);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() =>
                              updateSelected((p) => {
                                const nextMap = { ...p.aspectRatios, [r.id]: !checked };
                                // Always keep at least 1 ratio enabled
                                if (!nextMap['9:16'] && !nextMap['16:9'] && !nextMap['4:5']) {
                                  nextMap['9:16'] = true;
                                }
                                return { ...p, aspectRatios: nextMap };
                              })
                            }
                            className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                              checked
                                ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#F5DFB0]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-white'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5 text-[#D4A359]" />}
                            <span>{r.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/8">
                    {(
                      [
                        {
                          key: 'avoidConsecutiveClip',
                          label: 'Không lặp 1 clip liên tiếp (kể cả cắt nhanh 0.3–0.5s)',
                        },
                        {
                          key: 'avoidReuseWithinVideo',
                          label: 'Hạn chế dùng lại cùng clip trong 1 video',
                        },
                        {
                          key: 'preferUnusedFootageFirst',
                          label: 'Ưu tiên footage chưa sử dụng giữa các video Batch',
                        },
                        {
                          key: 'avoidSameSequenceAcrossBatch',
                          label: 'Tránh trùng thứ tự cảnh giống hệt nhau trong Batch',
                        },
                        {
                          key: 'allowControlledLoopOnShortage',
                          label: 'Tự lặp có kiểm soát kèm cảnh báo khi kho thiếu clip',
                        },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-start gap-2 text-xs text-[#D1D5DB] cursor-pointer p-2 rounded-lg bg-[#0B0C0E]/70 border border-white/6"
                      >
                        <input
                          type="checkbox"
                          checked={selectedProfile.duplicateControl[item.key]}
                          onChange={(e) =>
                            updateSelected((p) => ({
                              ...p,
                              duplicateControl: {
                                ...p.duplicateControl,
                                [item.key]: e.target.checked,
                              },
                            }))
                          }
                          className="accent-[#D4A359] w-4 h-4 mt-0.5 shrink-0"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </section>
              </div>

              {/* Right: Clean Rulebook Simulator (Main Body Preview Only) */}
              <aside className="xl:col-span-4 space-y-3 xl:sticky xl:top-3">
                <div className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#F5F5F7]">
                        Mô phỏng nhịp cắt thân video
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        Seed #{simSeed} · {simulationPreview?.scenes.length ?? 0} cảnh ·{' '}
                        {simulationPreview?.bodyDurationSec.toFixed(1) ?? '0.0'}s
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSimSeed((s) => s + 1)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Thử seed khác</span>
                    </button>
                  </div>

                  {/* Rhythm Bars */}
                  {simulationPreview && (
                    <div className="space-y-2">
                      <div className="flex items-end gap-0.5 h-14 p-2 rounded-lg bg-[#0B0C0E] border border-white/8 overflow-hidden">
                        {simulationPreview.scenes.map((sc) => {
                          const maxCut = Math.max(1, selectedProfile.cutRhythm.maxCutSec);
                          const heightPct = Math.max(
                            18,
                            Math.min(100, Math.round((sc.durationSec / maxCut) * 100))
                          );
                          return (
                            <div
                              key={sc.slotIndex}
                              title={`#${sc.slotIndex + 1} [${sc.resolvedGroup.toUpperCase()}] ${sc.durationSec}s`}
                              style={{
                                height: `${heightPct}%`,
                                backgroundColor: GROUP_DISPLAY[sc.resolvedGroup].color,
                              }}
                              className="flex-1 min-w-[3px] rounded-t-sm opacity-90"
                            />
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-4 gap-1.5 text-[10.5px] font-mono-tabular">
                        {PROFILE_FOOTAGE_GROUPS.map((g) => (
                          <div
                            key={g}
                            className="px-2 py-1.5 rounded bg-[#0B0C0E] border border-white/8 text-center"
                          >
                            <div
                              className="font-bold"
                              style={{ color: GROUP_DISPLAY[g].color }}
                            >
                              {GROUP_DISPLAY[g].label}
                            </div>
                            <div className="text-[#E5E7EB]">
                              {simulationPreview.groupCounts[g]} cảnh
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                        {simulationPreview.scenes.map((sc) => (
                          <div
                            key={sc.slotIndex}
                            className="px-2.5 py-1.5 rounded bg-[#0B0C0E] border border-white/6 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-mono-tabular text-[#9CA3AF] mr-1.5">
                                #{sc.slotIndex + 1}
                              </span>
                              <span
                                className="font-bold mr-1.5"
                                style={{ color: GROUP_DISPLAY[sc.resolvedGroup].color }}
                              >
                                {sc.resolvedGroup.toUpperCase()}
                              </span>
                              <span className="text-[#D1D5DB]">{sc.assetName}</span>
                            </div>
                            <span className="font-mono-tabular text-[#E4B872] shrink-0">
                              {sc.durationSec.toFixed(2)}s
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/8 text-[11px] text-[#9CA3AF] leading-relaxed">
                    LUT, Nhạc nền, Intro, Outro, Title / Motion Title, Overlay / MOV và Voice được trộn linh hoạt theo Batch ở bước Lập kế hoạch Batch để giữ Profile gọn nhẹ và tái sử dụng đa chiến dịch.
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
