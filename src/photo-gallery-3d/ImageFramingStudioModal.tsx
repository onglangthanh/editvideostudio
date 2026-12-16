import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Columns2,
  Crop,
  Crosshair,
  Eye,
  Focus,
  Loader2,
  Maximize2,
  Move,
  Redo2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { resolvePreviewDimensions } from './canvasSizing';
import { createGalleryRenderEngine } from './engineFactory';
import {
  clampNum,
  computeFramedWindow,
  createDefaultPhotoFraming,
  hasCustomPhotoFraming,
  hasTemplateSpecificFraming,
  isWidePanoramaAspect,
  resolveEffectiveCardAspect,
  resolveEffectiveDisplayMode,
  resolvePhotoFraming,
  sanitizeCropRect,
  suggestFocalPointFromImageSource,
} from './framingMath';
import { detectSoftwareWebGL } from './Gallery3DEngine';
import {
  Gallery3DAspectRatio,
  Gallery3DConfig,
  Gallery3DTemplateDefinition,
  Gallery3DUploadedPhoto,
  IGalleryRenderEngine,
  PanoramaFramingStrategy,
  PhotoFramingConfig,
  PhotoFramingDisplayMode,
  PhotoFramingStore,
  PhotoPresentationWindow,
} from './types';

interface ImageFramingStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: Gallery3DTemplateDefinition;
  photos: Gallery3DUploadedPhoto[];
  initialPhotoId: string | null;
  config: Gallery3DConfig;
  onApplyFramings: (
    nextFramings: PhotoFramingStore,
    nextAspectRatio?: Gallery3DAspectRatio,
    nextCanvasMode?: 'preset' | 'custom'
  ) => void;
}

type StudioViewLayout = 'split' | 'canvas_2d' | 'camera_3d';
type PointerTool = 'pan' | 'focal';
type DragHandleKind =
  | 'none'
  | 'pan'
  | 'focal'
  | 'crop_nw'
  | 'crop_ne'
  | 'crop_sw'
  | 'crop_se'
  | 'crop_n'
  | 'crop_s'
  | 'crop_w'
  | 'crop_e'
  | 'crop_move';

interface SourcePreviewBuffer {
  photoId: string;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const DISPLAY_MODE_OPTIONS: Array<{ id: PhotoFramingDisplayMode; label: string; hint: string }> = [
  { id: 'auto', label: 'Theo mẫu', hint: 'Dùng chế độ tỉ lệ chung của mẫu' },
  { id: 'crop', label: 'Cắt (Crop)', hint: 'Chọn vùng cắt tự do & giữ chủ thể' },
  { id: 'fit', label: 'Fit (Toàn ảnh)', hint: 'Giữ trọn 100% ảnh, không cắt' },
  { id: 'fill', label: 'Fill (Đầy khung)', hint: 'Phủ kín khung theo điểm tập trung' },
  { id: 'pad_blur', label: 'Pad Nền Mờ', hint: 'Giữ nguyên tỉ lệ trên nền mờ dịu' },
  { id: 'pad_color', label: 'Pad Màu Viền', hint: 'Giữ nguyên tỉ lệ với viền màu' },
];

const PADDING_COLOR_SWATCHES = ['#0D0F14', '#050608', '#181410', '#101824', '#F5F5F7'];

function cloneStore(store?: PhotoFramingStore): PhotoFramingStore {
  const base: Record<string, PhotoFramingConfig> = {};
  const perTemplate: Record<string, Record<string, PhotoFramingConfig>> = {};
  if (store?.base) {
    for (const [k, v] of Object.entries(store.base)) {
      base[k] = { ...v, cropRect: { ...v.cropRect }, focalPoint: { ...v.focalPoint } };
    }
  }
  if (store?.perTemplate) {
    for (const [tpl, map] of Object.entries(store.perTemplate)) {
      perTemplate[tpl] = {};
      for (const [k, v] of Object.entries(map)) {
        perTemplate[tpl][k] = {
          ...v,
          cropRect: { ...v.cropRect },
          focalPoint: { ...v.focalPoint },
        };
      }
    }
  }
  return { base, perTemplate };
}

function renderFallbackGraphicCanvas(photo: Gallery3DUploadedPhoto, index: number): HTMLCanvasElement {
  const w = Math.max(120, Math.min(960, photo.width || 800));
  const h = Math.max(120, Math.round(w / Math.max(0.25, photo.aspectRatio || 1)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const hues = [34, 210, 148, 322, 224, 28];
  const hue = hues[index % hues.length];
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue}, 32%, 14%)`);
  g.addColorStop(0.55, `hsl(${hue}, 38%, 28%)`);
  g.addColorStop(1, `hsl(${hue}, 26%, 11%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(212,163,89,0.5)';
  ctx.lineWidth = Math.max(2, w * 0.006);
  ctx.strokeRect(w * 0.16, h * 0.18, w * 0.68, h * 0.64);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `700 ${Math.max(14, Math.round(Math.min(w, h) * 0.05))}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(photo.name, w * 0.08, h * 0.88);
  return c;
}

async function decodePhotoForEditorCanvas(
  photo: Gallery3DUploadedPhoto,
  index: number
): Promise<SourcePreviewBuffer> {
  const srcUrl = photo.posterUrl || photo.objectUrl;
  if (!photo.file && !srcUrl) {
    const c = renderFallbackGraphicCanvas(photo, index);
    return { photoId: photo.id, canvas: c, width: c.width, height: c.height };
  }

  try {
    let blob: Blob | null = null;
    if (photo.mediaType === 'video' && photo.posterUrl) {
      const res = await fetch(photo.posterUrl);
      if (res.ok) blob = await res.blob();
    } else if (photo.file && photo.mediaType !== 'video') {
      blob = photo.file;
    } else if (srcUrl) {
      const res = await fetch(srcUrl);
      if (res.ok) blob = await res.blob();
    }

    if (!blob) {
      const c = renderFallbackGraphicCanvas(photo, index);
      return { photoId: photo.id, canvas: c, width: c.width, height: c.height };
    }

    const bmp = await createImageBitmap(blob);
    try {
      const maxSide = 1280;
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(16, Math.round(bmp.width * scale));
      c.height = Math.max(16, Math.round(bmp.height * scale));
      const ctx = c.getContext('2d');
      ctx?.drawImage(bmp, 0, 0, c.width, c.height);
      return { photoId: photo.id, canvas: c, width: c.width, height: c.height };
    } finally {
      bmp.close();
    }
  } catch {
    const c = renderFallbackGraphicCanvas(photo, index);
    return { photoId: photo.id, canvas: c, width: c.width, height: c.height };
  }
}

export const ImageFramingStudioModal: React.FC<ImageFramingStudioModalProps> = ({
  isOpen,
  onClose,
  template,
  photos,
  initialPhotoId,
  config,
  onApplyFramings,
}) => {
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>(
    () => initialPhotoId || photos[0]?.id || ''
  );
  const [draftAspect, setDraftAspect] = useState<Gallery3DAspectRatio>(config.aspectRatio);
  const [draftCanvasMode, setDraftCanvasMode] = useState<'preset' | 'custom'>(config.canvasMode);
  const [draftStore, setDraftStore] = useState<PhotoFramingStore>(() =>
    cloneStore(config.photoFramings)
  );
  const [historyPast, setHistoryPast] = useState<PhotoFramingStore[]>([]);
  const [historyFuture, setHistoryFuture] = useState<PhotoFramingStore[]>([]);

  const [viewLayout, setViewLayout] = useState<StudioViewLayout>('split');
  const [pointerTool, setPointerTool] = useState<PointerTool>('pan');

  // 2D Interactive Canvas state
  const canvas2DRef = useRef<HTMLCanvasElement | null>(null);
  const [sourceBuffer, setSourceBuffer] = useState<SourcePreviewBuffer | null>(null);
  const [isLoadingSource, setIsLoadingSource] = useState(false);

  // Live 3D / Montage Inspection state
  const stage3DHostRef = useRef<HTMLDivElement | null>(null);
  const engine3DRef = useRef<IGalleryRenderEngine | null>(null);
  const [is3DPreparing, setIs3DPreparing] = useState(false);
  const [presWindow, setPresWindow] = useState<PhotoPresentationWindow | null>(null);
  const [inspectTimeSec, setInspectTimeSec] = useState(0);
  const [inspectYawDeg, setInspectYawDeg] = useState(0);
  const [inspectPitchDeg, setInspectPitchDeg] = useState(0);
  const [inspectZoom, setInspectZoom] = useState(1);

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const is3DTemplate = template.engineKind === 'threejs_3d';

  // Initialize cleanly whenever opened
  useEffect(() => {
    if (!isOpen) return;
    const validInitial =
      initialPhotoId && photos.some((p) => p.id === initialPhotoId)
        ? initialPhotoId
        : photos[0]?.id || '';
    setSelectedPhotoId(validInitial);
    setDraftAspect(config.aspectRatio);
    setDraftCanvasMode(config.canvasMode);
    setDraftStore(cloneStore(config.photoFramings));
    setHistoryPast([]);
    setHistoryFuture([]);
    setInspectYawDeg(0);
    setInspectPitchDeg(0);
    setInspectZoom(1);
  }, [isOpen, initialPhotoId, photos, config.aspectRatio, config.canvasMode, config.photoFramings]);

  const selectedPhoto = useMemo(
    () => photos.find((p) => p.id === selectedPhotoId) ?? photos[0] ?? null,
    [photos, selectedPhotoId]
  );

  const selectedPhotoIndex = useMemo(
    () => Math.max(0, photos.findIndex((p) => p.id === selectedPhoto?.id)),
    [photos, selectedPhoto]
  );

  const effectiveDraftConfig = useMemo<Gallery3DConfig>(
    () => ({
      ...config,
      aspectRatio: draftAspect,
      canvasMode: draftCanvasMode,
      activeTemplateId: template.id,
      photoFramings: draftStore,
    }),
    [config, draftAspect, draftCanvasMode, template.id, draftStore]
  );

  const currentFraming = useMemo(() => {
    if (!selectedPhoto) return null;
    return resolvePhotoFraming(selectedPhoto, draftStore, template.id);
  }, [selectedPhoto, draftStore, template.id]);

  const isTemplateOverrideActive = useMemo(() => {
    if (!selectedPhoto) return false;
    return hasTemplateSpecificFraming(selectedPhoto.id, draftStore, template.id);
  }, [selectedPhoto, draftStore, template.id]);

  // History-aware store mutation helper
  const commitStoreMutation = useCallback(
    (mutator: (prev: PhotoFramingStore) => PhotoFramingStore, recordHistory = true) => {
      setDraftStore((prev) => {
        const next = mutator(cloneStore(prev));
        if (recordHistory) {
          setHistoryPast((past) => [...past.slice(-29), cloneStore(prev)]);
          setHistoryFuture([]);
        }
        return next;
      });
    },
    []
  );

  const updateCurrentPhotoFraming = useCallback(
    (
      updater: (curr: PhotoFramingConfig) => PhotoFramingConfig,
      options?: { recordHistory?: boolean; forceTemplateScope?: boolean }
    ) => {
      if (!selectedPhoto) return;
      const record = options?.recordHistory ?? true;
      commitStoreMutation((prev) => {
        const useTplScope =
          options?.forceTemplateScope ??
          Boolean(prev.perTemplate[template.id]?.[selectedPhoto.id]);
        const current = resolvePhotoFraming(selectedPhoto, prev, template.id);
        const updated = updater({ ...current, cropRect: { ...current.cropRect }, focalPoint: { ...current.focalPoint } });

        if (useTplScope) {
          if (!prev.perTemplate[template.id]) prev.perTemplate[template.id] = {};
          prev.perTemplate[template.id][selectedPhoto.id] = updated;
        } else {
          prev.base[selectedPhoto.id] = updated;
        }
        return prev;
      }, record);
    },
    [selectedPhoto, template.id, commitStoreMutation]
  );

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const prevSnapshot = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [cloneStore(draftStore), ...f.slice(0, 29)]);
    setDraftStore(cloneStore(prevSnapshot));
  }, [historyPast, draftStore]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const nextSnapshot = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-29), cloneStore(draftStore)]);
    setDraftStore(cloneStore(nextSnapshot));
  }, [historyFuture, draftStore]);

  // Keyboard shortcuts for Undo / Redo inside studio
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleUndo, handleRedo]);

  // Decode selected photo into crisp 2D editor buffer
  useEffect(() => {
    if (!isOpen || !selectedPhoto) return;
    let cancelled = false;
    setIsLoadingSource(true);
    void decodePhotoForEditorCanvas(selectedPhoto, selectedPhotoIndex).then((buf) => {
      if (cancelled) return;
      setSourceBuffer(buf);
      setIsLoadingSource(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedPhoto, selectedPhotoIndex]);

  // Prepare live 3D / Montage inspection engine when studio opens or template/aspect changes
  const latestDraftConfigRef = useRef(effectiveDraftConfig);
  latestDraftConfigRef.current = effectiveDraftConfig;
  const selectedPhotoIdRef = useRef(selectedPhotoId);
  selectedPhotoIdRef.current = selectedPhotoId;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIs3DPreparing(true);

    const host = stage3DHostRef.current;
    if (host) host.replaceChildren();
    const prevEngine = engine3DRef.current;
    engine3DRef.current = null;
    if (prevEngine) prevEngine.dispose();

    const engine = createGalleryRenderEngine(template.id);
    engine3DRef.current = engine;

    const dims = resolvePreviewDimensions(latestDraftConfigRef.current, 780);
    const renderW = Math.max(120, dims.width);
    const renderH = Math.max(120, dims.height);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const ok = await engine.prepare(
            template.id,
            photos,
            latestDraftConfigRef.current,
            renderW,
            renderH,
            {
              highResTextures: false,
              forExport: false,
              pixelRatioOverride: isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5),
            }
          );
          if (cancelled) {
            engine.dispose();
            return;
          }
          if (ok && engine.available && engine.domElement && stage3DHostRef.current) {
            const canvas = engine.domElement;
            canvas.style.width = '100%';
            canvas.style.height = '100%';
            canvas.style.display = 'block';
            stage3DHostRef.current.replaceChildren(canvas);

            const win = engine.getPhotoPresentationWindow?.(selectedPhotoIdRef.current) ?? null;
            setPresWindow(win);
            const focusT = win?.focusTimeSec ?? 1.2;
            setInspectTimeSec(focusT);
            engine.renderAtTime(focusT, false, true);
          }
        } finally {
          if (!cancelled) setIs3DPreparing(false);
        }
      })();
    }, 35);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (stage3DHostRef.current) stage3DHostRef.current.replaceChildren();
      if (engine3DRef.current === engine) engine3DRef.current = null;
      engine.dispose();
    };
  }, [isOpen, template.id, draftAspect, draftCanvasMode, config.customWidth, config.customHeight, photos, isSoftwareGl]);

  // Jump 3D camera automatically whenever user selects a different photo in the list
  useEffect(() => {
    const engine = engine3DRef.current;
    if (!isOpen || !engine || !engine.available || is3DPreparing) return;
    const win = engine.getPhotoPresentationWindow?.(selectedPhotoId) ?? null;
    setPresWindow(win);
    const focusT = win?.focusTimeSec ?? 0;
    setInspectTimeSec(focusT);
    setInspectYawDeg(0);
    setInspectPitchDeg(0);
    setInspectZoom(1);
    engine.renderAtTime(focusT, false, true);
  }, [isOpen, selectedPhotoId, is3DPreparing]);

  // Hot-update ONLY the active photo texture/card geometry in live 3D / Montage preview (<2ms!)
  useEffect(() => {
    const engine = engine3DRef.current;
    if (!isOpen || !engine || !engine.available || is3DPreparing || !selectedPhoto) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        await engine.updateSinglePhotoFraming?.(selectedPhoto, latestDraftConfigRef.current);
        if (cancelled || !engine.available) return;
        if (
          engine.renderAtTimeWithInspection &&
          (Math.abs(inspectYawDeg) > 0.1 ||
            Math.abs(inspectPitchDeg) > 0.1 ||
            Math.abs(inspectZoom - 1) > 0.01)
        ) {
          engine.renderAtTimeWithInspection(
            inspectTimeSec,
            inspectYawDeg,
            inspectPitchDeg,
            inspectZoom
          );
        } else {
          engine.renderAtTime(inspectTimeSec, false, false);
        }
      })();
    }, 18);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    selectedPhoto,
    draftStore,
    inspectTimeSec,
    inspectYawDeg,
    inspectPitchDeg,
    inspectZoom,
    is3DPreparing,
  ]);

  // Geometry layout mapping for the 2D Interactive Canvas
  const get2DCanvasGeometry = useCallback(() => {
    const canvas = canvas2DRef.current;
    if (!canvas || !sourceBuffer) return null;
    const cw = canvas.width;
    const ch = canvas.height;
    const pad = 28;
    const availW = Math.max(40, cw - pad * 2);
    const availH = Math.max(40, ch - pad * 2);
    const imgAspect = sourceBuffer.width / Math.max(1, sourceBuffer.height);
    let drawW = availW;
    let drawH = drawW / imgAspect;
    if (drawH > availH) {
      drawH = availH;
      drawW = drawH * imgAspect;
    }
    const drawX = (cw - drawW) * 0.5;
    const drawY = (ch - drawH) * 0.5;
    return { cw, ch, drawX, drawY, drawW, drawH };
  }, [sourceBuffer]);

  // Paint the 2D Interactive Framing + Focal Point + Aperture Canvas
  useEffect(() => {
    const canvas = canvas2DRef.current;
    if (!canvas || !selectedPhoto || !currentFraming || !sourceBuffer) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(240, Math.round(rect.width * dpr));
    const targetH = Math.max(200, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    const geom = get2DCanvasGeometry();
    if (!ctx || !geom) return;

    const { cw, ch, drawX, drawY, drawW, drawH } = geom;

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#090A0E';
    ctx.fillRect(0, 0, cw, ch);

    // Subtle checker behind image area
    ctx.fillStyle = '#12151C';
    ctx.fillRect(drawX, drawY, drawW, drawH);

    // 1. Draw full source image dimmed as framing context
    ctx.save();
    ctx.globalAlpha = 0.36;
    ctx.drawImage(sourceBuffer.canvas, drawX, drawY, drawW, drawH);
    ctx.restore();

    // 2. Compute exact visible window on source photo using shared framingMath!
    const targetCardAspect = resolveEffectiveCardAspect(
      selectedPhoto,
      effectiveDraftConfig,
      template.id
    );
    const boxW = targetCardAspect >= 1 ? 1000 : Math.round(1000 * targetCardAspect);
    const boxH = targetCardAspect >= 1 ? Math.round(1000 / targetCardAspect) : 1000;
    const fw = computeFramedWindow(
      sourceBuffer.width,
      sourceBuffer.height,
      0,
      0,
      boxW,
      boxH,
      config.fitMode,
      currentFraming
    );

    const effMode = resolveEffectiveDisplayMode(currentFraming, config.fitMode);
    const apX = drawX + fw.sxNorm * drawW;
    const apY = drawY + fw.syNorm * drawH;
    const apW = fw.swNorm * drawW;
    const apH = fw.shNorm * drawH;

    // 3. Draw bright visible aperture area (preserving rotation cue cleanly inside)
    ctx.save();
    ctx.beginPath();
    ctx.rect(apX, apY, apW, apH);
    ctx.clip();
    if (Math.abs(currentFraming.rotationDeg) > 0.25) {
      const acx = apX + apW * 0.5;
      const acy = apY + apH * 0.5;
      ctx.translate(acx, acy);
      ctx.rotate((currentFraming.rotationDeg * Math.PI) / 180);
      ctx.translate(-acx, -acy);
    }
    ctx.drawImage(sourceBuffer.canvas, drawX, drawY, drawW, drawH);
    ctx.restore();

    // 4. Rule-of-thirds guides inside visible aperture
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = Math.max(1, dpr * 0.8);
    for (let k = 1; k <= 2; k += 1) {
      const lx = apX + (apW * k) / 3;
      const ly = apY + (apH * k) / 3;
      ctx.beginPath();
      ctx.moveTo(lx, apY);
      ctx.lineTo(lx, apY + apH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(apX, ly);
      ctx.lineTo(apX + apW, ly);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Draw Crop Box outline + interactive handles (shown directly for cropRect adjustments)
    const cr = sanitizeCropRect(currentFraming.cropRect);
    const crX = drawX + cr.x * drawW;
    const crY = drawY + cr.y * drawH;
    const crW = cr.width * drawW;
    const crH = cr.height * drawH;

    if (effMode === 'crop') {
      ctx.save();
      ctx.strokeStyle = '#D4A359';
      ctx.lineWidth = 2 * dpr;
      ctx.strokeRect(crX, crY, crW, crH);

      const handleSize = 8 * dpr;
      const handles = [
        [crX, crY],
        [crX + crW * 0.5, crY],
        [crX + crW, crY],
        [crX + crW, crY + crH * 0.5],
        [crX + crW, crY + crH],
        [crX + crW * 0.5, crY + crH],
        [crX, crY + crH],
        [crX, crY + crH * 0.5],
      ];
      for (const [hx, hy] of handles) {
        ctx.fillStyle = '#D4A359';
        ctx.fillRect(hx - handleSize * 0.5, hy - handleSize * 0.5, handleSize, handleSize);
        ctx.strokeStyle = '#0B0C0E';
        ctx.lineWidth = 1.2 * dpr;
        ctx.strokeRect(hx - handleSize * 0.5, hy - handleSize * 0.5, handleSize, handleSize);
      }
      ctx.restore();
    } else {
      // Draw aperture frame border cleanly
      ctx.save();
      ctx.strokeStyle = '#D4A359';
      ctx.lineWidth = 1.8 * dpr;
      ctx.strokeRect(apX, apY, apW, apH);
      // Corner brackets
      const b = Math.min(18 * dpr, Math.min(apW, apH) * 0.25);
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.moveTo(apX, apY + b);
      ctx.lineTo(apX, apY);
      ctx.lineTo(apX + b, apY);
      ctx.moveTo(apX + apW - b, apY);
      ctx.lineTo(apX + apW, apY);
      ctx.lineTo(apX + apW, apY + b);
      ctx.moveTo(apX, apY + apH - b);
      ctx.lineTo(apX, apY + apH);
      ctx.lineTo(apX + b, apY + apH);
      ctx.moveTo(apX + apW - b, apY + apH);
      ctx.lineTo(apX + apW, apY + apH);
      ctx.lineTo(apX + apW, apY + apH - b);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Draw Focal Point crosshair marker
    const fpX = drawX + currentFraming.focalPoint.x * drawW;
    const fpY = drawY + currentFraming.focalPoint.y * drawH;
    const ringR = 12 * dpr;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 6 * dpr;
    ctx.strokeStyle = '#FDE09E';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.arc(fpX, fpY, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#D4A359';
    ctx.beginPath();
    ctx.arc(fpX, fpY, 4 * dpr, 0, Math.PI * 2);
    ctx.fill();

    // Outer crosshair ticks
    ctx.beginPath();
    ctx.moveTo(fpX - ringR - 5 * dpr, fpY);
    ctx.lineTo(fpX - ringR + 3 * dpr, fpY);
    ctx.moveTo(fpX + ringR - 3 * dpr, fpY);
    ctx.lineTo(fpX + ringR + 5 * dpr, fpY);
    ctx.moveTo(fpX, fpY - ringR - 5 * dpr);
    ctx.lineTo(fpX, fpY - ringR + 3 * dpr);
    ctx.moveTo(fpX, fpY + ringR - 3 * dpr);
    ctx.lineTo(fpX, fpY + ringR + 5 * dpr);
    ctx.stroke();
    ctx.restore();
  }, [
    selectedPhoto,
    currentFraming,
    sourceBuffer,
    effectiveDraftConfig,
    template.id,
    config.fitMode,
    get2DCanvasGeometry,
    viewLayout,
  ]);

  // 2D Mouse Pointer Interaction (Crop handles, Drag Pan, Click-to-Set Focal Point, Wheel Zoom)
  const dragRef = useRef<{
    kind: DragHandleKind;
    startClientX: number;
    startClientY: number;
    startSnapshot: PhotoFramingStore;
    initialFraming: PhotoFramingConfig;
  } | null>(null);

  const clientToCanvasCoords = useCallback((clientX: number, clientY: number) => {
    const canvas = canvas2DRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }, []);

  const hitTestHandle = useCallback(
    (cx: number, cy: number): DragHandleKind => {
      const geom = get2DCanvasGeometry();
      if (!geom || !currentFraming) return 'pan';
      const { drawX, drawY, drawW, drawH } = geom;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const tol = 14 * dpr;

      const fpX = drawX + currentFraming.focalPoint.x * drawW;
      const fpY = drawY + currentFraming.focalPoint.y * drawH;
      if (pointerTool === 'focal' || Math.hypot(cx - fpX, cy - fpY) <= tol) {
        return 'focal';
      }

      const effMode = resolveEffectiveDisplayMode(currentFraming, config.fitMode);
      if (effMode === 'crop') {
        const cr = sanitizeCropRect(currentFraming.cropRect);
        const x0 = drawX + cr.x * drawW;
        const y0 = drawY + cr.y * drawH;
        const x1 = x0 + cr.width * drawW;
        const y1 = y0 + cr.height * drawH;
        const xm = (x0 + x1) * 0.5;
        const ym = (y0 + y1) * 0.5;

        if (Math.hypot(cx - x0, cy - y0) <= tol) return 'crop_nw';
        if (Math.hypot(cx - x1, cy - y0) <= tol) return 'crop_ne';
        if (Math.hypot(cx - x0, cy - y1) <= tol) return 'crop_sw';
        if (Math.hypot(cx - x1, cy - y1) <= tol) return 'crop_se';
        if (Math.hypot(cx - xm, cy - y0) <= tol) return 'crop_n';
        if (Math.hypot(cx - xm, cy - y1) <= tol) return 'crop_s';
        if (Math.hypot(cx - x0, cy - ym) <= tol) return 'crop_w';
        if (Math.hypot(cx - x1, cy - ym) <= tol) return 'crop_e';

        if (currentFraming.zoom <= 1.01 && cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) {
          return 'crop_move';
        }
      }

      return 'pan';
    },
    [get2DCanvasGeometry, currentFraming, pointerTool, config.fitMode]
  );

  const handle2DPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!currentFraming || !selectedPhoto) return;
    const pt = clientToCanvasCoords(e.clientX, e.clientY);
    const geom = get2DCanvasGeometry();
    if (!pt || !geom) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const kind: DragHandleKind = e.altKey ? 'focal' : hitTestHandle(pt.x, pt.y);
    const snapshot = cloneStore(draftStore);

    if (kind === 'focal') {
      const nx = clampNum((pt.x - geom.drawX) / Math.max(1, geom.drawW), 0.02, 0.98);
      const ny = clampNum((pt.y - geom.drawY) / Math.max(1, geom.drawH), 0.02, 0.98);
      updateCurrentPhotoFraming(
        (c) => ({ ...c, focalPoint: { x: nx, y: ny }, focalAutoSuggested: false }),
        { recordHistory: false }
      );
    }

    dragRef.current = {
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startSnapshot: snapshot,
      initialFraming: {
        ...currentFraming,
        cropRect: { ...currentFraming.cropRect },
        focalPoint: { ...currentFraming.focalPoint },
      },
    };
  };

  const handle2DPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || !selectedPhoto) return;
    const geom = get2DCanvasGeometry();
    const canvas = canvas2DRef.current;
    if (!geom || !canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    const dxNorm = ((e.clientX - drag.startClientX) * scaleX) / Math.max(1, geom.drawW);
    const dyNorm = ((e.clientY - drag.startClientY) * scaleY) / Math.max(1, geom.drawH);

    if (drag.kind === 'focal') {
      const pt = clientToCanvasCoords(e.clientX, e.clientY);
      if (!pt) return;
      const nx = clampNum((pt.x - geom.drawX) / Math.max(1, geom.drawW), 0.02, 0.98);
      const ny = clampNum((pt.y - geom.drawY) / Math.max(1, geom.drawH), 0.02, 0.98);
      updateCurrentPhotoFraming(
        (c) => ({ ...c, focalPoint: { x: nx, y: ny }, focalAutoSuggested: false }),
        { recordHistory: false }
      );
      return;
    }

    if (drag.kind === 'pan') {
      const nextPanX = clampNum(drag.initialFraming.panX + dxNorm * 2.1, -1, 1);
      const nextPanY = clampNum(drag.initialFraming.panY + dyNorm * 2.1, -1, 1);
      updateCurrentPhotoFraming(
        (c) => ({ ...c, panX: nextPanX, panY: nextPanY }),
        { recordHistory: false }
      );
      return;
    }

    // Crop box move / resize
    const cr = drag.initialFraming.cropRect;
    let x0 = cr.x;
    let y0 = cr.y;
    let x1 = cr.x + cr.width;
    let y1 = cr.y + cr.height;
    const minSpan = 0.08;

    if (drag.kind === 'crop_move') {
      const shiftX = clampNum(dxNorm, -x0, 1 - x1);
      const shiftY = clampNum(dyNorm, -y0, 1 - y1);
      x0 += shiftX;
      x1 += shiftX;
      y0 += shiftY;
      y1 += shiftY;
    } else {
      if (drag.kind.includes('w')) x0 = clampNum(cr.x + dxNorm, 0, x1 - minSpan);
      if (drag.kind.includes('e')) x1 = clampNum(cr.x + cr.width + dxNorm, x0 + minSpan, 1);
      if (drag.kind.includes('n')) y0 = clampNum(cr.y + dyNorm, 0, y1 - minSpan);
      if (drag.kind.includes('s')) y1 = clampNum(cr.y + cr.height + dyNorm, y0 + minSpan, 1);
    }

    updateCurrentPhotoFraming(
      (c) => ({
        ...c,
        displayMode: 'crop',
        cropRect: {
          x: x0,
          y: y0,
          width: Math.max(minSpan, x1 - x0),
          height: Math.max(minSpan, y1 - y0),
        },
      }),
      { recordHistory: false }
    );
  };

  const handle2DPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setHistoryPast((p) => [...p.slice(-29), drag.startSnapshot]);
    setHistoryFuture([]);
  };

  const handle2DWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    updateCurrentPhotoFraming((c) => ({
      ...c,
      zoom: Number(clampNum(c.zoom + delta, 1.0, 3.0).toFixed(2)),
    }));
  };

  // 3D Preview Orbit Drag Handler
  const orbitDragRef = useRef<{
    x: number;
    y: number;
    yaw: number;
    pitch: number;
  } | null>(null);

  const handle3DPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!is3DTemplate) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    orbitDragRef.current = {
      x: e.clientX,
      y: e.clientY,
      yaw: inspectYawDeg,
      pitch: inspectPitchDeg,
    };
  };

  const handle3DPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = orbitDragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    setInspectYawDeg(clampNum(d.yaw + dx * 0.25, -45, 45));
    setInspectPitchDeg(clampNum(d.pitch - dy * 0.2, -30, 30));
  };

  const handle3DPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!orbitDragRef.current) return;
    orbitDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleSuggestFocal = () => {
    if (!sourceBuffer) return;
    const suggested = suggestFocalPointFromImageSource(
      sourceBuffer.canvas,
      sourceBuffer.width,
      sourceBuffer.height
    );
    updateCurrentPhotoFraming((c) => ({
      ...c,
      focalPoint: suggested,
      focalAutoSuggested: true,
    }));
  };

  const handleCropAspectPreset = (targetRatio: number | null) => {
    if (!selectedPhoto) return;
    if (targetRatio === null) {
      updateCurrentPhotoFraming((c) => ({
        ...c,
        displayMode: 'crop',
        cropRect: { x: 0, y: 0, width: 1, height: 1 },
      }));
      return;
    }
    const srcAspect = selectedPhoto.aspectRatio || 1;
    let cw = 1;
    let ch = 1;
    if (srcAspect > targetRatio) {
      ch = 1;
      cw = clampNum(targetRatio / srcAspect, 0.12, 1);
    } else {
      cw = 1;
      ch = clampNum(srcAspect / targetRatio, 0.12, 1);
    }
    updateCurrentPhotoFraming((c) => {
      const x = clampNum(c.focalPoint.x - cw * 0.5, 0, Math.max(0, 1 - cw));
      const y = clampNum(c.focalPoint.y - ch * 0.5, 0, Math.max(0, 1 - ch));
      return {
        ...c,
        displayMode: 'crop',
        cropRect: { x, y, width: cw, height: ch },
      };
    });
  };

  const handleToggleTemplateScope = (templateOnly: boolean) => {
    if (!selectedPhoto) return;
    commitStoreMutation((prev) => {
      const curr = resolvePhotoFraming(selectedPhoto, prev, template.id);
      if (templateOnly) {
        if (!prev.perTemplate[template.id]) prev.perTemplate[template.id] = {};
        prev.perTemplate[template.id][selectedPhoto.id] = {
          ...curr,
          cropRect: { ...curr.cropRect },
          focalPoint: { ...curr.focalPoint },
        };
      } else {
        if (prev.perTemplate[template.id]) {
          delete prev.perTemplate[template.id][selectedPhoto.id];
        }
        prev.base[selectedPhoto.id] = {
          ...curr,
          cropRect: { ...curr.cropRect },
          focalPoint: { ...curr.focalPoint },
        };
      }
      return prev;
    });
  };

  const handleResetPhoto = () => {
    if (!selectedPhoto) return;
    const def = createDefaultPhotoFraming(selectedPhoto);
    commitStoreMutation((prev) => {
      delete prev.base[selectedPhoto.id];
      if (prev.perTemplate[template.id]) {
        delete prev.perTemplate[template.id][selectedPhoto.id];
      }
      return { ...prev, base: { ...prev.base, [selectedPhoto.id]: def } };
    });
  };

  if (!isOpen) return null;

  const isSelectedPanorama = selectedPhoto ? isWidePanoramaAspect(selectedPhoto.aspectRatio) : false;

  return (
    <div className="fixed inset-0 z-50 bg-[#07080C]/95 backdrop-blur-md flex flex-col text-[#F5F5F7]">
      {/* Studio Top Bar */}
      <header className="px-4 sm:px-5 py-2.5 border-b border-white/[0.08] bg-[#101218] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/40 flex items-center justify-center shrink-0">
            <Crop className="w-4 h-4 text-[#D4A359]" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#F5F5F7] truncate">
              Image Framing Studio
            </div>
            <div className="text-[11px] text-[#9CA3AF] truncate">
              {template.code} · {template.name} · Tùy chỉnh từng ảnh độc lập
            </div>
          </div>
        </div>

        {/* Center View Mode + Aspect Tester */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08]">
            {(
              [
                { id: 'split', label: '2D + 3D Song song', Icon: Columns2 },
                { id: 'canvas_2d', label: '2D Căn khung', Icon: Crop },
                { id: 'camera_3d', label: '3D Camera', Icon: Eye },
              ] as Array<{ id: StudioViewLayout; label: string; Icon: React.FC<{ className?: string }> }>
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewLayout(id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewLayout === id
                    ? 'bg-[#D4A359] text-[#0B0C0E]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08]">
            {(['16:9', '9:16', '1:1'] as Gallery3DAspectRatio[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setDraftCanvasMode('preset');
                  setDraftAspect(r);
                }}
                title={`Kiểm tra tỉ lệ xuất ${r}`}
                className={`px-2 py-1 rounded-md text-[11px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                  draftCanvasMode === 'preset' && draftAspect === r
                    ? 'bg-white/[0.16] text-[#FDE09E]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDraftCanvasMode('custom')}
              title={`Kiểm tra kích thước tùy biến ${config.customWidth}×${config.customHeight}`}
              className={`px-2 py-1 rounded-md text-[11px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                draftCanvasMode === 'custom'
                  ? 'bg-white/[0.16] text-[#FDE09E]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {config.customWidth}×{config.customHeight}
            </button>
          </div>
        </div>

        {/* Undo / Redo / Apply / Close */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            title="Hoàn tác (Ctrl+Z)"
            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-30 border border-white/[0.08] flex items-center justify-center text-[#D1D5DB] cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            title="Làm lại (Ctrl+Y)"
            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-30 border border-white/[0.08] flex items-center justify-center text-[#D1D5DB] cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              onApplyFramings(cloneStore(draftStore), draftAspect, draftCanvasMode);
              onClose();
            }}
            className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Áp dụng vào Gallery</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-[#D1D5DB] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Column Studio Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {/* Left: Independent Photo Selector List */}
        <aside className="w-full lg:w-[235px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#0D0F14] flex flex-col min-h-0">
          <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-semibold text-[#9CA3AF]">
            <span>Danh sách ({photos.length} tệp)</span>
            <span className="text-[#D4A359] font-mono-tabular">#{selectedPhotoIndex + 1}</span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5 max-h-48 lg:max-h-none">
            {photos.map((p, idx) => {
              const active = p.id === selectedPhoto?.id;
              const customized = hasCustomPhotoFraming(p.id, draftStore, template.id);
              const tplOnly = hasTemplateSpecificFraming(p.id, draftStore, template.id);
              const isPano = isWidePanoramaAspect(p.aspectRatio);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPhotoId(p.id)}
                  className={`w-full p-2 rounded-xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D4A359]/14 border-[#D4A359]'
                      : 'bg-[#14171F] border-white/[0.06] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-black shrink-0 flex items-center justify-center relative">
                    {p.posterUrl || p.objectUrl ? (
                      <img
                        src={p.posterUrl || p.objectUrl}
                        alt={p.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[10px] font-mono text-[#D4A359]">#{idx + 1}</span>
                    )}
                    {customized && (
                      <span
                        title={tplOnly ? `Riêng cho mẫu ${template.code}` : 'Đã căn khung'}
                        className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#D4A359] ring-2 ring-black"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-[#F5F5F7] truncate">
                      {idx + 1}. {p.name}
                    </div>
                    <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                      {p.width}×{p.height}
                      {isPano ? ' · Panorama' : ''}
                    </div>
                    {tplOnly && (
                      <div className="text-[10px] text-[#E8C587]">Riêng {template.code}</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Stage: 2D Framing Editor & Live 3D Camera Preview */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#08090D] p-3 gap-3 overflow-hidden">
          <div
            className={`flex-1 min-h-0 grid gap-3 ${
              viewLayout === 'split'
                ? 'grid-cols-1 xl:grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            {/* 2D Interactive Framing Canvas */}
            {viewLayout !== 'camera_3d' && (
              <div className="flex flex-col rounded-xl bg-[#0F1117] border border-white/[0.08] overflow-hidden min-h-[260px]">
                <div className="px-3 py-2 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPointerTool('pan')}
                      className={`px-2 py-1 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer ${
                        pointerTool === 'pan'
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-white/[0.06] text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      <Move className="w-3 h-3" />
                      <span>Kéo Pan / Cắt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPointerTool('focal')}
                      className={`px-2 py-1 rounded-md font-medium inline-flex items-center gap-1 cursor-pointer ${
                        pointerTool === 'focal'
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-white/[0.06] text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Chọn Focal Point</span>
                    </button>
                  </div>

                  <span className="text-[#9CA3AF] hidden sm:inline">
                    Cuộn chuột để Zoom · Alt+Click để đặt điểm tập trung
                  </span>
                </div>

                <div className="relative flex-1 min-h-0">
                  <canvas
                    ref={canvas2DRef}
                    onPointerDown={handle2DPointerDown}
                    onPointerMove={handle2DPointerMove}
                    onPointerUp={handle2DPointerUp}
                    onWheel={handle2DWheel}
                    className={`w-full h-full block touch-none ${
                      pointerTool === 'focal' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                    }`}
                  />
                  {isLoadingSource && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-[#D4A359] animate-spin" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Live 3D Panel / Montage Camera Inspection Stage */}
            {viewLayout !== 'canvas_2d' && (
              <div className="flex flex-col rounded-xl bg-[#0F1117] border border-white/[0.08] overflow-hidden min-h-[260px]">
                <div className="px-3 py-2 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#E5E7EB]">
                    <Camera className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>
                      Xem trực tiếp trên Panel {is3DTemplate ? '3D' : 'Montage'} ({template.code} ·{' '}
                      {draftCanvasMode === 'custom'
                        ? `${config.customWidth}×${config.customHeight}`
                        : draftAspect}
                      )
                    </span>
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      if (presWindow) setInspectTimeSec(presWindow.focusTimeSec);
                      setInspectYawDeg(0);
                      setInspectPitchDeg(0);
                      setInspectZoom(1);
                    }}
                    className="px-2 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.13] text-[#E8C587] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Focus className="w-3 h-3" />
                    <span>Góc camera chính</span>
                  </button>
                </div>

                <div className="relative flex-1 min-h-0 bg-[#050609] flex items-center justify-center p-2">
                  <div
                    onPointerDown={handle3DPointerDown}
                    onPointerMove={handle3DPointerMove}
                    onPointerUp={handle3DPointerUp}
                    style={{
                      aspectRatio: (() => {
                        const ps = resolvePreviewDimensions(effectiveDraftConfig, 640);
                        return `${ps.width} / ${ps.height}`;
                      })(),
                    }}
                    className={`relative overflow-hidden rounded-lg border border-white/[0.1] bg-black ${(() => {
                      const ps = resolvePreviewDimensions(effectiveDraftConfig, 640);
                      const asp = ps.width / Math.max(1, ps.height);
                      return asp < 0.9
                        ? 'h-full max-h-[380px] max-w-full'
                        : asp <= 1.15
                        ? 'h-full max-h-[360px] max-w-full'
                        : 'w-full max-w-[640px]';
                    })()} ${is3DTemplate ? 'cursor-move' : ''}`}
                  >
                    <div ref={stage3DHostRef} className="w-full h-full" />
                    {is3DPreparing && (
                      <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-1.5 text-xs text-[#D1D5DB]">
                        <Loader2 className="w-5 h-5 text-[#D4A359] animate-spin" />
                        <span>Đang dựng panel 3D thực tế...</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Camera Timing & 3D Angle Inspection Bar */}
                <div className="px-3 py-2 border-t border-white/[0.06] bg-[#13161E] flex flex-wrap items-center gap-3 text-[11px]">
                  <div className="flex-1 min-w-[140px] flex items-center gap-2">
                    <span className="text-[#9CA3AF] shrink-0">Khoảnh khắc camera:</span>
                    <input
                      type="range"
                      min={0}
                      max={config.totalDurationSec}
                      step={0.05}
                      value={inspectTimeSec}
                      onChange={(e) => setInspectTimeSec(parseFloat(e.target.value))}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                    <span className="font-mono-tabular text-[#D4A359] shrink-0">
                      {inspectTimeSec.toFixed(1)}s
                    </span>
                  </div>

                  {is3DTemplate && (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[#9CA3AF]">Thu phóng kiểm tra:</span>
                      <input
                        type="range"
                        min={0.7}
                        max={1.8}
                        step={0.05}
                        value={inspectZoom}
                        onChange={(e) => setInspectZoom(parseFloat(e.target.value))}
                        className="w-20 accent-[#D4A359] cursor-pointer"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Right Column: Precision Controls */}
        {currentFraming && selectedPhoto && (
          <aside className="w-full lg:w-[300px] xl:w-[320px] shrink-0 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#101218] overflow-y-auto p-3.5 space-y-4">
            {/* Global vs Per-Template Framing Scope */}
            <div className="rounded-xl bg-[#151821] border border-white/[0.08] p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-[#D1D5DB]">
                Phạm vi lưu thiết lập ảnh #{selectedPhotoIndex + 1}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleToggleTemplateScope(false)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border cursor-pointer ${
                    !isTemplateOverrideActive
                      ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                      : 'bg-[#101218] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  Dùng mọi mẫu
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleTemplateScope(true)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border cursor-pointer ${
                    isTemplateOverrideActive
                      ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                      : 'bg-[#101218] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  Riêng mẫu {template.code}
                </button>
              </div>
            </div>

            {/* Display Mode */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#D1D5DB]">
                Chế độ hiển thị khung
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {DISPLAY_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.hint}
                    onClick={() =>
                      updateCurrentPhotoFraming((c) => ({ ...c, displayMode: opt.id }))
                    }
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium text-left transition-colors cursor-pointer ${
                      currentFraming.displayMode === opt.id
                        ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#FDE09E]'
                        : 'bg-[#151821] border-white/[0.07] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {currentFraming.displayMode === 'pad_color' && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[#9CA3AF]">Màu viền lót:</span>
                  <div className="flex items-center gap-1.5">
                    {PADDING_COLOR_SWATCHES.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() =>
                          updateCurrentPhotoFraming((c) => ({ ...c, paddingColor: col }))
                        }
                        style={{ backgroundColor: col }}
                        className={`w-5 h-5 rounded-md border cursor-pointer ${
                          currentFraming.paddingColor === col
                            ? 'border-[#D4A359] ring-1 ring-[#D4A359]'
                            : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Panorama Dedicated Strategy */}
            {isSelectedPanorama && (
              <div className="rounded-xl bg-[#D4A359]/10 border border-[#D4A359]/35 p-2.5 space-y-1.5">
                <div className="text-[11px] font-semibold text-[#FDE09E] inline-flex items-center gap-1.5">
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Phát hiện ảnh Panorama ({selectedPhoto.aspectRatio.toFixed(2)}:1)</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'preserve_wide', label: 'Giữ toàn cảnh rộng' },
                      { id: 'focus_region', label: 'Cận vùng Focal' },
                    ] as Array<{ id: PanoramaFramingStrategy; label: string }>
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        updateCurrentPhotoFraming((c) => ({
                          ...c,
                          panoramaStrategy: st.id,
                          displayMode: st.id === 'preserve_wide' ? 'fit' : 'fill',
                        }))
                      }
                      className={`py-1 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        currentFraming.panoramaStrategy === st.id
                          ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                          : 'bg-[#101218] border-white/[0.1] text-[#D1D5DB]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Crop Ratio Presets */}
            <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
              <div className="text-xs font-semibold text-[#D1D5DB]">
                Tỉ lệ khung cắt (Crop Preset)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { label: 'Gốc', ratio: null },
                  { label: '16:9', ratio: 16 / 9 },
                  { label: '4:3', ratio: 4 / 3 },
                  { label: '1:1', ratio: 1 },
                  { label: '3:4', ratio: 3 / 4 },
                  { label: '9:16', ratio: 9 / 16 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleCropAspectPreset(preset.ratio)}
                    className="py-1 rounded-md bg-[#161922] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-mono-tabular text-[#D1D5DB] cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Zoom, Pan, Rotation Sliders */}
            <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Phóng to / Thu nhỏ (Zoom)</span>
                  <span className="font-mono-tabular text-[#D4A359]">
                    {currentFraming.zoom.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={3.0}
                  step={0.02}
                  value={currentFraming.zoom}
                  onChange={(e) =>
                    updateCurrentPhotoFraming((c) => ({
                      ...c,
                      zoom: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Dịch ngang (Pan X)</span>
                  <span className="font-mono-tabular text-[#E5E7EB]">
                    {Math.round(currentFraming.panX * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.02}
                  value={currentFraming.panX}
                  onChange={(e) =>
                    updateCurrentPhotoFraming((c) => ({
                      ...c,
                      panX: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Dịch dọc (Pan Y)</span>
                  <span className="font-mono-tabular text-[#E5E7EB]">
                    {Math.round(currentFraming.panY * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.02}
                  value={currentFraming.panY}
                  onChange={(e) =>
                    updateCurrentPhotoFraming((c) => ({
                      ...c,
                      panY: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Xoay ảnh (Rotation)</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrentPhotoFraming((c) => ({
                          ...c,
                          rotationDeg: clampNum(c.rotationDeg - 90, -180, 180),
                        }))
                      }
                      title="Xoay -90°"
                      className="px-1.5 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-[10px] text-[#D1D5DB] cursor-pointer"
                    >
                      -90°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrentPhotoFraming((c) => ({
                          ...c,
                          rotationDeg: clampNum(c.rotationDeg + 90, -180, 180),
                        }))
                      }
                      title="Xoay +90°"
                      className="px-1.5 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-[10px] text-[#D1D5DB] cursor-pointer inline-flex items-center gap-0.5"
                    >
                      <RotateCw className="w-2.5 h-2.5" />
                      +90°
                    </button>
                    <span className="font-mono-tabular text-[#D4A359] ml-1">
                      {currentFraming.rotationDeg}°
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={clampNum(currentFraming.rotationDeg, -45, 45)}
                  onChange={(e) =>
                    updateCurrentPhotoFraming((c) => ({
                      ...c,
                      rotationDeg: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </div>
            </div>

            {/* Focal Point Controls */}
            <div className="rounded-xl bg-[#151821] border border-white/[0.08] p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F5F5F7] inline-flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Focal Point (Chủ thể)</span>
                </span>
                <span className="text-[11px] font-mono-tabular text-[#D4A359]">
                  {Math.round(currentFraming.focalPoint.x * 100)}%,{' '}
                  {Math.round(currentFraming.focalPoint.y * 100)}%
                </span>
              </div>
              <p className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
                Khi đổi sang khung 9:16, 1:1 hoặc khi camera lướt qua, hệ thống ưu tiên giữ chủ
                thể tại điểm này luôn trong vùng hiển thị.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleSuggestFocal}
                  className="py-1.5 px-2 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[11px] font-semibold text-[#FDE09E] inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Gợi ý chủ thể</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateCurrentPhotoFraming((c) => ({
                      ...c,
                      focalPoint: { x: 0.5, y: 0.45 },
                      focalAutoSuggested: false,
                    }))
                  }
                  className="py-1.5 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-[#D1D5DB] cursor-pointer"
                >
                  Đặt giữa ảnh
                </button>
              </div>
            </div>

            {/* Reset Single Photo */}
            <div className="pt-2 border-t border-white/[0.07]">
              <button
                type="button"
                onClick={handleResetPhoto}
                className="w-full py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-[#D1D5DB] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Khôi phục khung ảnh này</span>
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
