/**
 * Exchange and SEC lists give names such as "COSTCO WHOLESALE CORP /NEW". This tidies them for display by
 * fixed rules. The stored name is never changed, so search and matching still work on the original.
 */

/** Filer tags the SEC adds to tell two registrants apart: a state or country, or NEW. */
const FILER_TAG = /\s*[/\\]\s*(?:[A-Z]{2,3}|tx|Delaware|Cayman(?: Islands)?|Marshall Islands)\s*[/\\]?\s*$/;
const SMALL = new Set(['of', 'and', 'the', 'for', 'in', 'to', 'on', 'at', 'by', 'de', 'da', 'del']);

/** Names whose spelling no rule could guess. */
const BRANDS: Record<string, string> = {
  JPMORGAN: 'JPMorgan', EBAY: 'eBay', PAYPAL: 'PayPal', FEDEX: 'FedEx', BLACKROCK: 'BlackRock', UNITEDHEALTH: 'UnitedHealth', CONOCOPHILLIPS: 'ConocoPhillips', PEPSICO: 'PepsiCo',
  FACTSET: 'FactSet', METLIFE: 'MetLife', TRANSDIGM: 'TransDigm', AUTOZONE: 'AutoZone', AUTONATION: 'AutoNation', CARMAX: 'CarMax', BORGWARNER: 'BorgWarner', ASTRAZENECA: 'AstraZeneca',
  CENTERPOINT: 'CenterPoint', FIRSTENERGY: 'FirstEnergy', NEXTERA: 'NextEra', EXXONMOBIL: 'ExxonMobil', SOUTHSTATE: 'SouthState', DAVITA: 'DaVita', KEYCORP: 'KeyCorp', WAFD: 'WaFd', ORASURE: 'OraSure', RENAISSANCERE: 'RenaissanceRe',
};
/** Abbreviations that contain a vowel, so the rule below would treat them as words. */
const UPPER = new Set(('II III IV VI VII VIII IX XI USA US UK UAE EU AI AG AB SA SE SPA AS NV BV LLC LP LLP PLC ADR ADS ETF REIT SPAC IT TV ' +
  'IBM UBS AES AIG AMC AMN ACI ADM ADT AAR ABM AZZ ATI AXT BOK CNA CNO CACI CUI EOG EQT EPR EMC FMC GATX GEO GMS HCA HNI IDT IES ITT ITW KLA LCI MFA MSA NACCO NOV NIO OGE OSI PACCAR PVH RLI RPM RTX SEI SAP TTM UGI UDR UMB UMC UMH UFP UPS UWM VSE WEX XPO YPF ZTO ' +
  'DTE ASGN AGCO ABB AMD NVIDIA ACNB ADMA AMTD ASM ASML BCE BNY CAE CBRE CGI CME CTI EDAP FTI GSI HEICO ICU IPG LSI MBIA MDU MGE MGIC MYR NVE OFG OPKO SBA SIGA TPI USG WEC BPO ESG IPO NYSE ' +
  'ICICI IDFC IDBI IIFL IRCTC IFCI ITC ITI SBI UTI LIC NSE BSE PSU PSE UPL UCO APL AIA IOL GAIL GIC HEG HAL KEI TCI EIH EID HUDCO MOIL NALCO ONGC BASF CESC ABC AA IRB IOB AU').split(' '));
/** Short words without a vowel that are not abbreviations. */
const FIXED: Record<string, string> = { INC: 'Inc', CORP: 'Corp', LTD: 'Ltd', CO: 'Co', INTL: 'Intl', MFG: 'Mfg', TR: 'Tr', MT: 'Mt', ST: 'St', DR: 'Dr', MR: 'Mr', MRS: 'Mrs', PVT: 'Pvt', SRI: 'Sri', SHRI: 'Shri', JR: 'Jr', SKY: 'Sky', DRY: 'Dry', TRY: 'Try', MY: 'My', FLY: 'Fly', PHARM: 'Pharm', GRP: 'Grp', HLDGS: 'Hldgs', HLDG: 'Hldg', TECH: 'Tech' };

function word(raw: string, first: boolean): string {
  // Dotted abbreviations (S.A., U.S.), anything with a digit, and letters joined by "&" (AT&T, M&T) stay as they are.
  if (/^(?:[A-Z]\.){2,}[A-Z]?,?$/.test(raw) || /\d/.test(raw) || (/&/.test(raw) && raw.length > 1 && raw.replace(/[^A-Z]/g, '').length <= 5)) return raw;
  const m = /^([^A-Z]*)([A-Z][A-Z'’]*)([\s\S]*)$/.exec(raw);
  if (!m) return raw;
  const [, before, core, rest] = m;
  // Hyphens, slashes and dots start a new word inside the token: COCA-COLA, AMAZON.COM.
  const tail = /[A-Z]/.test(rest) ? (rest.startsWith('.') ? rest.toLowerCase() : rest.replace(/[A-Z][A-Z'’]*/g, (w) => word(w, true))) : rest;
  return before + cased(core, first && !before) + tail;
}
function cased(core: string, first: boolean): string {
  if (BRANDS[core]) return BRANDS[core];
  if (FIXED[core]) return FIXED[core];
  if (UPPER.has(core)) return core;
  if (!first && SMALL.has(core.toLowerCase())) return core.toLowerCase();
  if (core.length <= 5 && !/[AEIOUY]/.test(core)) return core;
  const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
  if (/^MC[A-Z]{3,}$/.test(core)) return `Mc${title(core.slice(2))}`;
  const apostrophe = /^([A-Z])(['’])([A-Z]{2,})$/.exec(core);
  return apostrophe ? `${apostrophe[1]}${apostrophe[2]}${title(apostrophe[3])}` : title(core);
}

export function displayName(name: string): string {
  let text = name.replace(/\s+/g, ' ').trim();
  for (let previous = ''; previous !== text;) { previous = text; text = text.replace(FILER_TAG, '').replace(/\s*[/\\]+$/, '').trim(); }
  if (!text) return name.trim();
  // A name with any lower-case letter was typed with care, so its capitals are left alone.
  if (/[a-z]/.test(text)) return text;
  return text.split(' ').map((w, i) => word(w, i === 0)).join(' ');
}
