'use strict';

// The upstream catalogue expects literal search terms in the local language.
// Explicit aliases avoid fuzzy matches between e.g. BMW X5 and BMW iX5.
const BRANDS = new Map(Object.entries({
  BMW: '宝马', TOYOTA: '丰田', LEXUS: '雷克萨斯', HONDA: '本田', NISSAN: '日产',
  SUBARU: '斯巴鲁', MAZDA: '马自达', MITSUBISHI: '三菱', SUZUKI: '铃木',
  'MERCEDES-BENZ': '奔驰', 'MERCEDES BENZ': '奔驰', '梅赛德斯-奔驰': '奔驰', BENZ: '奔驰', PORSCHE: '保时捷',
  AUDI: '奥迪', VOLKSWAGEN: '大众', VW: '大众', TESLA: '特斯拉', FORD: '福特',
  BYD: '比亚迪', VOLVO: '沃尔沃', JAGUAR: '捷豹', 'LAND ROVER': '路虎',
  HYUNDAI: '现代', KIA: '起亚', CADILLAC: '凯迪拉克', CHEVROLET: '雪佛兰',
  SKODA: '斯柯达', BUICK: '别克', HAVAL: '哈弗', IVECO: '依维柯', MG: '名爵',
  CHANGAN: '长安', JAC: '江淮', MAXUS: '上汽大通', PEUGEOT: '标致', RENAULT: '雷诺',
  INFINITI: '英菲尼迪', ACURA: '讴歌', LINCOLN: '林肯', FERRARI: '法拉利',
  LAMBORGHINI: '兰博基尼', MASERATI: '玛莎拉蒂', BENTLEY: '宾利', 'ASTON MARTIN': '阿斯顿·马丁',
  XIAOMI: '小米', XPENG: '小鹏', NIO: '蔚来', 'LI AUTO': '理想', ZEEKR: '极氪',
  GEELY: '吉利', 'LYNK & CO': '领克', AION: '埃安', AITO: '问界', ARCFOX: '极狐',
  CHERY: '奇瑞', AVATR: '阿维塔', DEEPAL: '深蓝', DONGFENG: '东风', DENZA: '腾势',
  HONGQI: '红旗', LEAPMOTOR: '零跑', ORA: '欧拉', TANK: '坦克', WULING: '五菱',
  YANGWANG: '仰望', 'GREAT WALL': '长城', GAC: '广汽传祺', BAIC: '北京汽车', JETOUR: '捷途',
  'ŠKODA': '斯柯达', 'CITROËN': '雪铁龙', MCLAREN: '迈凯伦', LOTUS: '路特斯',
  'ROLLS-ROYCE': '劳斯莱斯', 'ALFA ROMEO': '阿尔法·罗密欧', DODGE: '道奇',
  POLESTAR: '极星', GENESIS: '捷尼赛思', ISUZU: '五十铃', FIAT: '菲亚特',
}));
// Synonyms are scoped to a manufacturer. Keep the Chinese market search term first.
const SERIES = {
  小米: [['SU7'],['SU7 Ultra','SU7Ultra']],
  丰田: [
    ['汉兰达', 'Highlander', 'Kluger', 'Highlander / Kluger'], ['Grand Highlander', '大汉兰达'],
    ['卡罗拉', 'Corolla'], ['卡罗拉锐放', 'Corolla Cross'],
    ['雷凌', 'Levin'], ['凯美瑞', 'Camry'], ['威驰', 'Vios'], ['威驰FS', 'Vios FS'],
    ['普拉多', 'Prado', 'Land Cruiser Prado', 'Land Cruiser / Prado'], ['兰德酷路泽', 'Land Cruiser'],
    ['赛那', 'Sienna', '塞纳'], ['锐志', 'Mark X'], ['YARiS', '雅力士', '致炫', '致享'],
    ['RAV4荣放', 'RAV4'], ['普锐斯', 'Prius'], ['埃尔法', 'Alphard'], ['皇冠', 'Crown'],
  ],
  日产: [['途达', 'Terra'], ['轩逸', 'Sylphy'], ['奇骏', 'X-Trail'], ['天籁', 'Teana'], ['逍客', 'Qashqai']],
  比亚迪: [['海豚', 'Dolphin'], ['海豹', 'Seal'], ['海鸥', 'Seagull'], ['元PLUS', 'Atto 3', 'Yuan Plus'], ['秦PLUS', 'Qin Plus']],
  本田: [['思域', 'Civic'], ['雅阁', 'Accord'], ['飞度', 'Fit', 'Jazz'], ['奥德赛', 'Odyssey']],
  大众: [['高尔夫', 'Golf'], ['帕萨特', 'Passat'], ['迈特威', 'Multivan'], ['途岳', 'Tharu'], ['探岳', 'Tayron']],
  宝马: [['2系旅行车', '2 Series Active Tourer'], ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => [n + '系', n + ' Series'])],
  奔驰: ['A','B','C','E','S','G','GL','GLK','GLC','GLE','GLS','CLS'].map(code =>
    [code + '级', code + '-Class', code + '-Klasse', code + ' Class', ...(code.length > 1 ? [code] : [])]),
  福特: [['Mustang', '野马'], ['全顺', 'Transit'], ['福克斯', 'Focus']],
  马自达: [
    ['CX-5', 'CX5'], ['CX-30', 'CX30'], ['MX-5', 'MX5', 'Miata', 'MX-5 / Miata'],
    ['马自达3', '昂克赛拉', '3', 'Axela', '3 / Axela'], ['马自达6', '阿特兹', '6', 'Atenza', '6 / Atenza'],
  ],
  路虎: [['神行者2', 'Freelander 2'], ['揽胜运动版', 'Range Rover Sport'], ['揽胜', 'Range Rover']],
  起亚: [['索兰托', 'Sorento']], 斯柯达: [['柯珞克', 'Karoq']], 别克: [['英朗', 'Excelle GT']],
  保时捷: [['卡宴', 'Cayenne'], ['帕拉梅拉', 'Panamera']],
};
const Z4_TRIMS = {
  '23I': [2009, 2011], '30I': [2009, 2011], '35I': [2009, 2016],
  '35IS': [2010, 2016], '20I': [2011, 2016], '28I': [2011, 2016], '18I': [2013, 2016],
};
const text = value => String(value ?? '').normalize('NFKC').trim().toUpperCase();
const make = value => BRANDS.get(text(value)) || text(value);
const trimCode = value => text(value).replace(/^(?:S|X)DRIVE\s*/, '');
const isE89 = f => make(f.brand) === '宝马' && text(f.model) === 'Z4' && text(f.generation) === 'E89';

function brandAliases(brand) {
  const label = make(brand);
  return [label, ...[...BRANDS].filter(([, value]) => value === label).map(([key]) => key)];
}

function modelAliases(brand, model) {
  const groups = SERIES[make(brand)] || [];
  const key = make(brand) === '奔驰'
    ? String(model).replace(/^Mercedes[ -]Benz\s+/i, '').replace(/ and predecessors$/i, '') : model;
  return groups.find(group => group.some(name => text(name) === text(key))) || [key];
}

function normalizeModelFilter(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('车型条件格式有误');
  function field(key, required = false) {
    const raw = input[key] ?? '';
    if (typeof raw !== 'string' || raw.length > 100 || (required && !raw.trim())) {
      throw new Error('车型品牌、车系或版本格式有误');
    }
    return raw.normalize('NFKC').trim();
  }
  function year(value) {
    if (value == null || value === '') return null;
    if (!['string', 'number'].includes(typeof value) || !/^(?:18|19|20|21)\d{2}$/.test(String(value))) {
      throw new Error('请填写四位车型年份');
    }
    return Number(value);
  }
  const filter = {
    brand: field('brand', true), model: field('model', true),
    generation: field('generation'), variant: field('variant'),
    from: year(input.from), to: year(input.to),
  };
  const storyId = field('storyId');
  if (storyId) {
    if (!/^[a-z0-9-]+$/.test(storyId)) throw new Error('专题编号格式有误');
    filter.storyId = storyId;
  }
  const catalogId = field('catalogId');
  if (catalogId) {
    if (!/^(?:[a-f0-9]{20}(?:-\d+)?|cn-[1-9]\d{0,8})$/.test(catalogId)) throw new Error('车型档案编号格式有误');
    filter.catalogId = catalogId;
  }
  if (filter.from && filter.to && filter.from > filter.to) throw new Error('车型起止年份顺序有误');
  if (isE89(filter) && filter.variant && !Object.hasOwn(Z4_TRIMS, trimCode(filter.variant))) {
    throw new Error('未知的 Z4 E89 动力版本');
  }
  return filter;
}

function modelQuery(filter) {
  const brand = BRANDS.get(text(filter.brand)) || filter.brand;
  const model = modelAliases(filter.brand, filter.model)[0];
  return (text(model).startsWith(text(brand)) ? model : brand + ' ' + model).slice(0, 80);
}

// Preserve alphanumeric boundaries on both sides, while accepting adjacent Chinese
// words and forms such as BMWZ4, 宝马Z4, Z4sDrive30i and 2013款sDrive 20i.
function hasToken(haystack, needle) {
  if (!needle) return false;
  if (/^\d+$/.test(needle)) return new RegExp('(?<![A-Z0-9.])' + needle + '(?![A-Z0-9]|\\.\\d)').test(haystack);
  const start = /^[A-Z0-9]/.test(needle) ? '(?<![A-Z0-9])' : '';
  const end = /[A-Z0-9]$/.test(needle) ? '(?![A-Z0-9])' : '';
  return new RegExp(start + RegExp.escape(needle) + end).test(haystack);
}

function matchModel(listing, filter) {
  const f = normalizeModelFilter(filter);
  const extra = listing.extra || {};
  const title = text(listing.title);
  const brand = make(f.brand);
  const model = text(f.model);
  const generation = text(f.generation);
  const variant = trimCode(f.variant);
  const evidence = [];
  const doubts = [];
  const exclude = reason => ({ status: 'exclude', reasons: [reason] });
  const finish = () => doubts.length
    ? { status: 'review', reasons: [...doubts, ...evidence] }
    : { status: 'match', reasons: evidence };

  const aliases = brandAliases(brand);
  const models = modelAliases(brand, model).map(text);
  const statedMake = text(listing.brand || extra.brand);
  const domestic=f.catalogId?.startsWith('cn-');
  const name = [title, listing.series, extra.series, listing.model, extra.model].map(text).join(' ');
  let words = name.replace(/([A-Z0-9])(?=(?:S|X)DRIVE\s*\d|(?:19|20)\d\d款)/g, '$1 ');
  for (const alias of aliases) {
    for (const m of models) words = words.replaceAll(alias + m, alias + ' ' + m);
  }
  const z4 = brand === '宝马' && model === 'Z4';
  if (z4) words = words.replace(/Z4(?=E8[569]|G29)/g, 'Z4 ');
  if (!models.some(m => hasToken(words, m))) return exclude('车系不符');
  // A short model name can be a prefix of another car from the same brand.
  for (const group of SERIES[brand] || []) {
    if (models.includes(text(group[0]))) continue;
    if (group.some(m => models.some(prefix => text(m).includes(prefix)) && hasToken(words, text(m)))) {
      return exclude('车系不符');
    }
  }
  if (domestic && !model.includes('进口') && /[（(]进口[）)]/.test(words)) return exclude('另属进口车系');
  const foundMake = aliases.some(a => hasToken(words, a) || hasToken(statedMake, a));
  if (statedMake && !models.includes(statedMake) && !aliases.some(a => hasToken(statedMake, a))) return exclude('品牌不符');
  if (!aliases.some(a => name.startsWith(a)) && [...BRANDS].some(([a, b]) => b !== brand &&
      (name.startsWith(a + ' ') || name.startsWith(b)))) return exclude('品牌不符');
  if (!foundMake) doubts.push('品牌待核对');
  evidence.push(modelQuery(f));

  // Only a true model year or an explicit 款 marker counts. Registration dates
  // remain independent, including for imported cars registered many years later.
  const years = new Set();
  for (const year of [listing.modelYear, extra.modelYear, ...Array.from(title.matchAll(/((?:19|20)\d{2})\s*年?款/g), m => m[1])]) {
    const match = text(year).match(/^((?:18|19|20|21)\d{2})(?:年?款|年)?$/);
    if (match) years.add(Number(match[1]));
  }
  if (years.size > 1) doubts.push('车源年款信息冲突');
  const year = years.size === 1 ? [...years][0] : null;
  if (year) evidence.push(year + ' 款');

  const code = text(listing.generation || extra.generation);
  const info = [words, code, listing.variant, extra.variant, listing.engine, extra.engine, listing.spec, extra.spec,
    listing.engineCode, extra.engineCode, listing.displacement, extra.displacement].map(text).join(' ');
  const versions = [...new Set(Array.from(info.matchAll(/(?<![A-Z0-9])(?:(?:S|X)DRIVE\s*)?(\d{2}IS?)(?![A-Z0-9])/g), m => m[1]))];
  const explicitGeneration = generation && hasToken(info, generation);
  if (generation && code && !hasToken(code, generation)) return exclude('世代代码不符');
  if (generation && brand === '宝马' && /^[EFG]\d{2}$/.test(generation)) {
    const other = Array.from(info.matchAll(/(?<![A-Z0-9])([EFG]\d{2})(?![A-Z0-9])/g), m => m[1]).find(g => g !== generation);
    if (other) return exclude('属于其他世代 ' + other);
  }
  if (year && ((f.from && year < f.from) || (f.to && year > f.to))) return exclude('年款不在指定范围内');

  const foldingRoof = /硬顶敞篷|折叠硬顶/.test(info);
  const firstGenBadge = /[23]\.[05]SI|(?:2\.[25]|3\.0)I(?![A-Z0-9])/.test(info);
  const g29Power = /M40I|B48|B58/.test(info);
  const e89OnlyBadge = versions.some(v => Object.hasOwn(Z4_TRIMS, v) && v !== '30I' && v !== '20I');
  // The archive includes 2009 in both the previous body styles and the E89.
  // E85 and E86 also ran concurrently. Avoid using their overlapping years alone.
  if (z4 && (generation === 'E85' || generation === 'E86')) {
    if (versions.length || /SDRIVE|N20|N54/.test(info) || g29Power || foldingRoof) return exclude('动力或车顶不属于首代 Z4');
    const coupe = /COUP[EÉ]|双门硬顶/.test(info);
    const roadster = /ROADSTER|软顶|软篷|敞篷/.test(info);
    if (generation === 'E85' ? coupe : roadster) return exclude('车身形式不符');
    if (!explicitGeneration && year && year >= 2006 && !coupe && !roadster) doubts.push('需核实敞篷或双门硬顶车身');
    if (!explicitGeneration && year === 2009 && !firstGenBadge && !/软顶|软篷|3\.2\s*L/.test(info)) doubts.push('换代年需核实世代');
  }
  if (z4 && generation === 'G29') {
    if (firstGenBadge || foldingRoof || e89OnlyBadge || /N20|N52|N54/.test(info)) return exclude('车顶或动力不属于 G29');
  }

  if (isE89(f)) {
    if (year && (year < 2009 || year > 2016)) return exclude('年款不属于 Z4 E89');
    if (/软顶|软篷|XDRIVE|3\.2\s*L/.test(info) || firstGenBadge || g29Power) return exclude('车顶或动力不属于 E89');
    if (versions.some(v => !Object.hasOwn(Z4_TRIMS, v))) return exclude('动力版本不属于 Z4 E89');
    if (versions.length > 1) doubts.push('同时出现多个动力版本，需核实原厂车款');
    const badge = versions.length === 1 ? versions[0] : '';
    if (badge && variant && badge !== variant) return exclude('动力版本为 ' + badge.toLowerCase());

    // Engine families narrow the set, but an N54 or M package alone never
    // distinguishes a 35i from a 35is. A bare 30i badge is shared with G29.
    const families = [
      [/N20|2\.0\s*[TL]|四缸|直四/, ['18I', '20I', '28I']],
      [/N54|3\.0\s*T|双涡轮/, ['35I', '35IS']],
      [/N52|自吸|自然吸气/, ['23I', '30I']],
      [/2\.5\s*L|N52\w*B25/, ['23I']],
      [/直六|六缸|L6/, ['23I', '30I', '35I', '35IS']],
      [/3\.0\s*L|3\.0\s*(?:自吸|自然吸气)/, ['30I', '35I', '35IS']],
      [/N52\w*B30/, ['30I']],
    ].filter(([rule]) => rule.test(info));
    const candidates = Object.keys(Z4_TRIMS).filter(v => families.every(([, allowed]) => allowed.includes(v)));
    if (!candidates.length) doubts.push('动力描述相互冲突');
    else if (badge && !candidates.includes(badge)) return exclude('尾标与 E89 动力不符');
    else if (variant && !candidates.includes(variant)) return exclude('发动机与目标版本不符');
    // Check inferred engines as well as explicit badges. A year can disprove
    // an engine family, but cannot by itself identify a specific trim.
    const possible = badge ? [badge] : candidates;
    if (year && possible.length && !possible.some(v => year >= Z4_TRIMS[v][0] && year <= Z4_TRIMS[v][1])) {
      doubts.push('动力版本与标注年款不一致');
    }

    const classic30i = badge === '30I' && /N52|自然吸气|自吸|3\.0\s*L|直六|六缸/.test(info);
    const distinctive = foldingRoof || /N20|N54/.test(info);
    if (explicitGeneration || (year && (year !== 2009 || badge)) || e89OnlyBadge || classic30i || distinctive) evidence.push('符合 E89 世代');
    else if (year === 2009) doubts.push('换代年需核实世代');
    else doubts.push('世代待核实，不能仅凭上牌时间或尾标判断');
    if (!year && ((f.from && f.from > 2009) || (f.to && f.to < 2016))) doubts.push('未标注指定范围内的年款');
    if (badge) evidence.push('sDrive' + badge.toLowerCase());
    else if (variant && candidates.length === 1 && candidates[0] === variant) evidence.push('按发动机规格对应 ' + variant.toLowerCase());
    else if (variant) doubts.push('缺少能确定 ' + variant.toLowerCase() + ' 的原厂版本信息');
    return finish();
  }

  // Variant names on Chinese-market listings vary by generation. Use only
  // explicit drivetrain evidence. A missing badge never implies the base trim.
  let resolved = false;
  if (brand === '丰田' && (generation === 'XU50' || generation === 'E210')) {
    const suv = generation === 'XU50';
    if (suv && /XU[247]0|双擎|混动|2\.5\s*[LH]|2\.7\s*L/.test(info)) return exclude('动力或世代不符合第三代国内汉兰达');
    if (!suv && /雷凌\s*(?:双擎\s*)?E\+|插电|插混|PHEV/.test(info)) return exclude('插电版未纳入本专题');
    const groups = suv ? [
      ['2T',/2\.0\s*T|8AR/, '2.0T'],['35V6',/3\.5\s*L|2GR/,'3.5L'],
    ] : [
      ['185T',/185\s*T|1\.2\s*T|9NR/,'185T'],['15L',/1\.5\s*L|M15C/,'1.5L'],
      ['HEV',/1\.8\s*[HL]|双擎|混动|E[- ]?CVT/,'1.8H 双擎'],
    ];
    const found = groups.filter(([,re])=>re.test(info));
    if (found.length>1) doubts.push('动力描述相互冲突');
    if (found.length===1) {
      const [key,,label] = found[0];
      if (variant && variant!==key) return exclude('动力版本不符');
      if (year && ((key==='15L' && year<2021) || (key==='35V6' && year>2017))) doubts.push('动力与年款需复核');
      evidence.push(label);
    } else if (variant) doubts.push('原车动力版本待核实');
    if (!explicitGeneration && suv && year===2021 && found.length!==1) doubts.push('换代年需核实动力版本');
    if (!explicitGeneration && !suv && year===2019 && !/TNGA/.test(info)) doubts.push('换代年需核实车辆平台');
    resolved = true;
  }
  if (generation==='F15' || (z4 && generation==='G29')) {
    const codes = [...new Set(Array.from(info.matchAll(/(?<![A-Z0-9])(?:(?:X|S)DRIVE\s*)?(M?\d{2}[IDE]S?)(?![A-Z0-9])/g),m=>m[1]))];
    if (codes.length>1) doubts.push('多个尾标，需核对版本');
    if (generation==='F15' && /(?:XDRIVE\s*)?(?:40I|45E)|B58/.test(info)) return exclude('尾标或发动机不属于 F15');
    if (generation==='F15' && year && year<2015 && codes.some(v=>v==='28I'||v==='40E')) doubts.push('动力与国内收录年款不一致');
    if (generation==='F15' && !explicitGeneration && year===2018 && !codes.length) doubts.push('换代年需核实底盘代号');
    if (variant && codes.length===1 && codes[0]!==variant) return exclude('动力版本不符');
    if (variant && !codes.length) doubts.push('原车动力版本待核实');
    if (codes.length===1) evidence.push('尾标 '+codes[0].toLowerCase());
    resolved = true;
  }
  const g29Year = z4 && generation === 'G29' && f.from >= 2018 && year >= f.from;
  if (generation && !explicitGeneration && !(year && f.from && f.to) && !g29Year) doubts.push('缺少世代证据');
  if (explicitGeneration) evidence.push('世代 ' + generation);
  if (!year && (f.from || f.to) && !explicitGeneration) doubts.push('缺少年款，需与上牌时间区分');
  if (variant && domestic) {
    // Only the target trim's name counts. Shared trim words and badge
    // fragments alone cannot promote an uncertain result to a match.
    const compact=s=>text(s).replace(/\s+/g,'');
    const version=title.replace(/^.*?(?:19|20)\d\d\s*年?款/,'');
    const badge=compact(f.variant);
    const known=compact(listing.variant || extra.variant);
    if (badge===known || badge===compact(version)) evidence.push('版本 '+f.variant);
    else if (known) return exclude('版本不符');
    else doubts.push('完整版本名称待核实');
  } else if (variant && !resolved) {
    const declared = trimCode(listing.variant || extra.variant);
    if (hasToken(info, variant) || versions.includes(variant)) evidence.push('版本 ' + f.variant);
    else if (declared || (/^\d{2}IS?$/.test(variant) && versions.length)) return exclude('动力版本不符');
    else doubts.push('未能核实 ' + f.variant + ' 版本');
  }
  return finish();
}

module.exports = { matchModel, normalizeModelFilter, modelQuery, modelAliases, brandAliases };
