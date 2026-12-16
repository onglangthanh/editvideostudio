import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Unlock } from 'lucide-react';
import {
  ClipPermissionLevel,
  TemplateComponent,
  resolveComponentPermission,
} from '../types/template';

export type BulkTemplateLockAction = 'lock_brand' | 'lock_all' | 'unlock_all';

export function getUnlockedPermissionForComponent(
  comp: TemplateComponent
): ClipPermissionLevel {
  if (comp.kind === 'video_slot' || comp.kind === 'image_slot') return 'replaceable';
  if (comp.kind === 'text' || comp.kind === 'audio') return 'editable';
  return 'optional';
}

export function computeFloatingMenuPosition(
  triggerRect: DOMRect,
  menuW = 92,
  menuH = 48
): { top: number; left: number; placement: 'above' | 'below' } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 10;

  const left = Math.max(
    8,
    Math.min(vw - menuW - 8, Math.round(triggerRect.left + triggerRect.width / 2 - menuW / 2))
  );

  const aboveTop = Math.round(triggerRect.top - menuH - gap);
  const belowTop = Math.round(triggerRect.bottom + gap);

  if (aboveTop >= 8) {
    return { top: aboveTop, left, placement: 'above' };
  }
  return {
    top: Math.max(8, Math.min(vh - menuH - 8, belowTop)),
    left,
    placement: 'below',
  };
}

interface FloatingLockMenuPortalProps {
  isOpen: boolean;
  isLockedState: boolean;
  isUnlockedState: boolean;
  pos: { top: number; left: number; placement: 'above' | 'below' };
  menuRef?: React.RefObject<HTMLDivElement | null>;
  onSelectLock: (e: React.MouseEvent) => void;
  onSelectUnlock: (e: React.MouseEvent) => void;
  onClose: () => void;
  /** When true, closes on outside pointerdown without blocking pointer events behind it. */
  nonBlockingBackdrop?: boolean;
}

export const FloatingLockMenuPortal: React.FC<FloatingLockMenuPortalProps> = ({
  isOpen,
  isLockedState,
  isUnlockedState,
  pos,
  menuRef,
  onSelectLock,
  onSelectUnlock,
  onClose,
  nonBlockingBackdrop = false,
}) => {
  const internalRef = useRef<HTMLDivElement>(null);
  const resolvedRef = menuRef ?? internalRef;

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !nonBlockingBackdrop) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (resolvedRef.current && target && resolvedRef.current.contains(target)) {
        return;
      }
      onClose();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [isOpen, nonBlockingBackdrop, onClose, resolvedRef]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <>
      {!nonBlockingBackdrop && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        />
      )}
      <div
        ref={resolvedRef}
        role="menu"
        style={{
          position: 'fixed',
          top: `${pos.top}px`,
          left: `${pos.left}px`,
          zIndex: 9999,
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-1.5 p-1.5 rounded-xl bg-[#1C2029] border border-[#D4A359]/65 shadow-[0_16px_40px_rgba(0,0,0,0.85)] ring-1 ring-black/75"
      >
        <button
          type="button"
          role="menuitem"
          onClick={onSelectLock}
          aria-label="Khóa"
          title="Khóa"
          className={`min-w-[38px] min-h-[38px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
            isLockedState
              ? 'bg-[#D4A359]/25 border-[#D4A359] text-[#FDE68A]'
              : 'bg-[#111317] hover:bg-white/10 border-white/10 text-[#E5E7EB]'
          }`}
        >
          <Lock className="w-4 h-4" />
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={onSelectUnlock}
          aria-label="Mở khóa"
          title="Mở khóa"
          className={`min-w-[38px] min-h-[38px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
            isUnlockedState
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
              : 'bg-[#111317] hover:bg-white/10 border-white/10 text-[#E5E7EB]'
          }`}
        >
          <Unlock className="w-4 h-4" />
        </button>

        {/* Pointer caret indicating separate elevated floating layer */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%) rotate(45deg)',
            ...(pos.placement === 'above' ? { bottom: '-5px' } : { top: '-5px' }),
          }}
          className={`w-2.5 h-2.5 bg-[#1C2029] ${
            pos.placement === 'above'
              ? 'border-r border-b border-[#D4A359]/65'
              : 'border-l border-t border-[#D4A359]/65'
          }`}
        />
      </div>
    </>,
    document.body
  );
};

interface TemplateLockQuickMenuProps {
  /** Selected or target layer component for per-layer lock/unlock. */
  component?: TemplateComponent | null;
  /** All template components (used to reflect aggregate lock state when no layer is selected). */
  allComponents?: TemplateComponent[];
  /** Callback to update a single layer's permission. */
  onChangePermission?: (compId: string, nextPerm: ClipPermissionLevel) => void;
  /** Callback to run template-wide lock/unlock. */
  onBulkLockAction?: (action: BulkTemplateLockAction) => void;
  /** Optional accessible label override. */
  ariaLabel?: string;
}

export const TemplateLockQuickMenu: React.FC<TemplateLockQuickMenuProps> = ({
  component = null,
  allComponents,
  onChangePermission,
  onBulkLockAction,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    placement: 'above' | 'below';
  }>({
    top: 0,
    left: 0,
    placement: 'above',
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const currentPerm: ClipPermissionLevel | null = component
    ? resolveComponentPermission(component)
    : null;

  const totalCount = allComponents?.length ?? 0;
  const lockedCount = allComponents
    ? allComponents.filter((c) => {
        const p = resolveComponentPermission(c);
        return p === 'locked' || p === 'admin_only';
      }).length
    : 0;

  const isLockedState = component
    ? currentPerm === 'locked' || currentPerm === 'admin_only'
    : totalCount > 0 && lockedCount === totalCount;

  const isUnlockedState = component
    ? !isLockedState
    : totalCount > 0 && lockedCount === 0;

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuW = menuRef.current?.offsetWidth ?? 92;
      const menuH = menuRef.current?.offsetHeight ?? 48;
      setMenuPos(computeFloatingMenuPosition(rect, menuW, menuH));
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, component?.id, totalCount]);

  const canModifyLayer = Boolean(component && onChangePermission);
  const canBulk = Boolean(onBulkLockAction);

  if (!canModifyLayer && !canBulk) {
    return null;
  }

  const StateIcon = isLockedState ? Lock : Unlock;
  const triggerLabel = ariaLabel || (isLockedState ? 'Khóa' : 'Mở khóa');

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!open) {
      const rect = e.currentTarget.getBoundingClientRect();
      setMenuPos(computeFloatingMenuPosition(rect, 92, 48));
    }
    setOpen((v) => !v);
  };

  const handleSelectLock = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (component && onChangePermission) {
      onChangePermission(component.id, 'locked');
    } else if (onBulkLockAction) {
      onBulkLockAction('lock_all');
    }
    setOpen(false);
  };

  const handleSelectUnlock = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (component && onChangePermission) {
      onChangePermission(component.id, getUnlockedPermissionForComponent(component));
    } else if (onBulkLockAction) {
      onBulkLockAction('unlock_all');
    }
    setOpen(false);
  };

  return (
    <div
      className="relative inline-flex shrink-0"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        title={triggerLabel}
        aria-label={triggerLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] p-1.5 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
          open
            ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
            : isLockedState
            ? 'bg-[#1F1A12] hover:bg-[#2C2418] border-[#D4A359]/55 text-[#E8C587]'
            : 'bg-[#10261F] hover:bg-[#15352B] border-emerald-500/45 text-emerald-300'
        }`}
      >
        <StateIcon className="w-3.5 h-3.5 shrink-0" />
      </button>

      <FloatingLockMenuPortal
        isOpen={open}
        isLockedState={isLockedState}
        isUnlockedState={isUnlockedState}
        pos={menuPos}
        menuRef={menuRef}
        onSelectLock={handleSelectLock}
        onSelectUnlock={handleSelectUnlock}
        onClose={() => setOpen(false)}
      />
    </div>
  );
};
