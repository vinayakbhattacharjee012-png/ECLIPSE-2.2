import { useSyncExternalStore } from 'react';

export interface Prefs { theme: 'obsidian' | 'midnight' | 'plum'; density: 'comfortable' | 'compact'; motion: 'auto' | 'reduced'; notifyTypes: Record<'announcement' | 'maintenance' | 'incident' | 'changelog', boolean> }
const DEFAULT: Prefs = { theme: 'obsidian', density: 'comfortable', motion: 'auto', notifyTypes: { announcement: true, maintenance: true, incident: true, changelog: true } };
const KEY = 'eclipse.prefs.v1';
const load = (): Prefs => { try { const p = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { ...DEFAULT, ...p, notifyTypes: { ...DEFAULT.notifyTypes, ...p.notifyTypes } }; } catch { return DEFAULT; } };
let cur = load(); const subs = new Set<() => void>();
const apply = () => { const d = document.documentElement.dataset; d.theme = cur.theme; d.density = cur.density; d.motion = cur.motion; };
apply();
export const setPrefs = (patch: Partial<Prefs>) => { cur = { ...cur, ...patch }; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* storage blocked: keep in memory */ } apply(); subs.forEach((f) => f()); };
export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur, () => DEFAULT);

/** Small persisted string list (recent searches, read notifications). */
export function list(key: string): string[] { try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } }
export function saveList(key: string, v: string[]) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } }
