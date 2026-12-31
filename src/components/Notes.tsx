import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import { Note } from '@/shared/types';
import { NoteField } from './ui/NoteField';

interface NoteInputProps {
  highlightId: string;
  hasNotes: boolean;
  textSize?: string; // Tailwind text size class
  /** In place of "Add note" and "No notes yet" */
  placeholder?: string;
}

export const NoteInput: React.FC<NoteInputProps> = ({
  highlightId,
  hasNotes,
  textSize = 'text-compact',
  placeholder,
}) => {
  const [value, setValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const addNote = useDrawerStore((s) => s.addNote);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // A mark click on the page asks for this input; it is on screen by the time the request is set
  const wantsFocus = useDrawerStore((s) => s.noteFocusId === highlightId);

  useEffect(() => {
    if (!wantsFocus) return;
    textareaRef.current?.focus({ preventScroll: true });
    useDrawerStore.getState().clearNoteFocus();
  }, [wantsFocus]);

  const handleSubmit = useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed) return;

    await addNote(highlightId, trimmed);
    setValue('');
  }, [value, highlightId, addNote]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit]
  );

  return (
    <NoteField
      ref={textareaRef}
      value={value}
      textSize={textSize}
      muted={!value && !isFocused}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={handleKeyDown}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      placeholder={placeholder ?? (hasNotes ? 'Add note' : 'No notes yet')}
    />
  );
};

interface NoteItemProps {
  noteId: string;
  highlightId: string;
  text: string;
  textSize?: string; // Tailwind text size class
  /** Where search marks matched words: see NoteField */
  mirrored?: boolean;
}

export const NoteItem: React.FC<NoteItemProps> = ({
  noteId,
  highlightId,
  text,
  textSize = 'text-compact',
  mirrored,
}) => {
  const [value, setValue] = useState(text);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const updateNote = useDrawerStore((s) => s.updateNote);
  const deleteNote = useDrawerStore((s) => s.deleteNote);

  const handleSubmit = useCallback(async () => {
    const trimmed = value.trim();

    // If empty, delete the note
    if (!trimmed) {
      await deleteNote(highlightId, noteId);
      return;
    }

    // If unchanged, nothing to save
    if (trimmed === text) return;

    // Otherwise, update the note
    await updateNote(highlightId, noteId, trimmed);
  }, [value, text, highlightId, noteId, updateNote, deleteNote]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      } else if (e.key === 'Backspace' && !value) {
        e.preventDefault();
        handleSubmit();
      } else if (e.key === 'Escape') {
        setValue(text);
        textareaRef.current?.blur();
      }
    },
    [handleSubmit, text]
  );

  return (
    <NoteField
      ref={textareaRef}
      value={value}
      textSize={textSize}
      mirrored={mirrored}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={handleSubmit}
    />
  );
};

export const newestFirst = (notes: Note[]): Note[] =>
  [...notes].sort((a, b) => b.timestamp - a.timestamp);

/** The add-note field's words in the library and the drawer's list */
export const ADD_NOTE = '[+] note';

/** A note held by a dash hanging to its left, `gap` px off, on its first line */
export const DashedNote: React.FC<{
  textSize: string; // the note's own, so the dash sits on its baseline
  gap?: number;
  children: React.ReactNode;
}> = ({ textSize, gap = 8, children }) => (
  // grid: the note takes the full width, with no baseline gap under its field
  <div className="relative grid w-full">
    <span
      aria-hidden
      className={`absolute right-full top-0 ${textSize} text-primary`}
      style={{ marginRight: gap }} // kept: the library tunes it
    >
      -
    </span>
    {children}
  </div>
);

export const AddNoteRow: React.FC<{
  highlightId: string;
  hasNotes: boolean;
  placeholder?: string;
}> = ({ highlightId, hasNotes, placeholder }) => (
  <div className="py-3 flex items-center">
    <NoteInput highlightId={highlightId} hasNotes={hasNotes} placeholder={placeholder} />
  </div>
);

interface NoteRowsProps {
  highlightId: string;
  notes: Note[]; // rendered in the order given
  // Which edge of each row carries the divider (the last row has none); 'dashes': no dividers,
  // each note held by a dash, as in the library
  look: 'top' | 'bottom' | 'dashes';
  mirrored?: boolean; // search marks matched words in the notes: see NoteField
}

export const NoteRows: React.FC<NoteRowsProps> = ({ highlightId, notes, look, mirrored }) => (
  <>
    {notes.map((note, i) => {
      const item = (
        <NoteItem noteId={note.id} highlightId={highlightId} text={note.text} mirrored={mirrored} />
      );
      const divider =
        i === notes.length - 1 || look === 'dashes'
          ? ''
          : look === 'bottom'
            ? 'border-b border-etched shadow-etch-lip'
            : 'border-t border-etched shadow-etch-lip-inset';
      return (
        <div key={note.id} className={`py-3 flex items-center ${divider}`}>
          {look === 'dashes' ? <DashedNote textSize="text-compact">{item}</DashedNote> : item}
        </div>
      );
    })}
  </>
);

interface NotesSectionProps {
  highlightId: string;
  notes: Note[];
  mirrored?: boolean;
}

/** The add-note input and the note list (newest first), as in the library; the drawer's layout */
export const NotesSection: React.FC<NotesSectionProps> = ({ highlightId, notes, mirrored }) => {
  const sortedNotes = useMemo(() => newestFirst(notes), [notes]);

  return (
    <div>
      <AddNoteRow
        highlightId={highlightId}
        hasNotes={sortedNotes.length > 0}
        placeholder={ADD_NOTE}
      />
      <NoteRows mirrored={mirrored} highlightId={highlightId} notes={sortedNotes} look="dashes" />
    </div>
  );
};
