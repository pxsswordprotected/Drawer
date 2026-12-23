import { useEffect, useRef, useState } from 'react';

interface Props {
  /** The title as it is shown now */
  title: string;
  /** compact: the drawer's folder labels. body: its titles. title: the library's */
  size: 'compact' | 'body' | 'title';
  /** At the weight of the selected or expanded item */
  active: boolean;
  /** The new title, trimmed; null if it was cancelled or left as it was */
  onDone: (title: string | null) => void;
}

/**
 * A page title being renamed, in place of the title itself: it takes the focus with the text
 * selected. Enter or blur keeps what was typed, Escape drops it.
 */
export function RenameField({ title, size, active, onDone }: Props) {
  const [value, setValue] = useState(title);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Enter, Escape and blur can all end an edit (unmounting the field may also fire blur);
  // only the first one counts.
  const activeRef = useRef(true);

  const finish = (save: boolean) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    const trimmed = value.trim();
    onDone(save && trimmed !== title ? trimmed : null);
  };

  useEffect(() => {
    textareaRef.current?.focus();
    textareaRef.current?.select();
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        // Keep typing keys away from the drawer (Escape closes it, arrows move its selection)
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      onClick={(e) => e.stopPropagation()}
      aria-label="Page title"
      rows={1}
      // overflow-hidden: the height is fitted to the text, so a scrollbar is never needed, and
      // a classic one appearing while it is measured would narrow the text, wrap it onto an
      // extra line and leave an empty last line behind
      className={`relative block w-full resize-none overflow-hidden rounded-tight bg-control text-primary ring-4 ring-edge outline-none ${
        size === 'compact' ? 'text-compact' : size === 'body' ? 'text-body' : 'text-title'
      } ${active ? 'font-active' : 'font-default'}`}
    />
  );
}
