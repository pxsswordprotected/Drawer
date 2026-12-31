import React, { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useDrawerStore } from '@/store/drawerStore';
import { NEW_FOLDER } from '@/shared/dragPage';
import styles from './HighlightsDrawer.module.css';

interface Props {
  /** The page dropped on New folder, waiting for the folder's name */
  filing: string | null;
  onFiled: () => void;
}

/**
 * The last row of the drawer's list, after the folders: type a name, Enter adds the folder. The field stays for the
 * next. A page's title can be dragged onto the row: naming the new folder then puts the page in it.
 */
export const NewFolderRow: React.FC<Props> = ({ filing, onFiled }) => {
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

  return (
    <label
      data-drop-folder={NEW_FOLDER}
      data-drop-name="new folder"
      className={`${styles.newFolderRow} flex cursor-text items-center pt-4 pb-1 text-compact text-muted transition-colors hover:text-primary`}
    >
      <span data-drop-box aria-hidden className={styles.dropBox} />
      {/* Hangs in the gutter where the folder icons do, so the text starts where the titles do */}
      <Plus size={16} strokeWidth={1.5} aria-hidden className="-ml-6 mr-2 shrink-0" />
      <span data-new-folder-hint>Drop to create</span>
      {/* kept raw: one-off, the new-folder field */}
      <input
        ref={fieldRef}
        data-new-folder-field
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          // Escape closes the drawer, so only a draft or a waiting page takes it; every other
          // key stays out of the drawer's handlers
          if (e.key === 'Escape' && !name && filing === null) return;
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.currentTarget.value = ''; // read by the blur: nothing is made
            setName('');
            if (filing !== null) e.currentTarget.blur();
          } else if (e.key === 'Enter') {
            // With a page waiting, leaving the field is what files it
            if (filing !== null) return e.currentTarget.blur();
            if (!name.trim()) return;
            void createFolder(name);
            setName('');
          }
        }}
        onBlur={(e) => {
          // Switching windows blurs too, but the field keeps the focus: still naming
          const root = e.currentTarget.getRootNode() as Document | ShadowRoot;
          if (filing === null || root.activeElement === e.currentTarget) return;
          void fileInNewFolder(filing, e.currentTarget.value);
          setName('');
          onFiled();
        }}
        aria-label="New folder"
        placeholder={filing === null ? 'New folder' : 'Name folder'}
        className="w-full min-w-0 bg-transparent text-primary outline-none placeholder:text-current"
      />
      {/* The page waiting for the name, counted where a folder's pages are */}
      {filing !== null && <span className="text-caption tabular-nums text-muted">1</span>}
    </label>
  );
};
