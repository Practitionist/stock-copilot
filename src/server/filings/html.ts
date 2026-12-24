import { parse, type HTMLElement, type Node } from 'node-html-parser';
import type { Block } from './chunk.ts';

/** Turns a filing's HTML into plain blocks: paragraphs, and one block per table row. Pure. */
const SKIP = new Set(['script', 'style', 'noscript', 'head', 'title', 'ix:header', 'ix:hidden', 'svg', 'img', 'iframe', 'object', 'form']);
const BREAKS = new Set(['p', 'div', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'br', 'hr', 'tr', 'td', 'th', 'blockquote', 'pre', 'center', 'dl', 'dt', 'dd']);

/** Control characters are dropped (Postgres rejects NUL) and every kind of space becomes one space. */
export const cleanText = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').replace(/[\s\u00A0]+/g, ' ').trim();
const isElement = (n: Node): n is HTMLElement => n.nodeType === 1;
const isHidden = (el: HTMLElement) => /display\s*:\s*none/i.test(el.getAttribute('style') ?? '');

export function htmlToBlocks(html: string): Block[] {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  const blocks: Block[] = [];
  let buffer = '';
  let tableNo = 0;
  const flush = () => { const text = cleanText(buffer); buffer = ''; if (text) blocks.push({ kind: 'text', text }); };

  const walk = (node: Node) => {
    if (!isElement(node)) { if (node.nodeType === 3) buffer += node.text; return; }
    const tag = (node.rawTagName ?? '').toLowerCase();
    if (SKIP.has(tag) || isHidden(node)) return;
    if (tag === 'table' && !node.querySelector('table')) {
      flush();
      tableNo += 1;
      for (const row of node.querySelectorAll('tr')) {
        if (isHidden(row)) continue;
        const cells = joinSymbols(row.childNodes.filter(isElement).filter((c) => /^t[dh]$/i.test(c.rawTagName ?? '')).map((c) => cleanText(spaced(c))).filter(Boolean));
        if (cells.length === 0) continue;
        // Bullet lists and page layouts are often built from tables; those are prose.
        const prose = cells.length <= 2 && cells.at(-1)!.length > 120;
        blocks.push(prose || cells.length === 1 ? { kind: 'text', text: cells.join(' ') } : { kind: 'row', text: cells.join(' | '), table: tableNo });
      }
      return;
    }
    const breaks = BREAKS.has(tag) || tag === 'table';
    if (breaks) flush();
    for (const child of node.childNodes) walk(child);
    if (breaks) flush();
  };
  walk(root);
  flush();
  return blocks;
}

/** Text of a cell with a space between nested blocks, so "2025</div><div>2024" does not become "20252024". */
function spaced(node: Node): string {
  if (!isElement(node)) return node.nodeType === 3 ? node.text : '';
  const tag = (node.rawTagName ?? '').toLowerCase();
  if (SKIP.has(tag) || isHidden(node)) return '';
  const inner = node.childNodes.map(spaced).join('');
  return BREAKS.has(tag) ? ` ${inner} ` : inner;
}

/** Filings put currency signs, brackets and percent signs in cells of their own. */
function joinSymbols(cells: string[]): string[] {
  const out: string[] = [];
  let prefix = '';
  for (const cell of cells) {
    if (cell && /^[$€£₹]?\(?$/.test(cell)) { prefix += cell; continue; }
    if (out.length > 0 && /^(?:\)|%|\)%|%\))$/.test(cell)) { out[out.length - 1] += cell; continue; }
    out.push(prefix + cell);
    prefix = '';
  }
  if (prefix) out.push(prefix);
  return out;
}
