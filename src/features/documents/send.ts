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
  const { url } = await request<{ url: string }>('/api/documents/upload-token', { body: { pathname }, signal });
  const { status, body } = await send('PUT', url, file, onPhase, signal);
  if (status >= 300) {
    // The store puts its own code in the body, under status 400.
    const tooBig = status === 413 || (body as { statusCode?: string } | null)?.statusCode === '413';
    throw new RequestError('UPLOAD', tooBig ? tooLarge(config) : 'The file could not be stored. Please try again.', status);
  }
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

const tooLarge = (config: UploadConfig) => `This file is larger than ${maxMb(config)} MB. Please upload a smaller PDF.`;

/** fetch cannot report upload progress, so sending a file uses XMLHttpRequest. */
function send(method: string, url: string, content: File | FormData, onPhase: OnPhase, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.responseType = 'json';
    // Storage takes the type from here, and the name of the file does not always give one.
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
