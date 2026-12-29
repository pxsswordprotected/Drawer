import React, { useRef, useState, useEffect } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import { COLOR_OPTIONS } from './ColorSwatch';
import { storageService } from '@/shared/storage';
import { downloadJson } from '@/shared/exportHighlights';
import { DebugLogControls } from './DebugLogControls';
import { duration } from '@/design/tokens';
import { Button } from './ui/Button';
import { HoldButton } from './ui/HoldButton';
import { Swatch } from './ui/Swatch';
import { ToggleRow } from './ui/ToggleRow';

export const DrawerSettings: React.FC = () => {
  const resetLogoPosition = useDrawerStore((state) => state.resetLogoPosition);
  const defaultColor = useDrawerStore((state) => state.defaultColor);
  const setDefaultColor = useDrawerStore((state) => state.setDefaultColor);
  const openPdfs = useDrawerStore((state) => state.openPdfs);
  const setOpenPdfs = useDrawerStore((state) => state.setOpenPdfs);
  const allHighlights = useDrawerStore((state) => state.allHighlights);
  const importBackup = useDrawerStore((state) => state.importBackup);
  const deleteAllHighlights = useDrawerStore((state) => state.deleteAllHighlights);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState(false);
  const [backupSuccess, setBackupSuccess] = useState(false);

  const [isHolding, setIsHolding] = useState(false);
  const [isDeleted, setIsDeleted] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startDelete = () => {
    setIsHolding(true);
    holdTimerRef.current = setTimeout(() => {
      setIsHolding(false);
      setIsDeleted(true);
      deleteAllHighlights();
      resetTimerRef.current = setTimeout(() => {
        setIsDeleted(false);
      }, 2000);
    }, duration.hold);
  };

  const stopDelete = () => {
    // Abort the deletion timer
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    // Reset the visual state (scale and fill)
    setIsHolding(false);
  };

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleBackup = async () => {
    const json = await storageService.exportHighlights();
    downloadJson(json);
    setBackupSuccess(true);
    setTimeout(() => setBackupSuccess(false), 2000);
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRestoreError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await importBackup(reader.result as string);
        setRestoreSuccess(true);
        setTimeout(() => setRestoreSuccess(false), 2000);
      } catch {
        setRestoreError(
          'Data could not be restored as the file format is not recognized. Please select a backup file that was exported from this extension.'
        );
      }
    };
    reader.readAsText(file);

    e.target.value = '';
  };

  return (
    // kept off-scale: gap-[20px] between sections of a fixed-height, vertically centred column
    <div className="flex flex-col gap-[20px] px-drawer-inset py-3 h-full justify-center">
      {/* Highlights */}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-caption font-default">Highlights</span>
        <div className="flex items-center justify-between">
          <span className="text-primary text-compact font-default">Color</span>
          <div className="flex items-center gap-4">
            {COLOR_OPTIONS.map((opt) => (
              <Swatch
                key={opt.value}
                color={opt.value}
                selected={defaultColor === opt.value}
                onClick={() => setDefaultColor(opt.value)}
                aria-label={`${opt.name} highlight color`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* General */}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-caption font-default">General</span>
        <ToggleRow label="Open PDFs in Drawer" checked={openPdfs} onChange={setOpenPdfs} />
        <div className="flex items-center gap-2">
          <Button sharp onClick={resetLogoPosition}>
            Reset position
          </Button>
          {/* Debug log (debug builds only) */}
          {__DRAWER_DEBUG__ && <DebugLogControls />}
        </div>
      </div>

      {/* Data */}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-caption font-default">Data</span>
        <div className="flex items-center gap-2">
          <Button
            sharp
            done={backupSuccess}
            blocked={allHighlights.length === 0 || backupSuccess}
            onClick={() => !backupSuccess && handleBackup()}
          >
            Backup
          </Button>
          <Button
            sharp
            done={restoreSuccess}
            blocked={restoreSuccess}
            onClick={() => !restoreSuccess && fileInputRef.current?.click()}
          >
            Restore
          </Button>
          <HoldButton
            sharp
            variant="solid"
            label="Delete all"
            holding={isHolding}
            holdMs={duration.hold}
            done={isDeleted}
            empty={allHighlights.length === 0}
            onPointerDown={allHighlights.length > 0 && !isDeleted ? startDelete : undefined}
            onPointerUp={allHighlights.length > 0 && !isDeleted ? stopDelete : undefined}
            onPointerLeave={allHighlights.length > 0 && !isDeleted ? stopDelete : undefined}
            onPointerCancel={allHighlights.length > 0 && !isDeleted ? stopDelete : undefined}
          />
          {/* kept raw: one-off, the hidden file picker Restore opens */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleRestore}
            className="hidden"
          />
        </div>
        {restoreError && <p className="text-danger text-caption font-default">{restoreError}</p>}
      </div>
    </div>
  );
};
