/** Messages between the parts of the extension. Anything received is checked before use. */
import type { Comfort } from '../shared/gestures';
import type { Action, Spell } from '../shared/spells';
import type { XY } from '../shared/types';

export interface Settings { scroll: boolean; swipe: boolean; palm: boolean; volume: boolean; laser: boolean; mute: boolean; trail: boolean; wake: boolean }
export const SETTINGS: Settings = { scroll: true, swipe: true, palm: true, volume: true, laser: true, mute: true, trail: true, wake: true };
export const SETTING_LABELS: Record<keyof Settings, [string, string]> = {
  scroll: ['Fist', 'Move a closed fist up or down to scroll'],
  swipe: ['Swipe', 'Change slides, skip in a playing video, or switch tabs'],
  palm: ['Open palm', 'Hold still to play or pause'],
  volume: ['Two fingers', 'Move up or down to change the volume'],
  mute: ['Thumbs up', 'Hold to mute or unmute'],
  laser: ['Pointing', 'Show a laser dot'],
  trail: ['Light trail', 'Show what you draw on the page'],
  wake: ['Wake up', 'Ignore my hand until I show an open palm. Stops accidents'],
};
export function cleanSettings(v: unknown): Settings {
  const o = typeof v === 'object' && v ? v as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(SETTINGS).map(([k, d]) => [k, typeof o[k] === 'boolean' ? o[k] : d])) as unknown as Settings;
}

/** Numbers only. `setComfort` checks the ranges. */
export function cleanComfort(v: unknown): Partial<Comfort> {
  const o = typeof v === 'object' && v ? v as Record<string, unknown> : {};
  return Object.fromEntries(['reach', 'hold', 'grace'].filter(k => typeof o[k] === 'number').map(k => [k, o[k]]));
}

export type State = 'off' | 'starting' | 'on' | 'error';
export interface Status { state: State; message?: string }

/** Popup or settings page to background. */
export type Control = { to: 'bg'; do: 'toggle' | 'status' | 'changed' };
/** Camera page to background. */
export type FromEngine =
  | { to: 'bg'; do: 'act'; action: Action; spell?: string }
  | { to: 'bg'; do: 'swipe'; dir: 'left' | 'right' }
  | { to: 'bg'; do: 'state'; status: Status };
/** Background to camera page. */
export type ToEngine = { to: 'engine'; do: 'start' | 'update'; book: Spell[]; settings: Settings; comfort: Partial<Comfort> } | { to: 'engine'; do: 'stop' } | { to: 'engine'; do: 'draw'; on: boolean } | { to: 'engine'; do: 'focus'; tab: number; away: boolean };
/** Background to pages. */
export type ToPage = { to: 'page'; do: 'power'; on: boolean } | { to: 'page'; do: Action | 'context'; sub?: boolean } | { to: 'page'; do: 'say'; text: string };
export interface PageReply { done?: boolean; slides?: boolean; video?: boolean; draw?: boolean }
/** Camera page to the visible page, many times a second. */
export type Live =
  | { k: 'start' | 'move'; p: XY; slot: number } | { k: 'end'; slot: number; hit: { name: string; hue: number; what: string } | null; quiet?: boolean; lost?: boolean }
  | { k: 'laser'; p: XY | null } | { k: 'scroll' | 'dial'; d: number } | { k: 'hold'; p: XY; a: number } | { k: 'drawing'; on: boolean } | { k: 'undo' } | { k: 'awake' };
