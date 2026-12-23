import React, { useEffect, useRef, useState } from 'react';
import { Files, Folder as FolderIcon, Plus } from 'lucide-react';
import { ContextMenu, useContextMenu } from '@/components/ui/ContextMenu';
import { HoldButton } from '@/components/ui/HoldButton';
import { MenuItem } from '@/components/ui/MenuItem';
import { RenameField } from '@/components/ui/RenameField';
import { SelectionFill } from '@/components/ui/SelectionFill';
import { duration } from '@/design/tokens';
import { useDrawerStore } from '@/store/drawerStore';
import type { Folder } from '@/shared/types';
import type { PageRowDials } from './usePageRowDials';

/** The two views that are not folders. Folder ids are UUIDs, so neither can be one */
export const ALL_PAGES = 'all';
export const UNFILED = 'unfiled';

const MENU_HEIGHT = 80; // two rows plus padding

interface RowProps {
  name: string;
  count: number;
  selected: boolean;
  onSelect: () => void;
  dials: PageRowDials;
  /** Where a dragged page lands: the folder's id, '' for no folder. Left out, it takes none */
  drop?: string;
  /** A folder of the user's: its name can be changed, and it can be deleted */
  folder?: Folder;
  /** Left out, the drawer's folder */
  icon?: typeof FolderIcon;
}

/** One line of the folder list. A folder's own also has a right-click menu: Rename and Delete */
const FolderRow: React.FC<RowProps> = ({
  name,
  count,
  selected,
  onSelect,
  dials,
  drop,
  folder,
  icon: Icon = FolderIcon,
}) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [renaming, setRenaming] = useState(false);
  const renameFolder = useDrawerStore((s) => s.renameFolder);
  const deleteFolder = useDrawerStore((s) => s.deleteFolder);
  const menu = useContextMenu(anchorRef, {
    row: '[data-folder-row]',
    height: MENU_HEIGHT,
    enabled: !!folder,
  });

  // Delete is held, as everywhere; the folder's pages stay, in no folder
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>();
  const startHold = () => {
    if (holding || !folder) return;
    setHolding(true);
    holdTimer.current = setTimeout(() => void deleteFolder(folder.id), duration.hold);
  };
  const stopHold = () => {
    clearTimeout(holdTimer.current);
    setHolding(false);
  };
  useEffect(() => {
    if (!menu.open) stopHold();
  }, [menu.open]);
  useEffect(() => () => clearTimeout(holdTimer.current), []);

  return (
    <div
      data-folder-row
      data-drop-folder={drop}
      data-drop-name={drop === undefined ? undefined : name}
      className="group/folder relative rounded-control px-2"
    >
      <span ref={anchorRef} hidden />
      {selected && <SelectionFill dials={dials} place="folder" />}
      {renaming && folder ? (
        <div className="flex gap-2 py-1">
          {/* mt-1 centers the 16px icon on the field's first 24px line */}
          <Icon size={16} strokeWidth={1.5} aria-hidden className="mt-1 shrink-0 text-muted" />
          <RenameField
            title={folder.name}
            size="body"
            active={false}
            onDone={(next) => {
              setRenaming(false);
              if (next) void renameFolder(folder.id, next);
            }}
          />
        </div>
      ) : (
        // kept raw: one-off, the folder row's press target
        <button
          type="button"
          onClick={onSelect}
          aria-current={selected || undefined}
          title={name}
          className="flex h-8 w-full items-center gap-2 text-left text-body after:absolute after:inset-0"
        >
          <span
            className={`flex min-w-0 flex-1 items-center gap-2 transition-colors duration-fast ${
              selected ? 'text-primary' : 'text-muted group-hover/folder:text-primary'
            }`}
          >
            <Icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
            <span className="truncate">{name}</span>
          </span>
          <span className={`text-caption tabular-nums ${selected ? 'text-primary' : 'text-muted'}`}>
            {count}
          </span>
        </button>
      )}
      <ContextMenu menu={menu} label="Folder options">
        <MenuItem
          keyNav={menu.keyNav}
          onClick={() => {
            menu.close();
            setRenaming(true);
          }}
        >
          Rename
        </MenuItem>
        <HoldButton
          variant="menuitem"
          label="Delete"
          keyNav={menu.keyNav}
          holding={holding}
          holdMs={duration.hold}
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
    </div>
  );
};

interface Props {
  folders: Folder[];
  /** How many pages each view holds, by folder id, ALL_PAGES and UNFILED */
  counts: ReadonlyMap<string, number>;
  view: string;
  onView: (view: string) => void;
  dials: PageRowDials;
}

/**
 * The library's sidebar, like a Mac file window's: everything, what is in no folder, then the
 * folders, with a field at the foot to make one. A page's title can be dragged onto a folder.
 */
export const FolderNav: React.FC<Props> = ({ folders, counts, view, onView, dials }) => {
  const createFolder = useDrawerStore((s) => s.createFolder);
  const [name, setName] = useState('');
  const row = (id: string, label: string, drop?: string, folder?: Folder) => (
    <FolderRow
      key={id}
      // All pages is no folder: a stack of pages
      icon={id === ALL_PAGES ? Files : undefined}
      name={label}
      count={counts.get(id) ?? 0}
      selected={view === id}
      onSelect={() => onView(id)}
      dials={dials}
      drop={drop}
      folder={folder}
    />
  );

  return (
    // isolate: what the selected row's tint lies behind
    <div className="isolate mr-12 flex min-h-0 w-library-folders shrink-0 flex-col">
      {/* The negative margins and matching padding move nothing: they give the rows' tint room
          inside the scroll box. kept off-scale: 9px lines the first name up with the first title */}
      <nav
        aria-label="Folders"
        className="-mx-2 -mt-3 min-h-0 flex-1 overflow-y-auto scrollbar-hide px-2 pb-4 pt-[9px]"
      >
        <div className="flex flex-col gap-1">
          {row(ALL_PAGES, 'All pages')}
          {row(UNFILED, 'Unfiled', '')}
          {folders.map((folder) => row(folder.id, folder.name, folder.id, folder))}
        </div>
      </nav>
      {/* px-2, as the rows have: the plus sits under the folder icons */}
      <label className="flex items-center gap-2 border-t border-etched px-2 pb-4 pt-3 shadow-etch-lip-inset">
        <Plus size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted" />
        {/* kept raw: one-off, the new folder field */}
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              void createFolder(name);
              setName('');
            } else if (e.key === 'Escape') {
              setName('');
              e.currentTarget.blur();
            }
          }}
          placeholder="New folder"
          aria-label="New folder"
          className="w-full min-w-0 bg-transparent text-body text-primary outline-none placeholder:text-muted"
        />
      </label>
    </div>
  );
};
