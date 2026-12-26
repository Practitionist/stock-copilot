import 'server-only';
import type { FilingService } from '@/contracts';
import { listFilings } from './list';
import { getChunks, search } from './search';
import { deleteUpload, ingestUpload } from './uploads';

/** Other modules import documents only from here. */
export const filingService: FilingService = { search, listFilings, getChunks, ingestUpload, deleteUpload };
export { listUploads } from './list';
export { deleteAllUploads, purgeAbandonedUploads, readUpload, readUploadPart } from './uploads';
export { completeClientUpload, issueUploadUrl, uploadRequestSchema } from './client-upload';
export { addFromLink, changeDocument, documentsToAsk, getDocument } from './documents';
export { saidAndReported } from './said';
export { getWarnings } from './warnings';
export { uploadMode } from './upload-mode';
