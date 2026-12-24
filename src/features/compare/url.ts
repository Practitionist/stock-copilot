export const MAX_COMPANIES = 5;

export function idsFromParam(value: string | string[] | undefined): string[] {
  const raw = (Array.isArray(value) ? value.join(',') : value ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 40);
  return [...new Set(raw)].slice(0, MAX_COMPANIES);
}
export const compareHref = (ids: string[]) => (ids.length === 0 ? '/compare' : `/compare?ids=${ids.map(encodeURIComponent).join(',')}`);
