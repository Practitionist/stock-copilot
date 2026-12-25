/**
 * The largest report a person may add. Annual reports from company sites run from 8 to 45 MB. Measured with one of 45 MB:
 * 6 seconds to check it and 620 MB of memory in all, where a function has 2 GB. The one place this number is kept.
 */
export const MAX_UPLOAD_MB = 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const TOO_LARGE = `This file is larger than ${MAX_UPLOAD_MB} MB. Please upload a smaller PDF.`;
