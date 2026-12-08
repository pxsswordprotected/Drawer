import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Settings, X } from 'lucide-react';
import { useDrawerStore } from '@/store/drawerStore';
import { DRAWER_CONFIG, PANEL_SURFACE_CLASS } from '@/shared/constants';
import type { AskTarget } from '@/shared/types';
import { placeTooltip, TOOLTIP_GAP } from '@/content/tooltipGeometry';
import { askLine, endAsk, getSession, revealQuote } from '@/content/askContext';
import { askService } from '@/content/askService';
import { parseAnswer } from '@/shared/ai/answer';
import { buildSystem, buildUser, MAX_QUESTION_CHARS, plainAnswer } from '@/shared/ai/prompt';
import type { Exchange } from '@/shared/ai/prompt';
import { PROVIDERS } from '@/shared/ai/providers';
import type { AiStatus, AskError, Provider } from '@/shared/ai/providers';
import styles from './HighlightsDrawer.module.css';
import askStyles from './AskPanel.module.css';

const PROVIDER_IDS: Provider[] = ['anthropic', 'openai', 'gemini'];

const CHIPS = [
  { label: 'Explain simply', question: 'Explain this passage in simple terms.' },
  { label: 'Why?', question: 'Why is this true, or why does the author say it?' },
  { label: 'Give an example', question: 'Give a concrete example of this.' },
  { label: 'Define terms', question: 'Define the key terms or jargon in this passage.' },
];

type Phase = 'idle' | 'waiting' | 'streaming' | 'done' | 'error';

const buttonClass =
  'flex-1 text-sm font-light shadow-bevel transition-colors cursor-pointer flex items-center justify-center';
const buttonStyle = { borderRadius: '8px', height: '32px' } as const;
const fieldClass =
  'w-full bg-transparent text-text-main text-sm outline-none border-b border-divider h-7 shrink-0 placeholder:text-text-secondary';
const linkClass = 'text-text-secondary hover:text-text-main text-xs cursor-pointer underline';

/**
 * The Ask panel: a question about the selected text, answered by the user's own model. Looks,
 * places itself and animates like the hover tooltip, but stays until Esc or its close button.
 */
export const AskPanel: React.FC = () => {
  const ask = useDrawerStore((s) => s.ask);
  const isOpen = useDrawerStore((s) => s.isOpen);
  const closeAsk = useDrawerStore((s) => s.closeAsk);
  const setAskLine = useDrawerStore((s) => s.setAskLine);

  // `shown` outlives `ask` by the exit animation
  const [shown, setShown] = useState<AskTarget | null>(null);
  const [closing, setClosing] = useState(false);

  if (ask && shown !== ask) {
    setShown(ask);
    setClosing(false);
  }
  if (!ask && shown && !closing) setClosing(true);
  // The drawer took over: gone at once, no exit animation
  if (isOpen && shown) {
    setShown(null);
    setClosing(false);
  }

  const placement = useMemo(
    () =>
      shown ? placeTooltip(shown, { width: window.innerWidth, height: window.innerHeight }) : null,
    [shown]
  );

  const open = ask !== null;
  const askId = ask?.id;

  // Markers and the kept selection go the moment the panel starts closing
  useEffect(() => {
    if (!open) endAsk();
  }, [open]);

  // One Esc path, for focus anywhere: the page, the panel, the textarea
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      closeAsk();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, closeAsk]);

  // Follows the selection while the page scrolls or resizes; once it is off-screen the panel stays put
  useEffect(() => {
    if (askId === undefined) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const session = getSession(askId);
      if (!session || session.range.collapsed) return;
      const line = askLine(session.range);
      if (line.bottom < 0 || line.top > window.innerHeight) return;
      const current = useDrawerStore.getState().ask?.line;
      if (
        current &&
        current.left === line.left &&
        current.right === line.right &&
        current.top === line.top &&
        current.bottom === line.bottom
      ) {
        return;
      }
      setAskLine(line);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [askId, setAskLine]);

  if (!shown || !placement || isOpen) return null;

  const above = placement.side === 'above';
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      data-ask-panel
      className={`fixed left-0${closing ? ' pointer-events-none' : ''}`}
      style={{
        width: DRAWER_CONFIG.WIDTH,
        zIndex: 1000,
        top: placement.anchorY,
        translate: `${placement.x}px ${above ? '-100%' : '0px'}`,
      }}
      // typing must not reach the page's hotkeys
      onKeyDown={stop}
      onKeyUp={stop}
      onKeyPress={stop}
    >
      <div
        className={`${PANEL_SURFACE_CLASS} flex flex-col selection:bg-selected selection:text-bg-main ${closing ? styles.drawerClosing : styles.drawerEntering}`}
        style={{
          contain: 'paint',
          outline: 'none',
          maxHeight: placement.maxHeight,
          // The selection's edge, TOOLTIP_GAP beyond the near edge: the scale animation grows from it at any height
          transformOrigin: `${placement.originX}px ${above ? `calc(100% + ${TOOLTIP_GAP}px)` : `${-TOOLTIP_GAP}px`}`,
        }}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && closing) {
            setShown(null);
            setClosing(false);
          }
        }}
      >
        <AskBody key={shown.id} target={shown} onClose={closeAsk} />
      </div>
    </div>
  );
};

/** All the panel's state lives here, so it resets with the panel's `key` and nothing outlives it */
const AskBody: React.FC<{ target: AskTarget; onClose: () => void }> = ({ target, onClose }) => {
  // Kept from the first render: the session ends the moment the panel starts closing
  const [session] = useState(() => getSession(target.id));
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<'chat' | 'setup'>('chat');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [raw, setRaw] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<AskError | null>(null);
  const [lastQuestion, setLastQuestion] = useState('');
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);

  // setup form
  const [provider, setProvider] = useState<Provider>('anthropic');
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const rawRef = useRef('');
  const cancelRef = useRef<(() => void) | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    askService.status().then(
      (s) => {
        if (!live) return;
        setStatus(s);
        if (s.provider) {
          setProvider(s.provider);
          setModel(s.model);
        }
        if (!s.hasKey) setView('setup');
      },
      (e: Error) => {
        if (live) setLoadError(e.message);
      }
    );
    return () => {
      live = false;
    };
  }, []);

  // Leaving (Esc, close, the drawer) drops the answer in flight
  useEffect(() => () => cancelRef.current?.(), []);

  useEffect(() => {
    if (view === 'chat') textareaRef.current?.focus({ preventScroll: true });
    else keyRef.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, view]);

  const send = useCallback(
    (question: string) => {
      const q = question.trim().slice(0, MAX_QUESTION_CHARS);
      if (!q || !session) return;
      if (status && !status.hasKey) {
        setView('setup');
        return;
      }
      cancelRef.current?.();
      rawRef.current = '';
      setRaw('');
      setError(null);
      setPhase('waiting');
      setLastQuestion(q);
      setDraft('');
      cancelRef.current = askService.stream(
        { system: buildSystem(session.context), user: buildUser(q, exchanges) },
        {
          onText: (text) => {
            rawRef.current += text;
            setRaw(rawRef.current);
            setPhase('streaming');
          },
          onDone: () => {
            setPhase('done');
            setExchanges((prev) => [...prev, { question: q, answer: plainAnswer(rawRef.current) }]);
          },
          onError: (e) => {
            setError(e);
            setPhase('error');
          },
        }
      );
    },
    [session, status, exchanges]
  );

  const busy = phase === 'waiting' || phase === 'streaming';

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (busy) return;
    if (draft.trim()) send(draft);
    else if (exchanges.length === 0 && phase === 'idle') send(CHIPS[0].question);
  };

  const save = async () => {
    const apiKey = key.trim();
    if (!apiKey) {
      setSetupError('Paste your API key.');
      return;
    }
    setSaving(true);
    try {
      setStatus(await askService.saveConfig({ provider, apiKey, model: model.trim() }));
      setKey('');
      setSetupError(null);
      if (phase === 'error') {
        setPhase('idle');
        setError(null);
        setRaw('');
        rawRef.current = '';
      }
      setView('chat');
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      setStatus(await askService.clearConfig());
      setKey('');
      setModel('');
      setSetupError(null);
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  };

  const pickProvider = (p: Provider) => {
    setProvider(p);
    // a model name belongs to one provider
    setModel(status?.provider === p ? status.model : '');
    setSetupError(null);
  };

  const parsed = useMemo(
    () =>
      raw ? parseAnswer(raw, phase === 'done' || phase === 'error', session?.pageText ?? '') : null,
    [raw, phase, session]
  );

  const header = (
    <div className="shrink-0 px-[38px] pt-4 pb-1">
      <div className="flex h-5 items-center justify-between">
        <p className="text-text-secondary text-xs">Ask</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="AI settings"
            onClick={() => setView('setup')}
            className="text-text-secondary hover:text-text-main cursor-pointer"
          >
            <Settings size={14} />
          </button>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="text-text-secondary hover:text-text-main cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );

  if (view === 'setup') {
    const hasKey = !!status?.hasKey;
    const savedForProvider = hasKey && status?.provider === provider;
    return (
      <>
        {header}
        <div
          data-ask-setup
          className={`${askStyles.scroll} flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-[38px]`}
        >
          <div className="flex shrink-0 gap-2">
            {PROVIDER_IDS.map((p) => (
              <button
                key={p}
                type="button"
                data-provider={p}
                onClick={() => pickProvider(p)}
                className={`${buttonClass} ${p === provider ? 'bg-button-hover text-text-main' : 'bg-button text-text-secondary hover:bg-button-hover'}`}
                style={{ borderRadius: '8px', height: '28px' }}
              >
                {PROVIDERS[p].label}
              </button>
            ))}
          </div>
          <input
            ref={keyRef}
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label="API key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) void save();
            }}
            placeholder={
              savedForProvider
                ? 'Key saved. Paste a new one to replace it.'
                : PROVIDERS[provider].keyHint
            }
            className={fieldClass}
          />
          <input
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label="Model (optional)"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={`Model (optional): ${PROVIDERS[provider].defaultModel}`}
            className={fieldClass}
          />
          <p className="text-text-secondary text-xs">
            When you press Send, this sends the selected text, the paragraphs around it, the page
            title and address (without the query string) and your question to{' '}
            {PROVIDERS[provider].label}. Nothing is sent before that. Your key stays on this device.{' '}
            {PROVIDERS[provider].note}
          </p>
        </div>
        <div className="shrink-0 px-[38px] pb-4 pt-2">
          {setupError && <p className="text-error text-xs pb-2">{setupError}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className={`${buttonClass} bg-button text-text-main hover:bg-button-hover`}
              style={buttonStyle}
            >
              Save key
            </button>
            {hasKey && (
              <button
                type="button"
                onClick={() => void remove()}
                className="text-error text-sm cursor-pointer px-2"
              >
                Remove key
              </button>
            )}
            {hasKey && (
              <button
                type="button"
                onClick={() => {
                  setSetupError(null);
                  setView('chat');
                }}
                className="text-text-secondary hover:text-text-main text-sm cursor-pointer px-2"
              >
                Back
              </button>
            )}
          </div>
        </div>
      </>
    );
  }

  const fresh = exchanges.length === 0 && phase === 'idle';
  const hasAnswer = raw !== '' || phase === 'error' || exchanges.length > 0;

  return (
    <>
      {header}
      <p className="text-text-secondary text-sm line-clamp-2 shrink-0 px-[38px] pb-2">
        {target.quote}
      </p>
      <div
        className={`${askStyles.scroll} min-h-0 flex-1 overflow-y-auto px-[38px]`}
        data-ask-answer
        data-phase={phase}
      >
        {loadError && <p className="text-error text-xs pb-2">{loadError}</p>}
        {phase === 'waiting' && (
          <p className="text-text-secondary text-xs pb-2">Reading around this passage</p>
        )}
        {parsed?.unlabeled && parsed.beyond && (
          <p className={`${askStyles.fadeIn} text-text-main text-sm whitespace-pre-wrap pb-2`}>
            {parsed.beyond}
          </p>
        )}
        {parsed?.page && (
          <section key="page" className={`${askStyles.fadeIn} pb-2`}>
            <p className="text-text-secondary text-xs mb-1">From the page</p>
            <p className="text-text-main text-sm whitespace-pre-wrap">
              {parsed.page.map((seg, i) =>
                seg.kind === 'quote' && seg.verified ? (
                  <button
                    key={i}
                    type="button"
                    data-ask-quote
                    onClick={() => session && revealQuote(session, seg.text)}
                    className="text-text-main underline decoration-divider underline-offset-2 hover:decoration-text-secondary cursor-pointer text-left"
                  >
                    {seg.text}
                  </button>
                ) : (
                  <React.Fragment key={i}>{seg.text}</React.Fragment>
                )
              )}
            </p>
          </section>
        )}
        {!parsed?.unlabeled && parsed?.beyond !== null && parsed?.beyond !== undefined && (
          <section
            key="beyond"
            className={`${askStyles.fadeIn} pb-2`}
            style={{ animationDelay: '60ms' }}
          >
            <p className="text-text-secondary text-xs mb-1">Beyond the page</p>
            <p className="text-text-main text-sm whitespace-pre-wrap">{parsed.beyond}</p>
          </section>
        )}
        {phase === 'error' && error && (
          <div className="pb-2">
            <p className="text-error text-xs">{error.message}</p>
            {(error.kind === 'auth' || error.kind === 'model' || error.kind === 'nokey') && (
              <button type="button" onClick={() => setView('setup')} className={linkClass}>
                Open AI settings
              </button>
            )}
            {(error.kind === 'rate' ||
              error.kind === 'server' ||
              error.kind === 'network' ||
              error.kind === 'empty') && (
              <button type="button" onClick={() => send(lastQuestion)} className={linkClass}>
                Retry
              </button>
            )}
          </div>
        )}
      </div>
      <div className={`shrink-0 px-[38px] pb-2 pt-2 ${hasAnswer ? 'border-t border-divider' : ''}`}>
        {fresh && (
          <div className="flex flex-wrap gap-2 mb-2">
            {CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => send(chip.question)}
                className="bg-button hover:bg-button-hover text-text-main text-xs px-2 rounded-md h-6 cursor-pointer shadow-bevel"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={exchanges.length === 0 ? 'Ask about this' : 'Ask a follow-up'}
          aria-label="Question"
          maxLength={MAX_QUESTION_CHARS}
          className="w-full bg-transparent text-text-secondary text-sm resize-none outline-none"
          style={{
            minHeight: '20px',
            maxHeight: '80px',
            color: draft || focused ? '#F5F5F5' : '#8C8C8C',
          }}
          rows={1}
        />
      </div>
    </>
  );
};
