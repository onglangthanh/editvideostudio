import React, { useState } from 'react';
import { Cloud, CloudDownload, Loader2, X } from 'lucide-react';
import {
  PublicDriveSyncResult,
  resolvePublicDriveFolder,
  syncPublicDriveToLocal,
} from '../cloud-sync/googleDriveSync';
import { GoogleDriveSyncConfig } from '../types/template';

interface GoogleDriveSettingsModalProps {
  isOpen: boolean;
  config: GoogleDriveSyncConfig;
  onClose: () => void;
  onSaveConfig: (next: GoogleDriveSyncConfig) => Promise<void>;
  onSyncedFromDrive?: (result: PublicDriveSyncResult) => Promise<void> | void;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

export const GoogleDriveSettingsModal: React.FC<GoogleDriveSettingsModalProps> = ({
  isOpen,
  config,
  onClose,
  onSaveConfig,
  onSyncedFromDrive,
  onNotify,
}) => {
  const [folderInput, setFolderInput] = useState(
    config.publicFolderInput || config.rootFolderId || ''
  );
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const handleSync = async () => {
    const trimmed = folderInput.trim();
    if (!trimmed) {
      onNotify('err', 'Vui lòng nhập link hoặc ID thư mục Google Drive công khai.');
      return;
    }
    setBusy(true);
    try {
      const folder = await resolvePublicDriveFolder(trimmed);
      await onSaveConfig({
        ...config,
        enabled: true,
        publicFolderInput: trimmed,
        rootFolderId: folder.id,
        rootFolderName: folder.name,
      });
      const result = await syncPublicDriveToLocal({
        rootFolderInput: folder.id,
      });
      if (onSyncedFromDrive) {
        await onSyncedFromDrive(result);
      }
      onNotify('ok', result.message);
      onClose();
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Đồng bộ Google Drive thất bại.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#14161B] border border-white/15 p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-display font-bold text-[#F5F5F7]">
            <Cloud className="w-4 h-4 text-[#D4A359]" />
            <span>Đồng bộ Google Drive công khai</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1 text-[#9CA3AF] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs">
          <label className="block text-[#D1D5DB] font-medium">
            Link hoặc ID thư mục Google Drive công khai
          </label>
          <input
            type="text"
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/..."
            className="w-full min-h-[38px] px-3 rounded-xl bg-[#0B0C0E] border border-white/15 text-xs text-[#F5F5F7]"
          />
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[36px] px-3.5 rounded-xl bg-[#1B1E25] text-xs text-[#D1D5DB] cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={busy || !folderInput.trim()}
            onClick={() => void handleSync()}
            className="min-h-[36px] px-4 rounded-xl bg-[#D4A359] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CloudDownload className="w-3.5 h-3.5" />
            )}
            <span>Đồng bộ ngay</span>
          </button>
        </div>
      </div>
    </div>
  );
};
