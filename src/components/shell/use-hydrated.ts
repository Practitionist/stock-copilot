'use client';
import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
/** False during server render and hydration, true afterwards. */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
