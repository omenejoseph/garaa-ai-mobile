import { useMemo, useRef } from 'react';

/**
 * Tracks monotonic request generations so overlapping async work can bail after `await`.
 * Call `next()` at the start of a load; after awaits, skip state updates when `!isCurrent(gen)`.
 */
export function useRequestGeneration() {
  const genRef = useRef(0);
  return useMemo(
    () => ({
      next: () => ++genRef.current,
      isCurrent: (gen: number) => gen === genRef.current,
    }),
    []
  );
}
