/** Reads robots.txt as RFC 9309 says: the group for us or else for everyone, the longest rule wins, and Allow wins a tie. Pure. */
interface Rule { allow: boolean; path: string }
/** For each group. */
const MAX_RULES = 5000;
/** An address has at most 2,000 characters, so no useful rule is longer than its encoded form. */
const MAX_LINE = 6500;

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
  const us = agent.toLowerCase();
  // Only the two groups that can matter are kept, whatever else the file names. So its size limits what it can cost us.
  const groups = new Map<string, Rule[]>();
  let names = new Set<string>(), naming = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const m = line.length > MAX_LINE ? null : /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (key === 'user-agent') {
      if (!naming) names = new Set();
      naming = true;
      const name = value.toLowerCase();
      if (name !== us && name !== '*') continue;
      names.add(name);
      if (!groups.has(name)) groups.set(name, []);
    } else if (key === 'allow' || key === 'disallow') {
      naming = false;
      if (!value || !names.size) continue;
      const rule = { allow: key === 'allow', path: plain(value) };
      for (const name of names) { const rules = groups.get(name)!; if (rules.length < MAX_RULES) rules.push(rule); }
    }
  }
  const rules = groups.get(us) ?? groups.get('*') ?? [], wanted = plain(path);
  const best = rules.filter((r) => matches(r.path, wanted)).reduce<Rule | null>((a, r) => (!a || r.path.length > a.path.length || (r.path.length === a.path.length && r.allow) ? r : a), null);
  return best?.allow ?? true;
}
