import 'server-only';
import type { ThesisService } from '@/contracts';
import { recheckForInstrument } from './recheck';

export const thesisService: ThesisService = { recheckForInstrument: (instrumentId, triggerKey) => recheckForInstrument(instrumentId, triggerKey) };
export { createThesis, deleteThesis, getThesis, listTheses, recheckOne, thesisUpdateSchema, updateThesis, type ThesisUpdate } from './store';
export { draftRequestSchema, draftThesis, type ThesisDraftResult } from './draft';
export { listCheckChanges, type CheckChange, type TriggerKind } from './changes';
