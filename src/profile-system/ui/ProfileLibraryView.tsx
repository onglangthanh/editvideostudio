import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Edit3,
  FolderOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  PROFILE_CUT_PATTERN_LABELS,
  PROFILE_SCENE_SEQUENCE_LABELS,
  type EditingProfile,
  type ProfileMigrationReport,
} from '../types';

interface ProfileLibraryViewProps {
  profiles: EditingProfile[];
  selectedProfileId: string | null;
  migrationReport: ProfileMigrationReport | null;
  hasLegacyBackup: boolean;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (name: string) => void;
  onDuplicateProfile: (profileId: string) => void;
  onRenameProfile: (profileId: string, nextName: string) => void;
  onToggleProfileActive: (profileId: string) => void;
  onMoveProfileOrder: (profileId: string, dir: 'up' | 'down') => void;
  onDeleteProfile: (profileId: string) => void;
  onRunMigration: () => Promise<void>;
  onRollbackMigration: () => Promise<void>;
}

export const ProfileLibraryView: React.FC<ProfileLibraryViewProps> = ({
  profiles,
  selectedProfileId,
  migrationReport,
  hasLegacyBackup,
  onSelectProfile,
  onCreateProfile,
  onDuplicateProfile,
  onRenameProfile,
  onToggleProfileActive,
  onMoveProfileOrder,
  onDeleteProfile,
  onRunMigration,
  onRollbackMigration,
}) => {
  const [search, setSearch] = useState('');
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [migrating, setMigrating] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...profiles].sort((a, b) => a.sortOrder - b.sortOrder);
    if (!q) return sorted;
    return sorted.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
    );
  }, [profiles, search]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    onCreateProfile(clean);
    setNewName('');
    setCreatingOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div>
          <h2 className="text-base font-bold text-[#F5F5F7]">
            Thư viện Profile Dựng Video
          </h2>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            {profiles.length} Profile · Quy tắc chọn, sắp xếp & phân bổ thời lượng cảnh footage cho phần video chính (LUT, Nhạc, Intro, Outro, Title, Overlay quản lý tại Batch)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm Profile..."
              className="min-h-[38px] pl-8 pr-3 rounded-lg bg-[#14161B] border border-white/12 text-xs text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]"
            />
          </div>
          <button
            type="button"
            onClick={() => setCreatingOpen((v) => !v)}
            className="min-h-[38px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Profile mới</span>
          </button>
        </div>
      </div>

      {/* Inline Create Profile Form */}
      {creatingOpen && (
        <form
          onSubmit={handleCreateSubmit}
          className="p-3.5 rounded-xl bg-[#14161B] border border-[#D4A359]/45 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#E4B872]">
              Khởi tạo Profile dựng video mới
            </span>
            <button
              type="button"
              onClick={() => setCreatingOpen(false)}
              className="p-1 text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="VD: Nhanh Sôi Động Xưởng 30s"
              autoFocus
              className="flex-1 min-w-[220px] min-h-[38px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
            <button
              type="button"
              onClick={() => setCreatingOpen(false)}
              className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] text-xs text-[#D1D5DB] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={!newName.trim()}
              className="min-h-[38px] px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] cursor-pointer"
            >
              Tạo & Mở chỉnh sửa
            </button>
          </div>
        </form>
      )}

      {/* Migration Status Bar */}
      <div className="px-3.5 py-2.5 rounded-xl bg-[#14161B] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-[#9CA3AF]">
          {migrationReport ? (
            <>
              Đã chuyển đổi an toàn <strong className="font-mono-tabular text-[#E5E7EB]">{migrationReport.totalLegacyFound}</strong> cấu hình cũ
              {migrationReport.extractedResourcePresetsCount > 0 && (
                <> · tách <strong className="font-mono-tabular text-[#E4B872]">{migrationReport.extractedResourcePresetsCount}</strong> gói tài nguyên sang Batch Mixer</>
              )}{' '}
              · <span className="font-mono-tabular">{new Date(migrationReport.migratedAt).toLocaleString('vi-VN')}</span>
            </>
          ) : (
            <span>Mỗi Profile hoạt động độc lập, chỉ quản lý quy tắc dựng kho footage</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={migrating}
            onClick={async () => {
              setMigrating(true);
              try {
                await onRunMigration();
              } finally {
                setMigrating(false);
              }
            }}
            className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 text-[#D4A359] ${migrating ? 'animate-spin' : ''}`} />
            <span>Đồng bộ Profile cũ</span>
          </button>
          {hasLegacyBackup && (
            <button
              type="button"
              disabled={migrating}
              onClick={async () => {
                setMigrating(true);
                try {
                  await onRollbackMigration();
                } finally {
                  setMigrating(false);
                }
              }}
              className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-red-950/50 border border-white/10 text-[11px] font-medium text-[#D1D5DB] hover:text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Khôi phục bản gốc</span>
            </button>
          )}
        </div>
      </div>

      {/* Profile Cards Grid */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center rounded-xl border border-dashed border-white/12 text-xs text-[#9CA3AF]">
          Không tìm thấy Profile nào phù hợp.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((p, idx) => {
            const isSelected = p.id === selectedProfileId;
            const isRenaming = renamingId === p.id;
            const activeRatios = (['9:16', '16:9', '4:5', '1:1'] as const).filter((r) =>
              r === '1:1' ? Boolean(p.aspectRatios['1:1']) : Boolean(p.aspectRatios[r])
            );
            const durText =
              p.duration.mode === 'fixed'
                ? `${p.duration.fixedSec}s cố định`
                : `${p.duration.minSec}–${p.duration.maxSec}s`;
            const enabledGroups = (['brand', 'product', 'production', 'broll'] as const)
              .filter((g) => p.footageSelection.groups[g]?.enabled)
              .map((g) => g.toUpperCase());

            return (
              <div
                key={p.id}
                className={`p-3.5 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'bg-[#181C26] border-[#D4A359]'
                    : 'bg-[#14161B] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {p.thumbnailUrl ? (
                        <img
                          src={p.thumbnailUrl}
                          alt={p.name}
                          className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && renameDraft.trim()) {
                                  onRenameProfile(p.id, renameDraft.trim());
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingId(null);
                                }
                              }}
                              className="flex-1 min-w-0 min-h-[30px] px-2 rounded bg-[#0B0C0E] border border-[#D4A359] text-xs text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (renameDraft.trim()) {
                                  onRenameProfile(p.id, renameDraft.trim());
                                }
                                setRenamingId(null);
                              }}
                              className="p-1.5 rounded bg-[#D4A359] text-[#0B0C0E] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <h3 className="text-sm font-bold text-[#F5F5F7] truncate">
                            {p.name}
                          </h3>
                        )}
                        <div className="text-[11px] font-mono-tabular text-[#9CA3AF] mt-0.5 truncate">
                          <span className="text-[#E4B872]">{durText}</span>
                          {' · '}
                          <span>{activeRatios.join(' · ') || '9:16'}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleProfileActive(p.id)}
                      className={`text-[11px] font-medium px-2 py-1 rounded border cursor-pointer shrink-0 ${
                        p.active
                          ? 'border-emerald-500/35 text-emerald-300 bg-emerald-500/10'
                          : 'border-white/15 text-[#9CA3AF] bg-white/5'
                      }`}
                    >
                      {p.active ? 'Đang bật' : 'Tạm ẩn'}
                    </button>
                  </div>

                  {p.description && (
                    <p className="text-[11.5px] text-[#D1D5DB] line-clamp-2">
                      {p.description}
                    </p>
                  )}

                  <div className="text-[11px] font-mono-tabular text-[#D1D5DB] bg-[#0B0C0E] px-2.5 py-1.5 rounded-lg border border-white/8 space-y-0.5">
                    <div className="truncate">
                      Cắt {p.cutRhythm.minCutSec}–{p.cutRhythm.maxCutSec}s · {PROFILE_CUT_PATTERN_LABELS[p.cutRhythm.pattern]?.label}
                    </div>
                    <div className="text-[10.5px] text-[#9CA3AF] truncate">
                      {PROFILE_SCENE_SEQUENCE_LABELS[p.sceneSequence.mode]?.label} · {enabledGroups.join(', ') || 'Chưa bật nhóm'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1 pt-2 border-t border-white/8">
                  <button
                    type="button"
                    onClick={() => onSelectProfile(p.id)}
                    className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-xs font-semibold text-[#F5DFB0] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Mở cấu hình</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveProfileOrder(p.id, 'up')}
                    disabled={idx === 0}
                    title="Đưa lên"
                    className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[#D1D5DB] cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveProfileOrder(p.id, 'down')}
                    disabled={idx === filtered.length - 1}
                    title="Đưa xuống"
                    className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[#D1D5DB] cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingId(p.id);
                      setRenameDraft(p.name);
                    }}
                    title="Đổi tên Profile"
                    className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#D1D5DB] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateProfile(p.id)}
                    title="Nhân bản Profile"
                    className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#D1D5DB] cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {profiles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(p.id)}
                      title="Xóa Profile"
                      className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-red-950/60 border border-white/10 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
