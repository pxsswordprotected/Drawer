import React, { useEffect, useRef, useState } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import { duration } from '@/design/tokens';
import { ContextMenu, useContextMenu } from './ui/ContextMenu';
import { HoldButton } from './ui/HoldButton';
import { MenuItem } from './ui/MenuItem';
import { holdShrink } from './holdShrink';
import { usePageHint } from './usePageHint';

const MENU_HEIGHT = 80; // two rows plus padding

/** The folder's name: in the row, which is what this component sits directly in */
const nameIn = (anchor: Element | null) =>
  anchor?.parentElement?.querySelector<HTMLElement>('[data-folder-title]');

interface FolderOptionsProps {
  folderId: string;
  /** Selector of the folder's row, around this, that a right-click opens the menu on */
  row: string;
  hint?: boolean; // Resting the pointer on the row says that right-click has options
  onRename: () => void; // Rename was picked: the parent turns its name into a RenameField
}

/**
 * A folder's menu, the same in the drawer and the library: right-click on its row for Rename and
 * Delete. Delete is held, as a page's is: the folder's name (the row's `[data-folder-title]`)
 * draws in on itself as the red fills. Its pages stay, in no folder.
 */
export const FolderOptions: React.FC<FolderOptionsProps> = ({
  folderId,
  row,
  hint: hinted = false,
  onRename,
}) => {
  const deleteFolder = useDrawerStore((s) => s.deleteFolder);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const menu = useContextMenu(anchorRef, { row, height: MENU_HEIGHT });
  const hint = usePageHint(anchorRef, hinted && !menu.open, row);

  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nameMotion = useRef<Animation | null>(null);

  const startHold = () => {
    if (holdTimer.current) return;
    setHolding(true);
    holdShrink(nameIn(anchorRef.current), nameMotion, true, duration['hold-folder']);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      void deleteFolder(folderId);
    }, duration['hold-folder']);
  };

  // Releasing early, leaving the item, closing the menu or unmounting: everything reverses
  const stopHold = () => {
    if (!holdTimer.current) return; // idle, or the delete already went through
    clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setHolding(false);
    holdShrink(nameIn(anchorRef.current), nameMotion, false, duration['hold-folder']);
  };

  useEffect(() => {
    if (!menu.open) stopHold();
  }, [menu.open]);
  useEffect(() => () => clearTimeout(holdTimer.current ?? undefined), []);

  return (
    <>
      <span ref={anchorRef} hidden />
      {hint}
      <ContextMenu menu={menu} label="Folder options">
        <MenuItem
          keyNav={menu.keyNav}
          onClick={() => {
            menu.close();
            onRename();
          }}
        >
          Rename
        </MenuItem>
        <HoldButton
          variant="menuitem"
          label="Delete"
          keyNav={menu.keyNav}
          holding={holding}
          holdMs={duration['hold-folder']}
          onPointerDown={(e) => {
            if (e.button === 0) startHold();
          }}
          onPointerUp={stopHold}
          onPointerLeave={stopHold}
          onPointerCancel={stopHold}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) startHold();
          }}
          onKeyUp={stopHold}
          onBlur={stopHold}
        />
      </ContextMenu>
    </>
  );
};
