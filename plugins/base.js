'use strict';
/*
 * Fathom 源插件契约 v1 —— 照 Gleaner/VaultAI 资源插件正典 JS 化
 * 爹 2026-11-07 拍板：源一律插件形式（参考 VaultAI）
 *
 * 一个插件 = plugins/ 下一个 .js 文件（base.js 除外），module.exports 形状：
 * {
 *   id: 'dongchedi',            // 唯一，= 文件名（不含 .js）
 *   name: '懂车帝',              // 显示名
 *   version: '0.1.0',
 *   roles: ['search','parseLink','download'],  // 能力位：声明了才出现在对应功能面（台账43）
 *                                             // search=关键词搜索 / parseLink=贴链解析 / download=自管下载
 *   kinds: ['card','video','image','text'],    // 本源产出的内容形态
 *   canHandle(input): boolean,  // 认领口径：链接或关键词是否归我（链接认域名，含短链域）
 *   async resolve({ input, mode, config, fetcher }) -> Item[]
 *       mode='search'    input=关键词 → 候选 Item[]（预览用，不落库）
 *       mode='parseLink' input=链接   → Item[]（通常 1 条）
 *       config = 本插件配置（data/plugin-config.json 里本 id 节，cookie 等从这拿）
 *       fetcher = 宿主注入的受控 fetch（见铁律 1）
 *   async prepareCollect({ item, config, fetcher }) -> Item    // 可选：按原链接核对预览，失败时 throw
 *   async catalog({ query, config, fetcher, dataDir }) -> {items, observedAt, sampled, ...}
 *       可选，浏览快照只用于筛选。数据源负责声明范围、采集时间及缓存状态。
 *   async recheck({ item, config, fetcher }) -> Item          // 可选：复查同一原链接，返回 lastVerifiedAt
 *       原站明确撤下时抛出 code 为 LISTING_UNAVAILABLE 的错误，网络或解析错误不能更改状态。
 *   observationKey: 'price',       // 可选：记录 extra 中这个字段的历次变化
 *   coverHosts: ['img.example.org'], // 可选：仅允许插件返回的地址作为图片缓存来源
 *   normalizeManualURL(url: URL, verified: boolean) -> string  // 可选：手动录入链接校验、去重
 *   async download({ item, targetDir, fetcher }) -> { files: [绝对路径] }
 *       // 仅 roles 含 'download' 时必须提供；不提供的插件由宿主按 item.media[] 代抓
 *   fieldHints: [{ key:'price', label:'价格', type:'string' }, ...]
 *       // 可选：结构化抽取提示——域知识进 AI 提示词的唯一入口（台账10）
 *   configSchema: { cookie: { type:'password', title:'Cookie', hint:'浏览器 F12→网络→任意请求→复制 cookie' } }
 *       // 可选：设置页按此数据驱动渲染
 * }
 *
 * Item = 通用内容模型（宿主唯一认识的形状，零域词）：
 * { id, source, kind, url, title, desc, author, stats: {k:v 数值},
 *   media: [{ url, type: 'image'|'video', alt }], publishedAt, raw, extra: {} }
 *   - id 宿主统一发号（source+url 哈希去重），插件不用填
 *   - publishedAt 必须 ISO 8601 带时区偏移；时长用 "hh:mm:ss" 字符串（Gleaner 实锤坑）
 *   - raw 放源原始响应（截断到合理大小），源特有的结构化字段放 extra
 *
 * 铁律：
 * 1. 插件不自带裸 fetch/https——一律用注入的 fetcher(url, opts)：
 *    限速（同域 ≥3s）+ UA + 本源 cookie 注入在宿主单点执行，插件不许绕
 * 2. 域词（车系/车源/笔记这类源特有概念）只许出现在插件文件与 fieldHints，
 *    不许进 Item 顶层字段名，不许进宿主 server.js / index.html
 * 3. 插件报错 throw 带中文人话的 Error（面会给爹看），别抛裸堆栈
 */

/** 生成 Item 默认形状（插件可用可不用；id 由宿主覆盖） */
function makeItem(source, kind, overrides) {
  return Object.assign({
    id: null,
    source,
    kind,               // 'card' | 'video' | 'image' | 'text'
    url: '',
    title: '',
    desc: '',
    author: '',
    stats: {},
    media: [],
    publishedAt: null,  // ISO 8601 带时区
    raw: null,
    extra: {},
  }, overrides || {});
}

/** 当前时间 ISO 8601 带本地时区偏移 */
function nowISO() {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n) => String(Math.abs(n)).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
    sign + pad(Math.floor(Math.abs(off) / 60)) + ':' + pad(Math.abs(off) % 60);
}

module.exports = { makeItem, nowISO };
