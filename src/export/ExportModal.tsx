import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  repoListBrandAssets,
  repoLoadExportScreenConfig,
} from '../template-studio/templateRepository';
import {
  AspectRatio,
  ExportProgressState,
  ProjectState,
} from '../types/studio';
import {
  BrandAssetItem,
  DEFAULT_EXPORT_SCREEN_CONFIG,
  ExportScreenConfig,
} from '../types/template';
import { evaluateExportPlanSafety } from '../utils/memoryGuard';
import { formatTimecode, getProjectDuration } from '../utils/timecode';
import { resolveProjectExportFps } from '../utils/videoSpeedMath';
import {
  ExportCancelledError,
  ExportController,
} from '../render-engine/exportManager';
import {
  probeSupportedExportResolutions,
  ResolutionCapabilityInfo,
} from '../render-engine/mediaEncoder';
import { resolveExportDimensions } from '../render-engine/timelineManager';
import {
  EXPORT_RESOLUTION_SPECS,
  ExportPipelineError,
  ExportResolutionPreset,
} from '../render-engine/types';
import { ExportScreenBody } from './ExportScreenBody';

interface ExportModalProps {
  isOpen: boolean;
  project: ProjectState;
  initialResolution?: ExportResolutionPreset;
  autoStart?: boolean;
  onChangeAspectRatio?: (ratio: AspectRatio) => void;
  onClose: () => void;
}

function triggerAutoDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
  }, 1500);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  project,
  initialResolution = '1080p',
  autoStart = true,
  onChangeAspectRatio,
  onClose,
}) => {
  const [screenConfig, setScreenConfig] = useState<ExportScreenConfig>(
    DEFAULT_EXPORT_SCREEN_CONFIG
  );
  const [brandImageUrl, setBrandImageUrl] = useState<string | undefined>(undefined);
  const [setupBrandImageUrl, setSetupBrandImageUrl] = useState<string | undefined>(undefined);
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [selectedResolution, setSelectedResolution] =
    useState<ExportResolutionPreset>(initialResolution);
  const [resolutionCapabilities, setResolutionCapabilities] = useState<Record<
    ExportResolutionPreset,
    ResolutionCapabilityInfo
  > | null>(null);
  const [recommendedLowerResolution, setRecommendedLowerResolution] = useState<
    ExportResolutionPreset | undefined
  >(undefined);
  const [etaText, setEtaText] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [state, setState] = useState<ExportProgressState>({
    status: 'idle',
    percent: 0,
    stageLabel: DEFAULT_EXPORT_SCREEN_CONFIG.preparingText,
  });

  const projectRef = useRef<ProjectState>(project);
  projectRef.current = project;

  const screenConfigRef = useRef<ExportScreenConfig>(screenConfig);
  screenConfigRef.current = screenConfig;

  const selectedResolutionRef = useRef<ExportResolutionPreset>(selectedResolution);
  selectedResolutionRef.current = selectedResolution;

  const controllerRef = useRef<ExportController | null>(null);
  const exportStartedAtRef = useRef<number>(0);
  const createdAssetUrlsRef = useRef<string[]>([]);
  const opfsCleanupRef = useRef<(() => Promise<void>) | null>(null);

  const runOpfsCleanup = useCallback(() => {
    const fn = opfsCleanupRef.current;
    opfsCleanupRef.current = null;
    if (fn) {
      void fn().catch(() => {});
    }
  }, []);

  const targetDimensions = useMemo(
    () => resolveExportDimensions(project.aspectRatio, selectedResolution),
    [project.aspectRatio, selectedResolution]
  );

  const [slowMotionNotice, setSlowMotionNotice] = useState<string | undefined>(undefined);
  const totalDuration = getProjectDuration(project.clips);
  const desiredExportFps = useMemo(() => resolveProjectExportFps(project), [project]);

  const memCheck = useMemo(
    () =>
      evaluateExportPlanSafety(
        project.clips,
        project.media,
        targetDimensions.width,
        targetDimensions.height,
        desiredExportFps,
        selectedResolution,
        project.tracks
      ),
    [
      project.clips,
      project.media,
      project.tracks,
      targetDimensions.width,
      targetDimensions.height,
      desiredExportFps,
      selectedResolution,
    ]
  );

  const isRunning =
    state.status === 'preparing' ||
    state.status === 'loading_ffmpeg' ||
    state.status === 'encoding' ||
    state.status === 'finalizing';

  // Probe supported export tiers (720p / 1080p / 4K) when modal opens or ratio changes
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void probeSupportedExportResolutions(project.aspectRatio, desiredExportFps)
      .then((caps) => {
        if (active) setResolutionCapabilities(caps);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, project.aspectRatio, desiredExportFps]);

  // Load Admin-designed Export Screen config & optional Brand Asset image
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const cfg = await repoLoadExportScreenConfig();
        if (!active) return;
        setScreenConfig(cfg);

        for (const u of createdAssetUrlsRef.current) {
          URL.revokeObjectURL(u);
        }
        createdAssetUrlsRef.current = [];

        const needsBrandAssets =
          Boolean(cfg.waitingBrandAssetId) ||
          Boolean(cfg.setupBrandAssetId) ||
          (cfg.customElements ?? []).some(
            (el) => el.kind === 'image' && Boolean(el.brandAssetId)
          );

        if (needsBrandAssets) {
          const assets = await repoListBrandAssets();
          for (const a of assets) {
            if (a.objectUrl) createdAssetUrlsRef.current.push(a.objectUrl);
          }
          if (!active) return;
          setBrandAssets(assets);
          const matched = cfg.waitingBrandAssetId
            ? assets.find((a) => a.id === cfg.waitingBrandAssetId)
            : undefined;
          setBrandImageUrl(matched?.objectUrl);
          const matchedSetup = cfg.setupBrandAssetId
            ? assets.find((a) => a.id === cfg.setupBrandAssetId)
            : matched;
          setSetupBrandImageUrl(matchedSetup?.objectUrl);
        } else {
          setBrandAssets([]);
          setBrandImageUrl(undefined);
          setSetupBrandImageUrl(undefined);
        }
      } catch {
        // Fallback smoothly to DEFAULT_EXPORT_SCREEN_CONFIG
      }
    })();
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    return () => {
      for (const u of createdAssetUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      createdAssetUrlsRef.current = [];
      runOpfsCleanup();
    };
  }, [runOpfsCleanup]);

  const startExport = useCallback(
    async (resolutionOverride?: ExportResolutionPreset) => {
      const targetRes = resolutionOverride ?? selectedResolutionRef.current;
      if (resolutionOverride) {
        setSelectedResolution(resolutionOverride);
        selectedResolutionRef.current = resolutionOverride;
      }

      const activeProject = projectRef.current;
      const dims = resolveExportDimensions(activeProject.aspectRatio, targetRes);
      const dur = getProjectDuration(activeProject.clips);
      const projectFps = resolveProjectExportFps(activeProject);
      const safety = evaluateExportPlanSafety(
        activeProject.clips,
        activeProject.media,
        dims.width,
        dims.height,
        projectFps,
        targetRes,
        activeProject.tracks
      );

      setSlowMotionNotice(undefined);
      setRecommendedLowerResolution(undefined);

      if (activeProject.clips.length === 0 || dur <= 0) {
        setState({
          status: 'error',
          percent: 0,
          stageLabel: 'Lỗi dữ liệu Timeline',
          errorMessage:
            'Timeline đang trống. Vui lòng thêm ít nhất một video hoặc lớp nội dung trước khi xuất.',
        });
        return;
      }

      if (!safety.ok) {
        setRecommendedLowerResolution(safety.recommendedResolution);
        setState({
          status: 'error',
          percent: 0,
          stageLabel: 'Giới hạn bộ nhớ thiết bị',
          errorMessage: safety.message,
        });
        return;
      }

      controllerRef.current?.cancel();
      runOpfsCleanup();

      const controller = new ExportController();
      controllerRef.current = controller;

      setEtaText('');
      setElapsedSec(0);
      exportStartedAtRef.current = Date.now();

      setState({
        status: 'preparing',
        percent: 2,
        stageLabel:
          screenConfigRef.current.preparingText ||
          `Đang khởi tạo xuất MP4 ${EXPORT_RESOLUTION_SPECS[targetRes].shortLabel}...`,
      });

      try {
        const result = await controller.exportProject(activeProject, targetRes, {
          onStage: (label, percent, etaSeconds) => {
            if (controller.isCancelled) return;
            if (typeof etaSeconds === 'number') {
              setEtaText(etaSeconds > 0 ? `Còn ~${etaSeconds}s` : 'Sắp xong...');
            }
            setState((prev) => ({
              ...prev,
              status: percent >= 96 ? 'finalizing' : 'encoding',
              percent,
              stageLabel: label,
            }));
          },
        });

        if (controller.isCancelled) {
          if (result.cleanup) void result.cleanup();
          return;
        }

        if (result.cleanup) {
          opfsCleanupRef.current = result.cleanup;
        }

        const outputUrl = URL.createObjectURL(result.blob);
        setEtaText('');
        setElapsedSec(
          (result.telemetry.totalMs || Date.now() - exportStartedAtRef.current) / 1000
        );
        if (result.telemetry.slowMotionSummary?.warningReason) {
          setSlowMotionNotice(result.telemetry.slowMotionSummary.warningReason);
        }

        setState({
          status: 'done',
          percent: 100,
          stageLabel:
            screenConfigRef.current.doneText ||
            'Đã xuất xong và tự động tải MP4 về máy!',
          outputUrl,
          outputBlob: result.blob,
          outputFilename: result.filename,
          elapsedMs: result.telemetry.totalMs,
        });

        triggerAutoDownload(result.blob, result.filename);
      } catch (err) {
        if (err instanceof ExportCancelledError || controller.isCancelled) {
          setEtaText('');
          setState({
            status: 'cancelled',
            percent: 0,
            stageLabel: 'Đã hủy quá trình xuất video.',
          });
          return;
        }

        let errMsg =
          err instanceof Error
            ? err.message
            : 'Quá trình xuất video gặp lỗi không xác định.';
        if (err instanceof ExportPipelineError) {
          setRecommendedLowerResolution(err.recommendedResolution);
          errMsg = err.message;
        } else if (targetRes === '4k') {
          setRecommendedLowerResolution('1080p');
        } else if (targetRes === '1080p') {
          setRecommendedLowerResolution('720p');
        }

        setEtaText('');
        setState({
          status: 'error',
          percent: 0,
          stageLabel: 'Xuất video thất bại',
          errorMessage: errMsg,
        });
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
      }
    },
    [runOpfsCleanup]
  );

  // Live elapsed timer during export
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      if (exportStartedAtRef.current > 0) {
        setElapsedSec((Date.now() - exportStartedAtRef.current) / 1000);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  // Revoke previous object URL when replaced or unmounted
  useEffect(() => {
    return () => {
      if (state.outputUrl) {
        URL.revokeObjectURL(state.outputUrl);
      }
    };
  }, [state.outputUrl]);

  // Sync resolution & optionally auto-start export when modal opens
  useEffect(() => {
    if (!isOpen) {
      controllerRef.current?.cancel();
      controllerRef.current = null;
      runOpfsCleanup();
      setRecommendedLowerResolution(undefined);
      setSlowMotionNotice(undefined);
      setEtaText('');
      setElapsedSec(0);
      setState({
        status: 'idle',
        percent: 0,
        stageLabel:
          screenConfigRef.current.preparingText ||
          'Sẵn sàng xuất video MP4.',
      });
      return;
    }

    setSelectedResolution(initialResolution);
    selectedResolutionRef.current = initialResolution;

    if (autoStart) {
      void startExport(initialResolution);
    } else {
      setState({
        status: 'idle',
        percent: 0,
        stageLabel:
          screenConfigRef.current.setupIdleStageText ||
          'Chọn độ phân giải mong muốn và nhấn Xuất MP4.',
      });
    }

    return () => {
      controllerRef.current?.cancel();
      controllerRef.current = null;
    };
  }, [isOpen, initialResolution, autoStart, startExport, runOpfsCleanup]);

  // Clear previous completed/error export state if project aspect ratio, project id, or resolution changes
  const configSignature = `${project.id}::${project.aspectRatio}::${selectedResolution}`;
  const prevConfigSignatureRef = useRef<string>(configSignature);
  useEffect(() => {
    const prev = prevConfigSignatureRef.current;
    prevConfigSignatureRef.current = configSignature;
    if (!isOpen || isRunning || prev === configSignature) return;
    if (state.status !== 'idle') {
      runOpfsCleanup();
      setRecommendedLowerResolution(undefined);
      setSlowMotionNotice(undefined);
      setEtaText('');
      setElapsedSec(0);
      setState({
        status: 'idle',
        percent: 0,
        stageLabel:
          screenConfigRef.current.setupIdleStageText ||
          'Chọn độ phân giải mong muốn và nhấn Xuất MP4.',
      });
    }
  }, [configSignature, isOpen, isRunning, state.status, runOpfsCleanup]);

  if (!isOpen) return null;

  const handleCancelExport = () => {
    controllerRef.current?.cancel();
    runOpfsCleanup();
    setEtaText('');
    setState({
      status: 'cancelled',
      percent: 0,
      stageLabel: 'Đã hủy quá trình xuất video.',
    });
  };

  const handleCloseModal = () => {
    controllerRef.current?.cancel();
    runOpfsCleanup();
    onClose();
  };

  const activeSpec = EXPORT_RESOLUTION_SPECS[selectedResolution];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-lg">
        <ExportScreenBody
          config={screenConfig}
          brandImageUrl={brandImageUrl}
          setupBrandImageUrl={setupBrandImageUrl}
          brandAssets={brandAssets}
          qualityLabel={activeSpec.label}
          resolutionText={`${targetDimensions.width}×${targetDimensions.height} · ${desiredExportFps}fps`}
          durationText={formatTimecode(totalDuration, false)}
          status={state.status}
          percent={state.percent}
          engineStageLabel={state.stageLabel}
          elapsedSec={elapsedSec}
          etaText={etaText}
          warningMessage={slowMotionNotice ?? (memCheck.ok ? memCheck.message : undefined)}
          errorMessage={state.errorMessage}
          outputUrl={state.outputUrl}
          outputBlobSize={state.outputBlob?.size}
          elapsedMs={state.elapsedMs}
          selectedResolution={selectedResolution}
          resolutionCapabilities={resolutionCapabilities}
          onChangeResolution={(res) => setSelectedResolution(res)}
          aspectRatio={project.aspectRatio}
          onChangeAspectRatio={!isRunning ? onChangeAspectRatio : undefined}
          onDownloadAgain={
            state.status === 'done' && state.outputBlob && state.outputFilename
              ? () => triggerAutoDownload(state.outputBlob!, state.outputFilename!)
              : undefined
          }
          recommendedLowerResolution={recommendedLowerResolution}
          onRetryWithResolution={(res) => void startExport(res)}
          onStartExport={() => void startExport()}
          onClose={handleCloseModal}
          onCancel={handleCancelExport}
          onRetry={() => void startExport()}
        />
      </div>
    </div>
  );
};
