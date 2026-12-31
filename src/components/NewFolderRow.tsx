import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useDrawerStore } from '@/store/drawerStore';

/** The first row of the drawer's list: type a name, Enter adds the folder. The field stays for the next */
export const NewFolderRow: React.FC = () => {
  const createFolder = useDrawerStore((s) => s.createFolder);
  const [name, setName] = useState('');

  return (
    <label className="flex cursor-text items-center py-2 text-compact text-muted transition-colors hover:text-primary">
      {/* Hangs in the gutter where the folder icons do, so the text starts where the titles do */}
      <Plus size={16} strokeWidth={1.5} aria-hidden className="-ml-6 mr-2 shrink-0" />
      {/* kept raw: one-off, the new-folder field */}
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          // Escape closes the drawer, so only a draft takes it (clearing it); every other
          // key stays out of the drawer's handlers
          if (e.key === 'Escape' && !name) return;
          e.stopPropagation();
          if (e.key === 'Escape') setName('');
          else if (e.key === 'Enter' && name.trim()) {
            void createFolder(name);
            setName('');
          }
        }}
        aria-label="New folder"
        placeholder="New folder"
        className="w-full bg-transparent text-primary outline-none placeholder:text-current"
      />
    </label>
  );
};
