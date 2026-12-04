export { SeededRandom } from "./SeededRandom";

export type Point = Readonly<{ x: number; y: number }>;

export interface Leg {
  from: Point;
  to: Point;
  duration: number;
  elapsed: number;
}

export function makeLeg(from: Point, to: Point, pace: number): Leg {
  return { from, to, duration: Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / pace)), elapsed: 0 };
}

export function position(leg: Leg): Point {
  const progress = Math.min(1, leg.elapsed / leg.duration);
  return {
    x: leg.from.x + (leg.to.x - leg.from.x) * progress,
    y: leg.from.y + (leg.to.y - leg.from.y) * progress,
  };
}

export function stepLeg(leg: Leg): Leg {
  return { ...leg, elapsed: Math.min(leg.elapsed + 1, leg.duration) };
}

export function arrived(leg: Leg): boolean {
  return leg.elapsed >= leg.duration;
}

export type Caption = readonly [zh: string, en: string];
