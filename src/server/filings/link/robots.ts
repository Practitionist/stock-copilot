/** Reads robots.txt as RFC 9309 says: the group for us or else for everyone, the longest rule wins, and Allow wins a tie. Pure. */
interface Rule { allow: boolean; path: string }
const MAX_RULES = 5000;

/** One way of writing "%20" and " ", so that a rule and a path can be compared. */
const plain = (path: string) => { try { return encodeURI(decodeURI(path)); } catch { return path; } };

/** `*` stands for anything and `$` at the end for the end. Walks forward only, so no rule can make it slow. */
function matches(rule: string, path: string): boolean {
  const toEnd = rule.endsWith('$'), parts = (toEnd ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const part of parts.slice(1, toEnd ? -1 : undefined)) { const found = path.indexOf(part, at); if (found < 0) return false; at = found + part.length; }
  if (!toEnd) return true;
  const last = parts.at(-1)!;
  return parts.length === 1 ? at === path.length : path.length - last.length >= at && path.endsWith(last);
}

export function robotsAllow(text: string, agent: string, path: string): boolean {
  const groups = new Map<string, Rule[]>();
  let names: string[] = [], naming = false, count = 0;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (key === 'user-agent') {
      if (!naming) names = [];
      naming = true;
      names.push(value.toLowerCase());
      if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), []);
    } else if (key === 'allow' || key === 'disallow') {
      naming = false;
      if (value && (count += 1) <= MAX_RULES) for (const name of names) groups.get(name)!.push({ allow: key === 'allow', path: plain(value) });
    }
  }
  const rules = groups.get(agent.toLowerCase()) ?? groups.get('*') ?? [], wanted = plain(path);
  const best = rules.filter((r) => matches(r.path, wanted)).reduce<Rule | null>((a, r) => (!a || r.path.length > a.path.length || (r.path.length === a.path.length && r.allow) ? r : a), null);
  return best?.allow ?? true;
}
