/** The browser's list of what a page may load and run. Pure, so the exact text is tested. */
export interface CspOptions { nonce: string; development: boolean; https: boolean; /** Public address errors are sent to, when switched on at build time. */ sentryDsn?: string; /** Our Supabase project, when files go there. */ storageUrl?: string }

const RAZORPAY = ['https://checkout.razorpay.com', 'https://api.razorpay.com'];
const originOf = (url: string | undefined): string[] => { try { return url ? [new URL(url).origin] : []; } catch { return []; } };

export function contentSecurityPolicy({ nonce, development, https, sentryDsn, storageUrl }: CspOptions): string {
  const rules: Record<string, string[]> = {
    'default-src': ["'self'"],
    // Only scripts carrying this request's nonce run, and what those load themselves (Next's chunks, Razorpay after a
    // buy button, a chart widget). Browsers too old for strict-dynamic use the addresses. React needs eval in development only.
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", 'https://checkout.razorpay.com', 'https://s3.tradingview.com', ...(development ? ["'unsafe-eval'"] : [])],
    // Styles cannot run code, and both React (style="width: 40%") and Razorpay's window write them inline.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    // Uploads go from the browser straight to private storage.
    'connect-src': ["'self'", ...RAZORPAY, 'https://lumberjack.razorpay.com', ...originOf(storageUrl), ...originOf(sentryDsn), ...(development ? ['ws:'] : [])],
    'frame-src': [...RAZORPAY, 'https://*.tradingview.com', 'https://*.tradingview-widget.com'],
    'worker-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return [...Object.entries(rules).map(([name, values]) => `${name} ${values.join(' ')}`), ...(https ? ['upgrade-insecure-requests'] : [])].join('; ');
}
