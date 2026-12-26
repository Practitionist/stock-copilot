'use client';
import { focusNext } from '@/components/ui/focus-next';
import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { EmptyState } from '@/components/data/notes';
import { LinkButton } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { iconButton } from '@/components/ui/styles';
import { useToast } from '@/components/ui/toast';
import { BOARD_LIMITS } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';
import { formatDate } from '@/lib/format';
import { plural } from '@/lib/plural';
import type { BoardPreview } from '@/server/boards/previews';
import { MiniBoard, pictureWords } from './mini-board';

const url = (id: string) => `/api/boards/${encodeURIComponent(id)}`;
/** How long Undo stays on offer. The board is deleted when it closes, or when the page is left. */
const UNDO_MS = 10_000;

export function BoardList({ boards: initial }: { boards: BoardPreview[] }) {
  const toast = useToast();
  const [boards, setBoards] = useState(initial);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const waiting = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const list = useRef<HTMLParagraphElement>(null);

  // Leaving the page must not bring a deleted board back.
  useEffect(() => {
    const timers = waiting.current;
    const finish = () => { for (const [id, timer] of timers) { clearTimeout(timer); void fetch(url(id), { method: 'DELETE', keepalive: true }); } timers.clear(); };
    window.addEventListener('pagehide', finish);
    return () => { window.removeEventListener('pagehide', finish); finish(); };
  }, []);

  const show = (id: string) => setGone((all) => new Set([...all].filter((x) => x !== id)));
  const remove = (board: BoardPreview) => {
    setGone((all) => new Set(all).add(board.id));
    list.current?.focus();
    waiting.current.set(board.id, setTimeout(() => {
      waiting.current.delete(board.id);
      request(url(board.id), { method: 'DELETE' }).catch((e: unknown) => { show(board.id); toast({ title: 'Not deleted', description: errorText(e), tone: 'error' }); });
    }, UNDO_MS));
    toast({ title: 'Board deleted', description: board.title, timeout: UNDO_MS, action: { label: 'Undo', onClick: () => { clearTimeout(waiting.current.get(board.id)); waiting.current.delete(board.id); show(board.id); } } });
  };
  const rename = async (board: BoardPreview, title: string) => {
    setRenaming(null);
    focusNext(() => document.querySelector(`[data-board="${CSS.escape(board.id)}"] button`));
    if (!title || title === board.title) return;
    const put = (t: string) => setBoards((all) => all.map((b) => (b.id === board.id ? { ...b, title: t } : b)));
    put(title);
    try { await request(url(board.id), { method: 'PATCH', body: { title } }); } catch (e) { put(board.title); toast({ title: 'Not renamed', description: errorText(e), tone: 'error' }); }
  };

  const kept = boards.filter((b) => !gone.has(b.id));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = kept.filter((b) => { const text = [b.title, ...b.companies, b.picture?.label].join(' ').toLowerCase(); return words.every((w) => text.includes(w)); });
  if (!kept.length) return <EmptyState title="No boards yet" action={<LinkButton href="/ask">Ask a question</LinkButton>}>Ask about a company and its charts, tables and quotes are kept here.</EmptyState>;
  return (
    <section aria-labelledby="board-list">
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Input type="search" aria-label="Search your boards" placeholder="Search by name, company or measure" value={query} onChange={(e) => setQuery(e.target.value)} className="sm:max-w-sm" />
        <h2 id="board-list" className="sr-only">Your boards</h2>
        <p ref={list} tabIndex={-1} role="status" className="text-sm text-ink-soft outline-none">{words.length ? `${found.length} of ${plural(kept.length, 'board')}` : plural(kept.length, 'board')}</p>
      </div>
      {found.length ? (
        <ul className="divide-y divide-rule border-y border-rule">
          {found.map((b) => (
            <li key={b.id} data-board={b.id} className="relative flex items-center gap-3 py-3 sm:gap-6">
              <span className="block w-20 shrink-0 sm:w-44"><MiniBoard picture={b.picture} height={48} /></span>
              <div className="min-w-0 flex-1">
                {renaming === b.id ? <RenameBox title={b.title} onDone={(title) => void rename(b, title)} />
                  : <Link href={`/ask/${b.conversationId}?view=board`} className="block truncate font-semibold hover:underline after:absolute after:inset-0">{b.title}</Link>}
                <p className="truncate text-sm text-ink-soft">{pictureWords(b)}</p>
                <p className="text-[13px] text-ink-faint">{plural(b.blockCount, 'block')} · {formatDate(b.updatedAt)}</p>
              </div>
              {/* Above the link that covers the row. */}
              <div className="relative z-10">
                <DropdownMenu triggerClassName={iconButton} triggerLabel={`Options for ${b.title}`} trigger={<Ellipsis aria-hidden className="size-4.5" />} items={[{ label: 'Rename', onSelect: () => setRenaming(b.id) }, { label: 'Delete', danger: true, onSelect: () => remove(b) }]} />
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="border-y border-rule py-6 text-ink-soft">No board matches &ldquo;{query.trim()}&rdquo;. Try a company name.</p>}
    </section>
  );
}

function RenameBox({ title, onDone }: { title: string; onDone: (title: string) => void }) {
  const [value, setValue] = useState(title);
  const box = useRef<HTMLInputElement>(null);
  // The menu gives the keyboard back to its button as it closes, so this waits for that.
  useEffect(() => { const t = setTimeout(() => box.current?.select(), 60); return () => clearTimeout(t); }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); onDone(value.trim()); }
    if (e.key === 'Escape') onDone(title);
  };
  return <Input ref={box} aria-label="Name of the board" maxLength={BOARD_LIMITS.title} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={onKeyDown} onBlur={(e) => { if (e.relatedTarget !== null || document.activeElement === document.body) onDone(value.trim()); }} className="relative z-10 min-h-9 py-1 sm:max-w-sm" />;
}
