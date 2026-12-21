import React, { useRef, useState, useEffect } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import { COLOR_OPTIONS, highlighterStyle } from './ColorSwatch';
import { storageService } from '@/shared/storage';
import { downloadJson } from '@/shared/exportHighlights';
import { DebugLogControls } from './DebugLogControls';

const buttonClass =
  'px-4 text-compact font-default bg-control text-primary hover:bg-control-hover shadow-bevel transition-colors cursor-pointer flex items-center justify-center';

const buttonStyle = {
  borderRadius: '8px',
  height: '32px',
} as const;

export const DrawerSettings: React.FC = () => {
  const resetLogoPosition = useDrawerStore((state) => state.resetLogoPosition);
  const defaultColor = useDrawerStore((state) => state.defaultColor);
  const setDefaultColor = useDrawerStore((state) => state.setDefaultColor);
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
    }, 1000);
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
    <div className="flex flex-col gap-5 px-drawer-inset py-3 h-full justify-center">
      {/* Highlights */}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-caption font-default">Highlights</span>
        <div className="flex items-center justify-between">
          <span className="text-primary text-compact font-default">Color</span>
          <div className="flex items-center gap-4">
            {COLOR_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setDefaultColor(opt.value)}
                className="cursor-pointer"
                style={highlighterStyle(opt.value, defaultColor === opt.value)}
                aria-label={`${opt.name} highlight color`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* General */}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-caption font-default">General</span>
        <div className="flex items-center gap-2">
          <button onClick={resetLogoPosition} className={buttonClass} style={buttonStyle}>
            Reset position
          </button>
          {/* Debug log (debug builds only) */}
          {__DRAWER_DEBUG__ && <DebugLogControls buttonClass={buttonClass} buttonStyle={buttonStyle} />}
        </div>
      </div>

      {/* Data */}
      <div className="flex flex-col gap-2">
        <span className="text-muted text-caption font-default">Data</span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => !backupSuccess && handleBackup()}
            className={`${buttonClass} relative overflow-hidden ${allHighlights.length === 0 || backupSuccess ? 'pointer-events-none' : ''}`}
            style={{ ...buttonStyle, background: backupSuccess ? '#2a3a2a' : undefined }}
          >
            <span className={backupSuccess ? 'invisible' : ''}>Backup</span>
            {backupSuccess && (
              <svg className="absolute" width="14" height="11" viewBox="0 0 14 11" fill="none">
                <path
                  d="M1 5.5L5 9.5L13 1.5"
                  stroke="#4CAF50"
                  strokeWidth="1.5"
                  strokeLinejoin="miter"
                  strokeLinecap="square"
                />
              </svg>
            )}
          </button>
          <button
            onClick={() => !restoreSuccess && fileInputRef.current?.click()}
            className={`${buttonClass} relative overflow-hidden ${restoreSuccess ? 'pointer-events-none' : ''}`}
            style={{ ...buttonStyle, background: restoreSuccess ? '#2a3a2a' : undefined }}
          >
            <span className={restoreSuccess ? 'invisible' : ''}>Restore</span>
            {restoreSuccess && (
              <svg className="absolute" width="14" height="11" viewBox="0 0 14 11" fill="none">
                <path
                  d="M1 5.5L5 9.5L13 1.5"
                  stroke="#4CAF50"
                  strokeWidth="1.5"
                  strokeLinejoin="miter"
                  strokeLinecap="square"
                />
              </svg>
            )}
          </button>
          <button
            onPointerDown={allHighlights.length > 0 && !isDeleted ? startDelete : undefined}
            onPointerUp={allHighlights.length > 0 && !isDeleted ? stopDelete : undefined}
            onPointerLeave={allHighlights.length > 0 && !isDeleted ? stopDelete : undefined}
            onPointerCancel={allHighlights.length > 0 && !isDeleted ? stopDelete : undefined}
            className={`px-4 text-compact font-default text-white flex items-center justify-center overflow-hidden relative select-none transition-transform duration-100 ${
              isHolding ? 'scale-[97%]' : 'scale-100'
            } ${
              // Only fade out if it's empty AND we are NOT showing the "Deleted" success message
              !isDeleted && allHighlights.length === 0 ? 'opacity-40' : ''
            } ${
              // Only make it clickable if it's not deleted and has highlights
              !isDeleted && allHighlights.length > 0 ? 'cursor-pointer' : 'pointer-events-none'
            }`}
            style={{ borderRadius: '8px', height: '32px', backgroundColor: '#DC2626' }}
          >
            <span className={`relative z-10  ${isDeleted ? 'invisible' : ''}`}>Delete all</span>
            {isDeleted && (
              <span className="absolute inset-0 flex items-center justify-center z-10 text-white">
                Deleted
              </span>
            )}
            <div
              aria-hidden
              className="absolute -inset-px pointer-events-none"
              style={{
                backgroundColor: '#991b1b',
                clipPath:
                  isHolding || isDeleted ? 'inset(0px 0% 0px 0px)' : 'inset(0px 100% 0px 0px)',
                transitionProperty: 'clip-path, background-color',
                transitionDuration: isHolding ? '1000ms' : '400ms',
                transitionTimingFunction: isHolding
                  ? 'linear'
                  : 'cubic-bezier(0.175, 0.885, 0.32, 1.275)',
              }}
            />
          </button>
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
