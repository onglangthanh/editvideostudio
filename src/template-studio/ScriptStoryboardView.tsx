import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Copy,
  Film,
  ListChecks,
  Mic,
  Music,
  Play,
  Smartphone,
  Type,
  Video,
  X,
} from 'lucide-react';
import {
  CinematicScriptTemplate,
  SCRIPT_THEMES,
  ScriptScene,
} from '../types/scriptLibrary';
import { formatTimecode } from '../utils/timecode';

interface ScriptStoryboardViewProps {
  script: CinematicScriptTemplate;
  onUseTemplate: (script: CinematicScriptTemplate) => void;
  onStartGuidedShooting: (script: CinematicScriptTemplate) => void;
  onBackToLibrary: () => void;
}

interface SceneWithTimecode {
  scene: ScriptScene;
  startSec: number;
  endSec: number;
}

export const ScriptStoryboardView: React.FC<ScriptStoryboardViewProps> = ({
  script,
  onUseTemplate,
  onStartGuidedShooting,
  onBackToLibrary,
}) => {
  const [isShotListModalOpen, setIsShotListModalOpen] = useState(false);
  const [copiedShotList, setCopiedShotList] = useState(false);

  const themeInfo = useMemo(
    () => SCRIPT_THEMES.find((t) => t.id === script.theme),
    [script.theme]
  );

  const scenesWithTimecodes = useMemo<SceneWithTimecode[]>(() => {
    let cursor = 0;
    return script.scenes.map((scene) => {
      const startSec = cursor;
      const endSec = cursor + scene.duration;
      cursor = endSec;
      return { scene, startSec, endSec };
    });
  }, [script.scenes]);

  const handleCopyShotSheet = async () => {
    const lines = [
      `[${script.code}] ${script.name}`,
      `Chủ đề: ${themeInfo?.label || script.theme} | Định dạng: ${script.aspectRatio} | Thời lượng: ${script.totalDuration}s | ${script.sceneCount} cảnh`,
      `Phong cách dựng: ${script.editingStyle} | Nhịp độ: ${script.pace} | Cảm xúc: ${script.mood}`,
      `Mục tiêu: ${script.goal}`,
      `Ý tưởng: ${script.concept}`,
      '',
      'DANH SÁCH PHÂN CẢNH (SHOT LIST):',
      ...scenesWithTimecodes.map(({ scene, startSec, endSec }) => {
        const parts = [
          `Cảnh ${scene.sceneNumber} (${formatTimecode(startSec)} - ${formatTimecode(endSec)} · ${scene.duration}s)`,
          `  Hình ảnh: ${scene.visualContent}`,
          `  Cỡ cảnh: ${scene.shotSize} | Góc máy: ${scene.cameraAngle} | Chuyển động: ${scene.cameraMovement}`,
          `  Ghi chú điện thoại: ${scene.filmingNote}`,
        ];
        if (scene.onScreenText) parts.push(`  Chữ màn hình: ${scene.onScreenText}`);
        if (scene.voiceOver) parts.push(`  Lời thoại/VO: "${scene.voiceOver}"`);
        parts.push(`  Âm thanh: ${scene.audioHint} | Chuyển cảnh: ${scene.transition}`);
        return parts.join('\n');
      }),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedShotList(true);
      window.setTimeout(() => setCopiedShotList(false), 2200);
    } catch {
      // Ignore clipboard permission errors cleanly
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] overflow-hidden">
      {/* Top Sticky Action Bar */}
      <div className="px-3 sm:px-6 py-2.5 sm:py-3 border-b border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onBackToLibrary}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#191C23] hover:bg-[#242832] border border-white/10 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4 text-[#D4A359]" />
          <span>QUAY LẠI THƯ VIỆN</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsShotListModalOpen(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#191C23] hover:bg-[#242832] border border-white/12 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ListChecks className="w-4 h-4 text-[#D4A359]" />
            <span>XEM TOÀN BỘ PHÂN CẢNH</span>
          </button>

          <button
            type="button"
            onClick={() => onStartGuidedShooting(script)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#1B222C] hover:bg-[#242E3B] border border-[#38BDF8]/40 text-xs font-semibold text-[#BAE6FD] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-[#38BDF8]" />
            <span>QUAY VIDEO THEO KỊCH BẢN</span>
          </button>

          <button
            type="button"
            onClick={() => onUseTemplate(script)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>SỬ DỤNG MẪU NÀY</span>
          </button>
        </div>
      </div>

      {/* Main Scrollable Storyboard Content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-3.5 sm:p-6 space-y-5 pb-24">
          {/* Script Hero Brief Card */}
          <section className="rounded-2xl bg-[#14161B] border border-white/10 p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular text-[#D4A359]">
              <div>
                {script.code} · {themeInfo?.label.toUpperCase()} · {script.aspectRatio}
              </div>
              <div className="text-[#9CA3AF]">
                {script.totalDuration}s · {script.sceneCount} CẢNH · {script.editingStyle}
              </div>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-lg sm:text-2xl font-display font-bold text-[#F5F5F7] leading-snug">
                {script.name}
              </h1>
              <p className="text-xs sm:text-sm text-[#D1D5DB] leading-relaxed">
                {script.concept}
              </p>
            </div>

            {/* Key Directing Spec Strip (Clean grid, no decorative pill clutter) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/10">
              <div className="rounded-xl bg-[#0E1014] border border-white/8 p-3 space-y-1">
                <div className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">
                  Nhịp độ & Phong cách
                </div>
                <div className="text-xs sm:text-sm font-semibold text-[#F5F5F7]">
                  {script.editingStyle} · {script.pace}
                </div>
              </div>

              <div className="rounded-xl bg-[#0E1014] border border-white/8 p-3 space-y-1">
                <div className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">
                  Cảm xúc chủ đạo
                </div>
                <div className="text-xs sm:text-sm font-semibold text-[#F5F5F7]">
                  {script.mood}
                </div>
              </div>

              <div className="rounded-xl bg-[#0E1014] border border-white/8 p-3 space-y-1">
                <div className="text-[11px] uppercase tracking-wider text-[#9CA3AF]">
                  Mục tiêu truyền tải
                </div>
                <div className="text-xs text-[#E5E7EB] leading-snug">{script.goal}</div>
              </div>
            </div>
          </section>

          {/* Storyboard Timeline Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-sm sm:text-base font-display font-bold text-[#F5F5F7]">
                Storyboard & Hướng Dẫn Quay Từng Cảnh ({script.sceneCount} cảnh)
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Tối ưu quay bằng điện thoại thông minh, tận dụng ánh sáng tự nhiên.
              </p>
            </div>
            <div className="text-xs font-mono-tabular text-[#D4A359]">
              Tổng thời lượng: {formatTimecode(script.totalDuration)} ({script.totalDuration}s)
            </div>
          </div>

          {/* Mobile-First Scene Cards */}
          <div className="space-y-3.5">
            {scenesWithTimecodes.map(({ scene, startSec, endSec }) => (
              <article
                key={scene.sceneNumber}
                className="rounded-2xl bg-[#14161B] border border-white/10 overflow-hidden"
              >
                {/* Scene Header */}
                <div className="px-4 py-3 bg-[#101216] border-b border-white/8 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-[#D4A359] text-[#0B0C0E] text-xs font-bold font-mono-tabular flex items-center justify-center shrink-0">
                      {scene.sceneNumber}
                    </span>
                    <div className="text-xs sm:text-sm font-bold text-[#F5F5F7]">
                      Cảnh {scene.sceneNumber}
                      {scene.isSlowMotion ? ' · Slow Motion 0.5x' : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono-tabular text-[#9CA3AF]">
                    <span className="flex items-center gap-1 text-[#E8C587]">
                      <Clock className="w-3.5 h-3.5 text-[#D4A359]" />
                      {scene.duration}s
                    </span>
                    <span>
                      {formatTimecode(startSec)} – {formatTimecode(endSec)}
                    </span>
                    <span className="text-[#9CA3AF]">Chuyển: {scene.transition}</span>
                  </div>
                </div>

                {/* Scene Body */}
                <div className="p-4 space-y-3.5">
                  {/* Visual Content */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#D4A359] flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5" />
                      <span>Nội dung hình ảnh</span>
                    </div>
                    <p className="text-sm text-[#F5F5F7] leading-relaxed">
                      {scene.visualContent}
                    </p>
                  </div>

                  {/* Camera Framing 3-Column Spec */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#0B0C0E] border border-white/8 px-3 py-2.5 space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                        Cỡ cảnh
                      </div>
                      <div className="text-xs font-medium text-[#F5F5F7]">
                        {scene.shotSize}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0B0C0E] border border-white/8 px-3 py-2.5 space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                        Góc máy
                      </div>
                      <div className="text-xs font-medium text-[#F5F5F7]">
                        {scene.cameraAngle}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0B0C0E] border border-white/8 px-3 py-2.5 space-y-0.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                        Chuyển động máy
                      </div>
                      <div className="text-xs font-medium text-[#F5F5F7]">
                        {scene.cameraMovement}
                      </div>
                    </div>
                  </div>

                  {/* Smartphone Filming Cue */}
                  <div className="rounded-xl bg-[#191D24] border border-[#D4A359]/25 px-3.5 py-2.5 flex items-start gap-2.5">
                    <Smartphone className="w-4 h-4 text-[#D4A359] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-[#E8C587]">
                        Cách quay bằng điện thoại
                      </div>
                      <div className="text-xs text-[#F5F5F7]">{scene.filmingNote}</div>
                    </div>
                  </div>

                  {/* Optional On-Screen Text / Voice-over + Audio Hint */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                    {scene.onScreenText && (
                      <div className="rounded-xl bg-[#0E1014] border border-white/8 px-3 py-2.5 flex items-start gap-2">
                        <Type className="w-3.5 h-3.5 text-[#38BDF8] shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                            Chữ trên màn hình
                          </div>
                          <div className="text-xs font-semibold text-[#F5F5F7]">
                            {scene.onScreenText}
                          </div>
                        </div>
                      </div>
                    )}

                    {scene.voiceOver && (
                      <div className="rounded-xl bg-[#0E1014] border border-white/8 px-3 py-2.5 flex items-start gap-2">
                        <Mic className="w-3.5 h-3.5 text-[#10B981] shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                            Lời thoại / Voice-over
                          </div>
                          <div className="text-xs text-[#E5E7EB] italic">
                            “{scene.voiceOver}”
                          </div>
                        </div>
                      </div>
                    )}

                    <div
                      className={`rounded-xl bg-[#0E1014] border border-white/8 px-3 py-2.5 flex items-start gap-2 ${
                        !scene.onScreenText && !scene.voiceOver ? 'sm:col-span-2' : ''
                      }`}
                    >
                      <Music className="w-3.5 h-3.5 text-[#D4A359] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                          Âm thanh & Nhịp dựng
                        </div>
                        <div className="text-xs text-[#D1D5DB]">{scene.audioHint}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Sticky Action Footer for Mobile Ergonomics */}
      <div className="sm:hidden px-3 py-2.5 border-t border-white/10 bg-[#111317] grid grid-cols-2 gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onStartGuidedShooting(script)}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#1B222C] border border-[#38BDF8]/40 text-xs font-semibold text-[#BAE6FD] flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Video className="w-4 h-4 text-[#38BDF8]" />
          <span>Quay theo kịch bản</span>
        </button>

        <button
          type="button"
          onClick={() => onUseTemplate(script)}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#D4A359] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Sử dụng mẫu này</span>
        </button>
      </div>

      {/* Full Shot-List Overview Modal */}
      {isShotListModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-5xl bg-[#14161B] border border-white/12 rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-4 py-3 border-b border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-mono-tabular text-[#D4A359]">
                  BẢNG TỔNG HỢP PHÂN CẢNH (SHOT LIST) · {script.code}
                </div>
                <h3 className="text-sm sm:text-base font-display font-bold text-[#F5F5F7] truncate">
                  {script.name}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyShotSheet}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedShotList ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#10B981]" />
                      <span>Đã sao chép</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Sao chép bảng quay</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsShotListModalOpen(false)}
                  aria-label="Đóng bảng phân cảnh"
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
              {/* Desktop Compact Shot Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#101216] text-[#9CA3AF] border-b border-white/10">
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">Timecode</th>
                      <th className="py-2.5 px-3 font-semibold">Hình ảnh & Chỉ dẫn quay</th>
                      <th className="py-2.5 px-3 font-semibold">Thông số máy</th>
                      <th className="py-2.5 px-3 font-semibold">Chữ / Thoại / Chuyển</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {scenesWithTimecodes.map(({ scene, startSec, endSec }) => (
                      <tr key={scene.sceneNumber} className="hover:bg-white/[0.02] align-top">
                        <td className="py-3 px-3 font-mono-tabular font-bold text-[#D4A359]">
                          {scene.sceneNumber}
                        </td>
                        <td className="py-3 px-3 font-mono-tabular text-[#E5E7EB] whitespace-nowrap">
                          <div>{formatTimecode(startSec)} – {formatTimecode(endSec)}</div>
                          <div className="text-[11px] text-[#9CA3AF]">{scene.duration}s</div>
                        </td>
                        <td className="py-3 px-3 space-y-1 max-w-sm">
                          <div className="text-[#F5F5F7] font-medium">{scene.visualContent}</div>
                          <div className="text-[11px] text-[#E8C587]">{scene.filmingNote}</div>
                        </td>
                        <td className="py-3 px-3 space-y-0.5 text-[#D1D5DB]">
                          <div>{scene.shotSize}</div>
                          <div className="text-[#9CA3AF]">{scene.cameraAngle}</div>
                          <div className="text-[#9CA3AF]">{scene.cameraMovement}</div>
                        </td>
                        <td className="py-3 px-3 space-y-1 max-w-xs">
                          {scene.onScreenText && (
                            <div className="text-[#BAE6FD] font-semibold">
                              Chữ: {scene.onScreenText}
                            </div>
                          )}
                          {scene.voiceOver && (
                            <div className="text-[#A7F3D0] italic">
                              VO: “{scene.voiceOver}”
                            </div>
                          )}
                          <div className="text-[11px] text-[#9CA3AF]">
                            {scene.audioHint} · {scene.transition}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Compact Shot List */}
              <div className="md:hidden space-y-2.5">
                {scenesWithTimecodes.map(({ scene, startSec, endSec }) => (
                  <div
                    key={scene.sceneNumber}
                    className="rounded-xl bg-[#0E1014] border border-white/10 p-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono-tabular">
                      <span className="font-bold text-[#D4A359]">
                        Cảnh {scene.sceneNumber} ({scene.duration}s)
                      </span>
                      <span className="text-[#9CA3AF]">
                        {formatTimecode(startSec)}–{formatTimecode(endSec)} · {scene.transition}
                      </span>
                    </div>
                    <div className="text-[#F5F5F7] font-medium">{scene.visualContent}</div>
                    <div className="text-[11px] text-[#9CA3AF]">
                      {scene.shotSize} · {scene.cameraAngle} · {scene.cameraMovement}
                    </div>
                    <div className="text-[11px] text-[#E8C587]">{scene.filmingNote}</div>
                    {scene.onScreenText && (
                      <div className="text-[11px] text-[#BAE6FD]">Chữ: {scene.onScreenText}</div>
                    )}
                    {scene.voiceOver && (
                      <div className="text-[11px] text-[#A7F3D0] italic">
                        VO: “{scene.voiceOver}”
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsShotListModalOpen(false);
                  onStartGuidedShooting(script);
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1B222C] border border-[#38BDF8]/40 text-xs font-semibold text-[#BAE6FD] flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4 text-[#38BDF8]" />
                <span>QUAY VIDEO THEO KỊCH BẢN</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsShotListModalOpen(false);
                  onUseTemplate(script);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4A359] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>SỬ DỤNG MẪU NÀY</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
