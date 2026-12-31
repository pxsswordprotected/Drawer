import React, { useEffect, useRef, useState } from 'react';
import { Files, Folder as FolderIcon, Plus } from 'lucide-react';
import { FolderOptions } from '@/components/FolderOptions';
import { RenameField } from '@/components/ui/RenameField';
import { SelectionFill } from '@/components/ui/SelectionFill';
import { useDrawerStore } from '@/store/drawerStore';
import type { Folder } from '@/shared/types';
import type { PageRowDials } from './usePageRowDials';
import { NEW_FOLDER } from '@/shared/dragPage';

/** The two views that are not folders. Folder ids are UUIDs, so neither can be one */
export const ALL_PAGES = 'all';
export const UNFILED = 'unfiled';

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

/** One line of the folder list. A folder's own also has its right-click menu (FolderOptions) */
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
  const [renaming, setRenaming] = useState(false);
  const renameFolder = useDrawerStore((s) => s.renameFolder);

  return (
    <div
      data-folder-row
      data-drop-folder={drop}
      data-drop-name={drop === undefined ? undefined : name}
      className="group/folder relative rounded-control px-2"
    >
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
            <span data-folder-title className="truncate">
              {name}
            </span>
          </span>
          <span className={`text-caption tabular-nums ${selected ? 'text-primary' : 'text-muted'}`}>
            {count}
          </span>
        </button>
      )}
      {folder && (
        <FolderOptions
          folderId={folder.id}
          row="[data-folder-row]"
          onRename={() => setRenaming(true)}
        />
      )}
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
  /** The page dropped on New folder, waiting for the folder's name */
  filing: string | null;
  onFiled: () => void;
}

/**
 * The library's sidebar, like a Mac file window's: everything, what is in no folder, then the
 * folders, with a field at the foot to make one. A page's title can be dragged onto a folder, or
 * onto that field: naming the new folder then puts the page in it.
 */
export const FolderNav: React.FC<Props> = ({
  folders,
  counts,
  view,
  onView,
  dials,
  filing,
  onFiled,
}) => {
  const createFolder = useDrawerStore((s) => s.createFolder);
  const setSiteFolder = useDrawerStore((s) => s.setSiteFolder);
  const [name, setName] = useState('');
  const fieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (filing === null) return;
    setName('');
    fieldRef.current!.focus();
  }, [filing]);

  const fileInNewFolder = async (url: string, folderName: string) => {
    const id = await createFolder(folderName);
    if (id) await setSiteFolder(url, id);
  };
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
    <div className="isolate flex min-h-0 w-library-folders shrink-0 flex-col">
      {/* The negative margins and matching padding move nothing: they give the rows' tint room
          inside the scroll box */}
      <nav
        aria-label="Folders"
        className="-mx-2 min-h-0 flex-1 overflow-y-auto scrollbar-hide px-2 pb-4"
      >
        <div className="flex flex-col gap-1">
          {row(ALL_PAGES, 'All pages')}
          {row(UNFILED, 'Unfiled', '')}
          {folders.map((folder) => row(folder.id, folder.name, folder.id, folder))}
        </div>
      </nav>
      {/* The whole foot takes a drop; only the box inside, a folder row's size, is filled */}
      <label
        data-drop-folder={NEW_FOLDER}
        data-drop-name="new folder"
        className="block border-t border-etched pb-3 pt-2 shadow-etch-lip-inset"
      >
        {/* h-8 and px-2, as the rows have: the plus sits under the folder icons */}
        <span data-drop-box className="flex h-8 items-center gap-2 rounded-control px-2">
          <Plus size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted" />
          <span data-new-folder-hint className="text-body text-muted">
            Drop to create
          </span>
          {/* kept raw: one-off, the new folder field */}
          <input
            ref={fieldRef}
            data-new-folder-field
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                // With a page waiting, leaving the field is what files it
                if (filing !== null) return e.currentTarget.blur();
                void createFolder(name);
                setName('');
              } else if (e.key === 'Escape') {
                e.currentTarget.value = ''; // read by the blur: nothing is made
                setName('');
                e.currentTarget.blur();
              }
            }}
            onBlur={(e) => {
              // Switching windows blurs too, but the field keeps the focus: still naming
              if (filing === null || document.activeElement === e.currentTarget) return;
              void fileInNewFolder(filing, e.currentTarget.value);
              setName('');
              onFiled();
            }}
            placeholder={filing === null ? 'New folder' : 'Name folder'}
            aria-label="New folder"
            className="w-full min-w-0 bg-transparent text-body text-primary outline-none placeholder:text-muted"
          />
          {/* The page waiting for the name, counted where a folder's pages are */}
          {filing !== null && <span className="text-caption tabular-nums text-muted">1</span>}
        </span>
      </label>
    </div>
  );
};
