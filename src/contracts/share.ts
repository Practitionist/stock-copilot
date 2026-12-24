import { z } from 'zod';
import type { ResolvedBoard } from './board.ts';

/** How long a link may live. Null: until it is switched off. */
export const SHARE_DAYS = [7, 30, 90] as const;
export interface LeftOutBlock { blockId: string; heading: string; why: string }
export interface ShareView {
  /** Null when there is no link. The address itself is shown once, when it is made: we keep only a fingerprint of it. */
  link: { title: string; /** Version of the board people see. */ version: number; createdAt: string; expiresAt: string | null; expired: boolean } | null;
  /** What a link made now would show. */
  version: number; title: string; shown: { blockId: string; heading: string }[]; leftOut: LeftOutBlock[];
}
export const shareBoardSchema = z.strictObject({
  /** The version on screen: the one people will see. */
  expectedVersion: z.number().int().min(1),
  title: z.string().trim().min(1).max(80).optional(),
  days: z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]).default(null),
  /** Ids of the blocks the person was told are left out. Refused when it is not the full list. */
  leftOut: z.array(z.string().max(10)).max(16).default([]),
  /** Show this version at the address that already exists, instead of making a new one. */
  keepAddress: z.boolean().default(false),
});
export type ShareBoard = z.infer<typeof shareBoardSchema>;
export const copySharedSchema = z.strictObject({ token: z.string().regex(/^[\w-]{43}$/) });

/** What a stranger gets: the board without its id, its conversation or anything about its owner. */
export type SharedBoard = Omit<ResolvedBoard, 'id' | 'conversationId' | 'canUndo' | 'canRedo'> & { sharedAt: string };
