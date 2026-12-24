# ADR-0003: Frontend as a calm research notebook

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Finance tools tend to look like a dense terminal, with scores shown loudly and sources quietly. The people we serve are not professional traders.

## Decision

- Style: cool white paper, thin rules instead of boxes, ink-blue for actions, and highlighter yellow **only** for sources. Light first, dark supported.
- The copilot is the front door. Everything else is one tap away in one navigation.
- Company pages, methodology and corrections are public.
- Server components by default. Client code only where there is interaction.
- Semantic colour names from `globals.css`. No raw colours in components.
- Mobile first at 360 px. WCAG 2.2 AA. Gains and losses never by colour alone.
- Plain English. A finance term is explained the first time.

## Update: the rich notebook

The first version was calm but bland. The frame stays as above. These rules are added:

- Charts are the main content. Text explains them, not the other way round.
- One chart kit, `src/components/charts/`, drawn as SVG with d3 scales. Rules and examples: `src/components/README.md` and `/dev/ui/charts`.
- Every chart shows real figures, its source and a table view, and works by keyboard. A missing year is a gap.
- Fixed meanings: blue is revenue, orange is profit. Intact, Watch and Broken colours appear only against a person's own limit.
- Market facts are described neutrally: "rose" and "fell", never "better" or "worse".
- Marketing pages never name a real company beside a red flag.
- Candlesticks use TradingView's widget until we hold a price licence. It loads only after a click.

## Update: the workspace

The product is now a copilot beside a live board, so the notebook look gave way to a workspace. What stays: yellow only for sources, plain English, no raw colours in components, one chart kit. What changed:

- White, soft panels with quiet borders. Headings in Schibsted Grotesk, text still in Source Sans 3.
- One accent, a deep petrol. No chart line, gain, loss or source uses it, so a petrol thing can always be pressed.
- A slim menu with names under the icons. `/home` leads to `/ask`.
- Chat and board share the window. The divider is remembered in a cookie, so the server draws it right the first time.
- A board is drawn in the browser from `ResolvedBoard`, so a change needs one request and no page load. `src/features/boards/use-board.ts` sends changes one after another and shows at once what needs no new figures.
- More than four lines become small charts on one scale.

## Alternatives considered

- **A full component kit:** quick, generic, and hard to make calm.
- **A dark trading terminal:** familiar to traders, who are not our customer.

## Consequences

- We own our components, so we maintain them.
- Accessibility needs automatic checks plus a person.
