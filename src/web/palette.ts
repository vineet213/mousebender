/** The ink colours, shared by the page and the shaders. */
const STOPS = [[1, 0.29, 0.16], [1, 0.66, 0.16], [0.8, 1, 0.86], [0.16, 0.86, 0.74], [0.27, 0.6, 1], [1, 0.4, 0.6], [1, 0.29, 0.16]] as const;
export type RGB = [number, number, number];
export function ink(hue: number): RGB {
  const h = (((hue % 1) + 1) % 1) * 6, i = Math.floor(h), t = h - i, f = t * t * (3 - 2 * t), a = STOPS[i]!, b = STOPS[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
export const css = (hue: number) => `rgb(${ink(hue).map(c => Math.round((0.08 + c * 0.92) * 255)).join(' ')})`;
