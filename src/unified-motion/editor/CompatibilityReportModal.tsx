import React from 'react';
import { AlertTriangle, CheckCircle2, FileWarning, Info, ShieldAlert, X } from 'lucide-react';
import { ImportedTemplatePackageResult } from '../motionPackCodec';
import { UniversalMotionTemplate } from '../universalTypes';

interface CompatibilityReportModalProps {
  result: ImportedTemplatePackageResult | null;
  onClose: () => void;
  onConfirmImport: (template: UniversalMotionTemplate, openForCustomize: boolean) => void;
}

export const CompatibilityReportModal: React.FC<CompatibilityReportModalProps> = ({
  result,
  onClose,
  onConfirmImport,
}) => {
  if (!result) return null;
  const { report, template, sourceFileName, format } = result;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#111318] border border-white/12 shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">
              Báo cáo tương thích Template
            </h3>
            <p className="text-[11px] text-[#94A3B8] truncate font-mono">
              {sourceFileName} · {format.toUpperCase()} · Schema {report.schemaVersion}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 max-h-[65vh] overflow-y-auto">
          {/* Status Summary */}
          <div
            className={`p-3 rounded-xl border flex items-start gap-2.5 ${
              !report.canImport
                ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
                : report.issues.some((i) => i.severity === 'warning')
                  ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                  : 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
            }`}
          >
            {!report.canImport ? (
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            ) : report.issues.some((i) => i.severity === 'warning') ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">{report.summaryLabel}</div>
              {template && (
                <div className="text-[11px] opacity-85 tabular-nums">
                  {template.metadata.name} · {template.layers.length} layers ·{' '}
                  {template.composition.durationSec.toFixed(1)}s · {template.aspectRatios.join(', ')}
                </div>
              )}
            </div>
          </div>

          {/* Missing Fonts / Assets / Unsupported Features */}
          {report.missingFonts.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-1">
              <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                <FileWarning className="w-3.5 h-3.5" /> Font chưa có sẵn ({report.missingFonts.length})
              </div>
              <p className="text-[11px] text-[#CBD5E1]">{report.missingFonts.join(', ')}</p>
            </div>
          )}

          {report.missingAssets.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-1">
              <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                <FileWarning className="w-3.5 h-3.5" /> Tài nguyên thiếu ({report.missingAssets.length})
              </div>
              <p className="text-[11px] text-[#CBD5E1]">{report.missingAssets.join(', ')}</p>
            </div>
          )}

          {report.unsupportedFeatures.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-1">
              <div className="text-[11px] font-semibold text-amber-300">
                Tính năng giới hạn ở module đích ({report.targetModule})
              </div>
              <p className="text-[11px] text-[#CBD5E1] font-mono">
                {report.unsupportedFeatures.join(', ')}
              </p>
            </div>
          )}

          {/* Issue Log */}
          {report.issues.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#94A3B8]">Chi tiết kiểm tra</div>
              {report.issues.map((issue, idx) => (
                <div
                  key={`${issue.code}_${idx}`}
                  className="p-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-start gap-2"
                >
                  {issue.severity === 'info' ? (
                    <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                  ) : issue.severity === 'warning' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span className="text-[11px] text-[#E2E8F0]">{issue.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-white/10 bg-[#0B0C0E] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[#E2E8F0] font-medium cursor-pointer"
          >
            Đóng
          </button>
          {report.canImport && template && (
            <>
              <button
                type="button"
                onClick={() => onConfirmImport(template, false)}
                className="min-h-[36px] px-3.5 rounded-lg bg-white/[0.12] hover:bg-white/[0.18] text-white font-semibold cursor-pointer"
              >
                Nhập vào Thư viện
              </button>
              <button
                type="button"
                onClick={() => onConfirmImport(template, true)}
                className="min-h-[36px] px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-bold cursor-pointer"
              >
                Nhập & Mở chỉnh sửa
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
