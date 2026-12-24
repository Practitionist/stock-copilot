import 'server-only';
import type { AiService } from '@/contracts';
import { defaultDeps } from './deps';
import { createAiService } from './service';

export const aiService: AiService = createAiService({ deps: defaultDeps });
export { cancelOwnRun, getOwnRun, reapStaleRuns, type RunView } from './runs';
export { deleteConversation, getConversation, listConversations, type ConversationSummary, type ConversationView } from './conversations';
export { compareFilings, type FilingDiffView } from './diff/service';
export { dismissPlan } from './plan';
export { throttleFreeDeep, throttlePlans } from './throttle';
export { parseScreen } from './screen/parse';
