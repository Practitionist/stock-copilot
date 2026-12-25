import type { DocumentView } from '@/contracts';
import { OFFLINE, request, RequestError } from '@/features/copilot/http';

export type Phase = { name: 'idle' } | { name: 'sending'; percent: number } | { name: 'reading' };
/** From the server: `storage` sends the file straight to private storage, `direct` posts it to us. */
export interface UploadConfig { mode: 'storage' | 'direct'; available: boolean; maxBytes: number; pathPrefix: string }
export const maxMb = (c: UploadConfig) => Math.floor(c.maxBytes / 1024 / 1024);
interface Upload { file: File; title: string; instrumentId: string | null }
interface Stored { document: { id: string } }
type OnPhase = (p: Phase) => void;

/** The id of the new document, or of the same file sent before. */
export function sendDocument(u: Upload, config: UploadConfig, onPhase: OnPhase, signal: AbortSignal): Promise<string> {
  return config.mode === 'storage' ? viaStorage(u, config, onPhase, signal) : direct(u, config, onPhase, signal);
}

async function viaStorage({ file, title, instrumentId }: Upload, config: UploadConfig, onPhase: OnPhase, signal: AbortSignal): Promise<string> {
  const pathname = `${config.pathPrefix}${crypto.randomUUID()}.pdf`;
  const { url } = await request<{ url: string }>('/api/documents/upload-token', { body: { pathname, size: file.size }, signal });
  const { status } = await send('PUT', url, file, onPhase, signal);
  if (status >= 300) throw new RequestError('UPLOAD', 'The file could not be stored. Please try again.', status);
  onPhase({ name: 'reading' });
  // The file is already stored, and asking twice makes only one document, so a passing failure is worth another try.
  for (let attempt = 0; ; attempt += 1) {
    try { return (await request<Stored>('/api/documents/complete', { body: { pathname, title: title.slice(0, 200), instrumentId } })).document.id; } catch (error) {
      const passing = error instanceof RequestError && (error.status === 0 || error.status >= 500);
      if (!passing || attempt >= 2) throw error;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}

async function direct({ file, title, instrumentId }: Upload, config: UploadConfig, onPhase: OnPhase, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set('file', file);
  form.set('title', title);
  if (instrumentId) form.set('instrumentId', instrumentId);
  const { status, body } = await send('POST', '/api/documents', form, onPhase, signal);
  if (status < 300) return (body as Stored).document.id;
  const message = (body as { error?: { message?: string } } | null)?.error?.message;
  throw new RequestError('UPLOAD', message ?? (status === 413 ? tooLarge(config) : 'Something went wrong on our side. Please try again.'), status);
}

/** The first web address in a question, and the question without it. */
export function linkIn(text: string): { url: string; rest: string } | null {
  const m = /\bhttps?:\/\/[^\s<>"“”]+/i.exec(text);
  if (!m) return null;
  const url = m[0].replace(/[),.;:!?'’\]]+$/, '');
  return { url, rest: `${text.slice(0, m.index)} ${text.slice(m.index + url.length)}`.replace(/\s+/g, ' ').replace(/^[\s,.;:–-]+|[\s,;:–-]+$/g, '').trim() };
}
export const siteOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'the site'; } };
/** Our server fetches it once and keeps its text, not the file. */
export const readLink = async (url: string, instrumentId: string | null, signal?: AbortSignal): Promise<DocumentView> => (await request<{ document: DocumentView }>('/api/documents/link', { body: { url, instrumentId }, signal })).document;
export const viewDocument = async (id: string): Promise<DocumentView> => (await request<{ document: DocumentView }>(`/api/documents/${encodeURIComponent(id)}`)).document;

const tooLarge = (config: UploadConfig) => `This file is larger than ${maxMb(config)} MB. Please upload a smaller PDF.`;

/** fetch cannot report upload progress, so sending a file uses XMLHttpRequest. */
function send(method: string, url: string, content: File | FormData, onPhase: OnPhase, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.responseType = 'json';
    // The upload link is signed for exactly this type. The browser adds the size, which is signed too.
    if (content instanceof File) xhr.setRequestHeader('content-type', 'application/pdf');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onPhase({ name: 'sending', percent: Math.round((100 * e.loaded) / e.total) }); };
    xhr.upload.onload = () => onPhase({ name: 'reading' });
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.response });
    xhr.onerror = () => reject(new RequestError('OFFLINE', OFFLINE, 0));
    xhr.onabort = () => reject(new DOMException('Stopped', 'AbortError'));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(content);
  });
}
