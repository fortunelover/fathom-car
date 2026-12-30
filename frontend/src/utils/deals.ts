// Re-export parser helpers cleanly typed for frontend OCR / text import.
export interface DealDraft {
  group: 'car';
  quote: string;
  name: string;
  spec: string;
  date: string;
  km: number | null;
  area: null;
  price: number | null;
  alert: string;
}

const linkRe = /https?:\/\/[^\s，。；！、【】《》）"'<>]+/gi;
const moneyRe = /(?<![\d.])(\d+(?:\.\d+)?)\s*(万元?|[wW]|元)/g;
const kmRe = /(?<![\d.])(\d+(?:\.\d+)?)\s*([万wW])?\s*(?:公里|千米|km)/gi;
const dayRe = /(?<!\d)(2\s*0\s*\d\s*\d)\s*[-./年一]\s*(\d(?:\s*\d)?)\s*[-./月一]\s*(\d(?:\s*\d)?)(?!\d)日?/g;
const closed = /(?:成交|售出|卖出)(?:\(?裸车\)?)?(?:总?价(?:格)?|金额)?(?:为|是)?[\s:￥¥]*$/;
const soldAfter = /^\s*(?:裸车价?)?(?:已)?(?:成交|售出|卖出)(?!\s*[\d价])/;
const priceColumn = /^(?:裸车)?成交(?:裸车)?(?:价|总价|金额)/;
const excluded = /挂牌|首付|报价|指导价|单价|月供|降价|降了|贷款|原价|税费|佣金|均价|起价|标价|要价|优惠|里程|公里数|表显|已跑|落地|上路价|新车价|参考价|评估|估值|估价|预估|预计|预算|起拍|定金|订金|押金|保证金|补贴|保险|金融|利息|返现/;
const numeric = /^\d+(\.\d+)?$/;

export function compact(s: string | null | undefined): string {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s()（）·]/g, '');
}

export function isXhsUrl(link: string): boolean {
  try {
    const u = new URL(link);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port &&
      /(^|\.)(xiaohongshu\.com|xhslink\.com)$/i.test(u.hostname);
  } catch { return false; }
}

export function extractShareLink(text: string): string {
  const urls = (text.match(linkRe) || []).map(u => u.replace(/[),.;!]+$/, ''));
  return urls.find(isXhsUrl) || urls[0] || '';
}

export function priceWarning(raw: string): string {
  const line = raw.normalize('NFKC').replace(/\s+/g, '');
  if (/法拍|司法拍|拍卖|竞拍|拍下|拍得|流拍|起拍|债权|抵债|质押|抵押车|典当|(?:不|未|无法|不能|不可|不支持|拒绝|免|无需)(?:办理)?过户/.test(line))
    return '拍卖或权属受限，请另行核实交易性质';
  if (/回收|回购|收车|收购|批发|同行价|车商价|车贩|车商收|拿货|同行收|卖给(?:了)?(?:车商|4S店)|新车成交/i.test(line))
    return '请排除车商收购、批发和新车价格';
  const terms = line.replace(/(?:落地价?|上路价|估值|估价|评估价|押金|定金|订金|保证金|保险费?|税费|首付|月供|报价|挂牌价?|要价|标价|指导价)[:￥¥]*\d+(?:\.\d+)?(?:万元?|元|w)/gi, '|');
  if (/可(?:再|小)?(?:谈|议|刀)|能谈|面议|报价|挂牌|要价|叫价|指导价|参考价|意向价|(?:未|没|尚未|可|能|预计|预估|意向|拟|模拟|假设)(?:成交|售出|卖出)|估值|估价|估算|估计|评估价|押金|定金|订金|保证金/.test(terms))
    return '报价、估值或意向金额，请确认实际成交价';
  if (/落地|上路价|全包|(?<!不)(?:含|包)(?:上牌|牌|税|购置税|保险|险|商业险|交强险|过户|手续费|服务费|整备费)|金融|分期|贷款|按揭|返现|贴息|补贴|置换|优惠|补助|抵扣/.test(terms))
    return '包含金融条件、优惠或落地费用，请核实单独的裸车成交价';
  return '';
}

function readPrice(s: string, warnings: string[], context = s): number | null {
  const issue = priceWarning(context);
  if (issue) { warnings.push(issue); return null; }
  const candidates: Array<{ marked: boolean; price: number }> = [];
  for (const m of s.matchAll(moneyRe)) {
    const idx = m.index ?? 0;
    const before = s.slice(Math.max(0, idx - 24), idx);
    const after = s.slice(idx + m[0].length);
    if (/^\s*(?:元|每|\/|平|方|m2|公里|千米|km|起|左右|以上|以下)/i.test(after)) continue;
    const marked = closed.test(before) || soldAfter.test(after);
    const label = before.split(/[,|;\d]/).at(-1) || '';
    if (excluded.test(label) || /(?:大约|约|近|不到|超过)\s*$/.test(before)) continue;
    if (/^\s*(?:挂牌|报价|单价|首付)\s*(?:$|[,;|。])/.test(after)) continue;
    if (/(?<![mM])[\d.]\s+$/.test(before) || /[-~至到]\s*$/.test(before) || /^\s*[-~至到]\s*\d/.test(after)) continue;
    candidates.push({ marked, price: +m[1] / (m[2] === '元' ? 10000 : 1) });
  }
  if (candidates.length !== 1) {
    warnings.push(candidates.length ? '多笔金额，请拆分或核实成交价' : '请从原文确认成交价，排除挂牌和单价');
    return null;
  }
  const { marked, price } = candidates[0];
  if (!price || price > 2000 || !/^\d+(\.\d{1,4})?$/.test(String(price))) {
    warnings.push('金额异常，请检查单位和小数点');
    return null;
  }
  if (!marked) { warnings.push('未找到明确的成交标记，请确认价格性质'); return null; }
  return price;
}

function readDay(s: string, warnings: string[]): string {
  const days = [...s.matchAll(dayRe)];
  if (!days.length) return '';
  if (days.length > 1) { warnings.push('日期不止一个，请确认成交日'); return ''; }
  const date = days[0].slice(1).map(v => v.replace(/\s/g, '').padStart(2, '0')).join('-');
  const d = new Date(date);
  if (isNaN(+d) || d.toISOString().slice(0, 10) !== date || date > new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)) {
    warnings.push('日期异常，请核对原文'); return '';
  }
  return date;
}

function parseHeader(quote: string) {
  const separator = ['\t', '|', '｜', ',', '，'].find(c => quote.includes(c)) || /\s+/;
  const cells = (s: string) => s.split(separator).map(v => v.normalize('NFKC').trim());
  const labels = cells(quote);
  const title = labels.findIndex(s => /^(?:车系|车型|车辆名称)$/.test(s));
  if (title < 0 || !labels.some(s => priceColumn.test(s))) return null;
  return (line: string) => {
    const cols = cells(line);
    if (cols.length !== labels.length) return null;
    const parts = cols.map((v, i) => {
      const label = labels[i];
      if (!v) return '';
      if (priceColumn.test(label)) {
        const unit = label.match(/万元?|元|[wW]/)?.[0] || '';
        return '成交价' + v + (numeric.test(v) ? unit : '');
      }
      if (/^成交(?:日|时间)/.test(label) || /^日期$/.test(label)) return v;
      if (/里程/.test(label)) return v + (numeric.test(v) ? (/万/.test(label) ? '万公里' : '公里') : '');
      return '';
    });
    const context = cols.map((v, i) => (priceColumn.test(labels[i]) ? labels[i] : '') + v).join('|');
    return { name: cols[title], text: parts.join('|'), context, quote: quote + '\n' + line };
  };
}

function extractDraft(quote: string, table?: { name: string; text: string; context: string; quote: string } | null): DealDraft {
  const warnings: string[] = [];
  const s = (table?.text || quote).normalize('NFKC')
    .replace(/(?<=\d),(?=\d{3}(?:,|\b))/g, '')
    .replace(/(?<=\d)\s*[·.]\s*(?=\d)/g, '.')
    .replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '')
    .replace(/(?<=\d)\s+(?=[年月日])/g, '');
  const date = readDay(s, warnings);
  const clean = s.replace(dayRe, ' ').trim();
  const measures = [...clean.matchAll(kmRe)];
  const m = measures[0];
  let km: number | null = m ? Math.round(Number(m[1]) * (m[2] ? 10000 : 1)) : null;
  if (measures.length > 1 || (km != null && km > 2000000)) {
    km = null;
    warnings.push('里程异常，请对照原文填写');
  }
  const price = readPrice(clean, warnings, table?.context);
  const prefix = clean.replace(/^(?:\d+[、.)]\s*|[-•*|,\s]+)/, '');
  const name = table?.name ?? prefix.split(/[,|、\t]|里程|裸车|成交|售出|卖出|挂牌|单价|总价|首付|报价|指导价|\d+(?:\.\d+)?\s*(?:万|w|公里|km|元)/i)[0]
    .replace(/^(车系|车型)[: ]+/, '').replace(/[-: ]+$/, '').trim();
  const variant = name.match(/^(.*?)(20\d\d款.*)$/);
  const spec = variant?.[2] || '';
  return {
    group: 'car',
    quote: table?.quote || quote,
    name: (variant?.[1] || name).trim().slice(0, 120),
    spec: spec.slice(0, 120),
    date, km, area: null, price,
    alert: warnings.join('。'),
  };
}

export function extractDealDrafts(text: string): DealDraft[] {
  const lines = text.replace(linkRe, '').split(/[\r\n；;]+/).map(s => s.trim()).filter(Boolean);
  const entries: DealDraft[] = [];
  let columns: ReturnType<typeof parseHeader> = null;
  for (const line of lines) {
    const head = parseHeader(line);
    if (head) { columns = head; continue; }
    const table = columns?.(line);
    if (!/\d/.test(line)) continue;
    const row = extractDraft(line, table);
    if (row.km != null || row.price || /异常|多笔/.test(row.alert) || line.match(moneyRe) || /成\s*交.{0,6}\d/.test(line) || table) {
      entries.push(row);
    }
  }
  return entries.length ? entries : [{ ...extractDraft(''), quote: lines.join('\n'), alert: '请按原文手动填写，未读到明确记录' }];
}

// Loose hint extraction for WeChat / Xianyu / dealer clue text
export function parseClueHints(text: string) {
  const normalized = text.normalize('NFKC').replace(/(?<=\d),(?=\d{3})/g, '');
  const kmMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(万)?\s*(?:公里|千米|km)/i);
  const mileage = kmMatch ? `${kmMatch[1]}${kmMatch[2] ? '万公里' : '公里'}` : '';
  const priceMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(万|w|W|元)/);
  const price = priceMatch ? (priceMatch[2] === '元' ? `${(Number(priceMatch[1]) / 10000).toFixed(2)}万` : `${priceMatch[1]}万`) : '';
  const dateMatch = normalized.match(/(20\d\d)\s*[年.\-/]\s*(\d{1,2})\s*月?/);
  const licenseDate = dateMatch ? `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}` : '';
  const url = extractShareLink(text);
  const firstLine = normalized.split(/[\r\n]+/).map(s => s.trim()).find(s => s.length >= 3 && !/^https?:/.test(s)) || '';
  return { title: firstLine.slice(0, 80), mileage, price, licenseDate, url };
}
