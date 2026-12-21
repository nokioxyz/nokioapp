// Contract address and social links set in the admin panel. They replace the defaults in config.ts.
import { useSyncExternalStore } from 'react';
import { BRAND, TOKEN } from '../config';
import { api } from './api';

export type Site = { ca: string; x: string; github: string };
let version = 0;
const subs = new Set<() => void>();
export function applySite(s: Site) {
  TOKEN.ca = s.ca as typeof TOKEN.ca; BRAND.x = s.x; BRAND.github = s.github;
  version++; subs.forEach(f => f());
}
/** Re-renders the caller, and the pages below it, when the settings change. */
export const useSite = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
// A static host has no API: the values in config.ts then stay in place.
export const loadSite = () => api<Site>('/site').then(applySite).catch(() => {});
