/** Source links come from filings and vendors: only http(s) may become a link. */
export function externalUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}
