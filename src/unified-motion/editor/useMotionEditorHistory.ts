import { useCallback, useEffect, useRef, useState } from 'react';
import { UniversalLayerRecord, UniversalMotionTemplate } from '../universalTypes';
import { syncTemplateDerivedFields } from './layerOperations';

const MAX_HISTORY = 60;

export function useMotionEditorHistory(initialTemplate: UniversalMotionTemplate) {
  const [present, setPresent] = useState<UniversalMotionTemplate>(() => initialTemplate);
  const [past, setPast] = useState<UniversalMotionTemplate[]>([]);
  const [future, setFuture] = useState<UniversalMotionTemplate[]>([]);
  const [clipboard, setClipboard] = useState<UniversalLayerRecord[]>([]);

  const presentRef = useRef(present);
  presentRef.current = present;
  const dragBaselineRef = useRef<UniversalMotionTemplate | null>(null);

  const resetHistory = useCallback((next: UniversalMotionTemplate) => {
    dragBaselineRef.current = null;
    setPast([]);
    setFuture([]);
    setPresent(next);
  }, []);

  /** Commit an immediate discrete change onto Undo stack */
  const commitTemplate = useCallback(
    (
      updater:
        | UniversalMotionTemplate
        | ((prev: UniversalMotionTemplate) => UniversalMotionTemplate)
    ) => {
      dragBaselineRef.current = null;
      setPresent((curr) => {
        const next = syncTemplateDerivedFields(
          typeof updater === 'function' ? updater(curr) : updater
        );
        if (next === curr) return curr;
        setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), curr]);
        setFuture([]);
        return next;
      });
    },
    []
  );

  /** Update smoothly during pointer drags / scrubbing sliders without flooding Undo history */
  const setTransientTemplate = useCallback(
    (
      updater:
        | UniversalMotionTemplate
        | ((prev: UniversalMotionTemplate) => UniversalMotionTemplate)
    ) => {
      setPresent((curr) => {
        if (!dragBaselineRef.current) {
          dragBaselineRef.current = curr;
        }
        return syncTemplateDerivedFields(
          typeof updater === 'function' ? updater(curr) : updater
        );
      });
    },
    []
  );

  /** Finalize an interactive drag so it becomes a single clean Undo step */
  const finalizeTransientCommit = useCallback(() => {
    const baseline = dragBaselineRef.current;
    dragBaselineRef.current = null;
    if (!baseline) return;
    if (JSON.stringify(baseline) !== JSON.stringify(presentRef.current)) {
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), baseline]);
      setFuture([]);
    }
  }, []);

  const undo = useCallback(() => {
    dragBaselineRef.current = null;
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [presentRef.current, ...f.slice(0, MAX_HISTORY - 1)]);
      setPresent(previous);
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    dragBaselineRef.current = null;
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), presentRef.current]);
      setPresent(next);
      return f.slice(1);
    });
  }, []);

  const copyLayers = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    const copied = presentRef.current.layers
      .filter((l) => idSet.has(l.id) && l.type !== 'group')
      .map((l) => JSON.parse(JSON.stringify(l)) as UniversalLayerRecord);
    if (copied.length > 0) {
      setClipboard(copied);
    }
    return copied.length;
  }, []);

  useEffect(() => {
    presentRef.current = present;
  }, [present]);

  return {
    template: present,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    clipboardCount: clipboard.length,
    clipboard,
    resetHistory,
    commitTemplate,
    setTransientTemplate,
    finalizeTransientCommit,
    undo,
    redo,
    copyLayers,
  };
}
