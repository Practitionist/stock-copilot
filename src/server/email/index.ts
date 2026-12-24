import 'server-only';
import { env } from '@/server/env';
import { BRAND } from '@/lib/brand';
import { log } from '@/server/lib/log';

/** Off until a sending domain exists: all three variables are needed. */
export function emailEnabled(): boolean {
  const e = env();
  return Boolean(e.AUTH_EMAIL_ENABLED && e.RESEND_API_KEY && e.RESEND_FROM_EMAIL);
}

export interface Email { to: string; subject: string; paragraphs: string[]; action?: { label: string; url: string } }
export type EmailResult = { sent: true } | { sent: false; reason: 'NOT_CONFIGURED' | 'FAILED' };

/** Never pretends: the caller learns whether the message left. Nothing about the recipient is logged. */
export async function sendEmail(email: Email): Promise<EmailResult> {
  if (!emailEnabled()) return { sent: false, reason: 'NOT_CONFIGURED' };
  const { Resend } = await import('resend');
  const { error } = await new Resend(env().RESEND_API_KEY).emails.send({
    from: env().RESEND_FROM_EMAIL!, to: email.to, subject: email.subject, html: renderHtml(email), text: renderText(email),
  });
  if (!error) return { sent: true };
  log.error('email.failed', { name: error.name });
  return { sent: false, reason: 'FAILED' };
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const renderText = (e: Email) => [...e.paragraphs, ...(e.action ? [`${e.action.label}: ${e.action.url}`] : []), BRAND.name].join('\n\n');
export const renderHtml = (e: Email) => `<!doctype html><html lang="en"><body style="margin:0;padding:24px;font:16px/1.6 system-ui,sans-serif;color:#1c2430"><div style="max-width:560px;margin:0 auto">${e.paragraphs.map((p) => `<p>${escape(p)}</p>`).join('')}${e.action ? `<p><a href="${escape(e.action.url)}">${escape(e.action.label)}</a></p>` : ''}<p>${escape(BRAND.name)}</p></div></body></html>`;
