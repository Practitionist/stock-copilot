# Components

Server components unless marked **client**. Props with `?` are optional. Client components receive only serialisable props from server components (no functions). Live preview: `/dev/ui`, `/dev/ui/charts` and `/dev/ui/shell` (`?admin`).

## Rules for screens

- `AppShell`, `AdminShell`, `PublicShell` render `<main id="main">`. Do not add another `<main>`.
- Start a screen with `PageHeader` (the only `h1`). One `primary` button per screen.
- Numbers go through `components/data/*` or `lib/format`. Missing values: pass `null` plus `reason`.
- Highlighter yellow (`bg-marker`) is only for `CitationMark` / `SourceChip`.
- Long prose: wrap in `className="doc"`. Toasts are already provided by the root layout.

## lib

- `lib/utils`: `cn(...classes)`
- `lib/format`: `formatMoney(v, 'INR'|'USD', {compact?, digits?})`, `formatInr`, `formatUsd`, `formatMinor(amountMinor, currency)`, `formatPercent(v, {signed?, digits?})` (23.4 = 23.4%), `formatRatio(v, digits?)`, `formatNumber(v, maxDigits?, currency?)`, `formatByUnit(v, unit, currency?)`, `formatDate`, `formatDateTime` (IST), `formatPeriod`, `NOT_AVAILABLE`

## ui/

- `button`: `Button {variant?: primary|secondary|quiet|danger, size?: sm|md|lg, pending?}` (type defaults to `button`; pass `type="submit"`), `LinkButton {href, variant?, size?}`, `buttonClasses(variant, size, className)`
- `input`: `Input`, `Textarea` (native props)
- `select`: `Select {options?: {value,label,disabled?}[], placeholder?, ...native}`
- `checkbox`: `Checkbox {label, description?, error?, ...native input}`
- `radio-group`: `RadioGroup {name, legend, options: {value,label,description?,disabled?}[], defaultValue?, value?, onValueChange?, orientation?, required?, error?}`
- `switch`: `Switch {label, description?, ...native input}` (checkbox with role=switch)
- `field`: `Field {label, children: one control, hint?, error?, required?, optional?}`
- `dialog` **client**: `Dialog {title, description?, children?, trigger?: element, open?, defaultOpen?, onOpenChange?, footer?}`, `DialogClose` (`<DialogClose render={<Button variant="secondary"/>}>Cancel</DialogClose>`)
- `sheet` **client**: `Sheet {...Dialog props, side?: right|left|bottom}`
- `popover` **client**: `Popover {trigger (button content), children, title?, triggerClassName?, triggerProps?, side?, align?}`
- `tooltip` **client**: `Tooltip {content, children: element, side?}`
- `dropdown-menu` **client**: `DropdownMenu {trigger, items: ({label,onSelect,danger?,disabled?} | {type:'link',label,href} | {type:'separator'} | {type:'label',label})[], triggerClassName?, triggerLabel?, align?}`
- `tabs` **client**: `Tabs {tabs: {value,label,content}[], label, defaultValue?, value?, onValueChange?}`
- `toast` **client**: `useToast()` returns `toast({title, description?, tone?: 'neutral'|'error', timeout?})`; `ToastProvider`
- `combobox` **client**: `Combobox<T> {items, getKey, getLabel, label, renderItem?, value?, defaultValue?, onValueChange?, onQueryChange?, external?, status?, emptyText?, placeholder?, hideLabel?, name?, id?, className?, inputClassName?}`
- `table`: `Table {caption, hideCaption?, stack?}`, `THead`, `TBody`, `Tr`, `Th {numeric?, scope?}`, `Td {numeric?, label?}`. With `stack`, pass `label` on each `Td` and use `<Th scope="row">` first.
- `badge`: `Badge {tone?: neutral|pen|up|warn|down}`
- `skeleton`: `Skeleton {className?}`, `SkeletonText {lines?, label?}`
- `pagination`: `Pagination {page, pageCount, hrefFor(page), label?}` (server only, or inside a client component)
- `styles`: `textLink`, `iconButton`, `controlBase`, `controlSize`

## data/

- `numbers`: `Money {value, currency?, compact?, digits?, reason?}`, `Percent {value, signed?, tone?, digits?, reason?}`, `Ratio {value, digits?, reason?}`
- `not-available` **client**: `NotAvailable {reason?}`
- `metric-value`: `MetricValue {point: MetricPoint|null, definition, currency?, showAsOf?}`
- `metric-table`: `MetricTable {series: MetricSeries[], periodType, caption, currency?, hideCaption?, periods?=6}` (newest period first)
- `as-of`: `AsOf {date, label?, source?, sourceUrl?, withTime?}`
- `citation-mark` **client**: `CitationMark {citation, n}`, `SourceChip {citations: Citation|Citation[], label?}`; both open the evidence sheet
- `evidence-sheet` **client**: `EvidenceSheet {citations, numbers?: Record<id,number>, title?, trigger?, open?, onOpenChange?}`
- `evidence-list`: `EvidenceList {citations, numbers?, activeId?}` (inline, no sheet)
- `answer-view`: `AnswerView {answer: Answer, citations, disclosure, outcome?, headingLevel?}`
- `notes`: `AiDisclosure {text}` (pass `AI_DISCLOSURE` or `message.disclosure`), `DataGapNote {gaps: string|string[], title?}`, `EmptyState {title, children?, action?, headingLevel?}`
- `status-mark`: `StatusMark {status: ThesisStatusValue|ClaimStatus}`
- `red-flag-list`: `RedFlagList {flags: RedFlag[], emptyText?}`
- `sparkline`: re-exports `charts/sparkline`
- `trend-chart`: `TrendChart {title, points: {label, value|null, reason?}[] oldest first, unit, currency?, color?, limit?, source?, example?, headingLevel?}` (a framed line for plain points; use `charts/` directly for metric series)
- `price-chart` **client**: `PriceChart {bars: {date,open,high,low,close,volume}[], label, currency?}` (candles and volume from licensed prices; loads the chart library lazily)
- `safe-url`: `externalUrl(url)` returns only http(s) links

## charts/

Drawn by the server in percentages and pixels, so they are right on first paint and at any width. Small client islands add reading and dragging.

### Rules

- Put every chart in a `ChartFrame` with its `table` and `source`. The title says a finding or asks a question. If it states a finding, compute it from the figures or check it holds for every company the page can show.
- Colour belongs to the thing, not its position: revenue 1 (blue), net profit 2 (orange), cash 3 (teal), gross margin 4 (violet). Keep it the same across tiles and charts on a page. `up`, `warn` and `down` mean good or bad only. Yellow stays for sources.
- Pass gaps as `null` with a reason. Never drop a missing period, and never pass zero for it.
- Format amounts with the accounts' currency. `fromMetrics` returns it; it can differ from the share's.
- Made-up figures need `example`.
- Panels: `className="panel"` gives the surface, border and corners, and tells sticky cells and chart rings their background.
- A chart on a background other than paper: set `--viz-paper` on a parent to that colour, so rings and gaps match.
- `periods`, `series`, `unit`, `currency` are shared by `seriesTable`, `BarSeries` and `LineArea`, so spread one object into both.

```tsx
const c = fromMetrics({ series: company.metrics, keys: ['revenue', 'net_income'], periodType: 'ANNUAL', colors: { revenue: 1, net_income: 2 } });
<ChartFrame title="Revenue and net profit" source={c.source} table={seriesTable({ caption: 'Revenue and net profit', ...c, unit: 'currency' })}>
  <BarSeries label={`${name}, revenue and net profit`} {...c} unit="currency" />
</ChartFrame>
```

### Data

- `types`: `Period {label, short}`, `Series {id, name, values: (number|null)[] oldest first, color?, reasons?, breaks?: number[], dashed?: boolean}` (`dashed`: not reported but worked out from assumptions; `breaks`: positions where the definition changed; the line stops there), `ChartColor = 1..7 | 'up'|'warn'|'down'|'ink'|'mute'`, `ChartSource {name, url?, asOf?}`
- `from-metrics`: `fromMetrics({series: MetricSeries[], periodType, keys?, colors?, limit?})` returns `{periods, series, source, currency?}`; keeps a place for missing years
- `tables`: `seriesTable`, `flowTable(caption, flow, currency)`, `partsTable(caption, parts, unit, currency?)`, `gridTable(caption, first, columns, rows, unit)`, `pointsTable(caption, x, y, points)`, `eventsTable(caption, events)`

- `amount`: `amount(value, unit, currency)` is the short form for tiles and readouts ("₹27.11 lakh crore"); tables keep `formatByUnit`

### Components

- `chart-frame`: `ChartFrame {title, subtitle?, table, source, example?, note?, empty?: reason, headingLevel?=3, hideTitle?, children}` (Chart/Table switch, CSV of the table, empty state), `ChartFrameSkeleton {height?, label?}`, `DataTable {table}`
- `bar-series`: `BarSeries {label, periods, series, unit, currency?, mode?: grouped|stacked, height?, include?}`
- `line-area`: `LineArea {label, periods, series (1 to 4), unit, currency?, height?, area?, limit?: {value, holds: 'above'|'below', strict?, label?}}` (`strict`: exactly on the limit breaks it)
- `limit-chart` **client**: `LimitChart {label, periods, series (one), unit, initial: limit, min, max, step?, onLimitChange?, value?, statusOf?, words?, summary?=true, currency?, height?}` (drag or arrow keys; says Intact or Broken for the latest period and lists the periods that broke). From a client component: `value` keeps the limit in the parent, `statusOf` applies the parent's own rule, `words` replaces "above"
- `combo`: `Combo {label, periods, bars, line, unit, lineUnit?, currency?, height?}` (a different `lineUnit` gives the line its own strip)
- `money-flow`: `buildFlow(flowInput(lines.values))` returns `{flow}` or `{reason}`; `MoneyFlow {label, flow, currency, height?}`. Show `flow.notes` in the frame's `note`. `lines` is one entry of `getStatementLines`; use its `currency`. Losses and missing lines are handled.
- `dial`: `Dial {label, value, reason?, scale, digits?, plain?}`, `DIAL_SCALES.beneish|altman|piotroski`. Published scales only: never a score for a share.
- `metric-tile`: `MetricTile {label, value, unit, currency?, reason?, change?: {value, in: percent|points, versus}, history?, color?, asOf, source?, sourceUrl?}`; `metricTile(series, color?)` builds the props from a `MetricSeries`
- `segment-bar`: `SegmentBar {label, segments: {name, value, color?, reason?}[] (up to 6), unit, currency?}`
- `heatmap`: `Heatmap {caption, first, columns, rows: {label, values, reasons?}[], unit, currency?, middle?=0, low?, high?}` (a real table). `FILL` and `ink` are its shades, for tables with their own layout
- `scatter`: `Scatter {label, points: {id,label,x,y,group?}[], x: {name,unit,currency?,scale?: 'log'}, y, groups? (up to 3), selected?, onToggle?, height?}`
- `scatter-picker` **client**: `ScatterPicker {...Scatter, selected?, defaultSelected?, onSelectedChange?, max?=5}` (adds a list of buttons that does the same)
- `treemap`: `Treemap {label, items: {id,label,value,color?,tag?,group?}[], unit, currency?, tagName?, groupName?, valueName?, height?}` (`group` on every item draws named blocks, for example one per sector)
- `timeline`: `Timeline {label, events: {id, date, title, status: word, tone: up|warn|down|mute, detail?}[]}`
- `compare-bar`: `CompareBar {value, all (whole column), unit, currency?, marker? (one or several), cap?, color?, reason?}` for table cells. `cap` ends the scale early when one value would flatten the rest; that bar is cut with a gap
- `sparkline`: `Sparkline {values oldest first, label, unit?, currency?, color?, height?=32, className?}`
- `trading-view-chart` **client**: `TradingViewChart {exchange, symbol, name, theme?}`. Contacts TradingView only after a click. NSE companies show through BSE only if listed in `trading-view-symbols.ts`; add one only after seeing it load under the right name. Others get a link.

### Colours

`--viz-1..7`, `--viz-seq-1..7` (amounts, low to high), `--viz-neg-3..1`, `--viz-mid`, `--viz-pos-1..3` in `globals.css`. Checked with the dataviz validator on white (light) and #171c25 (dark): all seven pass lightness, chroma and 3:1 contrast; neighbours are at least 11.1 apart for red-green colour blindness (8 needed). Only the first three are safe where any two can touch, so scatter charts stop at three groups.

## shell/

- `app-shell`: `AppShell {user: SessionUser, allowance?: AllowanceView|null, unreadCount?, children}`
- `admin-shell`: `AdminShell {user, children}` (staff links only for `staff_engineer`; not access control)
- `public-shell`: `PublicShell {user?, registrationNumber?, children}`. A page that contains an element with `data-wide` gets a wider frame, header and footer included
- `page-header`: `PageHeader {title, description?, actions?}`
- `company-search` **client**: `CompanySearch {onSelect?(instrument), name?, label?, hideLabel?, placeholder?, defaultValue?}`; `companyHref({exchange,symbol})` (client module). Calls `GET /api/search?q=`, accepting `InstrumentRef[]` or `{results|items|instruments}`.
- A screen that holds an element with `data-workspace` gets the room of the top bar: `start` (question box) or `conversation` (whole window)
- `nav-link` **client**: `NavLink {href, exact?, activeClassName?}`
- `theme-toggle`, `skip-link`, `theme-provider`, `use-hydrated` (`useHydrated()`)
- `use-early-input` **client**: `useEarlyInput()` returns a ref for a form whose fields keep their value in state, so what was typed, chosen or ticked before the script arrived is not lost. Uncontrolled forms read with `FormData` do not need it. Mark a box where Enter sends the form with `data-enter-sends`, and Enter pressed too early is sent as soon as the page is ready.

## brand/, public/, auth/

- `brand/logo`: `Logo`, `LogoMark`
- `public/`: `LegalPage {title}`, `PlanColumns`; `example-data` (a made-up company, used only by `/dev/ui`)
- `auth/`: forms for the `(auth)` pages
