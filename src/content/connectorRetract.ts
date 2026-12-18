import { useSyncExternalStore } from 'react';

/**
 * Where the connector lines of a highlight stand while it is deleted by holding it down: they
 * retract into their dot over the length of the hold, in step with the marks shrinking away. If the
 * hold completes the dot fades; if it is released early the lines draw back out.
 */
export interface Retract {
  ms: number; // length of the hold
  done: boolean; // the hold completed: the highlight is going
}

const DONE_KEEP_MS = 2000; // how long a completed entry is kept: the store drops the tooltip well within this

let retracts = new Map<string, Retract>();
const listeners = new Set<() => void>();

const publish = (next: Map<string, Retract>) => {
  retracts = next;
  listeners.forEach((l) => l());
};

/** The hold on these highlights started: their lines begin retracting */
export function beginConnectorRetract(ids: string[], ms: number): void {
  const next = new Map(retracts);
  for (const id of ids) next.set(id, { ms, done: false });
  publish(next);
}

/** The hold ended early: their lines draw back out */
export function cancelConnectorRetract(ids: string[]): void {
  if (!ids.some((id) => retracts.get(id)?.done === false)) return;
  const next = new Map(retracts);
  for (const id of ids) if (next.get(id)?.done === false) next.delete(id);
  publish(next);
}

/** The hold completed: the lines stay retracted and their dots fade */
export function completeConnectorRetract(ids: string[]): void {
  if (!ids.some((id) => retracts.has(id))) return;
  const next = new Map(retracts);
  for (const id of ids) {
    const r = next.get(id);
    if (r) next.set(id, { ...r, done: true });
  }
  publish(next);
  setTimeout(() => {
    const rest = new Map(retracts);
    for (const id of ids) if (rest.get(id)?.done) rest.delete(id);
    publish(rest);
  }, DONE_KEEP_MS);
}

/** True once the hold on this highlight completed (its marks are already gone) */
export const isConnectorRetractDone = (id: string): boolean => retracts.get(id)?.done === true;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useConnectorRetract = (id: string): Retract | null =>
  useSyncExternalStore(subscribe, () => retracts.get(id) ?? null);
