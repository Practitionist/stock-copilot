'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { MAX_ASKED_DOCUMENTS, type AllowanceView, type DocumentView, type InstrumentRef, type ResolvedBoard } from '@/contracts';
import { blockAnchor } from '@/features/boards/block-frame';
import { BoardPane } from '@/features/boards/board-pane';
import { blockOfChange } from '@/features/boards/changes';
import { useBoard } from '@/features/boards/use-board';
import { shortName } from '@/features/company/name';
import { linkIn, readLink, siteOf, type UploadConfig } from '@/features/documents/send';
import { DocumentStart } from './document-start';
import { AddReport, AddUnlisted } from '@/features/documents/add-report';
import { canAfford, costText, type Depth } from './allowance';
import { retiredGuide, type AskInput, type ThreadItem } from './ask-state';
import { Composer } from './composer';
import { EXAMPLES } from './examples';
import type { Guide } from './guide-picker';
import { errorText, request } from './http';
import { FollowUps } from './message';
import type { Split } from './split';
import { Thread } from './thread';
import { useAsk } from './use-ask';
import { useKeyboardInset } from './use-keyboard-inset';
import { Workspace, type Side } from './workspace';

export interface AskScreenProps {
  conversation: { id: string; title: string; items: ThreadItem[]; /** A question is being answered elsewhere, for example in another tab. */ waiting: boolean } | null;
  board: ResolvedBoard | null;
  /** The side to show first on a phone. */
  side?: Side;
  split: Split;
  companies: InstrumentRef[];
  /** The person's own documents the questions go to. */
  documents: DocumentView[];
  suggestions: string[];
  /** Already in the box. */
  question: string;
  allowance: AllowanceView | null;
  ai: { configured: boolean; reason: string | null };
  aiConsent: boolean;
  hasPortfolio: boolean;
  /** Companies this person has uploaded a readable document for. */
  uploadedFor: string[];
  /** Companies whose figures come from this person's own confirmed report. */
  ownFigures: string[];
  uploads: UploadConfig | null;
  /** The person asked for terms to be explained the first time. */
  plainWords: boolean;
  /** Live guides a question can be asked with. */
  guides: Guide[];
  /** Under the question box of the first screen: recent boards and new filings. */
  children?: ReactNode;
}

/** The first screen while nothing has been asked, then the conversation with its board. */
export function AskScreen(props: AskScreenProps) {
  const router = useRouter();
  const [question, setQuestion] = useState(props.question);
  const [companies, setCompanies] = useState(props.companies);
  const [depth, setDepth] = useState<Depth>('quick');
  const [usePortfolio, setUsePortfolio] = useState(false);
  const [allowance, setAllowance] = useState(props.allowance);
  const [aiConsent, setAiConsent] = useState(props.aiConsent);
  const [guideSlug, setGuide] = useState<string | null>(null);
  /** Taken offline while this page was open. */
  const [retired, setRetired] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [documents, setDocuments] = useState(props.documents);
  /** How long the conversation was when the last document was added. */
  const [askedAt, setAskedAt] = useState(-1);
  const [readingFrom, setReadingFrom] = useState<string | null>(null);
  const [linkProblem, setLinkProblem] = useState<string | null>(null);
  // Answers about a document draw no board, so the chat gets the room. The person can still open it.
  const [split, setSplit] = useState<Split>(props.documents.length && !props.board ? { ...props.split, hidden: 'board' } : props.split);
  const [side, setSide] = useState<Side>(props.side ?? 'chat');
  /** The version of the board that was on screen when it was last visible. */
  const [seen, setSeen] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardInset();
  const control = useBoard(props.board);
  const { board, follow } = control;

  const { state, ask, stop } = useAsk({ items: props.conversation?.items ?? [], conversationId: props.conversation?.id ?? null }, (event) => {
    setAnnouncement(event.message.type === 'answer' ? `Answer ready. ${event.message.answer.headline}` : event.message.type === 'plan' ? 'A plan for your report is ready. Look at it and start it when you like.' : event.message.type === 'error' ? event.message.message : '');
    if ('charged' in event.message && event.message.charged) request<AllowanceView>('/api/billing/allowance').then(setAllowance).catch(() => undefined);
  });
  const { items, running, conversationId } = state;
  const started = items.length > 0 || board !== null;
  const factsOnly = !props.ai.configured || !aiConsent;
  const gone = retiredGuide(state.failed);
  if (gone && !retired.includes(gone)) setRetired([...retired, gone]);
  // A guide steers what the AI writes. Without AI it would change nothing, so none is offered.
  const guides = factsOnly ? [] : props.guides.filter((g) => !retired.includes(g.slug));
  const guide = guides.find((g) => g.slug === guideSlug) ?? null;

  // Give the conversation its own address without leaving the page, so a reload or a shared tab finds it.
  useEffect(() => {
    if (conversationId && !props.conversation) window.history.replaceState(null, '', `/ask/${conversationId}`);
  }, [conversationId, props.conversation]);
  useEffect(() => { if (state.board) follow(state.board.boardId, state.board.version); }, [state.board, follow]);
  // The question box moves to its place under the chat. Whoever typed in it goes on typing there.
  const asked = useRef(started);
  useEffect(() => { if (started && !asked.current) input.current?.focus({ preventScroll: true }); asked.current = started; }, [started]);
  const step = running?.steps.at(-1);
  const lastItem = items.at(-1)?.key;
  // The newest question stays at the top: when a saved conversation opens, when it is asked, and when its answer, or the reason there is none, lands.
  const opened = useRef(false);
  useEffect(() => {
    const first = !opened.current;
    // Whoever scrolled before the page was ready stays where they are.
    if (first && latest.current?.closest('[data-chat-scroll]')?.scrollTop) { opened.current = true; return; }
    const calm = first || matchMedia('(prefers-reduced-motion: reduce)').matches;
    opened.current = true;
    latest.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  }, [lastItem, state.failed]);
  // An answer is being written in another tab: look again until it is there.
  const waiting = props.conversation?.waiting === true && !running && isOpen(items.at(-1)?.content);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [waiting, router]);

  const send = useCallback((q: AskInput) => {
    setAnnouncement('Working on your answer.');
    setQuestion('');
    void ask(q, props.guides.find((g) => g.slug === q.lensSlug)?.title);
  }, [ask, props.guides]);
  const withGuide = guide ? { lensSlug: guide.slug } : {};
  const about = (list: readonly DocumentView[]) => (list.length ? { documentIds: list.map((d) => d.id) } : {});
  /** Adds one to what is asked about. A conversation without a board gets no empty space for one. */
  const addDocument = (d: DocumentView): DocumentView[] => {
    setAskedAt(items.length);
    const next = [...documents.filter((x) => x.id !== d.id), d].slice(-MAX_ASKED_DOCUMENTS);
    setDocuments(next);
    setLinkProblem(null);
    if (!board) setSplit((s) => ({ ...s, hidden: 'board' }));
    setAnnouncement(`${d.title} has been read. You can ask about it.`);
    return next;
  };
  const submit = async () => {
    const link = linkIn(question);
    let text = question.trim(), asked = documents;
    if (link) {
      setLinkProblem(null);
      setReadingFrom(siteOf(link.url));
      try { asked = addDocument(await readLink(link.url, companies[0]?.id ?? null)); } catch (e) { setLinkProblem(errorText(e)); return; } finally { setReadingFrom(null); }
      text = link.rest;
      setQuestion(text);
      // Only the link was given. What it is and what can be asked comes up now.
      if (text.length < 3) { setQuestion(''); input.current?.focus({ preventScroll: true }); return; }
    }
    send({ question: text, depth: factsOnly || asked.length ? 'quick' : depth, instrumentIds: companies.map((c) => c.id), includePortfolio: usePortfolio && !factsOnly, ...about(asked), ...withGuide });
    // The board keeps the companies from here on. One report asked for is not a wish for the next question too.
    if (board) setCompanies([]);
    setDepth('quick');
  };
  const fill = (q: string) => { setQuestion(q); setSide('chat'); requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(q.length, q.length); }); };
  /** An example or a follow-up asks at once. With none left, or while another answer is on its way, it waits in the box, where the reason is written. */
  const pick = (q: string) => {
    if (running || (!factsOnly && allowance !== null && !canAfford(allowance, 'quick'))) return fill(q);
    setSide('chat');
    send({ question: q, depth: 'quick', instrumentIds: board ? [] : companies.map((c) => c.id), includePortfolio: false, ...about(documents), ...withGuide });
  };
  const show = (to: Side) => { setSide(to); setSeen(control.shown); };
  const showChange = (change: string) => {
    show('board');
    if (split.hidden === 'board') setSplit({ ...split, hidden: null });
    requestAnimationFrame(() => {
      const id = board && blockOfChange(change, board);
      const el = id ? document.getElementById(blockAnchor(id)) : null;
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (el) { el.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); el.focus({ preventScroll: true }); } else document.querySelector('[data-board-scroll]')?.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
    });
  };
  /** A report confirmed since the answer was written has filled the gap. */
  const offer = (uncovered: readonly { id: string; name: string }[], unlisted: readonly string[] = []) => <><AddUnlisted names={unlisted} from={conversationId} uploads={props.uploads !== null} /><AddReport companies={uncovered.filter((c) => !props.ownFigures.includes(c.id) && !board?.companies.some((b) => b.id === c.id && b.coverage))} from={conversationId} uploads={props.uploads !== null} /></>;

  // The note and its button go, so the keyboard moves to the box they were about.
  const consented = () => { setAiConsent(true); focusNext(() => input.current); };
  const composer = (
    <Composer
      size={started ? 'thread' : 'start'} question={question} onQuestion={(q) => { setQuestion(q); setLinkProblem(null); }} companies={companies.filter((c) => !board?.companies.some((b) => b.id === c.id))} onCompanies={setCompanies} onBoard={board?.companies ?? []}
      depth={depth} onDepth={setDepth} usePortfolio={usePortfolio} onUsePortfolio={setUsePortfolio} hasPortfolio={props.hasPortfolio} allowance={allowance} factsOnly={factsOnly} uploads={props.uploads} ownFigures={props.ownFigures}
      documents={documents} onDocument={addDocument} onRemoveDocument={(id) => setDocuments(documents.filter((d) => d.id !== id))} readingFrom={readingFrom} linkProblem={linkProblem}
      guides={guides} guide={guide} onGuide={setGuide}
      onUndo={board?.canUndo ? () => void control.step('undo').then((done) => { if (done) setAnnouncement('The last change to the board was undone.'); }) : null}
      running={running !== null} onAsk={() => void submit()} onStop={() => { stop(); setAnnouncement('Stopped.'); input.current?.focus(); }} inputRef={input}
    />
  );
  const answer = items.findLast((i) => i.content.type === 'answer')?.content;
  const uncovered = answer?.type === 'answer' ? answer.uncovered ?? [] : [];
  // Added in the middle of a conversation and not asked about yet.
  const fresh = documents.length > 0 && !running && documents.some((d) => !props.documents.some((x) => x.id === d.id)) && items.length === askedAt;
  const status = <p className="sr-only" role="status" aria-live="polite">{running ? step ?? announcement : announcement}</p>;

  if (started) {
    return (
      <>
        {status}
        <Workspace
          title={props.conversation?.title ?? firstQuestion(items)} split={split} onSplit={(s) => { setSplit(s); setSeen(control.shown); }} side={side} onSide={show} empty={!board && !waiting && running?.input.depth !== 'quick'} boardChanged={control.shown !== seen} keyboard={keyboard} composer={composer}
          chat={<>{aiConsent ? null : <div className="mx-auto max-w-2xl px-4 pt-4"><AiNote ai={props.ai} consent={false} onConsent={consented} /></div>}<Thread state={state} waiting={waiting} plainWords={props.plainWords} aiOn={aiConsent && props.ai.configured} latest={latest} offer={offer} onPick={pick} onSend={send} reportCost={allowance ? costText(allowance, 'deep') : null} onShow={board ? showChange : null} />{fresh ? <div className="mx-auto max-w-2xl px-4 pb-5"><DocumentStart documents={documents} onPick={pick} /></div> : null}</>}
          board={(corner) => <BoardPane control={control} conversationId={conversationId} companyIds={companies.map((c) => c.id)} working={running !== null || waiting} uncovered={uncovered} corner={corner} offer={offer} />}
        />
      </>
    );
  }
  const company = companies[0] ?? null;
  return (
    <div data-workspace="start" className="mx-auto max-w-3xl pt-2 sm:pt-10 lg:pt-16">
      {status}
      <h1 className="text-[1.75rem] sm:text-4xl">Ask about a company</h1>
      <p className="mt-2 mb-6 max-w-prose text-ink-soft">You get a short answer and a board of charts you can change. Every figure is checked against its source first.</p>
      <AiNote ai={props.ai} consent={aiConsent} onConsent={consented} />
      {composer}
      <div className="mt-8">
        {documents.length ? <DocumentStart documents={documents} onPick={pick} /> : company ? <Suggestions company={company} own={props.ownFigures.includes(company.id)} uploads={props.uploads !== null} uploaded={props.uploadedFor.includes(company.id)} initial={props.companies[0]?.id === company.id ? props.suggestions : null} onPick={pick} />
          : <Examples onPick={pick} />}
      </div>
      {props.children}
    </div>
  );
}
const firstQuestion = (items: ThreadItem[]) => { const c = items[0]?.content; return c?.type === 'question' ? c.text : 'Conversation'; };

function Examples({ onPick }: { onPick: (q: string) => void }) {
  return (
    <section aria-labelledby="examples">
      <h2 id="examples" className="text-sm text-ink-soft">Questions to start with</h2>
      <ul className="mt-1 divide-y divide-rule border-b border-rule">
        {EXAMPLES.map((e) => (
          <li key={e.question}><button type="button" onClick={() => onPick(e.question)} className="group flex min-h-12 w-full flex-wrap items-center justify-between gap-x-6 py-2.5 text-left"><span className="text-[1.0625rem] group-hover:text-pen group-hover:underline">{e.question}</span><span className="text-sm text-ink-faint">{e.shows}</span></button></li>
        ))}
      </ul>
    </section>
  );
}

/** Says up front when answers will be figures and passages only, and why. */
function AiNote({ ai, consent, onConsent }: { ai: AskScreenProps['ai']; consent: boolean; onConsent: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unavailable = ai.configured ? null : ai.reason ?? 'AI answers are not available.';
  if (consent) return unavailable ? <p className="mb-4 rounded-lg bg-sunken px-4 py-3 text-sm text-ink-soft">{unavailable} You will get reported figures and filing passages with their sources, and it will not use your allowance.</p> : null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-sunken px-4 py-3 text-sm">
      <p className="min-w-0 flex-1 basis-72 text-ink-soft">AI writing is off because you have not agreed to it. You will get reported figures and filing passages, and it will not use your allowance. If you turn it on, your questions and the documents you ask about are sent to AI model providers.{unavailable ? ` ${unavailable} If you agree now, AI writing starts once they are available.` : ''}</p>
      <Button variant="secondary" size="sm" pending={pending} onClick={async () => {
        setPending(true);
        try { await request('/api/privacy/consents', { body: { purpose: 'AI_PROCESSING', granted: true } }); onConsent(); } catch (e) { setError(errorText(e)); } finally { setPending(false); }
      }}>Turn on AI answers</Button>
      {error ? <p role="alert" className="w-full text-sm text-down">{error}</p> : null}
    </div>
  );
}

/** The server is still at work on what was asked last. */
const isOpen = (c: ThreadItem['content'] | undefined) => c?.type === 'question' || (c?.type === 'plan' && c.status === 'APPROVED');
const OWN_QUESTIONS = ['How have sales and profit changed?', 'Where does the money go?'];
const UPLOAD_QUESTIONS = ['What does the report say about the main risks?', 'What does management say about the year ahead?', 'What does it say about debt and borrowing?'];
/** Questions raised by the chosen company's own figures. `initial` was worked out on the server. */
function Suggestions({ company, own, uploads, uploaded, initial, onPick }: { company: InstrumentRef; own: boolean; uploads: boolean; uploaded: boolean; initial: string[] | null; onPick: (q: string) => void }) {
  const [loaded, setLoaded] = useState<{ id: string; items: string[] } | null>(null);
  const { id } = company;
  useEffect(() => {
    if (initial || own) return;
    const abort = new AbortController();
    request<{ questions: string[] }>(`/api/companies/${encodeURIComponent(id)}/questions`, { signal: abort.signal }).then(({ questions }) => setLoaded({ id, items: questions })).catch(() => { if (!abort.signal.aborted) setLoaded({ id, items: [] }); });
    return () => abort.abort();
  }, [id, initial, own]);
  if (own) return <FollowUps title="From the figures you confirmed" headingLevel={2} items={[...OWN_QUESTIONS, ...UPLOAD_QUESTIONS]} onPick={onPick} />;
  if (!company.coverage && uploaded) return <FollowUps title="From the document you uploaded" headingLevel={2} items={UPLOAD_QUESTIONS} onPick={onPick} />;
  if (!company.coverage) return <AddReport companies={[{ id, name: shortName(company) }]} from={null} uploads={uploads} />;
  const items = initial ?? (loaded?.id === id ? loaded.items : null);
  if (!items) return <p role="status" className="text-ink-soft">Looking at {shortName(company)}&rsquo;s figures</p>;
  return <FollowUps title={`Questions ${shortName(company)}’s figures raise`} headingLevel={2} items={items} onPick={onPick} />;
}
