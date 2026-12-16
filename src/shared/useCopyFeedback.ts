import { useEffect, useRef, useState } from 'react';
import { copyMarkdown } from './exportHighlights';

const FEEDBACK_MS = 1500;

/** Copies text to the clipboard; `copied` stays true for a moment afterwards (a check mark's cue) */
export function useCopyFeedback(): { copied: boolean; copy: (text: string) => Promise<void> } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (text: string) => {
    try {
      await copyMarkdown(text);
    } catch {
      return; // no clipboard access on this page
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
  };

  return { copied, copy };
}
