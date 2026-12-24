import { OFFLINE, request, RequestError } from '@/features/copilot/http';

export type Phase = { name: 'idle' } | { name: 'sending'; percent: number } | { name: 'reading' };
/** From the server: `blob` sends the file straight to private storage, `direct` posts it to us. */
export interface UploadConfig { mode: 'blob' | 'direct'; available: boolean; maxBytes: number; pathPrefix: string }
export const maxMb = (c: UploadConfig) => Math.floor(c.maxBytes / 1024 / 1024);
interface Upload { file: File; title: string; instrumentId: string | null }
interface Stored { document: { id: string } }
type OnPhase = (p: Phase) => void;

/** The id of the new document, or of the same file sent before. */
export function sendDocument(u: Upload, config: UploadConfig, onPhase: OnPhase, signal: AbortSignal): Promise<string> {
  return config.mode === 'blob' ? viaStorage(u, config, onPhase, signal) : direct(u, config, onPhase, signal);
}

async function viaStorage({ file, title, instrumentId }: Upload, config: UploadConfig, onPhase: OnPhase, signal: AbortSignal): Promise<string> {
  const { upload } = await import('@vercel/blob/client');
  const pathname = `${config.pathPrefix}${crypto.randomUUID()}.pdf`;
  try {
    await upload(pathname, file, { access: 'private', contentType: 'application/pdf', handleUploadUrl: '/api/documents/upload-token', multipart: true, abortSignal: signal, onUploadProgress: ({ percentage }) => onPhase({ name: 'sending', percent: Math.round(percentage) }) });
  } catch (error) {
    if (signal.aborted) throw error;
    // The storage library hides our own message, so say what the person can do.
    throw new RequestError('UPLOAD', 'The file could not be sent. Check your connection and that you have fewer than 100 documents, then try again.', 0);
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

/** fetch cannot report upload progress, so this one request uses XMLHttpRequest. */
function direct({ file, title, instrumentId }: Upload, config: UploadConfig, onPhase: OnPhase, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set('file', file);
  form.set('title', title);
  if (instrumentId) form.set('instrumentId', instrumentId);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onPhase({ name: 'sending', percent: Math.round((100 * e.loaded) / e.total) }); };
    xhr.upload.onload = () => onPhase({ name: 'reading' });
    xhr.onload = () => {
      if (xhr.status < 300) return resolve((xhr.response as Stored).document.id);
      const message = (xhr.response as { error?: { message?: string } } | null)?.error?.message;
      reject(new RequestError('UPLOAD', message ?? (xhr.status === 413 ? `This file is larger than ${maxMb(config)} MB. Please upload a smaller PDF.` : 'Something went wrong on our side. Please try again.'), xhr.status));
    };
    xhr.onerror = () => reject(new RequestError('OFFLINE', OFFLINE, 0));
    xhr.onabort = () => reject(new DOMException('Stopped', 'AbortError'));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}
