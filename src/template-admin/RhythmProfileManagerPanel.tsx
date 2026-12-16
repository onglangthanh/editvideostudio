import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Edit3,
  ListOrdered,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { parseRhythmDurationSequence } from '../music-sync/syncPlanner';
import { DEFAULT_RHYTHM_PROFILES, RhythmProfileItem } from '../types/template';
import { generateId } from '../utils/timecode';
import { TransitionSettingsEditor } from '../transitions/TransitionSettingsEditor';
import {
  createDefaultTransitionProfileSettings,
  normalizeTransitionId,
} from '../transitions/transitionCatalog';
import {
  getLiveTransitionRegistry,
  getTransitionGovernanceSnapshot,
} from '../transitions/transitionClient';
import type { TransitionProfileSettings } from '../transitions/types';

interface RhythmProfileManagerPanelProps {
  profiles: RhythmProfileItem[];
  onSaveProfiles: (next: RhythmProfileItem[]) => Promise<void>;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

export const RhythmProfileManagerPanel: React.FC<RhythmProfileManagerPanelProps> = ({
  profiles,
  onSaveProfiles,
  onNotify,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [patternInput, setPatternInput] = useState('1-1-0.5-3-4-2');
  const [totalDurationInput, setTotalDurationInput] = useState<number>(11.5);
  const [descriptionInput, setDescriptionInput] = useState('');
  const [transitionSettings, setTransitionSettings] = useState<TransitionProfileSettings>(() =>
    createDefaultTransitionProfileSettings(getTransitionGovernanceSnapshot())
  );
  const [saving, setSaving] = useState(false);

  const parsedPreview = useMemo(
    () => parseRhythmDurationSequence(patternInput, totalDurationInput),
    [patternInput, totalDurationInput]
  );

  const resetForm = () => {
    setEditingId(null);
    setNameInput('');
    setPatternInput('1-1-0.5-3-4-2');
    setTotalDurationInput(11.5);
    setDescriptionInput('');
    setTransitionSettings(createDefaultTransitionProfileSettings(getTransitionGovernanceSnapshot()));
  };

  const handleStartEdit = (item: RhythmProfileItem) => {
    setEditingId(item.id);
    setNameInput(item.name);
    setPatternInput(item.pattern);
    setTotalDurationInput(item.totalDuration);
    setDescriptionInput(item.description || '');
    setTransitionSettings(
      item.transitionSettings
        ? { ...item.transitionSettings }
        : createDefaultTransitionProfileSettings(getTransitionGovernanceSnapshot())
    );
  };

  const handlePatternChange = (val: string) => {
    setPatternInput(val);
    const parsedRaw = parseRhythmDurationSequence(val);
    if (parsedRaw.valid && !editingId) {
      setTotalDurationInput(parsedRaw.rawSum);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    if (!cleanName) {
      onNotify('err', 'Vui lòng nhập tên Profile nhịp.');
      return;
    }
    if (!parsedPreview.valid) {
      onNotify('err', parsedPreview.errors[0] || 'Chuỗi phân cảnh chưa hợp lệ.');
      return;
    }

    setSaving(true);
    try {
      const now = Date.now();
      const cleanPattern = parsedPreview.rawDurations.join('-');
      const cleanTotal = parsedPreview.effectiveTotal;
      const autoDesc =
        descriptionInput.trim() ||
        `${parsedPreview.effectiveDurations.length} cảnh • ${cleanTotal}s`;

      let nextList: RhythmProfileItem[];
      if (editingId) {
        nextList = profiles.map((p) =>
          p.id === editingId
            ? {
                ...p,
                name: cleanName,
                pattern: cleanPattern,
                totalDuration: cleanTotal,
                description: autoDesc,
                transitionSettings: { ...transitionSettings },
                updatedAt: now,
              }
            : p
        );
      } else {
        const newItem: RhythmProfileItem = {
          id: generateId('rhythm_prof'),
          name: cleanName,
          pattern: cleanPattern,
          totalDuration: cleanTotal,
          description: autoDesc,
          transitionSettings: { ...transitionSettings },
          createdAt: now,
          updatedAt: now,
        };
        nextList = [...profiles, newItem];
      }

      await onSaveProfiles(nextList);
      onNotify(
        'ok',
        editingId
          ? `Đã cập nhật Profile nhịp "${cleanName}".`
          : `Đã tạo Profile nhịp mới "${cleanName}".`
      );
      resetForm();
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Không thể lưu Profile nhịp.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= profiles.length) return;
    const next = [...profiles];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    await onSaveProfiles(next);
  };

  const handleDuplicate = async (item: RhythmProfileItem) => {
    const now = Date.now();
    const copy: RhythmProfileItem = {
      ...item,
      id: generateId('rhythm_prof'),
      name: `${item.name} (Bản sao)`,
      createdAt: now,
      updatedAt: now,
    };
    await onSaveProfiles([...profiles, copy]);
    onNotify('ok', `Đã nhân bản Profile "${item.name}".`);
  };

  const handleDelete = async (item: RhythmProfileItem) => {
    const next = profiles.filter((p) => p.id !== item.id);
    await onSaveProfiles(next);
    if (editingId === item.id) {
      resetForm();
    }
    onNotify('ok', `Đã xóa Profile "${item.name}".`);
  };

  const handleRestoreDefaults = async () => {
    const existingIds = new Set(profiles.map((p) => p.id));
    const missingDefaults = DEFAULT_RHYTHM_PROFILES.filter((d) => !existingIds.has(d.id));
    const next =
      missingDefaults.length > 0
        ? [...profiles, ...missingDefaults.map((d) => ({ ...d }))]
        : DEFAULT_RHYTHM_PROFILES.map((d) => ({ ...d }));
    await onSaveProfiles(next);
    onNotify('ok', 'Đã khôi phục các Profile nhịp mặc định.');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#0B0C0E] p-3 sm:p-5">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Create / Edit Profile Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl bg-[#14161B] border border-white/10 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/8">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/35 flex items-center justify-center">
                {editingId ? (
                  <Edit3 className="w-4 h-4 text-[#E4B872]" />
                ) : (
                  <Plus className="w-4 h-4 text-[#E4B872]" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#F5F5F7]">
                  {editingId ? 'Chỉnh sửa Profile nhịp' : 'Tạo Profile nhịp mới'}
                </h2>
                <p className="text-[11px] text-[#9CA3AF]">
                  Áp dụng cho chế độ Batch &amp; Profile Variants trong Pro Cut
                </p>
              </div>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="p-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-[#9CA3AF] hover:text-white cursor-pointer"
                title="Hủy chỉnh sửa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#D1D5DB]">Tên Profile</span>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Ví dụ: Reels Bùng Nổ 15s"
              className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#D1D5DB]">
              Chuỗi thời lượng phân cảnh (ngăn cách dấu &quot;-&quot;, hỗ trợ 0.5s)
            </span>
            <input
              type="text"
              value={patternInput}
              onChange={(e) => handlePatternChange(e.target.value)}
              placeholder="Ví dụ: 1-1-0.5-3-4-2"
              className="w-full min-h-[40px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 font-mono-tabular text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
          </label>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="admin-rhythm-total"
                className="text-xs font-medium text-[#D1D5DB]"
              >
                Tổng thời lượng (giây)
              </label>
              {parsedPreview.valid &&
                Math.abs(parsedPreview.rawSum - totalDurationInput) > 0.01 && (
                  <button
                    type="button"
                    onClick={() => setTotalDurationInput(parsedPreview.rawSum)}
                    className="text-[11px] text-[#E4B872] hover:underline cursor-pointer"
                  >
                    Tự tính theo tổng chuỗi ({parsedPreview.rawSum}s)
                  </button>
                )}
            </div>
            <input
              id="admin-rhythm-total"
              type="number"
              min={0.2}
              max={600}
              step={0.5}
              value={totalDurationInput}
              onChange={(e) =>
                setTotalDurationInput(
                  Math.max(0.2, Math.min(600, Number(e.target.value) || 0.5))
                )
              }
              className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 font-mono-tabular text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#D1D5DB]">
              Mô tả ngắn (tùy chọn)
            </span>
            <input
              type="text"
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Tự điền số cảnh & thời lượng nếu để trống"
              className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
          </label>

          {/* Live Parsed Breakdown */}
          <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2">
            {parsedPreview.valid ? (
              <>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">
                    <strong className="font-mono-tabular text-white">
                      {parsedPreview.effectiveDurations.length}
                    </strong>{' '}
                    phân cảnh
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#E4B872]">
                    Tổng: {parsedPreview.effectiveTotal}s
                  </span>
                </div>
                {parsedPreview.lastSceneDelta > 0 && (
                  <div className="text-[10.5px] text-[#F5DFB0] leading-snug">
                    Tổng chuỗi nhỏ hơn {totalDurationInput}s — cảnh cuối sẽ tự tăng thêm +
                    {parsedPreview.lastSceneDelta}s.
                  </div>
                )}
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {parsedPreview.effectiveDurations.map((d, i) => (
                    <span
                      key={i}
                      className="px-1.5 py-0.5 rounded bg-white/6 border border-white/10 text-[10px] font-mono-tabular text-zinc-200"
                    >
                      #{i + 1} {d}s
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-[11px] text-amber-300">
                {parsedPreview.errors[0]}
              </div>
            )}
          </div>

          <TransitionSettingsEditor
            value={transitionSettings}
            onChange={setTransitionSettings}
            compact
            title="Transition Settings · Chuyển cảnh cho Profile"
            subtitle="Thiết lập chuyển cảnh mặc định khi dựng theo Profile này (không thay đổi thời lượng Cut Rhythm)."
          />

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving || !parsedPreview.valid}
              className="flex-1 min-h-[40px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{editingId ? 'Lưu cập nhật' : 'Thêm Profile nhịp'}</span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[40px] px-3 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs text-zinc-200 cursor-pointer"
              >
                Hủy
              </button>
            )}
          </div>
        </form>

        {/* Right: Existing Profiles List */}
        <div className="lg:col-span-7 rounded-2xl bg-[#14161B] border border-white/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/8">
            <div className="flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-[#D4A359]" />
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Danh sách Profile nhịp dạng số ({profiles.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void handleRestoreDefaults()}
              className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 text-[#D4A359]" />
              <span>Khôi phục mẫu mặc định</span>
            </button>
          </div>

          {profiles.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#9CA3AF] border border-dashed border-white/10 rounded-xl">
              Chưa có Profile nhịp nào. Tạo ở bảng bên trái hoặc nhấn Khôi phục mẫu mặc định.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {profiles.map((prof, idx) => {
                const isEditing = editingId === prof.id;
                const parsed = parseRhythmDurationSequence(prof.pattern, prof.totalDuration);
                return (
                  <div
                    key={prof.id}
                    className={`p-3 rounded-xl border transition-colors flex flex-col justify-between gap-2.5 ${
                      isEditing
                        ? 'bg-[#D4A359]/12 border-[#D4A359]'
                        : 'bg-[#0B0C0E] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#F5F5F7] truncate flex items-center gap-1.5">
                            <span>{prof.name}</span>
                            {isEditing && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                            )}
                          </div>
                          <div className="text-[10.5px] text-[#9CA3AF] mt-0.5 truncate">
                            {prof.description ||
                              `${parsed.effectiveDurations.length} cảnh • ${prof.totalDuration}s`}
                          </div>
                        </div>
                        <span className="px-1.5 py-0.5 rounded bg-[#D4A359]/15 text-[#E4B872] font-mono-tabular text-[10px] font-semibold shrink-0">
                          {prof.totalDuration}s
                        </span>
                      </div>

                      <div className="px-2 py-1.5 rounded-lg bg-[#14161B] border border-white/8 font-mono-tabular text-[11px] text-zinc-200 break-all">
                        {prof.pattern}
                      </div>

                      {prof.transitionSettings && (
                        <div className="text-[10.5px] text-[#9CA3AF] truncate">
                          Chuyển cảnh:{' '}
                          <span className="text-[#E5E7EB]">
                            {prof.transitionSettings.mode === 'none'
                              ? 'Hard Cut'
                              : prof.transitionSettings.mode === 'fixed'
                                ? getLiveTransitionRegistry().find(
                                    (r) =>
                                      r.id ===
                                      normalizeTransitionId(
                                        prof.transitionSettings?.fixedEffectId
                                      )
                                  )?.nameVi || prof.transitionSettings.fixedEffectId
                                : prof.transitionSettings.mode === 'weighted_random'
                                  ? 'Ngẫu nhiên theo %'
                                  : `Ngẫu nhiên (${prof.transitionSettings.allowedEffectIds.length} hiệu ứng)`}
                          </span>
                          {prof.transitionSettings.mode !== 'none'
                            ? ` · ${prof.transitionSettings.durationSec.toFixed(2)}s`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/8">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void handleMove(idx, -1)}
                          className="p-1.5 rounded bg-white/5 hover:bg-white/12 disabled:opacity-30 text-zinc-300 cursor-pointer"
                          title="Đưa lên trước"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === profiles.length - 1}
                          onClick={() => void handleMove(idx, 1)}
                          className="p-1.5 rounded bg-white/5 hover:bg-white/12 disabled:opacity-30 text-zinc-300 cursor-pointer"
                          title="Đưa xuống sau"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(prof)}
                          className="p-1.5 rounded bg-white/5 hover:bg-white/12 text-zinc-300 cursor-pointer"
                          title="Nhân bản"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(prof)}
                          className="px-2 py-1 rounded bg-white/6 hover:bg-[#D4A359]/20 text-[10.5px] font-medium text-zinc-200 hover:text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Sửa</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(prof)}
                          className="p-1.5 rounded bg-white/5 hover:bg-red-500/20 text-zinc-400 hover:text-red-300 cursor-pointer"
                          title="Xóa profile"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
