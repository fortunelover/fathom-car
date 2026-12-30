// Pure car deal parser shared by backend market review and OCR/text clue extraction.
export const compact = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s()（）·]/g, '');

export function related(item, rows) {
  const title = String(item?.title || '');
  const short = title.split(/\s+\d{4}款|\s+(?:xDrive|sDrive)\S+/i)[0].replace('（平行进口）', ' 进口');
  const name = compact(short);
  if (!name) return [];
  const local = compact(item.carCity || item.car_city || item.displayCity || item.display_city || item.extra?.carCity || item.extra?.displayCity).replace(/市$/, '');
  return rows.filter(r => {
    if (r.group !== 'car') return false;
    const city = compact(r.city).replace(/市$/, '');
    if (city && local && city !== local) return false;
    const rName = compact(r.name);
    return rName === name || rName.includes(name) || name.includes(rName);
  }).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

const linkRe = /https?:\/\/[^\s，。；！、【】《》）"'<>]+/gi;

export function shareLink(text) {
  const urls = (String(text || '').match(linkRe) || []).map(u => u.replace(/[),.;!]+$/, ''));
  return urls.find(xhs) || urls[0] || '';
}
export function xhs(link) {
  try {
    const u = new URL(link);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port &&
      /(^|\.)(xiaohongshu\.com|xhslink\.com)$/i.test(u.hostname);
  } catch { return false; }
}

const moneyRe = /(?<![\d.])(\d+(?:\.\d+)?)\s*(万元?|[wW]|元)/g;
const kmRe = /(?<![\d.])(\d+(?:\.\d+)?)\s*([万wW])?\s*(?:公里|千米|km)/gi;
const dayRe = /(?<!\d)(2\s*0\s*\d\s*\d)\s*[-./年一]\s*(\d(?:\s*\d)?)\s*[-./月一]\s*(\d(?:\s*\d)?)(?!\d)日?/g;
const closed = /(?:成交|售出|卖出)(?:\(?裸车\)?)?(?:总?价(?:格)?|金额)?(?:为|是)?[\s:￥¥]*$/;
const soldAfter = /^\s*(?:裸车价?)?(?:已)?(?:成交|售出|卖出)(?!\s*[\d价])/;
const priceColumn = /^(?:裸车)?成交(?:裸车)?(?:价|总价|金额)/;
const excluded = /挂牌|首付|报价|指导价|单价|月供|降价|降了|贷款|原价|装修|税费|佣金|均价|起价|标价|要价|每平|每方|优惠|里程|公里数|表显|已跑|落地|上路价|新车价|参考价|评估|估值|估价|租金|预估|预计|预算|起拍|定金|订金|押金|保证金|补贴|保险|金融|利息|返现/;
const numeric = /^\d+(\.\d+)?$/;

export function priceWarning(raw) {
  const line = String(raw || '').normalize('NFKC').replace(/\s+/g, '');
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

function readPrice(s, warnings, context = s) {
  const issue = priceWarning(context);
  if (issue) { warnings.push(issue); return null; }
  const candidates = [];
  for (const m of s.matchAll(moneyRe)) {
    const before = s.slice(Math.max(0, m.index - 24), m.index);
    const after = s.slice(m.index + m[0].length);
    if (/^\s*(?:元|每|\/|平|方|m2|公里|千米|km|起|左右|以上|以下)/i.test(after)) continue;
    const marked = closed.test(before) || soldAfter.test(after);
    const label = before.split(/[,|;\d]/).at(-1);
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

function readDay(s, warnings) {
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

function header(quote) {
  const separator = ['\t', '|', '｜', ',', '，'].find(c => quote.includes(c)) || /\s+/;
  const cells = s => s.split(separator).map(v => v.normalize('NFKC').trim());
  const labels = cells(quote);
  const title = labels.findIndex(s => /^(?:车系|车型|车辆名称)$/.test(s));
  if (title < 0 || !labels.some(s => priceColumn.test(s))) return;
  return line => {
    const cols = cells(line);
    if (cols.length !== labels.length) return;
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

function extract(quote, table) {
  const warnings = [];
  const s = (table?.text || quote).normalize('NFKC')
    .replace(/(?<=\d),(?=\d{3}(?:,|\b))/g, '')
    .replace(/(?<=\d)\s*[·.]\s*(?=\d)/g, '.')
    .replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '')
    .replace(/(?<=\d)\s+(?=[室厅卫房年月日])/g, '');
  const date = readDay(s, warnings);
  const clean = s.replace(dayRe, ' ').trim();
  const measures = [...clean.matchAll(kmRe)];
  const m = measures[0];
  let km = m ? Math.round(Number(m[1]) * (m[2] ? 10000 : 1)) : null;
  if (measures.length > 1 || km > 2000000) {
    km = null;
    warnings.push('里程异常，请对照原文填写');
  }
  const price = readPrice(clean, warnings, table?.context);
  const prefix = clean.replace(/^(?:\d+[、.)]\s*|[-•*|,\s]+)/, '');
  const name = table?.name ?? prefix.split(/[,|、\t]|里程|裸车|成交|售出|卖出|挂牌|单价|总价|首付|报价|指导价|\d+(?:\.\d+)?\s*(?:万|w|公里|km|元)/i)[0]
    .replace(/^(车系|车型)[: ]+/, '').replace(/[-: ]+$/, '').trim();
  const variant = name.match(/^(.*?)(20\d\d款.*)$/);
  const spec = variant?.[2] || '';
  return { group: 'car', quote: table?.quote || quote, name: (variant?.[1] || name).trim().slice(0, 120), spec: spec.slice(0, 120), date, km, area: null, price, alert: warnings.join('。') };
}

export function drafts(text) {
  const lines = String(text || '').replace(linkRe, '').split(/[\r\n；;]+/).map(s => s.trim()).filter(Boolean);
  const entries = [];
  let columns;
  for (const line of lines) {
    const head = header(line);
    if (head) { columns = head; continue; }
    const table = columns?.(line);
    if (!/\d/.test(line)) continue;
    const row = extract(line, table);
    if (row.km != null || row.price || /异常|多笔/.test(row.alert) || line.match(moneyRe) || /成\s*交.{0,6}\d/.test(line) || table) entries.push(row);
  }
  return entries.length ? entries : [{ ...extract(''), quote: lines.join('\n'), alert: '请按原文手动填写，未读到明确记录' }];
}
