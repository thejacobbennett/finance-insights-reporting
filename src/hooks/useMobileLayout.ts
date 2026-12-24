import { useSyncExternalStore } from 'react';

// Keep mobile behavior in sync with Tailwind's md breakpoint without overwriting desktop preferences.
const query = '(max-width: 767px)';
const matches = () => typeof window !== 'undefined' && window.matchMedia(query).matches;
function subscribe(notify: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

export function useMobileLayout(): boolean {
  return useSyncExternalStore(subscribe, matches, () => false);
}
