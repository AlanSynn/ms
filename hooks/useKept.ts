import { useCallback, useSyncExternalStore, type SetStateAction } from 'react';

const kept = new Map<string, unknown>();
const readers = new Set<() => void>();
const subscribe = (reader: () => void) => {
  readers.add(reader);
  return () => { readers.delete(reader); };
};

export const keptValue = <T,>(key: string) => kept.get(key) as T | undefined;
export const keep = <T,>(key: string, value: T) => {
  kept.set(key, value);
  readers.forEach(read => read());
};

/**
 * State that a step finds again when somebody comes back to it, such as the view that they left. Nothing saves it, so it
 * ends with the page. `opening` stands there until something is kept, and has to be the same object every time.
 */
export const useKept = <T,>(key: string, opening: T) => {
  const read = () => kept.has(key) ? kept.get(key) as T : opening;
  const value = useSyncExternalStore(subscribe, read, read);
  const change = useCallback((next: SetStateAction<T>) => {
    keep(key, typeof next === 'function' ? (next as (value: T) => T)(kept.has(key) ? kept.get(key) as T : opening) : next);
  }, [key, opening]);
  return [value, change] as const;
};
