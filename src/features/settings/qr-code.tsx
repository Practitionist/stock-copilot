import { qrMatrix } from './qr';

/** Always dark on white, in both themes: many scanners cannot read an inverted code. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const grid = qrMatrix(value);
  const size = grid.length + 8;
  const path = grid.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="h-auto w-56 max-w-full rounded-sm" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}
