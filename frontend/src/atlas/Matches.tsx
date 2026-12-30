import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronRight, CirclePlus, Link2, LoaderCircle, Radar, Search } from 'lucide-react';
import { api } from '../api';
import { CITY_CHOICES, coverSrc, formatKm, formatWan } from '../constants';
import type { ModelFilter, WatchTargetSummary } from '../types';
import { atlas } from './api';
import type { AtlasContext, MatchResults } from './api';

export function ScanReport({ summary }: { summary: WatchTargetSummary }) {
  return <div className="scan-report">
    <div>获取 {summary.fetched || 0} 条 · 匹配 {summary.matched || 0} 台 · 新增 {summary.added || 0} 台 · 待核 {summary.review || 0} 台</div>
    {!!summary.errors?.length && <p className="caution">{summary.errors.join(' / ')}</p>}
    {!!summary.reviewCandidates?.length && <details>
      <summary>查看待核实的原始挂牌</summary>
      {summary.reviewCandidates.map(c => <p key={c.url}>
        {/^https?:\/\//i.test(c.url) ?
          <a className="link-btn" href={c.url} target="_blank" rel="noopener noreferrer">{c.title} <ArrowUpRight size={13}/></a> : c.title}
        {' · '}{c.stationCity} {formatWan(c.priceWan)}　{c.reasons.join('，')}
      </p>)}
    </details>}
  </div>;
}

export function Matches({ctx, filter, title, initialQuery}: {ctx: AtlasContext; filter: ModelFilter; title: string; initialQuery?: string}) {
  const [initial] = useState(() => new URLSearchParams(initialQuery));
  const [cities, setCities] = useState(() => {
    const requested = initial.get('cities')?.split(',') ?? [];
    const valid = CITY_CHOICES.map(c => c.code).filter(code => requested.includes(code));
    return valid.length ? valid : ['sz'];
  });
  const [maxPrice, setMaxPrice] = useState(initial.get('maxPrice') ?? '');
  const [maxKm, setMaxKm] = useState(initial.get('maxKm') ?? '');
  const [minYear, setMinYear] = useState(initial.get('minYear') ?? '');
  const [pages, setPages] = useState(Math.max(1, Math.min(3, parseInt(initial.get('pages') || '') || 1)));
  const [busy, setBusy] = useState<'scan'|'save'|null>(null);
  const [report, setReport] = useState<WatchTargetSummary | null>(null);
  const [result, setResult] = useState<MatchResults | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [limit, setLimit] = useState(12);
  const key = JSON.stringify(filter);
  const { refreshTick } = ctx;
  useEffect(() => {
    setReport(null);
    setSaved(false);
    setLimit(12);
  }, [key, maxPrice, maxKm, minYear, cities, pages]);

  useEffect(() => {
    const ac = new AbortController();
    setResult(null);
    setError('');
    const timer = window.setTimeout(() => {
      atlas.matches(JSON.parse(key), maxPrice, maxKm, minYear, ac.signal)
        .then(data => { if (!ac.signal.aborted) setResult(data); })
        .catch(err => { if (!ac.signal.aborted) setError(err.message); });
    }, 140);
    return () => { ac.abort(); clearTimeout(timer); };
  }, [key, maxPrice, maxKm, minYear, refreshTick]);

  const [completedKey, setCompletedKey] = useState('');
  const fingerprint = JSON.stringify([key, cities, maxPrice, maxKm, minYear, pages]);
  const [original] = useState(initial.has('cities') ? fingerprint : '');
  async function perform(mode: 'save'|'scan') {
    if (!cities.length) return ctx.onToast('请先选择一个巡检城市');
    if ((maxPrice && +maxPrice < 0.1) || (maxKm && +maxKm < 0.1)) return ctx.onToast('上限需要大于或等于 0.1');
    if (+maxPrice > 2000 || +maxKm > 200) return ctx.onToast('预算最高 2000 万元，里程最高 200 万公里');
    if (minYear && (!Number.isInteger(+minYear) || +minYear < 1990 || +minYear > new Date().getFullYear()+1)) return ctx.onToast('请核对最早上牌年份');
    setBusy(mode);
    const body = { name: title, cities, maxPriceWan: maxPrice, maxKmWan: maxKm, minYear, pagesPerCity: pages, modelFilter: filter };
    try {
      if (mode === 'save') {
        await api.createWatch(body);
        setSaved(true);
        ctx.onToast('已保存到我的车库，可随时执行多城巡检');
      } else {
        setReport(null);
        const res = await atlas.scan(body);
        setReport(res.summary);
        ctx.onToast(res.summary.errors?.length ? '搜索结束，部分城市未能获取车源' : '搜索完成，匹配的车源已同步到本地');
      }
      setCompletedKey(fingerprint);
      ctx.onChanged();
    } catch (err) { ctx.onToast((err as Error).message); }
    finally { setBusy(null); }
  }

  const cards = (rows: MatchResults['matched']) => rows.slice(0, limit).map(({item,reasons}) =>
    <button className="match-row" key={item.id} onClick={() => ctx.onOpenListing(item.id)}>
      {coverSrc(item.media) && <img src={coverSrc(item.media)!} loading="lazy" alt="" onError={e => { e.currentTarget.hidden = true; }}/> }
      <span className="match-info"><b>{item.title}</b>
        <small>{item.carCity || item.displayCity || item.stationCity || '城市待核'}　{item.licenseDate || '上牌待核'}　{formatKm(item.mileageKm)}</small>
        <span>{reasons.join(' · ')}</span>
      </span>
      <span className="match-price">{formatWan(item.effectivePriceWan)}<small>{item.detailVerified ? '已核详情' : item.sourceLabel}</small></span><ChevronRight size={16}/>
    </button>);

  return <div className="match-layout">
    <div>
      <div className="kicker">MARKET</div>
      <h2>{title}</h2>
      <p className="muted">{filter.catalogId?.startsWith('cn-') && filter.variant ? '按车系、年款和版本名称匹配，版本信息不足的车源列入待核实。' : filter.variant ? '按世代和动力版本匹配。' : filter.generation ? '按世代初筛，具体配置需核实。' : '按车系和年款初筛，未限定动力或车身版本。'}上牌时间与年款分开判断，已隐藏淘汰和下架车辆。</p>
      {error && <p role="alert" className="caution">{error}</p>}
      {!result && !error && <p>正在核对本地车源…</p>}
      {result && <>
        <div className="market-stats">
          <div>本地匹配<b>{result.matched.length} 台</b></div><div>待核实<b>{result.review.length} 台</b></div>
          <div>挂牌中位价<b>{result.median == null ? '样本不足' : formatWan(result.median)}</b></div>
        </div>
        {result.median != null && <p className="muted">按 {result.priced} 台有报价的匹配车源计算，仅供参考。</p>}
        {cards(result.matched)}
        {!result.matched.length && <div className="empty-paper compact">
          <Search size={24}/><h3>本地暂无符合条件的车源</h3>
          <p>可在线搜索瓜子，或录入其他平台的单车线索。</p>
          <button className="line-btn" onClick={ctx.onQuickAdd}><CirclePlus size={16}/> 录入车源</button>
        </div>}
        {result.review.length > 0 && <div className="review-rows"><h3>版本待核实</h3><p>这些车暂不计入同款挂牌中位价。</p>{cards(result.review)}</div>}
        {Math.max(result.matched.length, result.review.length) > limit && <button className="link-btn" onClick={() => setLimit(limit+12)}>显示更多车源</button>}
      </>}
      <button className="link-btn" onClick={() => ctx.onResearch(title)}>调研同款成交价 <ArrowUpRight size={15}/></button>
    </div>
    <aside className="watch-box">
      <h3>找车条件</h3>
      <fieldset disabled={!!busy}>
        <div className="watch-limits">
          <label>预算上限 · 万元<input type="number" min="0.1" max="2000" step="0.1" value={maxPrice} placeholder="不限" onChange={e => setMaxPrice(e.target.value)}/></label>
          <label>里程上限 · 万公里<input type="number" min="0.1" max="200" step="0.1" value={maxKm} placeholder="不限" onChange={e => setMaxKm(e.target.value)}/></label>
        </div>
        {initial.has('minYear') && <label className="year-limit">最早上牌年份<input type="number" min="1990" max={new Date().getFullYear()+1} value={minYear} placeholder="不限" onChange={e => setMinYear(e.target.value)}/></label>}
        <div className="line-up"><span>瓜子站点 · 可多选</span>
          <select aria-label="每城页数" value={pages} onChange={e => setPages(+e.target.value)}>
            {[1,2,3].map(n => <option value={n} key={n}>每城 {n} 页</option>)}
          </select>
        </div>
        <div className="city-grid">
          {CITY_CHOICES.map(({code,label}) => <button key={code} aria-pressed={cities.includes(code)}
            onClick={() => setCities(a => a.includes(code) ? a.filter(c => c!==code) : [...a,code])}>{label}</button>)}
        </div>
        <button className="solid" disabled={!cities.length} onClick={() => perform('scan')}>
          {busy === 'scan' ? <LoaderCircle className="animate-spin" size={16}/> : <Search size={16}/>}
          {busy === 'scan' ? '搜索中…' : '在线搜索并收录匹配车源'}
        </button>
        {(original === fingerprint || (saved && completedKey === fingerprint)) ? <a className="line-btn" href="#watchlist"><Link2 size={15}/> 查看盯车目标</a>
          : <button className="line-btn" disabled={!cities.length} onClick={() => perform('save')}><Radar size={16}/> {busy === 'save' ? '正在保存' : '保存为盯车目标'}</button>}
      </fieldset>
      <p>预算和里程也会筛选本地结果。站点仅用于在线搜索，保存目标后可在车库手动巡检。</p>
      {report && completedKey === fingerprint && <ScanReport summary={report}/>}
    </aside>
  </div>;
}
