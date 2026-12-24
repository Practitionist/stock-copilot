import { ChartFrame } from '@/components/charts/chart-frame';
import { LineArea } from '@/components/charts/line-area';
import { seriesTable } from '@/components/charts/tables';

const YEARS = ['2020', '2021', '2022', '2023', '2024', '2025', '2026'];
const chart = { periods: YEARS.map((y) => ({ label: `Year to Mar ${y}`, short: y })), series: [{ id: 'margin', name: 'Operating margin', values: [17.1, 17.8, 18.4, 18.1, 17.2, 16.1, 14.2], color: 1 as const }], unit: 'percent' as const };
/** What a saved reason looks like, for someone who has none yet. The figures belong to no company and the frame says so. */
export function ExampleReason() {
  return (
    <ChartFrame example headingLevel={2} title="“Operating margin stays at or above 15%”" subtitle="Held for six years, then broke in 2026. That is when you would hear from us." source={{ name: null }} table={seriesTable({ caption: 'Example reason with made-up figures', ...chart })}>
      <LineArea label="Example: operating margin against a limit of 15%" {...chart} limit={{ value: 15, holds: 'above', label: 'Your limit' }} height={220} />
    </ChartFrame>
  );
}
