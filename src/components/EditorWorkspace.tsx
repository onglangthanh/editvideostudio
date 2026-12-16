import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FolderKanban,
  Layers,
  Palette,
  Shapes,
  Sliders,
  Type,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../audio-engine/AudioPlaybackEngine';
import { AutoCaptionsModal } from '../auto-captions/AutoCaptionsModal';
import { BrandKitPanel } from '../brand-kit/BrandKitPanel';
import { useProjectStore } from '../hooks/useProjectStore';
import { MediaLibraryPanel } from '../media-library/MediaLibraryPanel';
import { PreviewCanvas } from '../preview/PreviewCanvas';
import { OverlayDrivePickerModal } from '../timeline/OverlayDrivePickerModal';
import { OverlayInsertTemplateModal } from '../timeline/OverlayInsertTemplateModal';
import { TimelinePanel } from '../timeline/TimelinePanel';
import {
  AssetBackedTrackId,
  TrackAssetPickerModal,
} from '../timeline/TrackAssetPickerModal';
import {
  AudioClip,
  BrandKitConfig,
  BrandTitleTemplate,
  MediaAsset,
  OverlayClip,
  ShapeGraphicConfig,
  TextClip,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import { CubeLutAsset } from '../types/template';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { createShapeMediaAsset } from '../utils/shapeGenerator';
import { formatTimecode, roundTime } from '../utils/timecode';
import { clampVideoSpeed } from '../utils/videoSpeedMath';
import {
  EditorToolId,
  LeftToolPanel,
  PropertiesFocusSection,
} from './editor-tools/LeftToolPanel';
import { LayersDrawer } from './editor-tools/LayersDrawer';
import { ShapesToolsDrawer } from './editor-tools/ShapesToolsDrawer';
import { TextToolsDrawer } from './editor-tools/TextToolsDrawer';
import { ColorAndDuotoneEditor } from './editor-tools/ColorAndDuotoneEditor';
import { MobileDrawer } from './MobileDrawer';
import { PropertiesPanel } from './PropertiesPanel';

export type EditorLeftTab = 'media' | 'brand';
export type EditorMobileSheet =
  | 'none'
  | 'media'
  | 'brand'
  | 'properties'
  | 'layers'
  | 'text'
  | 'shapes'
  | 'color';

export interface EditorWorkspaceProps {
  store: ReturnType<typeof useProjectStore>;
  brandKit: BrandKitConfig;
  onUpdateBrandKit: (next: BrandKitConfig) => void;
  isDesktop?: boolean;
  active: boolean;
  luts?: CubeLutAsset[];
  onNotify: (msg: string) => void;
  onOpenExport: () => void;
  onOpenAssetsManager?: () => void;
  onOpenMusicSync?: () => void;
  onOpenMotionTitleStudio?: () => void;
  leftTab?: EditorLeftTab;
  onChangeLeftTab?: (tab: EditorLeftTab) => void;
  mobileSheet?: EditorMobileSheet;
  onChangeMobileSheet?: (sheet: EditorMobileSheet) => void;
  isPreviewFull?: boolean;
  onChangePreviewFull?: (open: boolean) => void;
  canvasZoom?: 'fit' | number;
  onChangeCanvasZoom?: (zoom: 'fit' | number) => void;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  store,
  brandKit,
  onUpdateBrandKit,
  isDesktop: isDesktopProp,
  active,
  luts,
  onNotify,
  onOpenExport,
  onOpenAssetsManager,
  onOpenMusicSync,
  onOpenMotionTitleStudio,
  leftTab: controlledLeftTab,
  onChangeLeftTab,
  mobileSheet: controlledMobileSheet,
  onChangeMobileSheet,
  isPreviewFull: controlledPreviewFull,
  onChangePreviewFull,
  canvasZoom: controlledCanvasZoom,
  onChangeCanvasZoom,
}) => {
  const [internalIsDesktop, setInternalIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const [isTablet, setIsTablet] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px) and (max-width: 1023px)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    const mqTablet = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
    const onChange = () => {
      if (isDesktopProp === undefined) {
        setInternalIsDesktop(mqDesktop.matches);
      }
      setIsTablet(mqTablet.matches);
    };
    onChange();
    if (typeof mqDesktop.addEventListener === 'function') {
      mqDesktop.addEventListener('change', onChange);
      mqTablet.addEventListener('change', onChange);
      return () => {
        mqDesktop.removeEventListener('change', onChange);
        mqTablet.removeEventListener('change', onChange);
      };
    }
    mqDesktop.addListener(onChange);
    mqTablet.addListener(onChange);
    return () => {
      mqDesktop.removeListener(onChange);
      mqTablet.removeListener(onChange);
    };
  }, [isDesktopProp]);

  const isDesktop = isDesktopProp ?? internalIsDesktop;
  const useWorkbenchLayout = isDesktop || isTablet;

  const [internalLeftTab, setInternalLeftTab] = useState<EditorLeftTab>('media');
  const leftTab = controlledLeftTab ?? internalLeftTab;
  const setLeftTab = useCallback(
    (next: EditorLeftTab) => {
      if (onChangeLeftTab) onChangeLeftTab(next);
      else setInternalLeftTab(next);
    },
    [onChangeLeftTab]
  );

  const [internalMobileSheet, setInternalMobileSheet] = useState<EditorMobileSheet>('none');
  const mobileSheet = controlledMobileSheet ?? internalMobileSheet;
  const setMobileSheet = useCallback(
    (next: EditorMobileSheet) => {
      if (onChangeMobileSheet) onChangeMobileSheet(next);
      else setInternalMobileSheet(next);
    },
    [onChangeMobileSheet]
  );

  const [internalPreviewFull, setInternalPreviewFull] = useState(false);
  const isPreviewFull = controlledPreviewFull ?? internalPreviewFull;
  const setIsPreviewFull = useCallback(
    (next: boolean) => {
      if (onChangePreviewFull) onChangePreviewFull(next);
      else setInternalPreviewFull(next);
    },
    [onChangePreviewFull]
  );

  const [internalCanvasZoom, setInternalCanvasZoom] = useState<'fit' | number>('fit');
  const canvasZoom = controlledCanvasZoom ?? internalCanvasZoom;
  const setCanvasZoom = useCallback(
    (next: 'fit' | number) => {
      if (onChangeCanvasZoom) onChangeCanvasZoom(next);
      else setInternalCanvasZoom(next);
    },
    [onChangeCanvasZoom]
  );

  // Photoshop Workbench Panel State
  const [activeTool, setActiveTool] = useState<EditorToolId>(() =>
    isDesktop ? 'media' : 'select'
  );
  const [isLeftDrawerOpen, setIsLeftDrawerOpen] = useState<boolean>(() => isDesktop);
  const [isRightPropsOpen, setIsRightPropsOpen] = useState<boolean>(true);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState<boolean>(false);
  const [showSafeArea, setShowSafeArea] = useState<boolean>(false);
  const [showCenterGuides, setShowCenterGuides] = useState<boolean>(false);
  const [propsFocusSection, setPropsFocusSection] = useState<PropertiesFocusSection>('default');
  const [propsFocusTrigger, setPropsFocusTrigger] = useState<number>(0);

  // Sync controlled leftTab updates (e.g. App footer clicking Library)
  useEffect(() => {
    if (leftTab === 'media' && activeTool === 'select' && isDesktop) {
      setActiveTool('media');
    } else if (leftTab === 'brand') {
      setActiveTool('shapes');
      setIsLeftDrawerOpen(true);
    }
  }, [leftTab, isDesktop, activeTool]);

  const [assetPickerTrack, setAssetPickerTrack] = useState<AssetBackedTrackId | null>(null);
  const [replacingAssetClip, setReplacingAssetClip] = useState<TimelineClip | null>(null);
  const [isAutoCaptionsOpen, setIsAutoCaptionsOpen] = useState(false);
  const [isOverlayInsertOpen, setIsOverlayInsertOpen] = useState(false);
  const [isOverlayDriveOpen, setIsOverlayDriveOpen] = useState(false);
  const [isMobilePreviewCompact, setIsMobilePreviewCompact] = useState(false);

  const quickMediaInputRef = useRef<HTMLInputElement>(null);
  const trackVideoInputRef = useRef<HTMLInputElement>(null);
  const trackOverlayLocalInputRef = useRef<HTMLInputElement>(null);
  const replaceVideoInputRef = useRef<HTMLInputElement>(null);
  const replacingVideoClipIdRef = useRef<string | null>(null);
  const previewStopAtRef = useRef<number | null>(null);

  const storeRef = useRef(store);
  storeRef.current = store;

  const storeSetIsPlaying = store.setIsPlaying;

  // Auto-stop when segment preview from AI Auto Captions reaches segment end
  useEffect(() => {
    if (!store.isPlaying) {
      previewStopAtRef.current = null;
      return;
    }
    if (
      previewStopAtRef.current !== null &&
      store.playheadTime >= previewStopAtRef.current
    ) {
      previewStopAtRef.current = null;
      storeSetIsPlaying(false);
    }
  }, [store.isPlaying, store.playheadTime, storeSetIsPlaying]);

  // Global desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!active || isPreviewFull) return;
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput) return;

      const s = storeRef.current;
      if (e.code === 'Space') {
        e.preventDefault();
        if (s.totalDuration > 0) {
          if (!s.isPlaying && s.playheadTime >= s.totalDuration - 0.05) {
            s.setPlayheadTime(0);
          }
          s.setIsPlaying(!s.isPlaying);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.selectedClipIds.length > 0) {
          e.preventDefault();
          s.deleteSelectedClips();
        }
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        s.splitClipAtPlayhead();
      } else if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) {
        setActiveTool('select');
        setIsLeftDrawerOpen(false);
      } else if (
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        s.selectedClipIds.length === 1
      ) {
        const activeClip = s.project.clips.find((c) => c.id === s.selectedClipIds[0]);
        if (
          activeClip &&
          !activeClip.locked &&
          (activeClip.type === 'text' || activeClip.type === 'overlay')
        ) {
          e.preventDefault();
          const step = e.shiftKey ? 2 : 0.5;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const nextX = Math.max(1, Math.min(99, Math.round((activeClip.x + dx) * 10) / 10));
          const nextY = Math.max(1, Math.min(99, Math.round((activeClip.y + dy) * 10) / 10));
          s.updateClip(activeClip.id, { x: nextX, y: nextY }, true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, isPreviewFull]);

  const selectedClip = useMemo(
    () => store.project.clips.find((c) => c.id === store.selectedClipIds[0]) ?? null,
    [store.project.clips, store.selectedClipIds]
  );

  const mobileSlowMoTargetClip = useMemo(() => {
    if (selectedClip?.type === 'video' && !selectedClip.locked) {
      const asset = store.project.media.find((m) => m.id === selectedClip.mediaId);
      if (!asset || asset.type === 'video') return selectedClip;
    }
    return (
      store.project.clips.find(
        (c): c is VideoClip =>
          c.type === 'video' &&
          !c.locked &&
          store.playheadTime >= c.startTime - 0.001 &&
          store.playheadTime < c.startTime + c.duration - 0.001 &&
          (!c.mediaId ||
            store.project.media.find((m) => m.id === c.mediaId)?.type !== 'image')
      ) ?? null
    );
  }, [selectedClip, store.project.clips, store.project.media, store.playheadTime]);

  const cycleMobileFade = useCallback(
    (kind: 'fadeIn' | 'fadeOut') => {
      if (!selectedClip || selectedClip.locked) return;
      const otherFade =
        kind === 'fadeIn' ? selectedClip.fadeOut ?? 0 : selectedClip.fadeIn ?? 0;
      const maxFade = Math.max(
        0,
        roundTime(Math.min(2, selectedClip.duration - otherFade))
      );
      if (maxFade < 0.05) return;
      const curr =
        kind === 'fadeIn' ? selectedClip.fadeIn ?? 0 : selectedClip.fadeOut ?? 0;
      let next = 0;
      if (curr <= 0.01) {
        next = Math.min(0.5, maxFade);
      } else if (curr < 0.95 && maxFade >= 0.95) {
        next = 1.0;
      } else if (curr < 1.45 && maxFade >= 1.45) {
        next = 1.5;
      } else {
        next = 0;
      }
      storeRef.current.updateClip(selectedClip.id, { [kind]: roundTime(next) }, true);
    },
    [selectedClip]
  );

  const audioClips = useMemo(
    () => store.project.clips.filter((c): c is AudioClip => c.type === 'audio'),
    [store.project.clips]
  );

  const openRightPropertiesFocused = useCallback(
    (focus: PropertiesFocusSection = 'default') => {
      setPropsFocusSection(focus);
      setPropsFocusTrigger((n) => n + 1);
      if (useWorkbenchLayout) {
        setIsRightPropsOpen(true);
      } else {
        setMobileSheet('properties');
      }
    },
    [useWorkbenchLayout, setMobileSheet]
  );

  const focusTextClipInInspector = useCallback(
    (clip: TextClip) => {
      storeRef.current.setIsPlaying(false);
      if (
        storeRef.current.playheadTime < clip.startTime - 0.001 ||
        storeRef.current.playheadTime >= clip.startTime + clip.duration - 0.001
      ) {
        storeRef.current.setPlayheadTime(
          Math.round(
            (clip.startTime + Math.min(0.25, Math.max(0.05, clip.duration * 0.35))) * 100
          ) / 100
        );
      }
      storeRef.current.setSelectedClipIds([clip.id]);
      openRightPropertiesFocused('default');
    },
    [openRightPropertiesFocused]
  );

  const openNonBlockingTextTools = useCallback(() => {
    storeRef.current.setIsPlaying(false);
    if (useWorkbenchLayout) {
      setActiveTool('text');
      setIsLeftDrawerOpen(true);
    } else {
      setMobileSheet('text');
    }
  }, [useWorkbenchLayout, setMobileSheet]);

  const handleSelectLeftTool = useCallback(
    (tool: EditorToolId) => {
      if (tool === 'select') {
        setActiveTool('select');
        setIsLeftDrawerOpen(false);
        return;
      }
      if (tool === activeTool && isLeftDrawerOpen) {
        setIsLeftDrawerOpen(false);
        return;
      }
      setActiveTool(tool);
      setIsLeftDrawerOpen(true);
      if (tool === 'media') setLeftTab('media');
      if (tool === 'color') openRightPropertiesFocused('color');
      else if (tool === 'effects') openRightPropertiesFocused('effects');
      else if (tool === 'animation') openRightPropertiesFocused('animation');
    },
    [activeTool, isLeftDrawerOpen, setLeftTab, openRightPropertiesFocused]
  );

  const handleUpdateShapeOverlay = useCallback(
    async (clipId: string, config: ShapeGraphicConfig, recordHistory = true) => {
      const target = storeRef.current.project.clips.find((c) => c.id === clipId);
      if (!target || target.type !== 'overlay' || target.locked) return;
      const asset = await createShapeMediaAsset(target.name || 'Hình khối', config);
      await storeRef.current.updateShapeOverlayAsset(clipId, config, asset, recordHistory);
    },
    []
  );

  const handleQuickAddFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const loaded: MediaAsset[] = [];
    for (const file of files) {
      try {
        const asset = await createMediaAssetFromFile(file, true);
        loaded.push(asset);
      } catch {
        // skip unreadable files
      }
    }
    if (loaded.length > 0) {
      store.addMediaAssets(loaded);
      for (const item of loaded) {
        store.addMediaToTimeline(item);
      }
    }
  };

  const handleImportDeviceVideosToTrack = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const loaded: MediaAsset[] = [];
    for (const file of files) {
      try {
        const asset = await createMediaAssetFromFile(file, true);
        if (asset.type === 'video') {
          loaded.push(asset);
        }
      } catch {
        // skip unreadable files
      }
    }
    if (loaded.length > 0) {
      store.addMediaAssets(loaded);
      for (const item of loaded) {
        store.addMediaToTimeline(item, undefined, 'track_video');
      }
    }
  };

  const handleImportOverlayLocalFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const loaded: MediaAsset[] = [];
    for (const file of files) {
      try {
        const asset = await createMediaAssetFromFile(file, true);
        if (asset.type === 'video' || asset.type === 'image') {
          loaded.push(asset);
        }
      } catch {
        // skip unreadable files
      }
    }
    if (loaded.length > 0) {
      store.addMediaAssets(loaded);
      for (const item of loaded) {
        store.addMediaToTimeline(item, undefined, 'track_overlay_fx');
      }
      onNotify(`Đã chèn ${loaded.length} tệp từ máy vào track Overlay.`);
    } else {
      onNotify('Không đọc được tệp Video/Ảnh hợp lệ cho track Overlay.');
    }
  };

  const handleReplaceVideoClipFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetClipId = replacingVideoClipIdRef.current;
    replacingVideoClipIdRef.current = null;
    if (!file || !targetClipId) return;
    try {
      const asset = await createMediaAssetFromFile(file, true);
      if (asset.type !== 'video' && asset.type !== 'image') {
        onNotify('Vui lòng chọn tệp Video hoặc Ảnh hợp lệ.');
        return;
      }
      store.addMediaAssets([asset]);
      const ok = store.replaceClipMedia(targetClipId, asset);
      if (ok) {
        onNotify(`Đã thay thế bằng "${asset.name}"`);
      }
    } catch {
      onNotify('Không thể đọc tệp video/ảnh đã chọn.');
    }
  };

  const handleReplaceClipRequest = (clip: TimelineClip) => {
    store.setIsPlaying(false);
    if (clip.locked) return;

    if (clip.type === 'text') {
      if (clip.captionData) {
        setIsAutoCaptionsOpen(true);
        return;
      }
      if (
        store.playheadTime < clip.startTime - 0.001 ||
        store.playheadTime >= clip.startTime + clip.duration - 0.001
      ) {
        store.setPlayheadTime(
          Math.round(
            (clip.startTime + Math.min(0.25, Math.max(0.05, clip.duration * 0.35))) * 100
          ) / 100
        );
      }
      store.setSelectedClipIds([clip.id]);
      openNonBlockingTextTools();
      return;
    }

    if (clip.type === 'video') {
      replacingVideoClipIdRef.current = clip.id;
      replaceVideoInputRef.current?.click();
      return;
    }

    if (
      clip.trackId === 'track_overlay' ||
      clip.trackId === 'track_overlay_fx' ||
      clip.trackId === 'track_sound' ||
      clip.trackId === 'track_audio'
    ) {
      setReplacingAssetClip(clip);
      setAssetPickerTrack(clip.trackId);
    }
  };

  const handleImportTrack = (trackId: string) => {
    store.setIsPlaying(false);
    if (trackId === 'track_subtitle') {
      setIsAutoCaptionsOpen(true);
      return;
    }
    if (trackId === 'track_video') {
      trackVideoInputRef.current?.click();
      return;
    }
    if (trackId === 'track_text') {
      openNonBlockingTextTools();
      return;
    }
    if (trackId === 'track_effects') {
      store.addAdjustmentClip();
      onNotify('Đã thêm Adjustment Layer (chỉnh Blur, LUT & Duotone ở bảng Thuộc tính).');
      openRightPropertiesFocused('effects');
      return;
    }
    if (
      trackId === 'track_overlay' ||
      trackId === 'track_overlay_fx' ||
      trackId === 'track_sound' ||
      trackId === 'track_audio'
    ) {
      setReplacingAssetClip(null);
      setAssetPickerTrack(trackId);
    }
  };

  const handleReplaceCurrentVideo = () => {
    store.setIsPlaying(false);
    const videoTrackClips = store.project.clips
      .filter((c): c is VideoClip => c.type === 'video' && c.trackId === 'track_video')
      .sort((a, b) => a.startTime - b.startTime);

    if (videoTrackClips.length === 0) {
      trackVideoInputRef.current?.click();
      return;
    }

    const targetClip =
      (selectedClip?.type === 'video' &&
      selectedClip.trackId === 'track_video' &&
      !selectedClip.locked
        ? selectedClip
        : null) ??
      videoTrackClips.find(
        (c) =>
          !c.locked &&
          store.playheadTime >= c.startTime - 0.001 &&
          store.playheadTime < c.startTime + c.duration - 0.001
      ) ??
      videoTrackClips.find((c) => !c.locked) ??
      null;

    if (!targetClip) {
      onNotify('Video trên track đang bị khóa — mở khóa để thay thế.');
      return;
    }

    handleReplaceClipRequest(targetClip);
  };

  const handleAddTextFromPreset = (tpl: BrandTitleTemplate) => {
    store.addTextClip({
      name: tpl.label,
      presetId: tpl.id,
      text: tpl.sampleText,
      fontFamily: tpl.fontFamily,
      fontSize: tpl.fontSize,
      fontWeight: tpl.fontWeight,
      color: tpl.color,
      backgroundColor: tpl.backgroundColor,
      backgroundOpacity: tpl.backgroundOpacity,
      textAlign: tpl.textAlign,
      x: tpl.x,
      y: tpl.y,
    });
    if (!useWorkbenchLayout) {
      setMobileSheet('properties');
    }
  };

  const handleUpdatePositionFromCanvas = (
    clipId: string,
    x: number,
    y: number,
    recordHistory: boolean
  ) => {
    const target = store.project.clips.find((c) => c.id === clipId);
    if (!target || target.locked) return;
    if (target.type === 'overlay' || target.type === 'text' || target.type === 'video') {
      store.updateClip(
        clipId,
        { x, y } as Partial<OverlayClip | TextClip | VideoClip>,
        recordHistory
      );
    }
  };

  const handleUpdatePatchFromCanvas = (
    clipId: string,
    patch: Partial<TimelineClip>,
    recordHistory: boolean
  ) => {
    const target = store.project.clips.find((c) => c.id === clipId);
    if (!target || target.locked) return;
    store.updateClip(clipId, patch, recordHistory);
  };

  const handleDropMediaToTimeline = (
    mediaId: string,
    startTime: number,
    targetTrackId?: string
  ) => {
    const asset = store.project.media.find((m) => m.id === mediaId);
    if (asset) {
      store.addMediaToTimeline(asset, startTime, targetTrackId);
    }
  };

  const handleMoveClipLayerOrder = useCallback(
    (clip: TimelineClip, dir: 'up' | 'down') => {
      if (clip.type === 'overlay') {
        store.reorderLayerClip(clip.id, dir === 'up' ? 'forward' : 'backward');
      } else if (clip.type === 'video') {
        store.reorderVideoClip(clip.id, dir === 'up' ? 'right' : 'left');
      }
    },
    [store]
  );

  const selectedTextClip =
    selectedClip?.type === 'text' ? (selectedClip as TextClip) : null;

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      <input
        ref={quickMediaInputRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        onChange={handleQuickAddFiles}
        className="hidden"
      />
      <input
        ref={trackVideoInputRef}
        type="file"
        multiple
        accept="video/mp4,video/quicktime,video/webm,video/*"
        onChange={handleImportDeviceVideosToTrack}
        className="hidden"
      />
      <input
        ref={trackOverlayLocalInputRef}
        type="file"
        multiple
        accept="video/*,image/*,.mp4,.mov,.webm,.m4v,.png,.jpg,.jpeg,.webp,.gif,.svg"
        onChange={handleImportOverlayLocalFiles}
        className="hidden"
      />
      <input
        ref={replaceVideoInputRef}
        type="file"
        accept="video/*,image/*"
        onChange={handleReplaceVideoClipFile}
        className="hidden"
      />

      {active && (
        <AudioPlaybackEngine
          audioClips={audioClips}
          media={store.project.media}
          tracks={store.project.tracks}
          playheadTime={store.playheadTime}
          isPlaying={store.isPlaying}
        />
      )}

      {useWorkbenchLayout ? (
        /* DESKTOP (>=1024px) & TABLET (768px-1023px) PHOTOSHOP 5-ZONE WORKBENCH */
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Top Split: Left Tool Rail + Drawer | Center Canvas (Always Visible) | Collapsible Right Properties */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <LeftToolPanel
              activeTool={activeTool}
              isDrawerOpen={isLeftDrawerOpen}
              isTablet={isTablet}
              onSelectTool={handleSelectLeftTool}
              onCloseDrawer={() => setIsLeftDrawerOpen(false)}
              tracks={store.project.tracks}
              clips={store.project.clips}
              media={store.project.media}
              selectedClip={selectedClip}
              selectedClipIds={store.selectedClipIds}
              playheadTime={store.playheadTime}
              globalColor={store.project.globalColor?.adjustments}
              brandKit={brandKit}
              isTimelineCollapsed={isTimelineCollapsed}
              onToggleTimelineCollapsed={() => setIsTimelineCollapsed((v) => !v)}
              onUpdateBrandKit={onUpdateBrandKit}
              onSelectClip={(id) => store.setSelectedClipIds(id ? [id] : [])}
              onSeekPlayhead={(t) => {
                store.setIsPlaying(false);
                store.setPlayheadTime(t);
              }}
              onToggleTrackVisible={store.toggleTrackVisible}
              onUpdateClip={store.updateClip}
              onDuplicateClip={store.duplicateClip}
              onDeleteClip={(id) => store.deleteSelectedClips([id])}
              onMoveClipOrder={handleMoveClipLayerOrder}
              onAddMediaAssets={store.addMediaAssets}
              onRemoveMediaAsset={store.removeMediaAsset}
              onAddMediaToTimeline={(asset) => store.addMediaToTimeline(asset)}
              onApplyTemplateClips={(newClips, extra) =>
                store.applyTemplateToProject(newClips, extra)
              }
              onInsertTextClip={store.addTextClip}
              onAddBrandTextPreset={handleAddTextFromPreset}
              onInsertShape={(asset, config, opts) => {
                store.addShapeOverlay(asset, config, opts);
              }}
              onUpdateGlobalColor={(adj) =>
                store.setGlobalColor(
                  adj
                    ? {
                        ...(store.project.globalColor ?? { adjustments: adj }),
                        adjustments: adj,
                      }
                    : undefined
                )
              }
              onAddAdjustmentLayer={() => {
                store.setIsPlaying(false);
                store.addAdjustmentClip();
                onNotify('Đã thêm Adjustment Layer.');
              }}
              onOpenAutoCaptions={() => {
                store.setIsPlaying(false);
                setIsAutoCaptionsOpen(true);
              }}
              onOpenMotionTitleStudio={
                onOpenMotionTitleStudio
                  ? () => {
                      store.setIsPlaying(false);
                      onOpenMotionTitleStudio();
                    }
                  : undefined
              }
              onOpenRightProperties={openRightPropertiesFocused}
              onOpenOverlayInsert={() => {
                store.setIsPlaying(false);
                setIsOverlayInsertOpen(true);
              }}
              onOpenOverlayLocalDevice={() => {
                store.setIsPlaying(false);
                trackOverlayLocalInputRef.current?.click();
              }}
              onOpenOverlayDrive={() => {
                store.setIsPlaying(false);
                setIsOverlayDriveOpen(true);
              }}
              onNotify={onNotify}
            />

            {/* Center Canvas — Always Centered & Never Obscured */}
            <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#101218]">
              <PreviewCanvas
                clips={store.project.clips}
                media={store.project.media}
                tracks={store.project.tracks}
                globalColor={store.project.globalColor}
                luts={luts}
                aspectRatio={store.project.aspectRatio}
                playheadTime={store.playheadTime}
                totalDuration={store.totalDuration}
                isPlaying={store.isPlaying}
                selectedClipIds={store.selectedClipIds}
                canUndo={store.canUndo}
                canRedo={store.canRedo}
                onUndo={store.undo}
                onRedo={store.redo}
                onSetPlayheadTime={store.setPlayheadTime}
                onSetIsPlaying={store.setIsPlaying}
                onSetAspectRatio={store.setAspectRatio}
                onSelectClip={(id) => store.setSelectedClipIds(id ? [id] : [])}
                onUpdateClipPosition={handleUpdatePositionFromCanvas}
                onUpdateClipPatch={handleUpdatePatchFromCanvas}
                onOpenClipEditor={focusTextClipInInspector}
                onOpenTextProperties={focusTextClipInInspector}
                hideTopRatioControls
                showEditorCanvasControls
                canvasZoom={canvasZoom}
                onChangeCanvasZoom={setCanvasZoom}
                showSafeArea={showSafeArea}
                onToggleSafeArea={() => setShowSafeArea((v) => !v)}
                showCenterGuides={showCenterGuides}
                onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
                onEmptyAddMedia={() => quickMediaInputRef.current?.click()}
                previewFullOpen={isPreviewFull}
                onPreviewFullChange={setIsPreviewFull}
                onExportFromPreview={() => {
                  store.setIsPlaying(false);
                  onOpenExport();
                }}
              />
            </main>

            {/* Right Properties Inspector (Docked & Collapsible) */}
            {isRightPropsOpen ? (
              <aside
                className={`${
                  isTablet ? 'w-[252px]' : 'w-[300px]'
                } shrink-0 border-l border-white/10 bg-[#14161B] flex flex-col overflow-hidden`}
              >
                <div className="px-3 py-2 border-b border-white/10 text-xs font-semibold text-[#F5F5F7] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sliders className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                    <span className="truncate">Thuộc tính</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsRightPropsOpen(false)}
                    title="Thu gọn bảng Thuộc tính để mở rộng Canvas"
                    aria-label="Thu gọn bảng Thuộc tính"
                    className="w-6 h-6 rounded-md hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden">
                  <PropertiesPanel
                    selectedClip={selectedClip}
                    selectedCount={store.selectedClipIds.length}
                    media={store.project.media}
                    totalDuration={store.totalDuration}
                    brandKit={brandKit}
                    aspectRatio={store.project.aspectRatio}
                    playheadTime={store.playheadTime}
                    onSeekPlayhead={(t) => {
                      store.setIsPlaying(false);
                      store.setPlayheadTime(t);
                    }}
                    onUpdateClip={store.updateClip}
                    onSetVideoSpeed={store.setVideoClipSpeed}
                    onReorderVideoClip={store.reorderVideoClip}
                    onReorderLayerClip={store.reorderLayerClip}
                    onOpenAutoCaptions={() => {
                      store.setIsPlaying(false);
                      setIsAutoCaptionsOpen(true);
                    }}
                    onOpenMotionTitleStudio={
                      onOpenMotionTitleStudio
                        ? () => {
                            store.setIsPlaying(false);
                            onOpenMotionTitleStudio();
                          }
                        : undefined
                    }
                    onApplySubtitleStyleToAll={store.applySubtitleStyleToAll}
                    clipCount={store.project.clips.length}
                    globalColor={store.project.globalColor}
                    onUpdateGlobalColor={store.setGlobalColor}
                    onSetAspectRatio={store.setAspectRatio}
                    showSafeArea={showSafeArea}
                    onToggleSafeArea={() => setShowSafeArea((v) => !v)}
                    showCenterGuides={showCenterGuides}
                    onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
                    onUpdateShapeOverlay={handleUpdateShapeOverlay}
                    onAddQuickText={openNonBlockingTextTools}
                    onAddAdjustmentLayer={() => {
                      store.setIsPlaying(false);
                      store.addAdjustmentClip();
                      onNotify('Đã thêm Adjustment Layer.');
                    }}
                    focusSection={propsFocusSection}
                    focusTrigger={propsFocusTrigger}
                  />
                </div>
              </aside>
            ) : (
              <aside className="w-9 shrink-0 border-l border-white/10 bg-[#101217] flex flex-col items-center py-2.5 gap-2">
                <button
                  type="button"
                  onClick={() => setIsRightPropsOpen(true)}
                  title="Mở bảng Thuộc tính bên phải"
                  aria-label="Mở bảng Thuộc tính"
                  className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-[#D4A359]/20 border border-white/10 hover:border-[#D4A359]/60 text-[#D4A359] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsRightPropsOpen(true)}
                  title="Thuộc tính"
                  className="w-7 py-2 rounded-lg hover:bg-white/[0.06] text-[#9CA3AF] hover:text-[#F5F5F7] flex flex-col items-center gap-1 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                </button>
              </aside>
            )}
          </div>

          {/* Bottom Timeline with Collapse / Expand Strip */}
          <div className="shrink-0 flex flex-col border-t border-white/[0.09] bg-[#101217]">
            <div className="h-6 px-3 flex items-center justify-between gap-2 bg-[#0D0E12] border-b border-white/[0.06] shrink-0">
              <div className="flex items-center gap-2 text-[10.5px] font-medium text-[#9CA3AF] min-w-0">
                <span className="text-[#E5E7EB] font-semibold">Timeline</span>
                <span className="font-mono-tabular">
                  {store.project.clips.length} lớp · {formatTimecode(store.totalDuration)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsTimelineCollapsed((v) => !v)}
                className="h-5 px-2 rounded hover:bg-white/[0.08] text-[10.5px] font-medium text-[#D1D5DB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {isTimelineCollapsed ? (
                  <>
                    <ChevronUp className="w-3 h-3 text-[#D4A359]" />
                    <span>Mở Timeline</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3 text-[#9CA3AF]" />
                    <span>Thu gọn Timeline</span>
                  </>
                )}
              </button>
            </div>

            {!isTimelineCollapsed && (
              <div
                className={`shrink-0 transition-[height] duration-200 ease-out ${
                  isTablet
                    ? 'h-[214px]'
                    : store.project.aspectRatio === '9:16'
                    ? store.selectedClipIds.length > 0
                      ? 'h-[264px] xl:h-[290px]'
                      : 'h-[228px] xl:h-[256px]'
                    : store.project.aspectRatio === '4:5' || store.project.aspectRatio === '1:1'
                    ? store.selectedClipIds.length > 0
                      ? 'h-[282px] xl:h-[304px]'
                      : 'h-[248px] xl:h-[272px]'
                    : store.selectedClipIds.length > 0
                    ? 'h-[296px] xl:h-[314px]'
                    : 'h-[264px] xl:h-[284px]'
                }`}
              >
                <TimelinePanel
                  tracks={store.project.tracks}
                  clips={store.project.clips}
                  media={store.project.media}
                  selectedClipIds={store.selectedClipIds}
                  playheadTime={store.playheadTime}
                  totalDuration={store.totalDuration}
                  zoom={store.timelineZoom}
                  snapEnabled={store.snapEnabled}
                  onSelectClips={store.setSelectedClipIds}
                  onSetPlayheadTime={store.setPlayheadTime}
                  onSetIsPlaying={store.setIsPlaying}
                  onSetZoom={store.setTimelineZoom}
                  onToggleSnap={() => store.setSnapEnabled((v) => !v)}
                  onToggleTrackMute={store.toggleTrackMute}
                  onToggleTrackVisible={store.toggleTrackVisible}
                  onToggleTrackLocked={store.toggleTrackLocked}
                  onPushHistorySnapshot={store.pushHistorySnapshot}
                  onUpdateClip={store.updateClip}
                  onSetVideoSpeed={store.setVideoClipSpeed}
                  onSplitAtPlayhead={() => store.splitClipAtPlayhead()}
                  onDuplicateSelected={() => {
                    if (store.selectedClipIds[0]) store.duplicateClip(store.selectedClipIds[0]);
                  }}
                  onDeleteSelected={() => store.deleteSelectedClips()}
                  onPackVideos={store.packVideoClipsSequentially}
                  onAddQuickText={openNonBlockingTextTools}
                  onOpenMotionTitleStudio={
                    onOpenMotionTitleStudio
                      ? () => {
                          store.setIsPlaying(false);
                          onOpenMotionTitleStudio();
                        }
                      : undefined
                  }
                  onAddAdjustmentLayer={() => {
                    store.setIsPlaying(false);
                    store.addAdjustmentClip();
                    onNotify('Đã thêm Adjustment Layer (chỉnh Blur, LUT & Duotone ở Thuộc tính).');
                    openRightPropertiesFocused('effects');
                  }}
                  onOpenAutoCaptions={() => {
                    store.setIsPlaying(false);
                    setIsAutoCaptionsOpen(true);
                  }}
                  onMergeSelectedSubtitles={() =>
                    store.mergeSubtitleClips(store.selectedClipIds)
                  }
                  onImportTrack={handleImportTrack}
                  onOpenOverlayInsert={() => {
                    store.setIsPlaying(false);
                    setIsOverlayInsertOpen(true);
                  }}
                  onOpenOverlayLocalDevice={() => {
                    store.setIsPlaying(false);
                    trackOverlayLocalInputRef.current?.click();
                  }}
                  onOpenOverlayDrive={() => {
                    store.setIsPlaying(false);
                    setIsOverlayDriveOpen(true);
                  }}
                  onReplaceCurrentVideo={handleReplaceCurrentVideo}
                  onEditTextClip={focusTextClipInInspector}
                  onReplaceClip={handleReplaceClipRequest}
                  onDeleteClip={(clipId) => store.deleteSelectedClips([clipId])}
                  onDropMediaToTimeline={handleDropMediaToTimeline}
                  sequences={store.project.sequences}
                  activeSequenceId={store.project.activeSequenceId}
                  onSwitchSequence={store.switchProjectSequence}
                  onOpenMusicSync={
                    onOpenMusicSync
                      ? () => {
                          store.setIsPlaying(false);
                          onOpenMusicSync();
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MOBILE (<768px) WORKSPACE: Top Canvas + Middle Timeline + Clean Bottom Tool Bar */
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Top: Aspect-Ratio-Aware Mobile Preview */}
          <div
            className={`shrink-0 border-b border-white/10 transition-[height] duration-200 ease-out ${
              isMobilePreviewCompact
                ? 'h-[23dvh] min-h-[140px] max-h-[26dvh]'
                : store.project.aspectRatio === '9:16'
                ? 'h-[41dvh] min-h-[210px] max-h-[44dvh]'
                : store.project.aspectRatio === '4:5'
                ? 'h-[38dvh] min-h-[195px] max-h-[41dvh]'
                : store.project.aspectRatio === '1:1'
                ? 'h-[36dvh] min-h-[185px] max-h-[39dvh]'
                : 'h-[30dvh] min-h-[165px] max-h-[34dvh]'
            }`}
          >
            <PreviewCanvas
              clips={store.project.clips}
              media={store.project.media}
              tracks={store.project.tracks}
              globalColor={store.project.globalColor}
              luts={luts}
              aspectRatio={store.project.aspectRatio}
              playheadTime={store.playheadTime}
              totalDuration={store.totalDuration}
              isPlaying={store.isPlaying}
              selectedClipIds={store.selectedClipIds}
              canUndo={store.canUndo}
              canRedo={store.canRedo}
              onUndo={store.undo}
              onRedo={store.redo}
              onSetPlayheadTime={store.setPlayheadTime}
              onSetIsPlaying={store.setIsPlaying}
              onSetAspectRatio={store.setAspectRatio}
              onSelectClip={(id) => store.setSelectedClipIds(id ? [id] : [])}
              onUpdateClipPosition={handleUpdatePositionFromCanvas}
              onUpdateClipPatch={handleUpdatePatchFromCanvas}
              onOpenClipEditor={focusTextClipInInspector}
              onOpenTextProperties={focusTextClipInInspector}
              compactMobile
              hideTopRatioControls
              canvasZoom={canvasZoom}
              onChangeCanvasZoom={setCanvasZoom}
              showSafeArea={showSafeArea}
              onToggleSafeArea={() => setShowSafeArea((v) => !v)}
              showCenterGuides={showCenterGuides}
              onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
              onEmptyAddMedia={() => quickMediaInputRef.current?.click()}
              previewFullOpen={isPreviewFull}
              onPreviewFullChange={setIsPreviewFull}
              onExportFromPreview={() => {
                store.setIsPlaying(false);
                onOpenExport();
              }}
              mobileEditorControls={(() => {
                const slowSpeed = mobileSlowMoTargetClip
                  ? clampVideoSpeed(mobileSlowMoTargetClip.speed)
                  : 1;
                const slowActive = Boolean(mobileSlowMoTargetClip && slowSpeed < 0.98);
                const canFade = Boolean(selectedClip && !selectedClip.locked);
                const fIn = selectedClip?.fadeIn ?? 0;
                const fOut = selectedClip?.fadeOut ?? 0;
                return {
                  canSlowMo: Boolean(mobileSlowMoTargetClip),
                  isSlowMoActive: slowActive,
                  slowMoTitle: mobileSlowMoTargetClip
                    ? slowActive
                      ? `Slow Motion (${Math.round(slowSpeed * 100)}%) — Nhấn để về 100%`
                      : 'Slow Motion 50% (0.5x)'
                    : 'Chọn hoặc đặt Playhead lên video để bật Slow Motion',
                  onToggleSlowMo: () => {
                    if (!mobileSlowMoTargetClip) return;
                    store.setVideoClipSpeed(mobileSlowMoTargetClip.id, slowActive ? 1 : 0.5);
                    if (!store.selectedClipIds.includes(mobileSlowMoTargetClip.id)) {
                      store.setSelectedClipIds([mobileSlowMoTargetClip.id]);
                    }
                  },
                  canFade,
                  fadeInActive: fIn > 0.01,
                  fadeInTitle:
                    fIn > 0.01 ? `Fade In: ${fIn.toFixed(1)}s` : 'Fade In (Nhấn để bật)',
                  onCycleFadeIn: () => cycleMobileFade('fadeIn'),
                  fadeOutActive: fOut > 0.01,
                  fadeOutTitle:
                    fOut > 0.01 ? `Fade Out: ${fOut.toFixed(1)}s` : 'Fade Out (Nhấn để bật)',
                  onCycleFadeOut: () => cycleMobileFade('fadeOut'),
                  isPreviewCompact: isMobilePreviewCompact,
                  onTogglePreviewCompact: () => setIsMobilePreviewCompact((v) => !v),
                };
              })()}
            />
          </div>

          {/* Middle: Timeline */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <TimelinePanel
              tracks={store.project.tracks}
              clips={store.project.clips}
              media={store.project.media}
              selectedClipIds={store.selectedClipIds}
              playheadTime={store.playheadTime}
              totalDuration={store.totalDuration}
              zoom={store.timelineZoom}
              snapEnabled={store.snapEnabled}
              canUndo={store.canUndo}
              canRedo={store.canRedo}
              onUndo={store.undo}
              onRedo={store.redo}
              onOpenMobileProperties={() => setMobileSheet('properties')}
              onOpenMobileMedia={() => {
                store.setIsPlaying(false);
                setMobileSheet('media');
              }}
              onSelectClips={store.setSelectedClipIds}
              onSetPlayheadTime={store.setPlayheadTime}
              onSetIsPlaying={store.setIsPlaying}
              onSetZoom={store.setTimelineZoom}
              onToggleSnap={() => store.setSnapEnabled((v) => !v)}
              onToggleTrackMute={store.toggleTrackMute}
              onToggleTrackVisible={store.toggleTrackVisible}
              onToggleTrackLocked={store.toggleTrackLocked}
              onPushHistorySnapshot={store.pushHistorySnapshot}
              onUpdateClip={store.updateClip}
              onSetVideoSpeed={store.setVideoClipSpeed}
              onSplitAtPlayhead={() => store.splitClipAtPlayhead()}
              onDuplicateSelected={() => {
                if (store.selectedClipIds[0]) store.duplicateClip(store.selectedClipIds[0]);
              }}
              onDeleteSelected={() => store.deleteSelectedClips()}
              onPackVideos={store.packVideoClipsSequentially}
              onAddQuickText={openNonBlockingTextTools}
              onOpenMotionTitleStudio={
                onOpenMotionTitleStudio
                  ? () => {
                      store.setIsPlaying(false);
                      onOpenMotionTitleStudio();
                    }
                  : undefined
              }
              onAddAdjustmentLayer={() => {
                store.setIsPlaying(false);
                store.addAdjustmentClip();
                onNotify('Đã thêm Adjustment Layer (chỉnh Blur, LUT & Duotone ở Thuộc tính).');
                setMobileSheet('properties');
              }}
              onOpenAutoCaptions={() => {
                store.setIsPlaying(false);
                setIsAutoCaptionsOpen(true);
              }}
              onMergeSelectedSubtitles={() =>
                store.mergeSubtitleClips(store.selectedClipIds)
              }
              onImportTrack={handleImportTrack}
              onOpenOverlayInsert={() => {
                store.setIsPlaying(false);
                setIsOverlayInsertOpen(true);
              }}
              onOpenOverlayLocalDevice={() => {
                store.setIsPlaying(false);
                trackOverlayLocalInputRef.current?.click();
              }}
              onOpenOverlayDrive={() => {
                store.setIsPlaying(false);
                setIsOverlayDriveOpen(true);
              }}
              onReplaceCurrentVideo={handleReplaceCurrentVideo}
              onEditTextClip={focusTextClipInInspector}
              onReplaceClip={handleReplaceClipRequest}
              onDeleteClip={(clipId) => store.deleteSelectedClips([clipId])}
              onDropMediaToTimeline={handleDropMediaToTimeline}
              sequences={store.project.sequences}
              activeSequenceId={store.project.activeSequenceId}
              onSwitchSequence={store.switchProjectSequence}
              onOpenMusicSync={
                onOpenMusicSync
                  ? () => {
                      store.setIsPlaying(false);
                      onOpenMusicSync();
                    }
                  : undefined
              }
            />
          </div>

          {/* Mobile Bottom Editor Tool Bar (>=44px touch targets) */}
          <nav
            aria-label="Công cụ chỉnh sửa Mobile"
            className="shrink-0 bg-[#0D0E12]/95 border-t border-white/[0.08] pb-safe grid grid-cols-6 gap-0.5 px-1 py-1"
          >
            {(
              [
                { id: 'layers', label: 'Layers', icon: Layers },
                { id: 'text', label: 'Chữ', icon: Type },
                { id: 'shapes', label: 'Hình', icon: Shapes },
                { id: 'media', label: 'Media', icon: FolderKanban },
                { id: 'color', label: 'Màu', icon: Palette },
                { id: 'properties', label: 'Thuộc tính', icon: Sliders },
              ] as const
            ).map((btn) => {
              const Icon = btn.icon;
              const isActive = mobileSheet === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    store.setIsPlaying(false);
                    setMobileSheet(isActive ? 'none' : btn.id);
                  }}
                  className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#D4A359]/20 text-[#E8C587]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate max-w-full px-0.5">{btn.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {/* Mobile Non-Obscuring Slide-Up Drawers (keepTopPreviewVisible keeps Canvas visible!) */}
      <MobileDrawer
        isOpen={mobileSheet === 'media'}
        title="Media Library"
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="h-full">
          <MediaLibraryPanel
            media={store.project.media}
            onAddMediaAssets={store.addMediaAssets}
            onRemoveMediaAsset={store.removeMediaAsset}
            onAddToTimeline={(asset) => {
              store.addMediaToTimeline(asset);
              setMobileSheet('none');
            }}
          />
        </div>
      </MobileDrawer>

      <MobileDrawer
        isOpen={mobileSheet === 'layers'}
        title={`Các lớp (${store.project.clips.length})`}
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="h-full">
          <LayersDrawer
            tracks={store.project.tracks}
            clips={store.project.clips}
            media={store.project.media}
            selectedClipIds={store.selectedClipIds}
            playheadTime={store.playheadTime}
            onSelectClip={(id) => store.setSelectedClipIds(id ? [id] : [])}
            onSeekPlayhead={(t) => {
              store.setIsPlaying(false);
              store.setPlayheadTime(t);
            }}
            onToggleTrackVisible={store.toggleTrackVisible}
            onToggleClipLock={(clip) =>
              store.updateClip(clip.id, { locked: !clip.locked }, true)
            }
            onDuplicateClip={store.duplicateClip}
            onDeleteClip={(id) => store.deleteSelectedClips([id])}
            onMoveClipOrder={handleMoveClipLayerOrder}
            onOpenOverlayInsert={() => {
              store.setIsPlaying(false);
              setMobileSheet('none');
              setIsOverlayInsertOpen(true);
            }}
            onOpenOverlayLocalDevice={() => {
              store.setIsPlaying(false);
              setMobileSheet('none');
              trackOverlayLocalInputRef.current?.click();
            }}
            onOpenOverlayDrive={() => {
              store.setIsPlaying(false);
              setMobileSheet('none');
              setIsOverlayDriveOpen(true);
            }}
          />
        </div>
      </MobileDrawer>

      <MobileDrawer
        isOpen={mobileSheet === 'text'}
        title="Chữ & Mẫu Title"
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="h-full">
          <TextToolsDrawer
            brandKit={brandKit}
            selectedTextClip={selectedTextClip}
            playheadTime={store.playheadTime}
            onInsertTextClip={store.addTextClip}
            onUpdateTextClip={(id, patch, rec) => store.updateClip(id, patch, rec)}
            onAddBrandTextPreset={handleAddTextFromPreset}
            onOpenAutoCaptions={() => {
              store.setIsPlaying(false);
              setMobileSheet('none');
              setIsAutoCaptionsOpen(true);
            }}
            onOpenMotionTitleStudio={
              onOpenMotionTitleStudio
                ? () => {
                    store.setIsPlaying(false);
                    setMobileSheet('none');
                    onOpenMotionTitleStudio();
                  }
                : undefined
            }
            onOpenProperties={() => setMobileSheet('properties')}
            onNotify={onNotify}
          />
        </div>
      </MobileDrawer>

      <MobileDrawer
        isOpen={mobileSheet === 'shapes'}
        title="Hình khối & Brand Kit"
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="h-full">
          <ShapesToolsDrawer
            brandKit={brandKit}
            onUpdateBrandKit={onUpdateBrandKit}
            media={store.project.media}
            clips={store.project.clips}
            playheadTime={store.playheadTime}
            onAddMediaAssets={store.addMediaAssets}
            onApplyTemplateClips={(newClips, extra) => {
              store.applyTemplateToProject(newClips, extra);
              setMobileSheet('none');
            }}
            onAddTextPreset={handleAddTextFromPreset}
            onInsertShape={(asset, config, opts) => {
              store.addShapeOverlay(asset, config, opts);
            }}
            onOpenProperties={() => setMobileSheet('properties')}
          />
        </div>
      </MobileDrawer>

      <MobileDrawer
        isOpen={mobileSheet === 'color'}
        title="Màu sắc & Duotone"
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="p-3">
          {selectedClip &&
          (selectedClip.type === 'video' || selectedClip.type === 'adjustment') ? (
            <ColorAndDuotoneEditor
              title={`Màu & Duotone · ${selectedClip.name}`}
              colorAdjustments={selectedClip.colorAdjustments}
              disabled={selectedClip.locked}
              onChange={(nextAdj, rec) =>
                store.updateClip(selectedClip.id, { colorAdjustments: nextAdj }, rec)
              }
            />
          ) : (
            <ColorAndDuotoneEditor
              title="Màu tổng thể & Duotone"
              colorAdjustments={store.project.globalColor?.adjustments}
              onChange={(nextAdj) =>
                store.setGlobalColor({
                  ...(store.project.globalColor ?? { adjustments: nextAdj }),
                  adjustments: nextAdj,
                })
              }
            />
          )}
        </div>
      </MobileDrawer>

      <MobileDrawer
        isOpen={mobileSheet === 'brand'}
        title="Brand Kit — Thiện Linh Plywood"
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="h-full">
          <BrandKitPanel
            brandKit={brandKit}
            onUpdateBrandKit={onUpdateBrandKit}
            media={store.project.media}
            clips={store.project.clips}
            playheadTime={store.playheadTime}
            onAddMediaAssets={store.addMediaAssets}
            onApplyTemplateClips={(newClips, extra) => {
              store.applyTemplateToProject(newClips, extra);
              setMobileSheet('none');
            }}
            onAddTextPreset={handleAddTextFromPreset}
          />
        </div>
      </MobileDrawer>

      <MobileDrawer
        isOpen={mobileSheet === 'properties'}
        title={selectedClip ? `Thuộc tính · ${selectedClip.name}` : 'Thuộc tính Canvas & Dự án'}
        keepTopPreviewVisible
        collapsible
        onClose={() => setMobileSheet('none')}
      >
        <div className="h-full">
          <PropertiesPanel
            selectedClip={selectedClip}
            selectedCount={store.selectedClipIds.length}
            media={store.project.media}
            totalDuration={store.totalDuration}
            brandKit={brandKit}
            aspectRatio={store.project.aspectRatio}
            playheadTime={store.playheadTime}
            onSeekPlayhead={(t) => {
              store.setIsPlaying(false);
              store.setPlayheadTime(t);
            }}
            onUpdateClip={store.updateClip}
            onSetVideoSpeed={store.setVideoClipSpeed}
            onReorderVideoClip={store.reorderVideoClip}
            onReorderLayerClip={store.reorderLayerClip}
            onOpenAutoCaptions={() => {
              store.setIsPlaying(false);
              setMobileSheet('none');
              setIsAutoCaptionsOpen(true);
            }}
            onOpenMotionTitleStudio={
              onOpenMotionTitleStudio
                ? () => {
                    store.setIsPlaying(false);
                    setMobileSheet('none');
                    onOpenMotionTitleStudio();
                  }
                : undefined
            }
            onApplySubtitleStyleToAll={store.applySubtitleStyleToAll}
            clipCount={store.project.clips.length}
            globalColor={store.project.globalColor}
            onUpdateGlobalColor={store.setGlobalColor}
            onSetAspectRatio={store.setAspectRatio}
            showSafeArea={showSafeArea}
            onToggleSafeArea={() => setShowSafeArea((v) => !v)}
            showCenterGuides={showCenterGuides}
            onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
            onUpdateShapeOverlay={handleUpdateShapeOverlay}
            onAddQuickText={() => setMobileSheet('text')}
            onAddAdjustmentLayer={() => {
              store.setIsPlaying(false);
              store.addAdjustmentClip();
              onNotify('Đã thêm Adjustment Layer.');
            }}
          />
        </div>
      </MobileDrawer>

      {/* Track Asset Picker & Auto Captions */}
      <TrackAssetPickerModal
        isOpen={assetPickerTrack !== null}
        targetTrackId={assetPickerTrack}
        playheadTime={store.playheadTime}
        replacingClipName={replacingAssetClip?.name ?? null}
        onClose={() => {
          setAssetPickerTrack(null);
          setReplacingAssetClip(null);
        }}
        onSelectMediaAsset={(asset, targetTrackId) => {
          store.addMediaAssets([asset]);
          if (replacingAssetClip) {
            const ok = store.replaceClipMedia(replacingAssetClip.id, asset);
            if (ok) {
              onNotify(`Đã thay thế "${replacingAssetClip.name}" bằng "${asset.name}"`);
            }
            setReplacingAssetClip(null);
            return;
          }
          store.addMediaToTimeline(asset, undefined, targetTrackId);
        }}
        onOpenAssetsManager={
          onOpenAssetsManager
            ? () => {
                setReplacingAssetClip(null);
                onOpenAssetsManager();
              }
            : undefined
        }
        onOpenOverlayInsert={() => {
          store.setIsPlaying(false);
          setIsOverlayInsertOpen(true);
        }}
        onOpenOverlayLocalDevice={() => {
          store.setIsPlaying(false);
          trackOverlayLocalInputRef.current?.click();
        }}
        onOpenOverlayDrive={() => {
          store.setIsPlaying(false);
          setIsOverlayDriveOpen(true);
        }}
      />

      <OverlayInsertTemplateModal
        isOpen={isOverlayInsertOpen}
        playheadTime={store.playheadTime}
        aspectRatio={store.project.aspectRatio}
        onClose={() => setIsOverlayInsertOpen(false)}
        onInsertTitleTemplate={(preset) => {
          store.addTextClip({ ...preset, trackId: 'track_overlay_fx' });
          openRightPropertiesFocused('default');
        }}
        onInsertMotionTitleTemplate={(payload) => {
          const inserted = store.addMotionTitleClip(
            payload,
            'playhead',
            'track_overlay_fx'
          );
          store.setPlayheadTime(
            roundTime(inserted.startTime + Math.min(0.8, inserted.duration * 0.35))
          );
          openRightPropertiesFocused('default');
        }}
        onOpenBrandAssetsOverlay={() => {
          setReplacingAssetClip(null);
          setAssetPickerTrack('track_overlay_fx');
        }}
        onNotify={onNotify}
      />

      <OverlayDrivePickerModal
        isOpen={isOverlayDriveOpen}
        playheadTime={store.playheadTime}
        onClose={() => setIsOverlayDriveOpen(false)}
        onImportAssetsToOverlay={(assets) => {
          store.addMediaAssets(assets);
          for (const item of assets) {
            store.addMediaToTimeline(item, undefined, 'track_overlay_fx');
          }
        }}
        onNotify={onNotify}
      />

      <AutoCaptionsModal
        isOpen={isAutoCaptionsOpen}
        project={store.project}
        brandKit={brandKit}
        selectedClipIds={store.selectedClipIds}
        onClose={() => setIsAutoCaptionsOpen(false)}
        onApplySubtitlesToTimeline={(clips, replaceExisting) => {
          store.replaceSubtitleClips(clips, replaceExisting);
        }}
        onSeekAndPlayPreview={(startSec, endSec) => {
          previewStopAtRef.current = endSec;
          store.setPlayheadTime(startSec);
          store.setIsPlaying(true);
        }}
      />
    </div>
  );
};
