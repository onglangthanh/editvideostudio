import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Clock,
  Crown,
  Layers,
  Lock,
  Palette,
  Type,
  X,
} from 'lucide-react';
import {
  repoGetTitleTemplateAccessConfig,
  repoListTitleTemplates,
} from '../template-studio/templateRepository';
import { cloneLowerThirdConfig } from '../template-admin/lowerThirdPresets';
import { VisualFontPicker } from '../template-admin/VisualFontPicker';
import { TextEffectsEditor } from '../components/TextEffectsEditor';
import { TitleAnimationPicker } from '../components/TitleAnimationPicker';
import {
  BrandKitConfig,
  LowerThirdConfig,
  TextClip,
  TextPresetId,
  TextShadowConfig,
  TextStrokeLayer,
  TitleAnimationConfig,
} from '../types/studio';
import {
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
  TitleTemplateTier,
} from '../types/template';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import {
  renderTextClipToCanvas,
  scaleLowerThirdConfig,
  subscribeLowerThirdImageLoad,
} from '../utils/canvasOverlayRenderer';
import {
  cloneTextShadow,
  cloneTextStrokes,
} from '../utils/textEffectRenderer';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { clamp, formatTimecode, roundTime } from '../utils/timecode';
import { syncCaptionWordsWithText } from '../auto-captions/subtitleGenerator';

export type QuickTextModalMode = 'basic' | 'title_template';

interface QuickTextModalProps {
  isOpen: boolean;
  editingClip: TextClip | null;
  initialModalMode?: QuickTextModalMode;
  playheadTime: number;
  brandKit: BrandKitConfig;
  onClose: () => void;
  onInsertTextClip: (preset: Partial<TextClip> & { presetId?: TextPresetId }) => void;
  onUpdateTextClip: (
    clipId: string,
    patch: Partial<TextClip>,
    recordHistory?: boolean
  ) => void;
  onLivePreviewClip?: (
    clipId: string,
    patch: Partial<TextClip>,
    recordHistory?: boolean
  ) => void;
}

type ModalMode = QuickTextModalMode;

const MiniTitleTemplateCanvas: React.FC<{
  tpl: TitleDesignTemplate;
  overrideLowerThird?: LowerThirdConfig | null;
}> = ({ tpl, overrideLowerThird }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const u1 = subscribeLowerThirdImageLoad(() => setTick((v) => v + 1));
    const u2 = subscribeBrandFonts(() => setTick((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#161922');
    grad.addColorStop(1, '#0B0C0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const tc = tpl.textConfig;
    const lt = overrideLowerThird ?? tc.lowerThird;
    const previewClip: TextClip = {
      id: `preview_${tpl.id}`,
      trackId: 'track_text',
      type: 'text',
      name: tpl.name,
      startTime: 0,
      duration: tpl.duration ?? 4.5,
      inPoint: 0,
      outPoint: tpl.duration ?? 4.5,
      presetId: 'custom',
      text: lt ? lt.lines.map((l) => l.text).join('\n') : tc.text,
      fontFamily: tc.fontFamily,
      fontSize: tc.fontSize,
      fontWeight: tc.fontWeight,
      color: tc.color,
      textAlign: 'center',
      x: 50,
      y: 50,
      maxWidthPercent: 92,
      backgroundColor: tc.backgroundColor,
      backgroundOpacity: tc.backgroundOpacity,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      strokes: tc.strokes,
      textShadow: tc.textShadow,
      lowerThird: lt,
    };

    renderTextClipToCanvas(ctx, previewClip, W, H, 1);
  }, [tpl, overrideLowerThird, tick]);

  return (
    <canvas
      ref={canvasRef}
      width={640}
      height={220}
      className="w-full h-[92px] object-contain rounded-lg bg-[#0B0C0E] border border-white/8"
    />
  );
};

export const QuickTextModal: React.FC<QuickTextModalProps> = ({
  isOpen,
  editingClip,
  initialModalMode = 'basic',
  playheadTime,
  brandKit,
  onClose,
  onInsertTextClip,
  onUpdateTextClip,
  onLivePreviewClip,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const syncedClipIdRef = useRef<string | null>(null);
  const hasLiveModifiedRef = useRef<boolean>(false);
  const initialClipSnapshotRef = useRef<TextClip | null>(null);
  const onLivePreviewClipRef = useRef(onLivePreviewClip);
  onLivePreviewClipRef.current = onLivePreviewClip;
  const lastLivePayloadSigRef = useRef<string>('');
  const [modalMode, setModalMode] = useState<ModalMode>(initialModalMode);
  const [text, setText] = useState('');
  const [presetId, setPresetId] = useState<TextPresetId>('main_title');
  const [fontFamily, setFontFamily] = useState('Be Vietnam Pro');
  const [fontSize, setFontSize] = useState(52);
  const [fontWeight, setFontWeight] = useState<'400' | '500' | '600' | '700' | '800'>('700');
  const [color, setColor] = useState('#F5F5F7');
  const [backgroundColor, setBackgroundColor] = useState('#0B0C0E');
  const [backgroundOpacity, setBackgroundOpacity] = useState(0);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('center');
  const [x, setX] = useState(50);
  const [y, setY] = useState(80);
  const [maxWidthPercent, setMaxWidthPercent] = useState(80);
  const [duration, setDuration] = useState(4);
  const [strokes, setStrokes] = useState<TextStrokeLayer[]>([]);
  const [textShadow, setTextShadow] = useState<TextShadowConfig | undefined>(undefined);
  const [titleAnimation, setTitleAnimation] = useState<TitleAnimationConfig | undefined>(undefined);
  const [previewClockSec, setPreviewClockSec] = useState(0);
  const [activeLowerThird, setActiveLowerThird] = useState<LowerThirdConfig | null>(null);
  const [selectedLtLineIdx, setSelectedLtLineIdx] = useState(0);
  const livePreviewCanvasRef = useRef<HTMLCanvasElement>(null);

  // Synced Title Templates & Permissions from Admin Title Design
  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>([]);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [tierFilter, setTierFilter] = useState<'all' | TitleTemplateTier>('all');
  const [selectedTitleTplId, setSelectedTitleTplId] = useState<string | null>(null);
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [vvHeight, setVvHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !window.visualViewport) {
      setVvHeight(null);
      return;
    }
    const vv = window.visualViewport;
    const onResize = () => setVvHeight(Math.round(vv.height));
    onResize();
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingTemplates(true);
    setPermissionNotice(null);
    Promise.all([repoListTitleTemplates(), repoGetTitleTemplateAccessConfig()])
      .then(([list, cfg]) => {
        if (!active) return;
        setTitleTemplates(list.filter((t) => t.enabled));
        setAccessConfig(cfg);
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        if (active) setLoadingTemplates(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      syncedClipIdRef.current = null;
      hasLiveModifiedRef.current = false;
      initialClipSnapshotRef.current = null;
      lastLivePayloadSigRef.current = '';
      return;
    }
    setSelectedTitleTplId(null);
    setPermissionNotice(null);

    if (editingClip) {
      syncedClipIdRef.current = editingClip.id;
      hasLiveModifiedRef.current = false;
      initialClipSnapshotRef.current = editingClip;
      lastLivePayloadSigRef.current = '';
      setText(editingClip.text);
      setPresetId(editingClip.presetId || 'custom');
      setFontFamily(editingClip.fontFamily || 'Be Vietnam Pro');
      setFontSize(editingClip.fontSize || 52);
      setFontWeight(editingClip.fontWeight || '700');
      setColor(editingClip.color || '#F5F5F7');
      setBackgroundColor(editingClip.backgroundColor || '#0B0C0E');
      setBackgroundOpacity(editingClip.backgroundOpacity ?? 0);
      setTextAlign(editingClip.textAlign || 'center');
      setX(editingClip.x ?? 50);
      setY(editingClip.y ?? 80);
      setMaxWidthPercent(editingClip.maxWidthPercent ?? 80);
      setDuration(editingClip.duration || 4);
      setStrokes(cloneTextStrokes(editingClip.strokes) ?? []);
      setTextShadow(cloneTextShadow(editingClip.textShadow));
      setTitleAnimation(
        editingClip.titleAnimation ? { ...editingClip.titleAnimation } : undefined
      );
      setActiveLowerThird(
        editingClip.lowerThird ? cloneLowerThirdConfig(editingClip.lowerThird) : null
      );
      setSelectedLtLineIdx(0);
      setModalMode(initialModalMode);
    } else {
      syncedClipIdRef.current = null;
      hasLiveModifiedRef.current = false;
      initialClipSnapshotRef.current = null;
      const def = brandKit.titleTemplates[0];
      setText('');
      setPresetId(def?.id ?? 'main_title');
      setFontFamily(def?.fontFamily ?? 'Be Vietnam Pro');
      setFontSize(def?.fontSize ?? 52);
      setFontWeight(def?.fontWeight ?? '700');
      setColor(def?.color ?? '#F5F5F7');
      setBackgroundColor(def?.backgroundColor ?? '#0B0C0E');
      setBackgroundOpacity(def?.backgroundOpacity ?? 0);
      setTextAlign(def?.textAlign ?? 'center');
      setX(def?.x ?? 50);
      setY(80);
      setMaxWidthPercent(80);
      setDuration(4);
      setStrokes([]);
      setTextShadow(undefined);
      setTitleAnimation(undefined);
      setActiveLowerThird(null);
      setSelectedLtLineIdx(0);
      setModalMode(initialModalMode);
    }

    if (initialModalMode !== 'basic') return;
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, editingClip, brandKit, initialModalMode]);

  const hasAnyQuickAnim = useMemo(
    () =>
      Boolean(titleAnimation && titleAnimation.preset !== 'none') ||
      Boolean(
        activeLowerThird?.lines.some(
          (l) => l.titleAnimation && l.titleAnimation.preset !== 'none'
        )
      ),
    [titleAnimation, activeLowerThird]
  );

  useEffect(() => {
    if (!isOpen || modalMode !== 'basic' || !hasAnyQuickAnim) {
      setPreviewClockSec(0);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setPreviewClockSec(Math.min(1.5, Math.max(0.5, duration * 0.4)));
      return;
    }
    const loopDur = Math.max(1.2, Number(duration) || 4);
    let rafId = 0;
    let startTs: number | null = null;
    let lastDraw = 0;
    const step = (ts: number) => {
      if (startTs === null) startTs = ts;
      if (ts - lastDraw >= 32) {
        lastDraw = ts;
        setPreviewClockSec(((ts - startTs) / 1000) % loopDur);
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, modalMode, hasAnyQuickAnim, duration]);

  useEffect(() => {
    if (!isOpen || modalMode !== 'basic') return;
    const canvas = livePreviewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#181B23');
    grad.addColorStop(1, '#0B0C0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const previewDur = Math.max(1, Number(duration) || 4);
    const previewClip: TextClip = {
      id: 'quick_text_preview',
      trackId: 'track_text',
      type: 'text',
      name: 'Preview',
      startTime: 0,
      duration: previewDur,
      inPoint: 0,
      outPoint: previewDur,
      presetId,
      text: text.trim() || 'VÁN ÉP CÔNG NGHIỆP THIỆN LINH',
      fontFamily,
      fontSize: activeLowerThird ? fontSize : Math.min(84, Math.max(24, fontSize * 1.45)),
      fontWeight,
      color,
      textAlign,
      x: 50,
      y: 50,
      maxWidthPercent: 92,
      backgroundColor,
      backgroundOpacity,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      strokes: activeLowerThird ? undefined : strokes,
      textShadow: activeLowerThird ? undefined : textShadow,
      lowerThird: activeLowerThird ?? undefined,
      titleAnimation,
    };
    renderTextClipToCanvas(
      ctx,
      previewClip,
      W,
      H,
      1,
      hasAnyQuickAnim ? previewClockSec : undefined
    );
  }, [
    isOpen,
    modalMode,
    text,
    presetId,
    fontFamily,
    fontSize,
    fontWeight,
    color,
    backgroundColor,
    backgroundOpacity,
    textAlign,
    strokes,
    textShadow,
    titleAnimation,
    hasAnyQuickAnim,
    previewClockSec,
    duration,
    activeLowerThird,
  ]);

  const filteredTitleTemplates = useMemo(() => {
    if (tierFilter === 'all') return titleTemplates;
    return titleTemplates.filter((t) => t.tier === tierFilter);
  }, [titleTemplates, tierFilter]);

  const selectedTitleTemplate = useMemo(
    () => titleTemplates.find((t) => t.id === selectedTitleTplId) ?? null,
    [titleTemplates, selectedTitleTplId]
  );

  // Sync every text/font/size/stroke/color change live onto the main PreviewCanvas while editing an existing clip
  useEffect(() => {
    const livePreviewFn = onLivePreviewClipRef.current;
    if (!isOpen || !editingClip || !livePreviewFn || editingClip.locked) return;
    if (syncedClipIdRef.current !== editingClip.id) return;
    const init = initialClipSnapshotRef.current;
    if (!init) return;

    const finalLowerThird = activeLowerThird
      ? cloneLowerThirdConfig(activeLowerThird)
      : undefined;
    const cleanText = finalLowerThird
      ? finalLowerThird.lines.map((l) => l.text).join('\n').trim() || init.text
      : text;
    const safeDur = Math.max(0.5, Math.min(120, Number(duration) || init.duration || 4));
    const nextStrokes = cloneTextStrokes(strokes);
    const nextShadow = cloneTextShadow(textShadow);

    const nextTitleAnim =
      titleAnimation && titleAnimation.preset !== 'none' ? { ...titleAnimation } : undefined;

    if (!hasLiveModifiedRef.current) {
      const unchanged =
        cleanText === init.text &&
        presetId === (init.presetId || 'custom') &&
        fontFamily === (init.fontFamily || 'Be Vietnam Pro') &&
        fontSize === (init.fontSize || 52) &&
        fontWeight === (init.fontWeight || '700') &&
        color === (init.color || '#F5F5F7') &&
        backgroundColor === (init.backgroundColor || '#0B0C0E') &&
        backgroundOpacity === (init.backgroundOpacity ?? 0) &&
        textAlign === (init.textAlign || 'center') &&
        x === (init.x ?? 50) &&
        y === (init.y ?? 80) &&
        maxWidthPercent === (init.maxWidthPercent ?? 80) &&
        safeDur === (init.duration || 4) &&
        JSON.stringify(nextStrokes ?? []) === JSON.stringify(init.strokes ?? []) &&
        JSON.stringify(nextShadow ?? null) === JSON.stringify(init.textShadow ?? null) &&
        JSON.stringify(nextTitleAnim ?? null) === JSON.stringify(init.titleAnimation ?? null) &&
        JSON.stringify(finalLowerThird ?? null) === JSON.stringify(init.lowerThird ?? null);
      if (unchanged) return;
    }

    const singleLineTitle =
      (selectedTitleTemplate?.name || cleanText.split('\n')[0].trim()).slice(0, 34) ||
      init.name;

    const hasLineAnim = Boolean(
      finalLowerThird?.lines.some((l) => l.titleAnimation && l.titleAnimation.preset !== 'none')
    );

    const livePatch: Partial<TextClip> = {
      name: singleLineTitle,
      text: cleanText,
      presetId,
      fontFamily,
      fontSize,
      fontWeight,
      color,
      backgroundColor,
      backgroundOpacity,
      textAlign,
      x,
      y,
      maxWidthPercent,
      duration: safeDur,
      outPoint: roundTime((editingClip.inPoint ?? 0) + safeDur),
      fadeIn: nextTitleAnim || hasLineAnim ? 0 : init.fadeIn,
      fadeOut: nextTitleAnim || hasLineAnim ? 0 : init.fadeOut,
      strokes: finalLowerThird ? undefined : nextStrokes,
      textShadow: finalLowerThird ? undefined : nextShadow,
      lowerThird: finalLowerThird,
      titleAnimation: nextTitleAnim ?? {
        preset: 'none',
        startOffsetSec: 0,
        entranceDuration: 0,
        holdDuration: 0,
        exitDuration: 0,
        easing: 'linear',
        baseOpacity: 1,
      },
      ...(editingClip.captionData && !finalLowerThird
        ? {
            captionData: syncCaptionWordsWithText(
              editingClip.captionData,
              cleanText,
              editingClip.startTime,
              safeDur
            ),
          }
        : {}),
    };

    const payloadSig = JSON.stringify({ id: editingClip.id, livePatch });
    if (hasLiveModifiedRef.current && lastLivePayloadSigRef.current === payloadSig) {
      return;
    }

    const recordHistory = !hasLiveModifiedRef.current;
    hasLiveModifiedRef.current = true;
    lastLivePayloadSigRef.current = payloadSig;

    livePreviewFn(editingClip.id, livePatch, recordHistory);
  }, [
    isOpen,
    editingClip,
    text,
    presetId,
    fontFamily,
    fontSize,
    fontWeight,
    color,
    backgroundColor,
    backgroundOpacity,
    textAlign,
    x,
    y,
    maxWidthPercent,
    duration,
    strokes,
    textShadow,
    titleAnimation,
    activeLowerThird,
    selectedTitleTemplate,
  ]);

  if (!isOpen) return null;

  const isLockedClip = Boolean(editingClip?.locked);

  const canUseTitleTemplate = (tpl: TitleDesignTemplate): boolean => {
    if (!tpl.enabled) return false;
    if (tpl.tier === 'free') return true;
    return accessConfig.userHasProAccess;
  };

  const handleSelectTitleTemplate = (tpl: TitleDesignTemplate) => {
    if (!canUseTitleTemplate(tpl)) {
      setPermissionNotice(
        `Mẫu Title Pro "${tpl.name}" hiện chưa được Admin cấp quyền sử dụng cho tài khoản của bạn. Hãy chọn mẫu Free hoặc nhờ Admin bật quyền Pro trong mục Title Design.`
      );
      return;
    }
    setPermissionNotice(null);
    setSelectedTitleTplId(tpl.id);
    const tc = tpl.textConfig;
    const clonedLt = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : null;
    setActiveLowerThird(clonedLt);
    setPresetId('custom');
    setText(clonedLt ? clonedLt.lines.map((l) => l.text).join('\n') : tc.text);
    setFontFamily(tc.fontFamily);
    setFontSize(tc.fontSize);
    setFontWeight(tc.fontWeight);
    setColor(tc.color);
    setBackgroundColor(tc.backgroundColor);
    setBackgroundOpacity(tc.backgroundOpacity);
    setTextAlign(tc.textAlign);
    setX(tc.x);
    setY(tc.y);
    setMaxWidthPercent(tc.maxWidthPercent || 78);
    setDuration(tpl.duration ?? 4.5);
    setStrokes(cloneTextStrokes(tc.strokes) ?? []);
    setTextShadow(cloneTextShadow(tc.textShadow));
    setTitleAnimation(tc.titleAnimation ? { ...tc.titleAnimation } : undefined);
    setSelectedLtLineIdx(0);
  };

  const handleApplyTemplatePreset = (tplId: TextPresetId) => {
    const found = brandKit.titleTemplates.find((t) => t.id === tplId);
    if (!found) return;
    setActiveLowerThird(null);
    setSelectedTitleTplId(null);
    setPresetId(found.id);
    setFontFamily(found.fontFamily);
    setFontSize(found.fontSize);
    setFontWeight(found.fontWeight);
    setColor(found.color);
    setBackgroundColor(found.backgroundColor);
    setBackgroundOpacity(found.backgroundOpacity);
    setTextAlign(found.textAlign);
    setX(found.x);
    setY(found.y);
    if (!text.trim()) {
      setText(found.sampleText);
    }
  };

  const handleUpdateLowerThirdLineText = (lineId: string, newValue: string) => {
    if (!activeLowerThird) return;
    const nextLines = activeLowerThird.lines.map((l) =>
      l.id === lineId ? { ...l, text: newValue } : l
    );
    setActiveLowerThird({ ...activeLowerThird, lines: nextLines });
    setText(nextLines.map((l) => l.text).join('\n'));
  };

  const handleCancel = () => {
    if (
      editingClip &&
      onLivePreviewClip &&
      hasLiveModifiedRef.current &&
      initialClipSnapshotRef.current
    ) {
      const snap = initialClipSnapshotRef.current;
      onLivePreviewClip(
        editingClip.id,
        {
          name: snap.name,
          text: snap.text,
          presetId: snap.presetId,
          fontFamily: snap.fontFamily,
          fontSize: snap.fontSize,
          fontWeight: snap.fontWeight,
          color: snap.color,
          backgroundColor: snap.backgroundColor,
          backgroundOpacity: snap.backgroundOpacity,
          textAlign: snap.textAlign,
          x: snap.x,
          y: snap.y,
          maxWidthPercent: snap.maxWidthPercent,
          duration: snap.duration,
          outPoint: snap.outPoint,
          fadeIn: snap.fadeIn,
          fadeOut: snap.fadeOut,
          strokes: cloneTextStrokes(snap.strokes),
          textShadow: cloneTextShadow(snap.textShadow),
          lowerThird: snap.lowerThird
            ? cloneLowerThirdConfig(snap.lowerThird)
            : undefined,
          titleAnimation: snap.titleAnimation ? { ...snap.titleAnimation } : undefined,
          captionData: snap.captionData,
        },
        false
      );
    }
    hasLiveModifiedRef.current = false;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedClip) return;

    const finalLowerThird = activeLowerThird
      ? cloneLowerThirdConfig(activeLowerThird)
      : undefined;
    const cleanText = finalLowerThird
      ? finalLowerThird.lines.map((l) => l.text).join('\n').trim() || 'TIÊU ĐỀ THIỆN LINH'
      : text.trim() || 'VÁN ÉP CÔNG NGHIỆP THIỆN LINH';
    const safeDur = Math.max(0.5, Math.min(120, Number(duration) || 4));
    const singleLineTitle =
      (selectedTitleTemplate?.name || cleanText.split('\n')[0].trim()).slice(0, 34) ||
      'Chữ tiêu đề';

    const nextStrokes = finalLowerThird ? undefined : cloneTextStrokes(strokes);
    const nextShadow = finalLowerThird ? undefined : cloneTextShadow(textShadow);
    const nextTitleAnim =
      titleAnimation && titleAnimation.preset !== 'none' ? { ...titleAnimation } : undefined;
    const hasLineAnim = Boolean(
      finalLowerThird?.lines.some((l) => l.titleAnimation && l.titleAnimation.preset !== 'none')
    );

    if (editingClip) {
      onUpdateTextClip(
        editingClip.id,
        {
          name: singleLineTitle,
          text: cleanText,
          presetId,
          fontFamily,
          fontSize,
          fontWeight,
          color,
          backgroundColor,
          backgroundOpacity,
          textAlign,
          x,
          y,
          maxWidthPercent,
          duration: safeDur,
          outPoint: roundTime((editingClip.inPoint ?? 0) + safeDur),
          fadeIn: nextTitleAnim || hasLineAnim ? 0 : editingClip.fadeIn,
          fadeOut: nextTitleAnim || hasLineAnim ? 0 : editingClip.fadeOut,
          strokes: nextStrokes,
          textShadow: nextShadow,
          lowerThird: finalLowerThird,
          titleAnimation: nextTitleAnim ?? {
            preset: 'none',
            startOffsetSec: 0,
            entranceDuration: 0,
            holdDuration: 0,
            exitDuration: 0,
            easing: 'linear',
            baseOpacity: 1,
          },
          ...(editingClip.captionData && !finalLowerThird
            ? {
                captionData: syncCaptionWordsWithText(
                  editingClip.captionData,
                  cleanText,
                  editingClip.startTime,
                  safeDur
                ),
              }
            : {}),
        },
        !hasLiveModifiedRef.current
      );
      hasLiveModifiedRef.current = false;
    } else {
      onInsertTextClip({
        name: singleLineTitle,
        text: cleanText,
        presetId,
        fontFamily,
        fontSize,
        fontWeight,
        color,
        backgroundColor,
        backgroundOpacity,
        textAlign,
        x,
        y,
        maxWidthPercent,
        duration: safeDur,
        startTime: playheadTime,
        fadeIn: nextTitleAnim || hasLineAnim ? 0 : 0,
        fadeOut: nextTitleAnim || hasLineAnim ? 0 : 0.3,
        strokes: nextStrokes,
        textShadow: nextShadow,
        lowerThird: finalLowerThird,
        titleAnimation: nextTitleAnim,
      });
    }
    onClose();
  };

  const blockInsertDueToMode =
    modalMode === 'title_template' && !selectedTitleTemplate && !activeLowerThird;

  const livePreviewActive = Boolean(editingClip && onLivePreviewClip);
  const modalMaxHeightStyle =
    vvHeight && typeof window !== 'undefined' && window.innerWidth < 640
      ? {
          maxHeight: `${Math.max(
            220,
            Math.round(livePreviewActive ? vvHeight * 0.56 : vvHeight - 12)
          )}px`,
        }
      : undefined;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center p-0 sm:p-4 ${
        livePreviewActive
          ? 'bg-black/20 justify-center sm:justify-end'
          : 'bg-black/75 backdrop-blur-sm justify-center'
      }`}
      onClick={handleCancel}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={modalMaxHeightStyle}
        onFocusCapture={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target &&
            (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
          ) {
            window.setTimeout(() => {
              target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }, 120);
          }
        }}
        className={`w-full bg-[#14161B] border border-white/15 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden ${
          livePreviewActive
            ? 'sm:max-w-lg max-h-[56dvh] sm:max-h-[90vh]'
            : 'sm:max-w-2xl max-h-[92vh]'
        }`}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#1E222B] border border-white/10 flex items-center justify-center shrink-0">
              <Type className="w-4 h-4 text-[#D4A359]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#F5F5F7] truncate">
                {editingClip
                  ? 'Chỉnh sửa Tiêu đề trên Timeline'
                  : 'Chèn Tiêu đề & Title Template'}
              </h3>
              <p className="text-xs text-[#9CA3AF] truncate">
                {editingClip
                  ? `Track Tiêu đề · Bắt đầu tại ${formatTimecode(editingClip.startTime, false)}`
                  : `Tạo lớp chữ mới tại Playhead ${formatTimecode(playheadTime, false)}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            aria-label="Đóng"
            className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher: Basic vs Title Template */}
        <div className="px-4 pt-3 pb-2 border-b border-white/10 bg-[#111317] shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0C0E] border border-white/10">
            <button
              type="button"
              onClick={() => setModalMode('basic')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                modalMode === 'basic'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Chữ nhanh & Tùy chỉnh</span>
            </button>
            <button
              type="button"
              onClick={() => setModalMode('title_template')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                modalMode === 'title_template'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Title Template ({titleTemplates.length})</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {modalMode === 'title_template' ? (
            <div className="space-y-3.5">
              {/* Access Tier Banner & Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0B0C0E] border border-white/10">
                <div className="flex items-center gap-2 text-[11px] min-w-0">
                  <Crown
                    className={`w-4 h-4 shrink-0 ${
                      accessConfig.userHasProAccess ? 'text-[#D4A359]' : 'text-[#9CA3AF]'
                    }`}
                  />
                  <span className="text-[#E5E7EB] font-medium truncate">
                    {accessConfig.userHasProAccess
                      ? 'Quyền tài khoản: Pro (Dùng đầy đủ mẫu Free & Pro)'
                      : 'Quyền tài khoản: Free (Mẫu Pro cần Admin cấp quyền)'}
                  </span>
                </div>

                <div className="flex items-center gap-1 text-[11px]">
                  {(
                    [
                      { id: 'all', label: 'Tất cả' },
                      { id: 'free', label: 'Free' },
                      { id: 'pro', label: 'Pro' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTierFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                        tierFilter === f.id
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-[#181B22] text-[#9CA3AF] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {permissionNotice && (
                <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-xs text-amber-200 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>{permissionNotice}</span>
                </div>
              )}

              {loadingTemplates ? (
                <div className="py-10 text-center text-xs text-[#9CA3AF]">
                  Đang tải kho Title Template...
                </div>
              ) : filteredTitleTemplates.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#9CA3AF] rounded-xl border border-dashed border-white/10">
                  Chưa có mẫu Title Template nào được Admin bật cho nhóm này.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {filteredTitleTemplates.map((tpl) => {
                    const allowed = canUseTitleTemplate(tpl);
                    const isSelected = selectedTitleTplId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        disabled={isLockedClip}
                        onClick={() => handleSelectTitleTemplate(tpl)}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer space-y-2 ${
                          isSelected
                            ? 'bg-[#D4A359]/12 border-[#D4A359]'
                            : allowed
                            ? 'bg-[#0B0C0E] hover:bg-[#171A21] border-white/10'
                            : 'bg-[#0B0C0E]/75 border-white/8 opacity-75 hover:border-amber-400/35'
                        }`}
                      >
                        <div className="relative">
                          <MiniTitleTemplateCanvas
                            tpl={tpl}
                            overrideLowerThird={isSelected ? activeLowerThird : null}
                          />
                          {!allowed && (
                            <div className="absolute inset-0 rounded-lg bg-black/55 flex items-center justify-center">
                              <div className="px-2.5 py-1 rounded-lg bg-[#14161B]/95 border border-amber-400/45 text-[11px] font-semibold text-amber-200 flex items-center gap-1.5">
                                <Lock className="w-3.5 h-3.5" />
                                <span>Mẫu Pro · Cần Admin cấp quyền</span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                              {tpl.name}
                            </div>
                            <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                              {tpl.textConfig.lowerThird?.lines.length ?? 1} dòng ·{' '}
                              {tpl.duration ?? 4.5}s
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                              tpl.tier === 'pro'
                                ? 'bg-[#D4A359] text-[#0B0C0E]'
                                : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                            }`}
                          >
                            {tpl.tier === 'pro' ? 'PRO' : 'FREE'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Quick Text Editor for Selected Authorized Title Template */}
              {selectedTitleTemplate && activeLowerThird && (
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-[#D4A359]/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E8C587]">
                      Nhập nội dung cho "{selectedTitleTemplate.name}"
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[#9CA3AF]">Thời lượng (s)</span>
                      <input
                        type="number"
                        min={0.5}
                        max={120}
                        step={0.5}
                        disabled={isLockedClip}
                        value={duration}
                        onChange={(e) => setDuration(Math.max(0.5, Number(e.target.value) || 4))}
                        className="w-16 min-h-[30px] px-2 rounded-lg bg-[#181B22] border border-white/12 font-mono-tabular text-xs text-[#F5F5F7]"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    {activeLowerThird.lines.map((line, idx) => (
                      <label key={line.id} className="block space-y-1">
                        <span className="text-[10px] text-[#9CA3AF] font-mono-tabular">
                          Dòng {idx + 1} · {line.fontFamily} ({line.fontSize}px)
                        </span>
                        <input
                          type="text"
                          disabled={isLockedClip}
                          value={line.text}
                          onChange={(e) =>
                            handleUpdateLowerThirdLineText(line.id, e.target.value)
                          }
                          className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {selectedTitleTemplate && !activeLowerThird && (
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-[#D4A359]/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E8C587]">
                      Nhập nội dung cho "{selectedTitleTemplate.name}"
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[#9CA3AF]">Thời lượng (s)</span>
                      <input
                        type="number"
                        min={0.5}
                        max={120}
                        step={0.5}
                        disabled={isLockedClip}
                        value={duration}
                        onChange={(e) => setDuration(Math.max(0.5, Number(e.target.value) || 4))}
                        className="w-16 min-h-[30px] px-2 rounded-lg bg-[#181B22] border border-white/12 font-mono-tabular text-xs text-[#F5F5F7]"
                      />
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    disabled={isLockedClip}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#14161B] border border-white/12 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                  />
                </div>
              )}

              {selectedTitleTemplate && (
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10">
                  <TitleAnimationPicker
                    title="Hiệu ứng Animation cho Mẫu Title"
                    theme="dark"
                    allowNone
                    columns={3}
                    pageSize={6}
                    showTimingControls
                    disabled={isLockedClip}
                    value={titleAnimation?.preset ?? 'none'}
                    animationConfig={titleAnimation}
                    previewText={
                      activeLowerThird?.lines[0]?.text || text || selectedTitleTemplate.name
                    }
                    onChangePreset={(preset) =>
                      setTitleAnimation(
                        preset === 'none' ? undefined : getTitleAnimationPresetConfig(preset)
                      )
                    }
                    onChangeTiming={(timingPatch) => {
                      if (!titleAnimation || titleAnimation.preset === 'none') return;
                      setTitleAnimation({ ...titleAnimation, ...timingPatch });
                    }}
                  />
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Live Canvas WYSIWYG Preview */}
              <div className="rounded-xl border border-white/10 bg-[#0B0C0E] overflow-hidden">
                <canvas
                  ref={livePreviewCanvasRef}
                  width={760}
                  height={220}
                  className="w-full h-[108px] sm:h-[124px] object-contain block"
                />
              </div>

              {/* If Lower-Third is active on edited clip, render per-line editors */}
              {activeLowerThird ? (
                <div className="space-y-2.5 p-3 rounded-xl bg-[#0D0E12] border border-white/12">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[#E8C587]">
                      Cụm Title ({activeLowerThird.lines.length} dòng)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isLockedClip}
                        onClick={() => {
                          setActiveLowerThird((prev) =>
                            prev ? scaleLowerThirdConfig(prev, 0.9) : prev
                          );
                          setMaxWidthPercent((w) => Math.round(clamp(w * 0.9, 24, 96)));
                          setFontSize((s) => Math.round(clamp(s * 0.9, 14, 120)));
                        }}
                        className="px-2 py-0.5 rounded bg-[#181B22] hover:bg-[#242936] border border-white/10 text-[10px] font-mono-tabular text-[#E5E7EB] cursor-pointer disabled:opacity-40"
                      >
                        -10% Cụm
                      </button>
                      <button
                        type="button"
                        disabled={isLockedClip}
                        onClick={() => {
                          setActiveLowerThird((prev) =>
                            prev ? scaleLowerThirdConfig(prev, 1.1) : prev
                          );
                          setMaxWidthPercent((w) => Math.round(clamp(w * 1.1, 24, 96)));
                          setFontSize((s) => Math.round(clamp(s * 1.1, 14, 120)));
                        }}
                        className="px-2 py-0.5 rounded bg-[#181B22] hover:bg-[#242936] border border-white/10 text-[10px] font-mono-tabular text-[#E5E7EB] cursor-pointer disabled:opacity-40"
                      >
                        +10% Cụm
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalMode('title_template')}
                        className="text-[11px] font-semibold text-[#D4A359] hover:underline cursor-pointer ml-1"
                      >
                        Đổi mẫu →
                      </button>
                    </div>
                  </div>
                  {activeLowerThird.lines.map((line, idx) => (
                    <div key={line.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#9CA3AF] font-mono-tabular">
                        <span>
                          Dòng {idx + 1} · {line.fontFamily}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="color"
                            disabled={isLockedClip}
                            value={line.color}
                            onChange={(e) =>
                              setActiveLowerThird((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      lines: prev.lines.map((l) =>
                                        l.id === line.id ? { ...l, color: e.target.value } : l
                                      ),
                                    }
                                  : prev
                              )
                            }
                            title="Màu dòng"
                            className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedLtLineIdx(idx)}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                              selectedLtLineIdx === idx
                                ? 'bg-[#D4A359] text-[#0B0C0E]'
                                : 'bg-[#181B22] text-[#9CA3AF]'
                            }`}
                          >
                            Viền &amp; FX
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        disabled={isLockedClip}
                        value={line.text}
                        onChange={(e) =>
                          handleUpdateLowerThirdLineText(line.id, e.target.value)
                        }
                        className="w-full min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 focus:border-[#D4A359] text-xs text-[#F5F5F7] outline-none"
                      />
                    </div>
                  ))}
                  {(() => {
                    const safeIdx = Math.min(
                      selectedLtLineIdx,
                      Math.max(0, activeLowerThird.lines.length - 1)
                    );
                    const targetLine = activeLowerThird.lines[safeIdx];
                    if (!targetLine) return null;
                    return (
                      <div className="space-y-2.5">
                        <TextEffectsEditor
                          compact
                          disabled={isLockedClip}
                          title={`Viền & Đổ bóng chữ · Dòng ${safeIdx + 1}`}
                          strokes={targetLine.strokes}
                          textShadow={targetLine.textShadow}
                          brandColors={brandKit.colors}
                          onChange={({ strokes: nextS, textShadow: nextSh }) =>
                            setActiveLowerThird((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lines: prev.lines.map((l, i) =>
                                      i === safeIdx
                                        ? {
                                            ...l,
                                            strokes: cloneTextStrokes(nextS),
                                            textShadow: cloneTextShadow(nextSh),
                                          }
                                        : l
                                    ),
                                  }
                                : prev
                            )
                          }
                        />
                        <div className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/10">
                          <TitleAnimationPicker
                            title={`Hiệu ứng chữ riêng · Dòng ${safeIdx + 1}`}
                            theme="dark"
                            allowNone
                            columns={3}
                            pageSize={6}
                            showTimingControls
                            disabled={isLockedClip}
                            value={targetLine.titleAnimation?.preset ?? 'none'}
                            animationConfig={targetLine.titleAnimation}
                            previewText={targetLine.text || `Dòng ${safeIdx + 1}`}
                            onChangePreset={(preset) =>
                              setActiveLowerThird((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      lines: prev.lines.map((l, i) =>
                                        i === safeIdx
                                          ? {
                                              ...l,
                                              titleAnimation:
                                                preset === 'none'
                                                  ? undefined
                                                  : getTitleAnimationPresetConfig(preset),
                                            }
                                          : l
                                      ),
                                    }
                                  : prev
                              )
                            }
                            onChangeTiming={(timingPatch) =>
                              setActiveLowerThird((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      lines: prev.lines.map((l, i) =>
                                        i === safeIdx &&
                                        l.titleAnimation &&
                                        l.titleAnimation.preset !== 'none'
                                          ? {
                                              ...l,
                                              titleAnimation: {
                                                ...l.titleAnimation,
                                                ...timingPatch,
                                              },
                                            }
                                          : l
                                      ),
                                    }
                                  : prev
                              )
                            }
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#E5E7EB] mb-1.5">
                    Nội dung chữ hiển thị trên video
                  </label>
                  <textarea
                    ref={textareaRef}
                    rows={3}
                    disabled={isLockedClip}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Ví dụ: VÁN ÉP PHỦ PHIM THIỆN LINH · ĐỘ BỀN VƯỢT TRỘI"
                    className="w-full rounded-xl bg-[#0D0E12] border border-white/15 focus:border-[#D4A359] px-3 py-2.5 text-sm text-[#F5F5F7] placeholder:text-[#6B7280] outline-none resize-y disabled:opacity-50"
                  />
                </div>
              )}

              {/* Brand Kit Presets */}
              <div>
                <div className="text-[11px] font-medium text-[#9CA3AF] mb-1.5">
                  Kiểu chữ mẫu thương hiệu
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {brandKit.titleTemplates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={isLockedClip}
                      onClick={() => handleApplyTemplatePreset(tpl.id)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs border transition-colors cursor-pointer whitespace-nowrap ${
                        presetId === tpl.id && !activeLowerThird
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#FDE68A] font-semibold'
                          : 'bg-[#181B22] border-white/10 text-[#E5E7EB] hover:bg-[#1E222B]'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Font + Size + Weight + Duration */}
              {(() => {
                const safeLtIdx = activeLowerThird
                  ? Math.min(selectedLtLineIdx, Math.max(0, activeLowerThird.lines.length - 1))
                  : 0;
                const activeLtLine = activeLowerThird?.lines[safeLtIdx];
                const effectiveFontFamily = activeLtLine ? activeLtLine.fontFamily : fontFamily;
                const effectiveFontSize = activeLtLine ? activeLtLine.fontSize : fontSize;
                const effectiveFontWeight = activeLtLine ? activeLtLine.fontWeight : fontWeight;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <span className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
                        {activeLtLine ? `Font dòng ${safeLtIdx + 1}` : 'Font chữ (Trực quan)'}
                      </span>
                      <VisualFontPicker
                        compact
                        disabled={isLockedClip}
                        value={effectiveFontFamily}
                        sampleText={activeLtLine ? activeLtLine.text : text}
                        extraFonts={brandKit.fonts}
                        accessConfig={accessConfig}
                        onChange={(nextFont) => {
                          if (activeLtLine) {
                            setActiveLowerThird((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lines: prev.lines.map((l, i) =>
                                      i === safeLtIdx ? { ...l, fontFamily: nextFont } : l
                                    ),
                                  }
                                : prev
                            );
                          } else {
                            setFontFamily(nextFont);
                          }
                        }}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
                        {activeLtLine
                          ? `Cỡ chữ dòng ${safeLtIdx + 1} (${effectiveFontSize}px)`
                          : `Cỡ chữ (${effectiveFontSize}px)`}
                      </label>
                      <input
                        type="range"
                        min={16}
                        max={110}
                        step={2}
                        disabled={isLockedClip}
                        value={effectiveFontSize}
                        onChange={(e) => {
                          const nextSize = Number(e.target.value);
                          if (activeLtLine) {
                            setActiveLowerThird((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lines: prev.lines.map((l, i) =>
                                      i === safeLtIdx ? { ...l, fontSize: nextSize } : l
                                    ),
                                  }
                                : prev
                            );
                          } else {
                            setFontSize(nextSize);
                          }
                        }}
                        className="studio-slider w-full mt-2 cursor-pointer disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
                        {activeLtLine ? `Độ đậm dòng ${safeLtIdx + 1}` : 'Độ đậm'}
                      </label>
                      <select
                        disabled={isLockedClip}
                        value={effectiveFontWeight}
                        onChange={(e) => {
                          const nextWeight = e.target.value as '400' | '500' | '600' | '700' | '800';
                          if (activeLtLine) {
                            setActiveLowerThird((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lines: prev.lines.map((l, i) =>
                                      i === safeLtIdx ? { ...l, fontWeight: nextWeight } : l
                                    ),
                                  }
                                : prev
                            );
                          } else {
                            setFontWeight(nextWeight);
                          }
                        }}
                        className="w-full min-h-[38px] bg-[#181B22] border border-white/10 focus:border-[#D4A359] rounded-lg px-2.5 text-xs text-[#F5F5F7] outline-none disabled:opacity-50"
                      >
                        <option value="400">Thường (400)</option>
                        <option value="500">Vừa (500)</option>
                        <option value="600">Hơi đậm (600)</option>
                        <option value="700">Đậm (700)</option>
                        <option value="800">Rất đậm (800)</option>
                      </select>
                    </div>

                    <div>
                      <label className="flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF] mb-1">
                        <Clock className="w-3 h-3 text-[#D4A359]" />
                        <span>Thời lượng (giây)</span>
                      </label>
                      <input
                        type="number"
                        min={0.5}
                        max={120}
                        step={0.5}
                        disabled={isLockedClip}
                        value={duration}
                        onChange={(e) => setDuration(Math.max(0.5, Number(e.target.value) || 4))}
                        className="w-full min-h-[38px] bg-[#181B22] border border-white/10 focus:border-[#D4A359] rounded-lg px-2.5 text-xs font-mono-tabular text-[#F5F5F7] outline-none"
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Position + Alignment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="text-[11px] font-medium text-[#9CA3AF] mb-1">
                    Vị trí hiển thị trên khung hình
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { label: 'Trên', valY: 18 },
                      { label: 'Giữa Y', valY: 50 },
                      { label: 'Dưới', valY: 82 },
                    ].map((pos) => (
                      <button
                        key={pos.label}
                        type="button"
                        disabled={isLockedClip}
                        onClick={() => setY(pos.valY)}
                        className={`min-h-[34px] rounded-lg text-xs border transition-colors cursor-pointer ${
                          Math.abs(y - pos.valY) <= 8
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587] font-semibold'
                            : 'bg-[#181B22] border-white/10 text-[#E5E7EB] hover:bg-[#1E222B]'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                    {[
                      { label: 'Trái', valX: 20 },
                      { label: 'Giữa X', valX: 50 },
                      { label: 'Phải', valX: 80 },
                    ].map((pos) => (
                      <button
                        key={pos.label}
                        type="button"
                        disabled={isLockedClip}
                        onClick={() => setX(pos.valX)}
                        className={`min-h-[34px] rounded-lg text-xs border transition-colors cursor-pointer ${
                          Math.abs(x - pos.valX) <= 10
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587] font-semibold'
                            : 'bg-[#181B22] border-white/10 text-[#E5E7EB] hover:bg-[#1E222B]'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-[#9CA3AF] mb-1">
                    Căn lề chữ
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'left', icon: AlignLeft, label: 'Trái' },
                        { id: 'center', icon: AlignCenter, label: 'Giữa' },
                        { id: 'right', icon: AlignRight, label: 'Phải' },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={isLockedClip}
                          onClick={() => setTextAlign(item.id)}
                          className={`min-h-[34px] rounded-lg text-xs border flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                            textAlign === item.id
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587] font-semibold'
                              : 'bg-[#181B22] border-white/10 text-[#E5E7EB] hover:bg-[#1E222B]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Colors & Scrim */}
              {!activeLowerThird && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-white/8">
                  <div>
                    <div className="flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF] mb-1.5">
                      <Palette className="w-3 h-3 text-[#D4A359]" />
                      <span>Màu chữ</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {brandKit.colors.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          disabled={isLockedClip}
                          onClick={() => setColor(c.hex)}
                          title={c.name}
                          style={{ backgroundColor: c.hex }}
                          className={`w-7 h-7 rounded-lg border cursor-pointer ${
                            color.toLowerCase() === c.hex.toLowerCase()
                              ? 'ring-2 ring-[#D4A359] border-white'
                              : 'border-white/25'
                          }`}
                        />
                      ))}
                      <input
                        type="color"
                        disabled={isLockedClip}
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        aria-label="Chọn màu chữ tùy chỉnh"
                        className="w-7 h-7 rounded-lg bg-transparent border border-white/20 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#9CA3AF] mb-1.5">
                      <span>Độ mờ nền chữ</span>
                      <span className="font-mono-tabular text-[#F5F5F7]">
                        {Math.round(backgroundOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={isLockedClip}
                      value={backgroundOpacity}
                      onChange={(e) => setBackgroundOpacity(Number(e.target.value))}
                      className="studio-slider w-full cursor-pointer"
                    />
                  </div>

                  <div className="sm:col-span-2 pt-1">
                    <TextEffectsEditor
                      disabled={isLockedClip}
                      strokes={strokes}
                      textShadow={textShadow}
                      brandColors={brandKit.colors}
                      onChange={({ strokes: nextS, textShadow: nextSh }) => {
                        setStrokes(nextS);
                        setTextShadow(nextSh);
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Title Animation Picker (Basic & Lower-Third Clips) */}
              {!editingClip?.captionData && (
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10">
                  <TitleAnimationPicker
                    title={
                      activeLowerThird
                        ? 'Hiệu ứng Animation chung cả cụm'
                        : 'Hiệu ứng Animation Tiêu đề'
                    }
                    theme="dark"
                    allowNone
                    columns={3}
                    pageSize={6}
                    showTimingControls
                    disabled={isLockedClip}
                    value={titleAnimation?.preset ?? 'none'}
                    animationConfig={titleAnimation}
                    previewText={activeLowerThird?.lines[0]?.text || text || 'TIÊU ĐỀ MẪU'}
                    onChangePreset={(preset) =>
                      setTitleAnimation(
                        preset === 'none' ? undefined : getTitleAnimationPresetConfig(preset)
                      )
                    }
                    onChangeTiming={(timingPatch) => {
                      if (!titleAnimation || titleAnimation.preset === 'none') return;
                      setTitleAnimation({ ...titleAnimation, ...timingPatch });
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCancel}
            className="min-h-[38px] px-4 py-2 rounded-lg bg-[#1E222B] hover:bg-[#282D38] text-xs font-medium text-[#E5E7EB] cursor-pointer"
          >
            Hủy
          </button>
          {!isLockedClip && (
            <button
              type="submit"
              disabled={blockInsertDueToMode}
              className="min-h-[38px] px-4 py-2 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {editingClip
                  ? modalMode === 'title_template' && selectedTitleTemplate
                    ? 'Thay thế bằng mẫu đã chọn'
                    : 'Cập nhật nội dung chữ'
                  : modalMode === 'title_template'
                  ? 'Chèn Title Template vào Track'
                  : 'Chèn thanh Text vào Track'}
              </span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
