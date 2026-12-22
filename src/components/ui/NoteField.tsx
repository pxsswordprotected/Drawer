import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type TextareaHTMLAttributes,
} from 'react';

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className' | 'style' | 'value'> & {
  value: string;
  textSize: string; // Tailwind text size class
  /** Nothing typed and not focused: its placeholder state */
  muted?: boolean;
  /** Keeps a copy of the text over the field, for search to mark words on */
  mirrored?: boolean;
};

/** A note's text, edited in place: it grows to fit what is in it */
export const NoteField = forwardRef<HTMLTextAreaElement, Props>(function NoteField(
  { value, textSize, muted = false, mirrored = false, ...props },
  ref
) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => textarea.current!, []);

  useEffect(() => {
    if (textarea.current) {
      textarea.current.style.height = 'auto';
      textarea.current.style.height = `${textarea.current.scrollHeight}px`;
    }
  }, [value]);

  const field = (
    <textarea
      ref={textarea}
      value={value}
      // overflow-hidden: the height is fitted to the text, so a scrollbar is never needed, and a
      // classic one appearing while it is measured would narrow the text and add an empty last line
      className={`${mirrored ? 'block ' : ''}w-full bg-transparent ${muted ? 'text-muted' : 'text-primary'} ${textSize} resize-none overflow-hidden outline-none`}
      style={{
        minHeight: '20px', // kept: the autosize measures from this
        cursor: 'text',
      }}
      rows={1}
      {...props}
    />
  );
  if (!mirrored) return field;
  return (
    <div className="relative">
      {field}
      {/* The same text, wrapped the same way and unseen: only what search marks on it shows */}
      <div
        aria-hidden
        data-hit="note"
        className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words text-transparent ${textSize}`}
      >
        {value}
      </div>
    </div>
  );
});
