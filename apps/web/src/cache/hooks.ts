import { useSyncExternalStore } from 'react';
import { getCacheUsage, subscribeCacheUsage } from './store';

/**
The running byte total, so the Storage screen can show it as it changes.
*/
export function useCacheUsage(): number {
  return useSyncExternalStore(subscribeCacheUsage, getCacheUsage, () => 0);
}
