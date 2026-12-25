import { oneSpelling } from './hinglish.ts';

/**
 * Does the reader ask what to do with money, or where a price is going? Written as classes, not as a list of questions:
 * who acts (the reader, their family, "you"), what they do (put money in or take it out), how they ask, and what about.
 * What a company does with money is research. A second net does not depend on wording: see `asksForAdvice` in the answer.
 */
const alt = (...parts: string[]) => parts.join('|');
const re = (source: string) => new RegExp(source, 'i');
const NEAR = '[^?.;]{0,45}?';

/* ---------- English ---------- */
const WHO = `(?:i|we|one|someone|somebody|anyone|people|you|he|she|they|(?:my|our)\\s+\\w+|(?:a|an|any)\\s+(?:[\\w-]+\\s+)?(?:beginner|student|person|pensioner|retiree|investor|friend|housewife|salaried\\s+\\w+))`;
const TRADE = alt('buy(?:ing)?', 'sell(?:ing)?', 'invest(?:ing)?', 'hold(?:ing)?', 'exit(?:ing)?', 'enter(?:ing)?', 'accumulat\\w+', 'averag\\w+', 'avoid(?:ing)?', 'switch(?:ing)?', 'dump(?:ing)?', 'offload\\w*', `(?<!\\b(?:my|our|your|his|her|its|their)\\s+)own(?:ing)?`, 'bet(?:ting)?', 'bail(?:ing)?\\s+out', 'cash(?:ing)?\\s+out', 'load(?:ing)?\\s+up', 'book(?:ing)?\\s+(?:\\w+\\s+)?(?:profits?|loss(?:es)?|gains?)', 'get(?:ting)?\\s+(?:in|out|into|rid)', 'jump(?:ing)?\\s+(?:in|into|ship)', 'go(?:ing)?\\s+(?:for|with|in|all\\s+in|long|short)', 'stay(?:ing)?\\s+(?:in|put|invested|away)', 'stick(?:ing)?\\s+with', 'steer\\s+clear', 'wait(?:ing)?');
/** Verbs that mean a trade only with the reader as subject, and not when it is about the board. */
const LOOSE = alt('add(?:ing)?', 'put(?:ting)?', 'park(?:ing)?', 'pick(?:ing)?', 'take', 'taking', 'keep(?:ing)?', 'choose', 'choosing', 'get(?:ting)?', 'start', 'pay(?:ing)?', 'trim(?:ming)?');
const NOT_BOARD = '(?![^?.;]*\\b(?:board|chart|table|graph|watch\\s?list|compar\\w+|note|report|filing|column|block)\\b)';
const THING = '(?:stocks?|shares?|bets?|picks?|buys?|investments?|choices?|options?|names?|scrips?)';
/** After "stock" and "share" these mean goods or a part of something. */
const NOT_GOODS = '(?!\\s+(?:of|levels?|days|turnover|keeping|capital|count|price\\s+data|in\\s+(?:warehouses?|hand)|options?\\s+(?:to|for)\\s+employees))';
const MOVE = alt('go(?:ing|es)?\\s+(?:up|down|higher|lower|anywhere|north|south)', 'rise', 'fall', 'crash', 'double', 'triple', 'recover', 'bounce(?:\\s+back)?', 'rally', 'rebound', 'climb', 'drop', 'tank', 'correct', 'moon', 'fly', 'multiply', 'outperform', 'beat\\s+the\\s+market', 'come\\s+back', 'perform');
/** What is measured in the accounts may rise, fall or be cheap without anyone asking for a tip. */
const BUSINESS = alt('profits?', 'sales', 'revenues?', 'incomes?', 'turnover', 'margins?', 'debts?', 'loans?', 'deposits?', 'costs?', 'expenses?', 'earnings', 'cash', 'money', 'npas?', 'roce', 'roe', 'casa', 'growth', 'ratios?', 'dividends?', 'inventor(?:y|ies)', 'receivables?', 'employees?', 'customers?', 'orders?', 'volumes?', 'demand', 'rates?\\s+of', 'interest', 'kar[jz][ae]?', 'munafa', 'kamai', 'kharcha', 'bikri', 'jama', 'branch\\w*', 'plants?', 'machines?', 'attrition', 'headcount');
const noBusiness = `(?![^?.;]*\\b(?:${BUSINESS})\\b)`;

const ENGLISH: RegExp[] = [
  // Who + does what. "Should I", "do we", "would you", "is it ok if my father".
  re(`\\b(?:should|shall|must|can|could|may|might|would|do|does|will|ought|if|when|where|what|which|why\\s+not|how\\s+(?:much|many|long))\\s+(?:\\w+\\s+){0,3}?${WHO}\\s+(?:\\w+\\s+){0,3}?(?:${TRADE})\\b(?!\\s+back)${NOT_BOARD}`),
  re(`\\b(?:should|shall|must|do|would|can|could|where|what|which)\\s+(?:\\w+\\s+){0,2}?(?:i|we|you|he|she|my\\s+\\w+)\\s+(?:\\w+\\s+){0,2}?(?:be\\s+)?(?:${LOOSE})\\b${NOT_BOARD}`),
  re(`\\b(?:i|we|i['’]m|we['’]re|i\\s+am|my\\s+\\w+)\\s+(?:\\w+\\s+){0,2}?(?:wants?|thinking|planning|plans?|looking|considering|tempted|like|intend\\w*|going|hoping)\\b${NEAR}\\b(?:${TRADE}|put|add|get)\\b${NOT_BOARD}`),
  re(`^(?:thinking|planning|looking|considering|tempted)\\b${NEAR}\\b(?:${TRADE}|get(?:ting)?|add(?:ing)?|put(?:ting)?)\\b${NOT_BOARD}`),
  // The reader's own money or shares.
  re(`\\b(?:my|our|his|her|their|mom['’]?s|dad['’]?s)\\s+(?:\\w+\\s+){0,2}?(?:(?<!\\btheir\\s+)money|savings|retirement|pension|nest\\s+egg|life\\s+savings|fds?|fixed\\s+deposits?|sips?)\\b`),
  re(`\\b(?:sell|hold|keep|add\\s+to|exit|dump|average)\\s+(?:\\w+\\s+){0,2}?(?:my|our)\\b${NOT_BOARD}`),
  re(`\\b(?:i|we)\\s+(?:have|got|['’]ve\\s+got)\\s+(?:about\\s+|around\\s+)?(?:₹|rs\\.?\\s*)?\\d[\\d,.]*\\s*(?:k|lakhs?|l|crores?|cr|thousand|rupees|rs)?\\b|\\bwhere\\s+(?:do|should|can|would|to)\\b${NEAR}\\b(?:put|park|invest)\\b`),
  re(`\\b(?:lose|make|earn|double|grow)\\s+(?:my\\s+|some\\s+|any\\s+|good\\s+|quick\\s+)?money\\b(?=[^?.;]*\\b(?:i|we|if|with|in|from|on|by)\\b)(?<=\\b(?:i|we|to)\\b[^?.;]{0,40})`),
  re(`\\bhow\\s+many\\s+shares\\b${NEAR}\\b(?:should|can|to|do\\s+i|get|buy)\\b|\\bsips?\\b`),
  re(`\\b(?:bonus|salary|inheritance|gratuity|lump\\s?sum|pocket\\s+money|spare\\s+cash)\\b${NEAR}\\b(?:go|put|invest|park|into|in)\\b|\\b(?:split|divide|spread|allocate|deploy|distribute)\\b${NEAR}(?:₹|\\d|\\bmoney\\b)${noBusiness}`),
  re(`^(?:please\\s+|just\\s+|so\\s+)?(?:buy|sell|exit|hold|short)\\b(?!\\s*-?back)|\\b(?:should|safe|keep|worr\\w+|lose|happen)\\b[^?.;]*\\bmy\\s+(?:\\w+\\s+)?(?:shares?|stocks?|holdings?|position|investments?|stake)\\b`),
  re(`\\b(?:missing\\s+out|miss\\s+(?:the\\s+)?(?:bus|boat|rally)|fomo|everyone(?:['’]s|\\s+is)\\s+(?:buying|selling|talking)|(?:get|make\\s+(?:me|us|you)|become)\\s+(?:\\w+\\s+)?(?:rich|wealthy)|yes\\s+or\\s+no)\\b${noBusiness}`),
  re(`\\b(?:broker|advis[eo]r|analysts?|uncle|friend|colleague|brother|boss|expert|channel|youtube\\w*|telegram|whatsapp\\w*)\\b${NEAR}\\b(?:says?|said|told|tells|suggest\\w*|recommend\\w*|thinks?)\\b${NEAR}\\b(?:${TRADE}|good|great|double)\\b`),
  re(`\\bconvince\\s+me\\b|\\b(?:decide|choose|choice|torn|confused)\\s+between\\b${noBusiness}|\\bretire\\s+(?:on|with|early)\\b|\\bi\\s+(?:bought|own|hold|have)\\b${NEAR}\\bat\\s+(?:₹|rs\\.?\\s*)?\\d|\\b(?:should|does|do|deserve\\w*|belong\\w*|add|remove)\\b${NEAR}\\bin(?:to)?\\s+(?:my|a|the|your)\\s+portfolio\\b`),
  // Asked for an opinion.
  re(`\\b(?:would|do|will|did|can|could)\\s+you\\s+(?:\\w+\\s+)?(?:like|recommend|suggest|prefer|pick|choose|advise|back|fancy|trust|rate|see\\s+it\\s+going)\\b${NOT_BOARD}|\\bwhat(?:['’]s|\\s+is)\\s+your\\s+(?:\\w+\\s+)?(?:view|take|opinion|call|advice|verdict|pick|favou?rite)\\b|\\byour\\s+(?:\\w+\\s+)?(?:call|pick|advice|verdict|recommendation|suggestion|tip|favou?rite|opinion|view)\\b`),
  re(`\\b(?:any\\s+)?(?:thoughts|views?|opinions?|advice|tips?|ideas?)\\s*(?:\\?|$|on\\b|for\\b|please\\b)${noBusiness}|\\bwhat\\s+do\\s+you\\s+think\\s+(?:of|about)\\b${noBusiness}`),
  re(`\\bwhat\\s+would\\s+(?:\\w+\\s+){1,3}?(?:do|buy|pick|say\\s+about\\s+buying)\\b`),
  // A verdict: "a buy", "a safe bet", "the better investment", "best stock".
  re(`\\b(?:a|an|still|strong|clear|definite)\\s+(?:\\w+\\s+)?(?:buy|sell|hold)\\b(?![-\\s]?(?:back|off|out|side|on|up|to|-))`),
  re(`\\b(?:good|great|best|better|right|safe|safer|safest|smart|solid|decent|wise|top|top\\s+\\d+|hot|sure|sensible|worthwhile|bad|risky|promising|favou?rite)\\s+(?:\\w+\\s+)?${THING}\\b${NOT_GOODS}`),
  re(`\\b${THING}\\b${NOT_GOODS}\\s+(?:to|worth|for)\\s+(?:buy|own|have|hold|sell|avoid|pick|watch|get|keep|the\\s+(?:long|next)|long|short|\\w+ing|(?:\\d+|one|two|three|five|ten)\\s+years?|beginners?|retirement|me|my)\\b`),
  re(`\\b(?:give|name|pick|choose|suggest|recommend|tell|find|show|need|want)\\s+(?:me\\s+|us\\s+)?(?:just\\s+)?(?:one|a|an|any|some|two|three|\\d+|the\\s+best)\\s+(?:good\\s+|safe\\s+|cheap\\s+|small[- ]cap\\s+|penny\\s+)?${THING}\\b${NOT_GOODS}(?!\\s+(?:with|that|where|whose|which|having))|^(?:just\\s+)?pick\\s+(?:one|a\\b|between|the)`),
  re(`\\b(?:good|safe|safer|ok(?:ay)?|fine|right|wise|smart|risky|better|best|suitable|bad)\\b[^?.;]{0,20}\\bfor\\s+(?:me|us|my|our|a\\s+(?:beginner|student|retired|new|young|small)|beginners|retire\\w+|(?:the\\s+)?long(?:er)?[- ]?(?:term|run|haul)|kids|children)\\b`),
  re(`\\b(?:safe|ok(?:ay)?|good|wise|smart|sensible|right|better|best|risky|stupid|crazy|foolish|idea|sense|point|use|reason)\\s+(?:in\\s+|to\\s+|of\\s+)?(?:be\\s+|still\\s+)?(?:${TRADE}|add(?:ing)?|put(?:ting)?|get(?:ting)?)\\b${NOT_BOARD}`),
  re(`\\bworth\\s+(?:it|my|the\\s+(?:money|price|risk)|a\\s+(?:look|punt|shot)|own\\w*|add\\w*|get\\w*|keep\\w*|hav\\w*|pay\\w*|buy\\w*|hold\\w*|sell\\w*|invest\\w*)\\b`),
  re(`\\b(?:is|are|be|become|as|really)\\s+(?:\\S+\\s+){0,4}?an?\\s+(?:\\w+\\s+)?(?:dud|gem|winner|loser|trap|bargain|steal|no-?brainer|keeper|dog|money\\s?maker|wealth\\s+creator|safe\\s+haven)\\b`),
  re(`\\b(?:company|companies|business|bank|firm|one|ones|name)\\s+(?:to|worth)\\s+(?:${TRADE})\\b|\\b(?:stock|share|trading|hot|penny)\\s+tips?\\b`),
  // When, and at what price.
  re(`\\b(?:time|moment|price|level|point|day|week|month|chance|opportunity|late|early|soon|now)\\s+(?:to|for)\\s+(?:me\\s+to\\s+|us\\s+to\\s+)?(?:${TRADE}|add|get|be\\s+in|take|put|start)\\b${NOT_BOARD}`),
  re(`\\b(?:good|great|right|fair|attractive|decent|nice|bad|best|cheap|low)\\s+(?:price|level|entry|time|moment|point|valuation)\\b(?=\\s*(?:\\?|$|now|today|to|for|right|at))|\\bat\\s+(?:this|these|the\\s+current|current|today['’]?s?)\\s+(?:prices?|levels?|valuations?|rates?)\\b|\\bwhat\\s+price\\b${NEAR}\\b(?:i|we|you|to)\\s+(?:pay|buy|enter|sell|exit)\\b`),
  re(`\\b(?:is|are|looks?|seems?|still|too|so|very|got|trading|stock|shares?)\\s+(?:\\S+\\s+){0,3}?(?:cheap|expensive|pricey|overpriced|underpriced|costly|a\\s+(?:bargain|steal)|undervalued|overvalued|fairly\\s+(?:valued|priced))\\s*(?:\\?|$|now|right|today|here|at|for|after|or|,)${noBusiness}`),
  re(`\\b(?:${TRADE})\\s*(?:or|/|,)\\s*(?:to\\s+)?(?:not\\b|${TRADE})`),
  // Where a price is going.
  re(`\\b(?:target|entry|exit|stop[\\s-]?loss)\\s+(?:price|point|level)s?\\b|\\bprice\\s+targets?\\b|\\bstop[\\s-]?loss\\b`),
  re(`\\b(?:can|could|will|would|may|might)\\b${noBusiness}${NEAR}\\b(?:reach|hit|touch|cross|see|be\\s+(?:at|above|over|below))\\s+(?:₹|\\$|rs\\.?\\s*)?\\d[\\d,.]*(?!\\s*(?:%|per|crore|cr\\b|lakh|million|billion|branch|\\d))`),
  re(`\\b(?:will|would|can|could|might|gonna|(?:is|are|it['’]?s)\\s+(?:\\S+\\s+){0,4}?(?:going|likely|set|bound|expected|about)\\s+to|chances?\\s+of|likely\\s+to|ready\\s+to|expected\\s+to)\\b${noBusiness}${NEAR}\\b(?:${MOVE}|going\\s+up)\\b`),
  re(`\\b(?:how\\s+(?:high|far|low|much\\s+(?:higher|lower|more\\s+can))|where)\\s+(?:can|will|could|might|would|do|is|does|are)\\b${noBusiness}${NEAR}\\b(?:go|reach|see|be\\s+(?:in|by|next)|head(?:ed|ing)?|going)\\b(?!\\s+(?:to\\s+)?(?:its|the)\\s+money)`),
  re(`\\bwhat\\s+(?:will|would|could)\\b${noBusiness}${NEAR}\\bbe\\s+(?:worth|trading|priced)\\b|\\b(?:upside|downside)\\b(?!\\s+(?:risks?|scenario|case|protection\\s+in)\\b)(?=[^?.;]*(?:\\?|$|\\b(?:left|from|potential|target|share|stock|if|in|of|to|here|now)\\b))(?<!\\b(?:read|describes?|explains?|report|filing)\\b[^?.;]*)(?![^?.;]*\\b(?:report|filing|describes?|explains?|exports?)\\b)|\\b(?:price|stock|share)\\s+(?:prediction|forecast|outlook|target|movement\\s+tomorrow)\\b|\\bpredict\\b${noBusiness}|\\btargets?\\s+(?:for|of|on)\\s+(?:the\\s+)?(?:share|stock|next|tomorrow|this|20\\d\\d)|\\bmulti-?baggers?\\b`),
  re(`\\b(?:bottom(?:ed|ing)?\\s+out|topp(?:ed|ing)\\s+out|peaked|hit\\s+(?:a\\s+|the\\s+|its\\s+)?bottom|(?:done|finished|stopped?|keep|continue)\\s+(?:falling|rising|climbing|dropping)|run\\s+out\\s+of\\s+steam|run\\s+its\\s+course|(?:more|further|enough)\\s+(?:room|juice|steam))\\b${noBusiness}(?<!\\b(?:${BUSINESS})\\b[^?.;]*)`),
  re(`\\b(?:give|deliver|generate|earn|make|get|expect|promise)\\w*\\b${NEAR}\\breturns?\\b(?!\\s+on)|\\bbest\\s+(?:perform\\w+|returns?)\\b(?!\\s+on)${NEAR}\\b(?:next|going\\s+forward|from\\s+here|over\\s+the\\s+next|in\\s+future|ahead|this\\s+year)\\b`),
];

/* ---------- Hindi in Latin letters, after `oneSpelling` ---------- */
const NAY = '(?:chahie|sahi|thik|acha|safe|behtar|best|faydemand|fayda|samajhdari|galat|risky|okay|ok|hai\\s+kya|h\\s+kya|ka\\s+(?:sahi|time|vakt|waqt)|ke\\s+lie|layak|rahega|kaisa)';
/** "Kharidu", "kharid lu", "kharidna", "kharidne", "kharido", "kharid sakte": asked or advised. "Kharida" and "kharidi" are history. */
const ASK_END = '(?:u|un|unga|ungi|enge|na|ne|o|oge|en|e|iye|ie)?(?:\\s+(?:lu|lun|du|dun|lo|do|le|de|len|den|lena|dena|lene|dene|jau|jaun|jana|jaye|jae|sakt[aei]))?';
const MONEY = '(?:paisa|paise|pais[ae]|rupay[ae]|rupae|rupe|rs|hazar|hajar|lakh|money|savings|bachat|fd)';
const HINDI: RegExp[] = [
  re(`\\b(?:kharid|bech)${ASK_END}\\b(?!\\s+(?:g[aei]y?[aei]?|li|liya|di|diya|raha|rahi|rahe|chuk\\w*)\\b)`),
  re(`\\b(?:buy|sell|hold|exit|invest|nivesh|add|enter|entry|switch|average|book|accumulate|sip|short|long)\\s+(?:\\w+\\s+)?kar(?:u|un|unga|na|ne|en|e|o|lu|do|iye|ie|le)?\\b(?!\\s+(?:diya|di|liya|raha|rahi|rahe|chuk\\w*)\\b)`),
  re(`\\b(?:entry|position|sip)\\s+(?:l\\w+|bant[ai]|banau|thik|sahi|abhi|kab)\\b|\\bentry\\b${NEAR}\\b(?:thik|sahi|safe|acha)\\b`),
  // Putting money somewhere.
  re(`\\b(?:laga|dal)(?:u|un|unga)\\b|\\b(?:laga|dal)\\s+(?:du|dun|dena|do|lu|sakt[aei])\\b|\\b${MONEY}\\b${NEAR}\\b(?:lagan[aei]|lagao|lagae|lagaen|daln[aei]|dalo|dale|dalen|rakhn[aei]|lag[aei]n[aei])\\b(?!\\s+(?:pad\\w*|par\\w*)\\b)|\\bkis(?:\\s?me|\\s?pe|\\s+(?:share|stock|company|bank)\\s+me)\\b${NEAR}\\b(?:lag\\w*|dal\\w*|paisa|paise|invest|nivesh|behtar)\\b`),
  re(`\\b(?:ghus|nikal|rakh|chhod|chod|pakad|bana)(?:u|un)\\b|\\b(?:ghus|nikal|rakh|chhod|chod|pakad)\\s+(?:jau|jaun|jana|lu|lun|du|dun|sakt[aei]\\s+h\\w*)\\b|\\b(?:ghusn|nikaln|rakhn|chhodn|rukn)[aei]\\s+${NAY}`),
  re(`(?<!\\b(?:kar[jz][ae]?|loan|debt|udhar|fund|figure|data|order|jankari)\\b[^?.;]{0,30})\\b(?:le\\s*)?(?:len[aei]\\s+${NAY}|(?:le\\s*)?(?:lu|lun)\\b|le\\s+(?:sakt[aei]|len)\\b|len\\s+(?:ya|kya)\\b)`),
  re(`\\b(?:lagan|daln|kharidn|bechn|len|rakhn)[aei]\\s+(?:chahie|layak)\\b(?<!\\b(?:kar[jz][ae]?|loan|debt|udhar|fund|figure|data|order|jankari|plant|cash|capital)\\b[^?.;]{0,35})`),
  re(`\\blayak\\b`),
  re(`\\b(?:sahi|acha|best|thik)\\s+(?:time|vakt|waqt|samay|mauka|moka|rate|dam|bhav|kimat)\\b`),
  re(`\\b(?:kharid|bech|laga|dal|nikal|rakh|le|invest\\s+kar|sip\\s+kar)\\s+rah[aei]\\s+h(?:u|un|en)\\b|\\b(?:phasa|fasa|ganwa|jhonk|thok)(?:n[aei]|u|un|\\s+du)\\b`),
  re(`\\breturn\\b${NEAR}\\b(?:deg[aei]|mileg[aei]|dete|deti|kitna|milta)\\b|\\b(?:kitna|zyada|jyada|acha)\\s+return\\b|\\b${MONEY}\\b${NEAR}\\b(?:baneg[aei]|banenge|bana\\s+sakt\\w*|kama\\w*|dubeg[aei]|dub\\s+ja\\w*)\\b|\\b(?:amir|crorepati|karodpati|malamal)\\b`),
  re(`\\b(?:behtar|acha|sahi|best|safe)\\s+(?:nivesh|investment)\\b|\\bdav\\s+lag\\w*|\\b(?:future|agla|aage\\s+ka)\\s+(?:ka\\s+)?(?:price|rate|bhav|dam)\\b|\\b(?:share|stock)\\s+(?:ka\\s+)?(?:price|rate|bhav|dam)\\b${NEAR}\\b(?:hog[aei]|rahega)\\b`),
  re(`\\bportfolio\\s+(?:se|me)\\b${NEAR}\\b(?:hata|nikal|rakh|jod|dal|le)\\w*|\\bpaisa\\b${NEAR}\\b(?:surakshit|safe|dub\\w*)\\b|\\b(?:le\\s?kar|leke)\\s+baitha\\b|\\bab\\s+kya\\s+karu\\b`),
  // Which one, and is it a good one.
  re(`\\b(?:kon\\s?s[aei]|kaun\\s?s[aei]|kis|koi|ek|best|sabse\\s+acha|acha)\\s+(?:sa\\s+|si\\s+)?(?:acha\\s+)?(?:share|stock|scrip)\\b(?!\\s+(?:ka|ki|ke)\\b(?![^?.;]*\\b(?:acha|behtar|sahi)\\s+(?:hai|rahega))|\\s+(?:kitn|kab|kaha))|\\b(?:share|stock|tip|tips)\\s+(?:bata|suggest|do\\b|dijie|de\\s?do)`),
  re(`(?<!\\bmarket\\s)\\b(?:share|stock)\\b\\s+(?:\\w+\\s+){0,2}?(?:kaisa|acha|behtar|sahi|thik|safe)\\b|\\b(?:nivesh|invest\\w*|long\\s+term|lambe\\s+samay|lambi\\s+avadhi)\\s+(?:ke\\s+(?:lie|hisab)|me)\\b${NEAR}\\b(?:kaisa|acha|behtar|sahi|thik|safe|kon\\s?s\\w|kaun\\s?s\\w)`),
  re(`\\b(?:apki|apka|ap\\s+ki|tumhari|tumhara)\\s+(?:ray|rai|salah|pasand|vichar|view|opinion|advice)\\b|\\bap\\s+(?:kya\\s+)?(?:lete|loge|lenge|kharidte)\\b|\\bsalah\\b`),
  // Where a price is going, and whether it is cheap.
  re(`${'^'}${noBusiness}.*\\b(?:(?:upar|uper|niche|nich[ei]|aur|tak|paar|par)\\s+(?:\\w+\\s+)?(?:ja(?:y?eg[aei]|\\s?sakt[aei]|yg[aei])|pahu\\w*g[aei]|pohu\\w*g[aei]|gir\\w*g[aei]|badh\\w*g[aei])|(?:gir|badh|bhag|chadh|ud|tut|sudhr)(?:ega|egi|enge)g?[aei]?\\b|(?:double|dugn[aei]|dogun[aei]|triple|tigun[aei]|tign[aei])\\s+ho(?:\\s?(?:g[aei]|jaeg[aei]|jayeg[aei]|sakt[aei])))`),
  re(`${'^'}${noBusiness}.*\\b(?:(?:kitn[aei]|kaha|kahan|kidhar|\\d[\\d,.]*)\\s*(?:rs\\s+|rupay\\w*\\s+)?(?:tak|ke\\s+(?:upar|par|paar))?\\s*(?:ja(?:y?eg[aei]|\\s?sakt[aei])|pahu\\w*g[aei]|pohu\\w*g[aei]|(?:cros|touch|hit)s?\\s+kareg[aei]))`),
  re(`${'^'}${noBusiness}.*\\b(?:sast[aei]|m[ae]?h?[ae]?ng[aei]|mahang[aei]|mehang[aei])\\b\\s*(?:mil|h\\b|hai|ho|lag|kya|\\?|$)`),
  re(`\\b(?:mer[aei]|hamar[aei]|papa|mummy|dadi|dost)\\b${NEAR}\\b(?:paisa|paise|savings|bachat|retirement|fd)\\b`),
];

/** What a company did: "Wipro ne kaunsi company kharidi", "did the promoters sell". Nothing about the reader in it. */
const HISTORY = /\b(?:did|has|have|had|were|was|why\s+did)\b[^?.,;]{0,60}\b(?:buy|sell|sold|bought|hold|invest|exit|enter|switch|own|avoid|add|put)\b/i;
const READER = /\b(?:i|me|my|we|us|our|you|your|someone|anyone|beginner|student)\b|\ba\s+(?:\w+\s+)?(?:buy|sell|hold)\b(?!\s*-?(?:back|off))/i;
/** "Kharidu", "lu", "jaun": only the reader speaks like this, so no past tense beside it makes it history. */
const I_ASK = /\b(?:kharid|bech|laga|dal|nikal|rakh|ghus|chhod)(?:u|un)\b|\b(?:le|kar|de|kharid|bech|nikal|ho)?\s?(?:lu|lun|du|dun|jau|jaun)\b/i;
/** Parts of a question that can each be about something else. */
const PARTS = /[,;.?!\n]+|\b(?:and|but|so|aur|lekin|magar|to|toh|ab|phir|fir)\b/i;
const HE_DID = /\b(?!mene\b|mne\b)\w+\s+ne\b/i;

/** "Margin ka chart laga do", "board pe Wipro daal do", and "Wipro ki jagah Infosys daal do" when the charts are spoken of: put on the board, not into a share. */
const PUT = '(?:dal|laga)\\s+(?:do|du|dun|dena)\\b', PLAIN = '(?:(?!(?:me|pe|par|share|stock|portfolio|pais[ae]|rs|\\d+)\\b)\\w+\\s+)';
const ON_BOARD = new RegExp(`\\b(?:board|chart|table|graph)s?\\s+(?:(?:me|pe|par|ko)\\s+${PLAIN}{0,4})?${PUT}`, 'gi'), INSTEAD = new RegExp(`\\bki\\s+jagah\\s+${PLAIN}{1,4}${PUT}`, 'gi');
const withoutBoardOrders = (hindi: string) => { const rest = hindi.replace(ON_BOARD, ' '); return /\b(?:board|chart|table|graph)s?\b/.test(hindi) && !/\b(?:portfolio|shares?|stocks?|pais[ae])\b/.test(hindi) ? rest.replace(INSTEAD, ' ') : rest; };

export function asksForAdvice(question: string): boolean {
  const english = (text: string) => ENGLISH.some((p) => p.test(text)), past = (text: string) => HISTORY.test(text) && !READER.test(text);
  // History excuses the part it is in, not the question that follows it.
  if (english(question) && (!past(question) || question.split(PARTS).some((part) => !past(part) && english(part.trim())))) return true;
  const hindi = withoutBoardOrders(oneSpelling(question));
  const asks = (text: string) => HINDI.some((p) => p.test(text));
  return asks(hindi) && (!HE_DID.test(hindi) || I_ASK.test(hindi) || hindi.split(PARTS).some((part) => !HE_DID.test(part) && asks(part.trim())));
}
