import {
  forwardRef,
  useState,
  useRef,
  useEffect,
  useCallback,
  useImperativeHandle,
} from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import styles from './HighlightsDrawer.module.css';

interface PageTitleProps {
  url: string;
  title: string; // What the header shows now (custom title, else the saved one)
  isCollapsed: boolean;
}

export interface PageTitleHandle {
  /** Turns the title into a text field */
  rename: () => void;
}

/**
 * A page group's title. `rename()` (the page's options menu) turns it into a text field.
 * Enter or blur saves, Escape cancels, and an empty title goes back to the title saved with the page.
 */
export const PageTitle = forwardRef<PageTitleHandle, PageTitleProps>(function PageTitle(
  { url, title, isCollapsed },
  ref
) {
  const [isEditing, setIsEditing] = useState(false);
  const [value, setValue] = useState(title);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Enter, Escape and blur can all end an edit (unmounting the field may also fire blur);
  // only the first one counts.
  const editActiveRef = useRef(false);
  const setPageTitle = useDrawerStore((s) => s.setPageTitle);

  const finish = useCallback(
    (save: boolean) => {
      if (!editActiveRef.current) return;
      editActiveRef.current = false;
      setIsEditing(false);
      const trimmed = value.trim();
      if (save && trimmed !== title) setPageTitle(url, trimmed);
    },
    [value, title, url, setPageTitle]
  );

  useImperativeHandle(ref, () => ({
    rename: () => {
      editActiveRef.current = true;
      setValue(title);
      setIsEditing(true);
    },
  }));

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!isEditing || !textarea) return;
    textarea.focus();
    textarea.select();
  }, [isEditing]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value, isEditing]);

  const weight = isCollapsed ? 'font-default' : 'font-active';

  return (
    <>
      {isEditing ? (
        // kept raw: one-off, the page title's rename field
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
          className={`relative block w-full resize-none overflow-hidden rounded-tight bg-control text-body text-primary ring-4 ring-edge outline-none ${weight}`}
        />
      ) : (
        <p
          className={`text-body ${styles.pageTitle} ${isCollapsed ? styles.pageTitleClamped : ''} ${weight} text-primary`}
        >
          {title}
        </p>
      )}
    </>
  );
});
