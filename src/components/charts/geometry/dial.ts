import { arc } from 'd3-shape';

export interface DialZone { to: number; label: string; tone: 'up' | 'warn' | 'down' | 'mute' }
export interface DialScale { min: number; max: number; zones: readonly DialZone[] }

/** Half circle: the lowest value points left, the highest right. In radians, 0 is straight up (as in d3). */
export function dialAngle(value: number, { min, max }: Pick<DialScale, 'min' | 'max'>): { angle: number; beyond: 'low' | 'high' | null } {
  const t = (value - min) / (max - min);
  const held = Math.min(1, Math.max(0, t));
  return { angle: (held - 0.5) * Math.PI, beyond: t < 0 ? 'low' : t > 1 ? 'high' : null };
}
export const onDial = (angle: number, radius: number): { x: number; y: number } => ({ x: Number((Math.sin(angle) * radius).toFixed(2)), y: Number((-Math.cos(angle) * radius).toFixed(2)) });

/** Zones run from the end of the previous one up to `to`; a value exactly on a boundary belongs to the lower zone. */
export function zoneOf(value: number, scale: DialScale): DialZone {
  return scale.zones.find((z) => value <= z.to) ?? scale.zones.at(-1)!;
}
export function zoneArcs(scale: DialScale, inner: number, outer: number): { path: string; zone: DialZone }[] {
  let from = scale.min;
  return scale.zones.map((zone, i) => {
    const a = dialAngle(from, scale).angle + (i === 0 ? 0 : 0.012);
    const b = dialAngle(Math.min(zone.to, scale.max), scale).angle - (i === scale.zones.length - 1 ? 0 : 0.012);
    from = zone.to;
    return { zone, path: arc()({ innerRadius: inner, outerRadius: outer, startAngle: a, endAngle: b }) ?? '' };
  });
}
