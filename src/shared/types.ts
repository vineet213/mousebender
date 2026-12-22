export interface XY { x: number; y: number }
/** Order matches `Pose` in core/src/hand.rs. */
export const POSES = ['none', 'open', 'fist', 'point', 'peace', 'crossed', 'horns', 'thumb'] as const;
export type Pose = (typeof POSES)[number];

/** A smoothed hand in camera space: 0..1, x not yet mirrored. */
export interface Hand {
  slot: number; pts: XY[]; pose: Pose; pinching: boolean; pinch: number; scale: number;
  cursor: XY; velocity: XY; palm: XY; index: XY;
}
export interface Frame { t: number; aspect: number; hands: Hand[] }

/** What the tracking worker reports for each camera frame. */
export interface RawFrame { t: number; aspect: number; hands: { side: string; lm: number[] }[]; ms: number }
