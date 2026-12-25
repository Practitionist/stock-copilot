'use client';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'unpdf/pdfjs';
import { Button } from '@/components/ui/button';
import type { Place } from '@/contracts';
import { readError } from '@/features/copilot/http';

type Loaded = { state: 'loading' } | { state: 'ready'; pdf: PDFDocumentProxy } | { state: 'failed'; message: string };
const MOST_PIXELS = 12_000_000;
/** Printed statements use very small type, so a page opens a little larger than the frame, and more so on a phone. */
const startZoom = (room: number) => (room < 400 ? 2 : 1.25);

/** The person's own file, opened in their browser. No picture of a page is made or kept on the server. */
function useOwnFile(filingId: string): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  useEffect(() => {
    const abort = new AbortController();
    let pdf: PDFDocumentProxy | null = null;
    (async () => {
      const url = `/api/documents/${encodeURIComponent(filingId)}/file`;
      const part = async (from: number, to: number) => {
        const res = await fetch(url, { signal: abort.signal, headers: { range: `bytes=${from}-${to - 1}` } });
        if (res.status !== 206) throw await readError(res);
        return { bytes: new Uint8Array(await res.arrayBuffer()), size: Number(res.headers.get('content-range')?.split('/')[1]) };
      };
      // Only what the shown pages need is fetched. A report can be 50 MB.
      const [{ openByRange, PIECE }, first] = await Promise.all([import('@/lib/pdf-ranges'), part(0, 256 * 1024)]);
      pdf = await openByRange({ size: first.size, read: async (from, to) => (from === 0 && to <= PIECE ? first.bytes : (await part(from, to)).bytes) });
      if (abort.signal.aborted) void pdf.loadingTask.destroy(); else setLoaded({ state: 'ready', pdf });
    })().catch((e: unknown) => { if (!abort.signal.aborted) setLoaded({ state: 'failed', message: e instanceof Error && e.name === 'RequestError' ? e.message : 'The page cannot be shown in this browser. Download the document to compare it.' }); });
    return () => { abort.abort(); void pdf?.loadingTask.destroy(); };
  }, [filingId]);
  return loaded;
}

interface Box { x: number; y: number; w: number; h: number }
export interface Shown { page: number; places: readonly Place[]; label: string; /** Names of the marked rows, where they stand. */ names?: readonly { text: string; place: Place }[] }
/** One page of the report with the chosen figures marked. */
export function PageView({ filingId, shown, pages, printed, onPage }: { filingId: string; shown: Shown; pages: readonly number[]; /** Numbers printed on the pages, which differ from their place in the file. */ printed: Readonly<Record<string, string>>; onPage: (page: number) => void }) {
  const file = useOwnFile(filingId);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [drawn, setDrawn] = useState<{ page: number; width: number; height: number; boxes: Box[]; names: (Box & { text: string })[] } | null>(null);
  const [from, setFrom] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const { page, places, names } = shown;

  useEffect(() => {
    if (file.state !== 'ready' || !frame.current || !canvas.current) return;
    const target = canvas.current, room = frame.current.clientWidth;
    let task: { cancel(): void; promise: Promise<void> } | null = null, gone = false;
    (async () => {
      const p = await file.pdf.getPage(page);
      const one = p.getViewport({ scale: 1 });
      // A wide page with two tables has type of the same size, so it is not squeezed into the frame.
      const full = Math.max(room, 1) / Math.min(one.width, 620), marked = places.filter((x) => x.page === page).flatMap(({ box }) => [one.convertToViewportPoint(box[0], box[1])[0], one.convertToViewportPoint(box[2], box[3])[0]]);
      // On a wide screen a label and its figures should both be seen, so a page opens a little smaller when they stand far apart.
      const together = marked.length && room >= 400 ? (room - 24) / (Math.max(...marked) - Math.min(...marked)) : Infinity;
      const scale = zoom ? full * zoom : Math.max(full, Math.min(full * startZoom(room), together));
      const view = p.getViewport({ scale });
      const dense = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (view.width * view.height)));
      if (gone) return;
      const sheet = document.createElement('canvas');
      sheet.width = Math.max(1, Math.round(view.width * dense));
      sheet.height = Math.max(1, Math.round(view.height * dense));
      task = p.render({ canvas: sheet, viewport: p.getViewport({ scale: scale * dense }) });
      await task.promise;
      if (gone) return;
      target.width = sheet.width;
      target.height = sheet.height;
      target.getContext('2d')?.drawImage(sheet, 0, 0);
      const on = ({ box }: Place): Box => { const [ax, ay] = view.convertToViewportPoint(box[0], box[1]), [bx, by] = view.convertToViewportPoint(box[2], box[3]); return { x: Math.min(ax, bx) - 3, y: Math.min(ay, by) - 2, w: Math.abs(ax - bx) + 6, h: Math.abs(ay - by) + 4 }; };
      setProblem(null);
      setDrawn({ page, width: view.width, height: view.height, boxes: places.filter((x) => x.page === page).map(on), names: (names ?? []).filter((n) => n.place.page === page).map((n) => ({ ...on(n.place), text: n.text })) });
    })().catch(() => { if (!gone) setProblem('This page cannot be drawn. Download the document to compare it.'); });
    return () => { gone = true; task?.cancel(); };
  }, [file, page, places, names, zoom]);

  // Brings the marks into view inside the frame. The page around it does not move.
  useEffect(() => {
    const f = frame.current;
    if (!f || !drawn?.boxes.length) return;
    const top = Math.min(...drawn.boxes.map((b) => b.y)), bottom = Math.max(...drawn.boxes.map((b) => b.y + b.h)), left = Math.min(...drawn.boxes.map((b) => b.x)), right = Math.max(...drawn.boxes.map((b) => b.x + b.w));
    f.scrollTo({ top: (top + bottom) / 2 - f.clientHeight / 2, left: right - left > f.clientWidth ? right - f.clientWidth + 12 : (left + right) / 2 - f.clientWidth / 2 });
  }, [drawn]);

  const at = pages.indexOf(page);
  const step = (by: number) => { const next = pages[at + by]; if (next !== undefined) onPage(next); };
  const larger = (by: number) => { const room = frame.current?.clientWidth ?? 600; setZoom((z) => Math.min(4, Math.max(1, (z ?? startZoom(room)) + by))); };
  const message = problem ?? (file.state === 'failed' ? file.message : null);
  return (
    <section aria-label="Page of the report" className="flex flex-col overflow-hidden rounded-md border border-rule-strong bg-sunken">
      <div className="flex items-center justify-between gap-2 border-b border-rule bg-surface px-2 py-1">
        <div className="flex items-center">
          <Button variant="quiet" size="sm" disabled={at <= 0} onClick={() => step(-1)} aria-label="Previous statement page">‹</Button>
          <span className="tabular px-1 text-sm">Page {page}{printed[page] && printed[page] !== String(page) ? <span className="text-ink-soft"> of the file, printed {printed[page]}</span> : null}</span>
          <Button variant="quiet" size="sm" disabled={at < 0 || at >= pages.length - 1} onClick={() => step(1)} aria-label="Next statement page">›</Button>
        </div>
        <div className="flex items-center">
          <Button variant="quiet" size="sm" onClick={() => larger(-0.5)} aria-label="Smaller">−</Button>
          <Button variant="quiet" size="sm" onClick={() => larger(0.5)} aria-label="Larger">+</Button>
        </div>
      </div>
      {/* Focusable, so that the arrow keys can move the page. */}
      <div ref={frame} tabIndex={0} role="group" aria-label="Page image, scrolls" onScroll={(e) => setFrom(e.currentTarget.scrollLeft)} className="relative h-[34dvh] overflow-auto lg:h-[calc(100dvh-13rem)]">
        {message ? <p role="alert" className="p-4">{message}</p> : !drawn ? <p role="status" className="p-4 text-ink-soft">Opening the page</p> : null}
        <div className="relative" style={message || !drawn ? { width: 0, height: 0, overflow: 'hidden' } : { width: drawn.width, height: drawn.height }}>
          <canvas ref={canvas} role="img" aria-label={`Page ${page}. Marked: ${shown.label}`} className="block size-full bg-white" />
          {/* On a narrow screen the name of a row and its figures do not fit side by side. The name then waits at the edge. */}
          {drawn?.page === page ? drawn.names.filter((n) => n.x + n.w / 2 < from).map((n, i) => <span key={i} aria-hidden data-name className="pointer-events-none absolute flex items-center" style={{ left: from, top: n.y, height: n.h }}><span className="max-w-[9.5rem] truncate rounded-r-xs bg-marker px-1.5 py-0.5 text-[13px] leading-tight font-semibold text-on-marker shadow-sm">{n.text}</span></span>) : null}
          {drawn?.page === page ? drawn.boxes.map((b, i) => <span key={i} aria-hidden data-mark className="pointer-events-none absolute rounded-xs border-2 border-on-marker bg-marker/40 dark:border-paper" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />) : null}
        </div>
      </div>
    </section>
  );
}
