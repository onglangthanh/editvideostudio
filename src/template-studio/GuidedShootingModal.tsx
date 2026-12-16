import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { CinematicScriptTemplate } from '../types/scriptLibrary';
import { MediaAsset } from '../types/studio';
import { createMediaAssetFromFile } from '../utils/mediaProbe';

interface GuidedShootingModalProps {
  script: CinematicScriptTemplate;
  onClose: () => void;
  onCompleteWithCapturedMedia: (
    script: CinematicScriptTemplate,
    capturedBySceneNumber: Record<number, MediaAsset>
  ) => void;
}

export const GuidedShootingModal: React.FC<GuidedShootingModalProps> = ({
  script,
  onClose,
  onCompleteWithCapturedMedia,
}) => {
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [capturedByScene, setCapturedByScene] = useState<Record<number, MediaAsset>>({});
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isProcessingClip, setIsProcessingClip] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartMsRef = useRef<number>(0);
  const nativeFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeScene = script.scenes[activeSceneIndex];
  const capturedForActive = activeScene ? capturedByScene[activeScene.sceneNumber] : undefined;
  const capturedCount = Object.keys(capturedByScene).length;

  const stopCameraStream = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore recorder stop errors
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  useEffect(() => {
    if (!isRecording) {
      setRecordingSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSec((Date.now() - recordStartMsRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const startLiveCamera = async (nextFacing: 'environment' | 'user' = facingMode) => {
    setCameraError(null);
    stopCameraStream();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Trình duyệt không hỗ trợ bật camera trực tiếp. Bạn hãy bấm "Mở Camera điện thoại / Chọn video" bên dưới.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: nextFacing,
          width: {
            ideal:
              script.aspectRatio === '9:16' || script.aspectRatio === '4:5' ? 1080 : 1920,
          },
          height: {
            ideal:
              script.aspectRatio === '9:16'
                ? 1920
                : script.aspectRatio === '4:5'
                ? 1350
                : 1080,
          },
        },
        audio: true,
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play().catch(() => {});
      }
    } catch {
      try {
        const videoOnlyStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
          audio: false,
        });
        streamRef.current = videoOnlyStream;
        setCameraActive(true);
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = videoOnlyStream;
          await liveVideoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError(
          'Chưa cấp quyền Camera hoặc thiết bị không có webcam. Hãy dùng nút "Mở Camera điện thoại / Chọn video" bên dưới.'
        );
      }
    }
  };

  const handleToggleCamera = () => {
    if (cameraActive) {
      stopCameraStream();
    } else {
      startLiveCamera(facingMode);
    }
  };

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive && !isRecording) {
      startLiveCamera(next);
    }
  };

  const handleStartRecording = () => {
    if (!streamRef.current || !activeScene) return;
    setCameraError(null);

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const supportedMime = mimeCandidates.find(
      (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
    );

    try {
      const recorder = supportedMime
        ? new MediaRecorder(streamRef.current, { mimeType: supportedMime })
        : new MediaRecorder(streamRef.current);

      chunksRef.current = [];
      recordStartMsRef.current = Date.now();
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      const targetSceneNum = activeScene.sceneNumber;

      recorder.onstop = async () => {
        const elapsedSec = Math.max(
          0.5,
          Number(((Date.now() - recordStartMsRef.current) / 1000).toFixed(1))
        );
        const mimeType = recorder.mimeType || supportedMime || 'video/webm';
        const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size === 0) return;

        setIsProcessingClip(true);
        try {
          const file = new File(
            [blob],
            `${script.code}_Canh_${targetSceneNum}.${ext}`,
            { type: mimeType }
          );
          const asset = await createMediaAssetFromFile(file);
          const normalizedAsset: MediaAsset = {
            ...asset,
            duration:
              Number.isFinite(asset.duration) && asset.duration > 0.4
                ? asset.duration
                : elapsedSec,
          };
          setCapturedByScene((prev) => ({
            ...prev,
            [targetSceneNum]: normalizedAsset,
          }));
        } catch (err) {
          setCameraError(
            err instanceof Error
              ? err.message
              : 'Không thể lưu đoạn video vừa quay.'
          );
        } finally {
          setIsProcessingClip(false);
        }
      };

      recorder.start(250);
      setIsRecording(true);
    } catch {
      setCameraError(
        'Trình duyệt không hỗ trợ ghi hình trực tiếp. Hãy dùng nút "Mở Camera điện thoại / Chọn video".'
      );
    }
  };

  const handleStopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleNativeFileCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeScene) return;

    setCameraError(null);
    setIsProcessingClip(true);
    try {
      const asset = await createMediaAssetFromFile(file);
      if (asset.type !== 'video' && asset.type !== 'image') {
        setCameraError('Vui lòng chọn hoặc quay một tệp video/hình ảnh hợp lệ.');
        return;
      }
      setCapturedByScene((prev) => ({
        ...prev,
        [activeScene.sceneNumber]: asset,
      }));
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Không thể đọc tệp video vừa chọn.'
      );
    } finally {
      setIsProcessingClip(false);
    }
  };

  const viewfinderAspectClass = useMemo(() => {
    if (script.aspectRatio === '9:16') return 'aspect-[9/16] max-h-[380px]';
    if (script.aspectRatio === '4:5') return 'aspect-[4/5] max-h-[380px]';
    if (script.aspectRatio === '1:1') return 'aspect-square max-h-[360px]';
    return 'aspect-video max-h-[340px]';
  }, [script.aspectRatio]);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5">
      <div className="w-full max-w-5xl bg-[#14161B] border border-white/12 rounded-2xl overflow-hidden flex flex-col max-h-[95vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-mono-tabular text-[#38BDF8]">
              QUAY VIDEO THEO KỊCH BẢN · {script.code} · {script.aspectRatio}
            </div>
            <h3 className="text-sm sm:text-base font-display font-bold text-[#F5F5F7] truncate">
              {script.name}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-mono-tabular text-[#D4A359] hidden sm:inline">
              Đã có {capturedCount}/{script.sceneCount} cảnh
            </span>
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                onClose();
              }}
              aria-label="Đóng hướng dẫn quay"
              className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scene Stepper Strip */}
        <div className="px-4 py-2.5 border-b border-white/8 bg-[#0E1014] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {script.scenes.map((scene, idx) => {
            const isActive = idx === activeSceneIndex;
            const hasClip = Boolean(capturedByScene[scene.sceneNumber]);
            return (
              <button
                key={scene.sceneNumber}
                type="button"
                onClick={() => {
                  if (!isRecording) setActiveSceneIndex(idx);
                }}
                className={`min-h-[36px] px-3 py-1 rounded-xl border text-xs font-mono-tabular font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                    : hasClip
                    ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#A7F3D0]'
                    : 'bg-[#171A21] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                }`}
              >
                {hasClip && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>Cảnh {scene.sceneNumber}</span>
                <span className="opacity-75">{scene.duration}s</span>
              </button>
            );
          })}
        </div>

        {/* Main Workspace: Shot Guide HUD + Camera / Capture Area */}
        {activeScene && (
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: DOP Scene Direction HUD */}
            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-2xl bg-[#0E1014] border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono-tabular font-bold text-[#D4A359]">
                    CẢNH {activeScene.sceneNumber} / {script.sceneCount}
                  </span>
                  <span className="text-xs font-mono-tabular text-[#E5E7EB]">
                    Mục tiêu: {activeScene.duration}s
                    {activeScene.isSlowMotion ? ' · Slow Motion 0.5x' : ''}
                  </span>
                </div>

                <div className="text-sm font-semibold text-[#F5F5F7] leading-relaxed">
                  {activeScene.visualContent}
                </div>

                <div className="space-y-1.5 text-xs pt-1 border-t border-white/8">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#9CA3AF]">Cỡ cảnh:</span>
                    <span className="text-[#F5F5F7] text-right font-medium">
                      {activeScene.shotSize}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#9CA3AF]">Góc máy:</span>
                    <span className="text-[#F5F5F7] text-right font-medium">
                      {activeScene.cameraAngle}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#9CA3AF]">Chuyển động:</span>
                    <span className="text-[#F5F5F7] text-right font-medium">
                      {activeScene.cameraMovement}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl bg-[#191D24] border border-[#D4A359]/30 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-[#E8C587] flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Gợi ý đặt điện thoại</span>
                  </div>
                  <div className="text-xs text-[#F5F5F7]">{activeScene.filmingNote}</div>
                </div>

                {activeScene.voiceOver && (
                  <div className="rounded-xl bg-[#101815] border border-[#10B981]/30 p-3 space-y-1">
                    <div className="text-[11px] font-semibold text-[#A7F3D0]">
                      Nhắc thoại / Nội dung nói khi quay
                    </div>
                    <div className="text-xs text-[#F5F5F7] italic">
                      “{activeScene.voiceOver}”
                    </div>
                  </div>
                )}

                {activeScene.onScreenText && (
                  <div className="text-xs text-[#BAE6FD]">
                    Chữ hiển thị trên cảnh: <strong>{activeScene.onScreenText}</strong>
                  </div>
                )}
              </div>

              {/* Prev / Next Scene Navigation */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeSceneIndex === 0 || isRecording}
                  onClick={() => setActiveSceneIndex((i) => Math.max(0, i - 1))}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Cảnh trước</span>
                </button>
                <button
                  type="button"
                  disabled={activeSceneIndex >= script.scenes.length - 1 || isRecording}
                  onClick={() =>
                    setActiveSceneIndex((i) => Math.min(script.scenes.length - 1, i + 1))
                  }
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <span>Cảnh tiếp</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right: Viewfinder / Captured Clip Preview + Controls */}
            <div className="lg:col-span-7 flex flex-col gap-3">
              {/* Viewfinder Frame */}
              <div className="rounded-2xl bg-[#0B0C0E] border border-white/10 p-3 flex flex-col items-center justify-center min-h-[300px] relative">
                {capturedForActive && !cameraActive ? (
                  <div className={`w-full ${viewfinderAspectClass} mx-auto relative rounded-xl overflow-hidden bg-black`}>
                    {capturedForActive.type === 'video' ? (
                      <video
                        key={capturedForActive.id}
                        src={capturedForActive.objectUrl}
                        controls
                        playsInline
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <img
                        src={capturedForActive.objectUrl}
                        alt={`Cảnh ${activeScene.sceneNumber}`}
                        className="w-full h-full object-contain"
                      />
                    )}
                  </div>
                ) : (
                  <div
                    className={`w-full ${viewfinderAspectClass} mx-auto relative rounded-xl overflow-hidden bg-[#111317] border border-white/10 flex items-center justify-center`}
                  >
                    <video
                      ref={liveVideoRef}
                      muted
                      playsInline
                      autoPlay
                      className={`w-full h-full object-cover ${
                        cameraActive ? 'block' : 'hidden'
                      }`}
                    />

                    {/* Rule-of-thirds overlay grid when camera is active */}
                    {cameraActive && (
                      <div className="pointer-events-none absolute inset-0">
                        <div className="absolute inset-y-0 left-1/3 w-px bg-white/20" />
                        <div className="absolute inset-y-0 left-2/3 w-px bg-white/20" />
                        <div className="absolute inset-x-0 top-1/3 h-px bg-white/20" />
                        <div className="absolute inset-x-0 top-2/3 h-px bg-white/20" />
                        <div className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-black/70 text-[11px] font-mono-tabular text-[#F5F5F7]">
                          {isRecording
                            ? `REC ${recordingSec.toFixed(1)}s / ${activeScene.duration}s`
                            : `${script.aspectRatio} · Chuẩn bị ${activeScene.duration}s`}
                        </div>
                      </div>
                    )}

                    {!cameraActive && (
                      <div className="p-6 text-center space-y-2 max-w-xs">
                        <Camera className="w-9 h-9 text-[#D4A359]/75 mx-auto" />
                        <div className="text-xs sm:text-sm font-semibold text-[#F5F5F7]">
                          Sẵn sàng quay Cảnh {activeScene.sceneNumber}
                        </div>
                        <p className="text-[11px] text-[#9CA3AF]">
                          Bật camera trực tiếp hoặc dùng camera điện thoại để quay đúng góc máy hướng dẫn bên trái.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {isProcessingClip && (
                  <div className="mt-2 text-xs text-[#D4A359]">
                    Đang xử lý đoạn video vừa quay...
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
              )}

              {/* Camera & File Capture Action Buttons */}
              <input
                ref={nativeFileInputRef}
                type="file"
                accept="video/*,image/*"
                capture="environment"
                onChange={handleNativeFileCapture}
                className="hidden"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={handleToggleCamera}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>
                      {capturedForActive ? 'Quay lại bằng Camera' : 'Bật Camera quay trực tiếp'}
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    {!isRecording ? (
                      <button
                        type="button"
                        onClick={handleStartRecording}
                        className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CircleDot className="w-4 h-4" />
                        <span>Bắt đầu quay ({activeScene.duration}s)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStopRecording}
                        className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F5F5F7] hover:bg-white text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current text-red-600" />
                        <span>Dừng quay ({recordingSec.toFixed(1)}s)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isRecording}
                      onClick={handleFlipCamera}
                      title="Đổi camera trước/sau"
                      aria-label="Đổi camera trước/sau"
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isRecording}
                      onClick={stopCameraStream}
                      title="Tắt camera"
                      aria-label="Tắt camera"
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => nativeFileInputRef.current?.click()}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#38BDF8]" />
                  <span>Mở Camera điện thoại / Chọn video</span>
                </button>
              </div>

              {capturedForActive && (
                <div className="flex items-center justify-between rounded-xl bg-[#10B981]/10 border border-[#10B981]/30 px-3 py-2 text-xs text-[#A7F3D0]">
                  <span>
                    Đã gắn clip cho Cảnh {activeScene.sceneNumber}:{' '}
                    <strong>{capturedForActive.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCapturedByScene((prev) => {
                        const next = { ...prev };
                        delete next[activeScene.sceneNumber];
                        return next;
                      });
                    }}
                    className="text-[11px] font-semibold text-[#9CA3AF] hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Gỡ clip</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-[#9CA3AF]">
            Đã gắn cảnh quay: <strong className="text-[#F5F5F7]">{capturedCount}</strong> /{' '}
            {script.sceneCount} cảnh (có thể quay tiếp hoặc bổ sung trong bước dựng).
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                onClose();
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1B1E25] border border-white/10 text-xs font-semibold text-[#E5E7EB] cursor-pointer"
            >
              Đóng
            </button>

            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                onCompleteWithCapturedMedia(script, capturedByScene);
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {capturedCount > 0
                  ? `Đưa ${capturedCount} cảnh vào dựng mẫu`
                  : 'Chuyển sang dựng mẫu này'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
