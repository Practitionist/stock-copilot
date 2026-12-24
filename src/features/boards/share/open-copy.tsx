'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorText, request } from '@/features/copilot/http';
import { BRAND } from '@/lib/brand';

/** Copies a shared board into the reader's own account and goes there. */
export function OpenCopy({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <Button size="sm" pending={pending} onClick={async () => {
        setPending(true); setProblem(null);
        try { const { conversationId } = await request<{ conversationId: string }>('/api/shared', { body: { token } }); router.push(`/ask/${encodeURIComponent(conversationId)}`); } catch (e) { setProblem(errorText(e)); setPending(false); }
      }}>Open in {BRAND.name}</Button>
      {problem ? <p role="alert" className="w-full text-sm font-semibold text-down">{problem}</p> : null}
    </>
  );
}
