import React, { useState } from 'react';
import { Folder, FolderOpen } from 'lucide-react';
import { useDrawerStore } from '@/store/drawerStore';
import { FolderOptions } from './FolderOptions';
import { RenameField } from './ui/RenameField';
import styles from './HighlightsDrawer.module.css';

interface FolderSectionLabelProps {
  folderId: string | null; // null: the pages in no folder, which have no menu
  name: string;
  count: number; // pages in it
  collapsed: boolean;
  onToggle: () => void;
}

/**
 * The label over a folder's pages in the drawer's list, pinned while they scroll. A click folds the
 * section; a right-click on a folder's own opens its menu.
 */
export const FolderSectionLabel: React.FC<FolderSectionLabelProps> = ({
  folderId,
  name,
  count,
  collapsed,
  onToggle,
}) => {
  const [renaming, setRenaming] = useState(false);
  const renameFolder = useDrawerStore((s) => s.renameFolder);
  const Icon = collapsed ? Folder : FolderOpen;

  return (
    <div
      role="button"
      aria-expanded={!collapsed}
      data-folder-label
      data-drop-folder={folderId ?? ''}
      data-drop-name={name}
      className={`${styles.folderLabel} text-muted hover:text-primary cursor-pointer text-compact transition-colors`}
      onClick={onToggle}
    >
      <span data-drop-box aria-hidden className={styles.dropBox} />
      {/* Open or shut says whether the section is. It hangs in the gutter, so the name starts
          where the titles do */}
      <Icon size={16} strokeWidth={1.5} aria-hidden className="-ml-6 mr-2 shrink-0" />
      {renaming && folderId ? (
        <RenameField
          title={name}
          size="compact"
          active={false}
          onDone={(next) => {
            setRenaming(false);
            if (next) void renameFolder(folderId, next);
          }}
        />
      ) : (
        <span data-folder-title>{name}</span>
      )}
      <span className="ml-2 text-caption text-muted">{count}</span>
      {folderId && (
        <FolderOptions
          folderId={folderId}
          row="[data-folder-label]"
          hint
          onRename={() => setRenaming(true)}
        />
      )}
    </div>
  );
};
