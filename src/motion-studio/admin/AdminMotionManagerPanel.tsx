import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  History,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Play,
  Plus,
  Rocket,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { AutoPreviewCanvas } from '../components/AutoPreviewCanvas';
import { MotionPreviewPlayer } from '../components/MotionPreviewPlayer';
import { autoPreviewScheduler } from '../engine/autoPreviewScheduler';
import {
  deleteAdminMotionTemplate,
  exportMotionTemplateJsonString,
  getMotionTemplatePreviewThumbnail,
  importMotionTemplatesFromJson,
  listAllMotionTemplatesForAdmin,
  listMotionTemplateVersions,
  restoreMotionTemplateVersion,
  saveAdminMotionTemplate,
  toggleAdminMotionTemplateStatus,
} from '../motionTemplateRepository';
import { validateMotionTemplate } from '../motionValidator';
import {
  MOTION_GROUP_META,
  MotionAspectRatio,
  MotionEasingType,
  MotionFrameStyle,
  MotionTemplateDefinition,
  MotionTemplateGroup,
  MotionTemplateStatus,
  MotionTemplateVersionSnapshot,
  MotionTransitionType,
  MotionUserInputs,
  normalizeMotionTemplate,
} from '../types';

interface AdminMotionManagerPanelProps {
  onNotify?: (kind: 'ok' | 'err', msg: string) => void;
}

const STATUS_BADGE: Record<
  MotionTemplateStatus,
  { label: string; cls: string }
> = {
  active: {
    label: 'Đang phát hành',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  },
  testing: {
    label: 'Đang thử nghiệm',
    cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  },
  draft: {
    label: 'Bản nháp',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  disabled: {
    label: 'Đã tắt',
    cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/35',
  },
};

export const AdminMotionManagerPanel: React.FC<AdminMotionManagerPanelProps> = ({
  onNotify,
}) => {
  const [templates, setTemplates] = useState<MotionTemplateDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [groupFilter, setGroupFilter] = useState<'all' | MotionTemplateGroup>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | MotionTemplateStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedId, setSelectedId] = useState<string>('');
  const [working, setWorking] = useState<MotionTemplateDefinition | null>(null);
  const [dirty, setDirty] = useState(false);
  const [editorTab, setEditorTab] = useState<
    'general' | 'text' | 'visual' | 'json' | 'versions'
  >('general');

  const [versions, setVersions] = useState<MotionTemplateVersionSnapshot[]>([]);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRatio, setPreviewRatio] = useState<MotionAspectRatio>('9:16');
  const [browseMode, setBrowseMode] = useState<'editor' | 'live_grid'>('editor');

  useEffect(() => {
    autoPreviewScheduler.setPaused(previewOpen);
    return () => {
      autoPreviewScheduler.setPaused(false);
    };
  }, [previewOpen]);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const thumbInputRef = useRef<HTMLInputElement | null>(null);

  const loadTemplates = useCallback(async (keepSelectedId?: string) => {
    setLoading(true);
    try {
      const list = await listAllMotionTemplatesForAdmin();
      setTemplates(list);
      const targetId = keepSelectedId || list[0]?.id || '';
      const found = list.find((t) => t.id === targetId) || list[0] || null;
      if (found) {
        setSelectedId(found.id);
        setWorking(found);
        setPreviewRatio(found.defaultAspectRatio);
        setJsonText(exportMotionTemplateJsonString(found));
        setDirty(false);
      }
    } catch (err) {
      onNotify?.(
        'err',
        err instanceof Error ? err.message : 'Không thể tải danh sách Motion Templates.'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (!selectedId) return;
    void listMotionTemplateVersions(selectedId)
      .then((vers) => setVersions(vers))
      .catch(() => setVersions([]));
  }, [selectedId]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (groupFilter !== 'all' && t.group !== groupFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [templates, groupFilter, statusFilter, searchQuery]);

  const activeCount = useMemo(
    () => templates.filter((t) => t.status === 'active' && t.enabled).length,
    [templates]
  );

  const validation = useMemo(() => {
    if (!working) return null;
    return validateMotionTemplate(working, templates);
  }, [working, templates]);

  const handleSelectRow = (tpl: MotionTemplateDefinition) => {
    setSelectedId(tpl.id);
    setWorking(tpl);
    setPreviewRatio(tpl.defaultAspectRatio);
    setJsonText(exportMotionTemplateJsonString(tpl));
    setJsonError(null);
    setDirty(false);
  };

  const previewIndex = useMemo(() => {
    if (!working) return -1;
    return filteredTemplates.findIndex((t) => t.id === working.id);
  }, [filteredTemplates, working]);

  const stepAdminPreview = useCallback(
    (delta: number) => {
      if (filteredTemplates.length === 0) return;
      const baseIdx = previewIndex >= 0 ? previewIndex : 0;
      const nextIdx =
        (baseIdx + delta + filteredTemplates.length) % filteredTemplates.length;
      const nextTpl = filteredTemplates[nextIdx];
      handleSelectRow(nextTpl);
    },
    [filteredTemplates, previewIndex]
  );

  useEffect(() => {
    if (!previewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewOpen(false);
      } else if (e.key === 'ArrowLeft') {
        stepAdminPreview(-1);
      } else if (e.key === 'ArrowRight') {
        stepAdminPreview(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen, stepAdminPreview]);

  const updateWorking = (
    updater: (prev: MotionTemplateDefinition) => MotionTemplateDefinition
  ) => {
    setWorking((prev) => {
      if (!prev) return prev;
      const next = normalizeMotionTemplate(updater(prev));
      setJsonText(exportMotionTemplateJsonString(next));
      setDirty(true);
      return next;
    });
  };

  const handleSave = async (overrideTemplate?: MotionTemplateDefinition, note = 'Cập nhật từ Admin Center') => {
    const target = overrideTemplate || working;
    if (!target) return;
    setSaving(true);
    try {
      const saved = await saveAdminMotionTemplate(target, note, true);
      setTemplates((prev) =>
        prev
          .map((t) => (t.id === saved.id ? saved : t))
          .concat(prev.some((t) => t.id === saved.id) ? [] : [saved])
          .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
      );
      setWorking(saved);
      setSelectedId(saved.id);
      setJsonText(exportMotionTemplateJsonString(saved));
      setDirty(false);
      const vers = await listMotionTemplateVersions(saved.id).catch(() => []);
      setVersions(vers);
      onNotify?.('ok', `Đã lưu mẫu ${saved.code} · ${saved.name} (v${saved.version}).`);
    } catch (err) {
      onNotify?.(
        'err',
        err instanceof Error ? err.message : 'Không thể lưu cấu hình mẫu.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggle = async (tpl: MotionTemplateDefinition) => {
    const nextEnabled = !(tpl.status === 'active' && tpl.enabled);
    const nextStatus: MotionTemplateStatus = nextEnabled ? 'active' : 'disabled';
    try {
      const updated = await toggleAdminMotionTemplateStatus(
        tpl,
        nextEnabled,
        nextStatus
      );
      setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      if (working?.id === updated.id) {
        setWorking(updated);
        setJsonText(exportMotionTemplateJsonString(updated));
        setDirty(false);
      }
      onNotify?.(
        'ok',
        nextEnabled
          ? `Đã phát hành mẫu ${updated.code} (${updated.name}).`
          : `Đã tắt mẫu ${updated.code} (${updated.name}).`
      );
    } catch (err) {
      onNotify?.(
        'err',
        err instanceof Error ? err.message : 'Không thể đổi trạng thái mẫu.'
      );
    }
  };

  const handleCreateNew = () => {
    const id = `mot_custom_${Date.now().toString(36)}`;
    const code = `M${String(templates.length + 1).padStart(2, '0')}`;
    const base = working || templates[0];
    const created = normalizeMotionTemplate({
      ...(base || {}),
      id,
      code,
      name: `Mẫu Motion Mới (${code})`,
      status: 'draft',
      enabled: false,
      version: 1,
      sortOrder: templates.length + 1,
      isSystemCatalog: false,
      thumbnailDataUrl: undefined,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setWorking(created);
    setSelectedId(created.id);
    setJsonText(exportMotionTemplateJsonString(created));
    setDirty(true);
    setEditorTab('general');
  };

  const handleDuplicate = () => {
    if (!working) return;
    const id = `mot_copy_${Date.now().toString(36)}`;
    const copy = normalizeMotionTemplate({
      ...working,
      id,
      code: `${working.code}_B`,
      name: `${working.name} (Bản sao)`,
      status: 'draft',
      enabled: false,
      version: 1,
      sortOrder: templates.length + 1,
      isSystemCatalog: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    setWorking(copy);
    setSelectedId(copy.id);
    setJsonText(exportMotionTemplateJsonString(copy));
    setDirty(true);
  };

  const handleDeleteSelected = async () => {
    if (!working) return;
    try {
      await deleteAdminMotionTemplate(working.id);
      const nextList = templates.filter((t) => t.id !== working.id);
      setTemplates(nextList);
      if (nextList[0]) {
        handleSelectRow(nextList[0]);
      } else {
        setWorking(null);
        setSelectedId('');
      }
      onNotify?.('ok', `Đã xóa mẫu ${working.code}.`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể xóa mẫu.');
    }
  };

  const handleUploadThumbnail = (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !working) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const targetW = 480;
        const targetH = Math.round((img.height / Math.max(1, img.width)) * targetW);
        const c = document.createElement('canvas');
        c.width = targetW;
        c.height = Math.max(120, Math.min(640, targetH));
        const ctx = c.getContext('2d');
        ctx?.drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL('image/jpeg', 0.84);
        updateWorking((prev) => ({ ...prev, thumbnailDataUrl: dataUrl }));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleExportJson = (all: boolean) => {
    if (!all && !working) return;
    const payload = all
      ? exportMotionTemplateJsonString(templates)
      : exportMotionTemplateJsonString(working!);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = all
      ? `thien_linh_motion_60_templates.json`
      : `motion_${working!.code.toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const imported = await importMotionTemplatesFromJson(parsed);
      await loadTemplates(imported[0]?.id);
      onNotify?.('ok', `Đã nhập thành công ${imported.length} mẫu Motion từ JSON.`);
    } catch (err) {
      onNotify?.(
        'err',
        err instanceof Error ? err.message : 'Tệp JSON không hợp lệ.'
      );
    }
  };

  const handleApplyRawJson = () => {
    if (!working) return;
    try {
      const parsed = JSON.parse(jsonText) as Partial<MotionTemplateDefinition>;
      const next = normalizeMotionTemplate({
        ...parsed,
        id: working.id,
      });
      setWorking(next);
      setJsonError(null);
      setDirty(true);
      onNotify?.('ok', 'Đã nạp thay đổi từ JSON vào trình chỉnh sửa. Nhấn Lưu để áp dụng.');
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Cú pháp JSON không hợp lệ.');
    }
  };

  const previewInputs: MotionUserInputs = useMemo(() => {
    const vals: Record<string, string> = {};
    if (working) {
      for (const f of working.textFields) {
        vals[f.id] = f.defaultValue;
      }
    }
    return {
      aspectRatio: previewRatio,
      photos: [],
      textValues: vals,
      useLogo: false,
      useAudio: false,
    };
  }, [working, previewRatio]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
        <Loader2 className="w-5 h-5 text-[#D4A359] animate-spin" />
        <span>Đang tải thư viện 60 Motion Templates...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Left Sidebar: 60 Templates Browser */}
      <aside className="lg:w-[370px] xl:w-[410px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#111317] flex flex-col max-h-[42vh] lg:max-h-none overflow-hidden">
        <div className="p-3 border-b border-white/10 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#E8C587] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Thư viện Motion ({templates.length})</span>
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                {activeCount} mẫu đang phát hành · {templates.length - activeCount} nháp/tắt
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setBrowseMode((m) => (m === 'editor' ? 'live_grid' : 'editor'))
                }
                title={
                  browseMode === 'editor'
                    ? 'Xem lưới tự động chạy tất cả mẫu'
                    : 'Quay về trình chỉnh sửa chi tiết'
                }
                className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer border ${
                  browseMode === 'live_grid'
                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-[#E5E7EB]'
                }`}
              >
                {browseMode === 'editor' ? (
                  <>
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">Lưới chạy</span>
                  </>
                ) : (
                  <>
                    <List className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">Chi tiết</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleCreateNew}
                title="Thêm mẫu mới"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-bold text-[#0B0C0E] flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                title="Nhập JSON"
                className="min-h-[32px] px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleExportJson(true)}
                title="Xuất JSON 60 mẫu"
                className="min-h-[32px] px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportJsonFile(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã (A01, C01...) hoặc tên mẫu..."
              className="w-full min-h-[34px] pl-8 pr-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:border-[#D4A359] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={groupFilter}
              onChange={(e) =>
                setGroupFilter(e.target.value as 'all' | MotionTemplateGroup)
              }
              className="min-h-[32px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#E5E7EB]"
            >
              <option value="all">Tất cả 4 nhóm</option>
              {MOTION_GROUP_META.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.codePrefix} · {g.label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | MotionTemplateStatus)
              }
              className="min-h-[32px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#E5E7EB]"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="active">Đang phát hành</option>
              <option value="testing">Đang thử nghiệm</option>
              <option value="draft">Bản nháp</option>
              <option value="disabled">Đã tắt</option>
            </select>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
          {filteredTemplates.map((tpl) => {
            const isSel = selectedId === tpl.id;
            const badge = STATUS_BADGE[tpl.status];
            const isLive = tpl.status === 'active' && tpl.enabled;
            return (
              <div
                key={tpl.id}
                onClick={() => handleSelectRow(tpl)}
                className={`p-2 rounded-xl border cursor-pointer transition-colors flex items-center gap-2.5 ${
                  isSel
                    ? 'bg-[#D4A359]/14 border-[#D4A359]'
                    : 'bg-[#0B0C0E]/70 hover:bg-[#171A21] border-white/8'
                }`}
              >
                <img
                  src={getMotionTemplatePreviewThumbnail(tpl)}
                  alt={tpl.name}
                  className="w-16 h-10 rounded-lg object-cover shrink-0 border border-white/10"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10.5px] font-mono-tabular font-bold text-[#D4A359]">
                      {tpl.code}
                    </span>
                    <span className="text-xs font-semibold text-[#F5F5F7] truncate">
                      {tpl.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className={`px-1.5 py-0.2 rounded border text-[9.5px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                      v{tpl.version} · {tpl.durationSec}s
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectRow(tpl);
                      setPreviewOpen(true);
                    }}
                    title="Chạy thử nhanh mẫu này"
                    aria-label={`Chạy thử mẫu ${tpl.code}`}
                    className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-[#D4A359] text-[#E8C587] hover:text-[#0B0C0E] flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleQuickToggle(tpl);
                    }}
                    title={isLive ? 'Tắt phát hành' : 'Phát hành mẫu này'}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer border ${
                      isLive
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/[0.05] border-white/12 text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {isLive ? 'BẬT' : 'TẮT'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Right Workspace: Live Auto-Preview Grid OR Selected Template Inspector */}
      {browseMode === 'live_grid' ? (
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-white/10 bg-[#14161B] flex items-center justify-between gap-2 shrink-0">
            <div>
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Lưới xem trước tự động ({filteredTemplates.length} mẫu)
              </h3>
              <p className="text-[11px] text-[#9CA3AF]">
                Tất cả mẫu đang hiển thị tự động chạy chuyển động trực tiếp để bạn so sánh nhanh.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBrowseMode('editor')}
              className="min-h-[34px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#F5F5F7] cursor-pointer"
            >
              Về trình chỉnh sửa
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredTemplates.map((tpl, idx) => {
                const isLive = tpl.status === 'active' && tpl.enabled;
                return (
                  <div
                    key={tpl.id}
                    className="rounded-2xl overflow-hidden bg-[#14161B] border border-white/10 flex flex-col"
                  >
                    <div
                      onClick={() => {
                        handleSelectRow(tpl);
                        setPreviewOpen(true);
                      }}
                      className="relative aspect-video w-full bg-[#090A0D] overflow-hidden cursor-pointer"
                    >
                      <img
                        src={getMotionTemplatePreviewThumbnail(tpl)}
                        alt={tpl.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      <AutoPreviewCanvas
                        template={tpl}
                        index={idx}
                        ratio="16:9"
                        enabled={!previewOpen}
                      />
                    </div>
                    <div className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#F5F5F7] truncate">
                          <span className="text-[#D4A359] font-mono-tabular mr-1.5">
                            {tpl.code}
                          </span>
                          {tpl.name}
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] truncate">
                          v{tpl.version} · {tpl.durationSec}s · {tpl.defaultAspectRatio}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectRow(tpl);
                            setBrowseMode('editor');
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-semibold text-[#E5E7EB] cursor-pointer"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickToggle(tpl)}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                            isLive
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                              : 'bg-white/[0.05] border-white/12 text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          {isLive ? 'BẬT' : 'TẮT'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </main>
      ) : working ? (
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {/* Inspector Top Action Bar */}
          <div className="px-4 py-2.5 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-[#D4A359]/20 border border-[#D4A359]/40 text-xs font-mono-tabular font-bold text-[#E8C587]">
                {working.code}
              </span>
              <span className="text-sm font-bold text-[#F5F5F7] truncate">
                {working.name}
              </span>
              {dirty && (
                <span className="text-[10.5px] text-amber-300 font-semibold">
                  · Chưa lưu
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Chạy thử</span>
              </button>

              <button
                type="button"
                onClick={handleDuplicate}
                className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nhân bản</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportJson(false)}
                className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">JSON</span>
              </button>

              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="min-h-[34px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Lưu v{working.version + (dirty ? 1 : 0)}</span>
              </button>

              {working.status !== 'active' || !working.enabled ? (
                <button
                  type="button"
                  disabled={saving || Boolean(validation && !validation.canPublish)}
                  onClick={() =>
                    void handleSave(
                      { ...working, status: 'active', enabled: true },
                      'Phát hành mẫu cho người dùng'
                    )
                  }
                  className="min-h-[34px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>Phát hành</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="px-4 border-b border-white/10 bg-[#0F1115] flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {(
              [
                { id: 'general', label: 'Thông số & Ảnh' },
                { id: 'text', label: 'Trường chữ & Khóa' },
                { id: 'visual', label: 'Đồ họa, Logo & Nhạc' },
                { id: 'json', label: 'JSON Cấu hình' },
                { id: 'versions', label: `Phiên bản (${versions.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setEditorTab(t.id)}
                className={`min-h-[36px] px-3 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                  editorTab === t.id
                    ? 'border-[#D4A359] text-[#F5F5F7]'
                    : 'border-transparent text-[#9CA3AF] hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Scrollable Tab Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
            {/* Inline Always-On Auto Preview Strip */}
            <div className="max-w-3xl rounded-2xl bg-[#14161B] border border-white/10 p-3 flex flex-col sm:flex-row items-center gap-3.5">
              <div
                onClick={() => setPreviewOpen(true)}
                className="relative w-full sm:w-56 aspect-video rounded-xl overflow-hidden bg-[#090A0D] border border-white/12 shrink-0 cursor-pointer"
              >
                <img
                  src={getMotionTemplatePreviewThumbnail(working)}
                  alt={working.name}
                  className="w-full h-full object-cover"
                />
                <AutoPreviewCanvas
                  template={working}
                  index={previewIndex >= 0 ? previewIndex : 0}
                  ratio="16:9"
                  enabled={!previewOpen}
                />
              </div>
              <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                <div className="font-bold text-[#F5F5F7]">
                  Xem trước tự động: {working.code} · {working.name}
                </div>
                <p className="text-[#9CA3AF] leading-relaxed">
                  {working.description}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(true)}
                    className="min-h-[32px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-bold cursor-pointer"
                  >
                    Mở rộng & Đổi tỷ lệ ({working.defaultAspectRatio})
                  </button>
                </div>
              </div>
            </div>
            {/* Validation Banner */}
            {validation && (validation.errors.length > 0 || validation.warnings.length > 0) && (
              <div className="space-y-1.5">
                {validation.errors.map((err) => (
                  <div
                    key={err.id}
                    className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>{err.message}</span>
                  </div>
                ))}
                {validation.warnings.map((warn) => (
                  <div
                    key={warn.id}
                    className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{warn.message}</span>
                  </div>
                ))}
              </div>
            )}

            {editorTab === 'general' && (
              <div className="max-w-3xl space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Mã mẫu</span>
                    <input
                      type="text"
                      value={working.code}
                      onChange={(e) =>
                        updateWorking((t) => ({ ...t, code: e.target.value }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 text-[#F5F5F7] font-mono-tabular"
                    />
                  </label>

                  <label className="sm:col-span-2 block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Tên mẫu</span>
                    <input
                      type="text"
                      value={working.name}
                      onChange={(e) =>
                        updateWorking((t) => ({ ...t, name: e.target.value }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 text-[#F5F5F7]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Nhóm mẫu</span>
                    <select
                      value={working.group}
                      onChange={(e) =>
                        updateWorking((t) => ({
                          ...t,
                          group: e.target.value as MotionTemplateGroup,
                        }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 text-[#F5F5F7]"
                    >
                      {MOTION_GROUP_META.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Trạng thái phát hành</span>
                    <select
                      value={working.status}
                      onChange={(e) => {
                        const nextStatus = e.target.value as MotionTemplateStatus;
                        updateWorking((t) => ({
                          ...t,
                          status: nextStatus,
                          enabled: nextStatus === 'active',
                        }));
                      }}
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 text-[#F5F5F7]"
                    >
                      <option value="active">Active (Người dùng thấy & xuất)</option>
                      <option value="testing">Testing (Chỉ Admin thử nghiệm)</option>
                      <option value="draft">Draft (Bản nháp)</option>
                      <option value="disabled">Disabled (Tắt)</option>
                    </select>
                  </label>

                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Thứ tự sắp xếp</span>
                    <input
                      type="number"
                      min={1}
                      value={working.sortOrder}
                      onChange={(e) =>
                        updateWorking((t) => ({
                          ...t,
                          sortOrder: Number(e.target.value) || 1,
                        }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 text-[#F5F5F7] font-mono-tabular"
                    />
                  </label>
                </div>

                <label className="block text-xs">
                  <span className="text-[#9CA3AF] block mb-1">Mô tả mẫu</span>
                  <textarea
                    rows={2}
                    value={working.description}
                    onChange={(e) =>
                      updateWorking((t) => ({ ...t, description: e.target.value }))
                    }
                    className="w-full p-3 rounded-xl bg-[#14161B] border border-white/12 text-[#F5F5F7]"
                  />
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Thời lượng (giây)</span>
                    <input
                      type="number"
                      min={4}
                      max={60}
                      value={working.durationSec}
                      onChange={(e) =>
                        updateWorking((t) => ({
                          ...t,
                          durationSec: Number(e.target.value) || 12,
                        }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 font-mono-tabular"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">FPS</span>
                    <select
                      value={working.fps}
                      onChange={(e) =>
                        updateWorking((t) => ({
                          ...t,
                          fps: Number(e.target.value) || 30,
                        }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 font-mono-tabular"
                    >
                      <option value={24}>24 FPS</option>
                      <option value={30}>30 FPS</option>
                      <option value={60}>60 FPS</option>
                    </select>
                  </label>

                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Số ảnh tối thiểu</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={working.photoSlots.minCount}
                      onChange={(e) =>
                        updateWorking((t) => ({
                          ...t,
                          photoSlots: {
                            ...t.photoSlots,
                            minCount: Number(e.target.value) || 1,
                          },
                        }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 font-mono-tabular"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="text-[#9CA3AF] block mb-1">Số ảnh tối đa</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={working.photoSlots.maxCount}
                      onChange={(e) =>
                        updateWorking((t) => ({
                          ...t,
                          photoSlots: {
                            ...t.photoSlots,
                            maxCount: Number(e.target.value) || 8,
                          },
                        }))
                      }
                      className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 font-mono-tabular"
                    />
                  </label>
                </div>

                {/* Aspect Ratios & Thumbnail */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2">
                    <div className="text-xs font-semibold text-[#E8C587]">
                      Tỷ lệ khung hình cho phép
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(['9:16', '16:9', '1:1'] as const).map((ratio) => {
                        const checked = working.supportedAspectRatios.includes(ratio);
                        return (
                          <button
                            key={ratio}
                            type="button"
                            onClick={() =>
                              updateWorking((t) => {
                                const next = checked
                                  ? t.supportedAspectRatios.filter((r) => r !== ratio)
                                  : [...t.supportedAspectRatios, ratio];
                                return {
                                  ...t,
                                  supportedAspectRatios: next,
                                  defaultAspectRatio: next.includes(t.defaultAspectRatio)
                                    ? t.defaultAspectRatio
                                    : next[0] || '9:16',
                                };
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg border text-xs font-mono-tabular font-bold cursor-pointer ${
                              checked
                                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                                : 'bg-[#0B0C0E] border-white/12 text-[#9CA3AF]'
                            }`}
                          >
                            {ratio}
                          </button>
                        );
                      })}
                    </div>
                    <label className="block text-xs pt-1">
                      <span className="text-[#9CA3AF] block mb-1">Tỷ lệ mặc định</span>
                      <select
                        value={working.defaultAspectRatio}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            defaultAspectRatio: e.target.value as MotionAspectRatio,
                          }))
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 font-mono-tabular"
                      >
                        {working.supportedAspectRatios.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2">
                    <div className="text-xs font-semibold text-[#E8C587] flex items-center justify-between">
                      <span>Ảnh đại diện Preview</span>
                      {working.thumbnailDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            updateWorking((t) => ({ ...t, thumbnailDataUrl: undefined }))
                          }
                          className="text-[11px] text-red-300 hover:underline cursor-pointer"
                        >
                          Dùng ảnh tự động
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <img
                        src={getMotionTemplatePreviewThumbnail(working)}
                        alt={working.name}
                        className="w-28 h-16 rounded-lg object-cover border border-white/12"
                      />
                      <button
                        type="button"
                        onClick={() => thumbInputRef.current?.click()}
                        className="min-h-[36px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Tải ảnh Preview</span>
                      </button>
                      <input
                        ref={thumbInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          handleUploadThumbnail(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleDeleteSelected()}
                    className="min-h-[36px] px-3 rounded-lg bg-red-500/12 hover:bg-red-500/25 border border-red-500/30 text-xs font-semibold text-red-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa mẫu này</span>
                  </button>
                </div>
              </div>
            )}

            {editorTab === 'text' && (
              <div className="max-w-3xl space-y-3">
                <p className="text-xs text-[#9CA3AF]">
                  Khóa trường văn bản nếu muốn giữ nguyên thông điệp thương hiệu; mở khóa để người dùng nhập nội dung riêng.
                </p>
                {working.textFields.map((field, idx) => (
                  <div
                    key={field.id}
                    className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#F5F5F7]">
                        Trường #{idx + 1}: {field.role.toUpperCase()} ({field.id})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateWorking((t) => ({
                            ...t,
                            textFields: t.textFields.map((f) =>
                              f.id === field.id ? { ...f, locked: !f.locked } : f
                            ),
                          }))
                        }
                        className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                          field.locked
                            ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                            : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                        }`}
                      >
                        {field.locked ? (
                          <>
                            <Lock className="w-3 h-3" />
                            <span>Đang khóa (Cố định)</span>
                          </>
                        ) : (
                          <>
                            <Unlock className="w-3 h-3" />
                            <span>Đang mở (User nhập)</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <label className="block">
                        <span className="text-[#9CA3AF] block mb-1">Nhãn hiển thị</span>
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) =>
                            updateWorking((t) => ({
                              ...t,
                              textFields: t.textFields.map((f) =>
                                f.id === field.id ? { ...f, label: e.target.value } : f
                              ),
                            }))
                          }
                          className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[#9CA3AF] block mb-1">Nội dung mặc định</span>
                        <input
                          type="text"
                          value={field.defaultValue}
                          onChange={(e) =>
                            updateWorking((t) => ({
                              ...t,
                              textFields: t.textFields.map((f) =>
                                f.id === field.id
                                  ? { ...f, defaultValue: e.target.value }
                                  : f
                              ),
                            }))
                          }
                          className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[#9CA3AF] block mb-1">Giới hạn ký tự</span>
                        <input
                          type="number"
                          min={8}
                          max={160}
                          value={field.maxLength}
                          onChange={(e) =>
                            updateWorking((t) => ({
                              ...t,
                              textFields: t.textFields.map((f) =>
                                f.id === field.id
                                  ? { ...f, maxLength: Number(e.target.value) || 48 }
                                  : f
                              ),
                            }))
                          }
                          className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 font-mono-tabular"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {editorTab === 'visual' && (
              <div className="max-w-3xl space-y-4">
                <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                  <div className="text-xs font-bold text-[#E8C587]">
                    Chuyển động, Khung ảnh & Bảng màu
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <label className="block">
                      <span className="text-[#9CA3AF] block mb-1">Bộ kết xuất</span>
                      <select
                        value={working.sceneConfig.renderEngine}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            sceneConfig: {
                              ...t.sceneConfig,
                              renderEngine: e.target.value as '2d' | '3d' | 'hybrid',
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12"
                      >
                        <option value="2d">Canvas 2D</option>
                        <option value="3d">Three.js 3D</option>
                        <option value="hybrid">Hybrid 2D + 3D</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="text-[#9CA3AF] block mb-1">Đường cong Easing</span>
                      <select
                        value={working.sceneConfig.motion.easing}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            sceneConfig: {
                              ...t.sceneConfig,
                              motion: {
                                ...t.sceneConfig.motion,
                                easing: e.target.value as MotionEasingType,
                              },
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12"
                      >
                        <option value="easeOutExpo">easeOutExpo</option>
                        <option value="easeInOutCubic">easeInOutCubic</option>
                        <option value="easeOutQuart">easeOutQuart</option>
                        <option value="easeOutBack">easeOutBack</option>
                        <option value="spring">spring</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="text-[#9CA3AF] block mb-1">Kiểu khung ảnh</span>
                      <select
                        value={working.sceneConfig.motion.frameStyle}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            sceneConfig: {
                              ...t.sceneConfig,
                              motion: {
                                ...t.sceneConfig.motion,
                                frameStyle: e.target.value as MotionFrameStyle,
                              },
                            },
                          }))
                        }
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12"
                      >
                        <option value="clean">Clean</option>
                        <option value="gold_bezel">Viền vàng kim loại</option>
                        <option value="glass">Kính mờ Glass</option>
                        <option value="polaroid">Polaroid</option>
                        <option value="editorial_line">Editorial Line</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    {(
                      [
                        { key: 'primaryColor', label: 'Màu nền chính' },
                        { key: 'secondaryColor', label: 'Màu nền phụ' },
                        { key: 'accentColor', label: 'Màu nhấn' },
                        { key: 'textColor', label: 'Màu chữ chính' },
                      ] as const
                    ).map((c) => (
                      <label key={c.key} className="block">
                        <span className="text-[#9CA3AF] block mb-1">{c.label}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={working.sceneConfig.background[c.key]}
                            onChange={(e) =>
                              updateWorking((t) => ({
                                ...t,
                                sceneConfig: {
                                  ...t.sceneConfig,
                                  background: {
                                    ...t.sceneConfig.background,
                                    [c.key]: e.target.value,
                                  },
                                },
                              }))
                            }
                            className="w-8 h-8 rounded bg-transparent cursor-pointer"
                          />
                          <span className="font-mono-tabular text-[11px]">
                            {working.sceneConfig.background[c.key]}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2.5 text-xs">
                    <div className="font-bold text-[#E8C587]">Cấu hình Logo</div>
                    <label className="flex items-center justify-between cursor-pointer">
                      <span>Cho phép người dùng bật/chọn Logo</span>
                      <input
                        type="checkbox"
                        checked={working.logo.allowedForUser}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            logo: { ...t.logo, allowedForUser: e.target.checked },
                          }))
                        }
                        className="accent-[#D4A359] w-4 h-4"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[#9CA3AF] block mb-1">Vị trí Logo</span>
                      <select
                        value={working.logo.position}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            logo: {
                              ...t.logo,
                              position: e.target.value as MotionTemplateDefinition['logo']['position'],
                            },
                          }))
                        }
                        className="w-full min-h-[34px] px-2 rounded-lg bg-[#0B0C0E] border border-white/12"
                      >
                        <option value="top_right">Góc trên phải</option>
                        <option value="top_left">Góc trên trái</option>
                        <option value="bottom_right">Góc dưới phải</option>
                        <option value="bottom_left">Góc dưới trái</option>
                      </select>
                    </label>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2.5 text-xs">
                    <div className="font-bold text-[#E8C587]">Cấu hình Âm thanh & Chuyển cảnh</div>
                    <label className="flex items-center justify-between cursor-pointer">
                      <span>Cho phép đổi nhạc nền</span>
                      <input
                        type="checkbox"
                        checked={working.audio.allowUserChange}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            audio: { ...t.audio, allowUserChange: e.target.checked },
                          }))
                        }
                        className="accent-[#D4A359] w-4 h-4"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[#9CA3AF] block mb-1">Hiệu ứng chuyển cảnh</span>
                      <select
                        value={working.sceneConfig.transition.type}
                        onChange={(e) =>
                          updateWorking((t) => ({
                            ...t,
                            sceneConfig: {
                              ...t.sceneConfig,
                              transition: {
                                ...t.sceneConfig.transition,
                                type: e.target.value as MotionTransitionType,
                              },
                            },
                          }))
                        }
                        className="w-full min-h-[34px] px-2 rounded-lg bg-[#0B0C0E] border border-white/12"
                      >
                        <option value="crossfade">Crossfade</option>
                        <option value="slide_wipe">Slide Wipe</option>
                        <option value="zoom_punch">Zoom Punch</option>
                        <option value="curtain_split">Curtain Split</option>
                        <option value="orbital_sweep">Orbital Sweep</option>
                        <option value="flip_turn">Flip Turn</option>
                      </select>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {editorTab === 'json' && (
              <div className="max-w-3xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#9CA3AF] flex items-center gap-1.5">
                    <Code2 className="w-4 h-4 text-[#D4A359]" />
                    <span>Chỉnh sửa trực tiếp cấu hình JSON của template {working.code}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyRawJson}
                    className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] text-xs font-bold text-[#0B0C0E] cursor-pointer"
                  >
                    Áp dụng JSON
                  </button>
                </div>
                {jsonError && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200">
                    {jsonError}
                  </div>
                )}
                <textarea
                  rows={18}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  className="w-full p-3 rounded-xl bg-[#0B0C0E] border border-white/12 font-mono text-[11.5px] text-[#E5E7EB] leading-relaxed focus:border-[#D4A359] focus:outline-none"
                />
              </div>
            )}

            {editorTab === 'versions' && (
              <div className="max-w-3xl space-y-2.5">
                {versions.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#14161B] border border-white/10 text-center text-xs text-[#9CA3AF]">
                    Chưa có lịch sử phiên bản được lưu cho mẫu này.
                  </div>
                ) : (
                  versions.map((v) => (
                    <div
                      key={v.id}
                      className="p-3 rounded-xl bg-[#14161B] border border-white/10 flex items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span>Phiên bản v{v.version}</span>
                          <span className="text-[#9CA3AF] font-normal">
                            · {new Date(v.createdAt).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] truncate">
                          {v.note} · {v.createdBy}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const restored = await restoreMotionTemplateVersion(v);
                          setWorking(restored);
                          setTemplates((prev) =>
                            prev.map((t) => (t.id === restored.id ? restored : t))
                          );
                          setJsonText(exportMotionTemplateJsonString(restored));
                          setDirty(false);
                          onNotify?.('ok', `Đã khôi phục phiên bản v${v.version}.`);
                        }}
                        className="min-h-[32px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Khôi phục</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </main>
      ) : null}

      {/* Admin Live Preview Tester Modal */}
      {previewOpen && working && (
        <div
          className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[94vh] overflow-y-auto rounded-2xl bg-[#14161B] border border-white/15 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-mono-tabular text-[#D4A359] flex items-center gap-2">
                  <span>{working.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>v{working.version}</span>
                  {previewIndex >= 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {previewIndex + 1} / {filteredTemplates.length}
                      </span>
                    </>
                  )}
                </div>
                <h3 className="text-sm sm:text-base font-bold text-[#F5F5F7] truncate">
                  {working.name}
                </h3>
                <p className="text-[11px] text-[#9CA3AF]">
                  {working.description}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {filteredTemplates.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => stepAdminPreview(-1)}
                      aria-label="Mẫu trước"
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Trước</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stepAdminPreview(1)}
                      aria-label="Mẫu tiếp"
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
                    >
                      <span>Tiếp</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                {working.supportedAspectRatios.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setPreviewRatio(r)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-mono-tabular font-bold cursor-pointer ${
                      previewRatio === r
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-[#0B0C0E] text-[#D1D5DB]'
                    }`}
                  >
                    {r}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Đóng xem thử"
                  className="w-9 h-9 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <MotionPreviewPlayer
              key={`${working.id}_${previewRatio}`}
              template={working}
              inputs={previewInputs}
              allowSampleFallback={true}
              compact={true}
              maxPhotoSidePx={640}
              onError={(msg) => onNotify?.('err', msg)}
            />

            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#9CA3AF]">
                Phím tắt: ← / → để lướt qua toàn bộ mẫu đang lọc
              </span>
              {working.status !== 'active' || !working.enabled ? (
                <button
                  type="button"
                  disabled={saving || Boolean(validation && !validation.canPublish)}
                  onClick={() =>
                    void handleSave(
                      { ...working, status: 'active', enabled: true },
                      'Phát hành sau khi kiểm tra preview'
                    )
                  }
                  className="min-h-[36px] px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>Phát hành mẫu này</span>
                </button>
              ) : (
                <span className="text-emerald-300 font-semibold">
                  Mẫu đang phát hành cho người dùng
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
