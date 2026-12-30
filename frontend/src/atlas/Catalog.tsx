import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { atlas, catalogName, modelHref, years } from './api';
import type { AtlasContext, CatalogDetail, CatalogResult, CatalogRow } from './api';
import { Notebook } from './Notebook';
import { Matches } from './Matches';
import { StoryShelf } from './Shelf';

function isE89(row: CatalogRow) {
  return row.chassis === 'E89';
}

function Credit() {
  return <footer className="credit">
    <p>全球基础目录来自 <a href="https://github.com/gor3a/vehicle-makes-models/releases/tag/v1.0.4" target="_blank" rel="noreferrer">gor3a / vehicle-makes-models v1.0.4</a>，原始资料主要来自 autoevolution.com。
      本地整理与翻译由 Fathom Car 完成，采用 <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL 1.0</a>。<a download="fathom-catalog.json" href="/api/atlas/data">下载本地目录</a></p>
    <p>海外规格可能缺少国内在售车款，年份按原始资料分组。部分车系未收录代际或动力数据。</p>
  </footer>;
}

export function Catalog({hash, onFilter}: {hash: string; onFilter: (next: string) => void}) {
  const params = new URLSearchParams(hash.split('?')[1]);
  const query = params.get('q') || '';
  const brand = params.get('brand') || '';
  const page = Math.max(1, parseInt(params.get('page') || '') || 1);
  const [data, setData] = useState<CatalogResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const cancel = new AbortController();
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      atlas.search(query, brand, page, cancel.signal)
        .then(result => { if (!cancel.signal.aborted) setData(result); })
        .catch(err => { if (!cancel.signal.aborted) setError(err.message); })
        .finally(() => { if (!cancel.signal.aborted) setLoading(false); });
    }, 150);
    return () => { clearTimeout(timer); cancel.abort(); };
  }, [query, brand, page]);

  const run = (q: string, b = '', p = 1) => {
    const search = new URLSearchParams({scope:'world'});
    if (q) search.set('q', q);
    if (b) search.set('brand', b);
    if (p > 1) search.set('page', String(p));
    onFilter('atlas' + (search.size ? '?' + search : ''));
  };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const move = (delta: number) => {
    run(query, brand, (data?.page ?? page) + delta);
    document.getElementById('model-search')?.scrollIntoView({block:'start'});
  };
  const featured = !loading && !error && page === 1 && data?.stories?.length;
  return <div className="book-page catalog">
    <div className="line-up wrap">
      <div><a href="#atlas" className="link-btn"><ArrowLeft size={15}/> 国内车型馆</a><h1>全球车型目录</h1></div>
      {data && <p className="counts">{data.stats.brands} 品牌　/　{data.stats.models.toLocaleString()} 车系　/　{data.stats.engines.toLocaleString()} 动力记录</p>}
    </div>
    <div className="catalog-search" id="model-search">
      <Search size={20}/>
      <input type="search" aria-label="查找车型" maxLength={120} placeholder="搜索品牌、车型、代号或动力，例如 宝马 Z4、E89、3.0L" value={query} onChange={e => run(e.target.value, brand)}/>
      <select aria-label="按品牌筛选" value={brand} onChange={e => run(query,e.target.value)}>
        <option value="">全部品牌</option>
        {data?.brands.map(b => <option key={b}>{b}</option>)}
      </select>
    </div>
    <div className="popular"><span>快速查找</span>
      {['Z4','BMW X5','汉兰达','雷凌','N52','双擎','Porsche 911','后驱 6缸'].map(q => <button key={q} onClick={() => run(q)}>{q}</button>)}
      {(query||brand) && <button className="link-btn" onClick={() => run('')}>清除筛选 <X size={14}/></button>}
    </div>
    {error && <div role="alert" className="caution">{error}</div>}
    {!!featured && data && <>
      <div className="line-up"><h3>深度专题</h3><a className="link-btn" href="#discover">全部专题 <ArrowRight size={15}/></a></div>
      <StoryShelf rows={data.stories} small/>
    </>}
    {loading ? <p role="status">正在检索本地目录…</p> : data && !error && <>
      <div className="line-up"><h3>基础档案 <span className="minor">　{data.total.toLocaleString()} 条</span></h3>
        <span className="minor">第 {data.page} / {totalPages} 页</span></div>
      {data.total === 0 && !featured && <div className="empty-paper"><h3>未找到相关车型</h3><p>可尝试英文车系名或减少关键词。国内别名和底盘代号尚未完全收录。</p>
        <button className="line-btn" onClick={() => run('')}>查看全部车型</button></div>}
      <div className="catalog-grid">
        {data.items.map(row => <a key={row.id} href={modelHref(row.id)}>
          <div className="line-up"><div className="kicker">{[row.brand, row.localModel, row.chassis].filter(Boolean).join("　/　")}</div><ArrowUpRight size={16}/></div>
          <b>{row.generation === '代际未收录' ? row.name : row.generation}</b>
          <div className="line-up"><span>{years(row)}</span><span>{row.engineCount ? row.engineCount + ' 组动力' : '动力待补'}</span></div>
        </a>)}
      </div>
      {totalPages>1 && <div className="pager">
        <button className="line-btn" disabled={data.page<=1} onClick={() => move(-1)}><ChevronLeft size={15}/> 上一页</button>
        <span>{data.page} / {totalPages}</span>
        <button className="line-btn" disabled={data.page>=totalPages} onClick={() => move(1)}>下一页 <ChevronRight size={15}/></button>
      </div>}
    </>}
    <Credit/>
  </div>;
}

function PowerTable({row}: {row: CatalogDetail}) {
  const [first, setFirst] = useState(0);
  const [second, setSecond] = useState(-1);
  const [diff, setDiff] = useState(false);
  const [peerId,setPeerId] = useState(row.id);
  const [peer,setPeer] = useState<CatalogDetail|null>(row);
  const [error,setError] = useState('');
  useEffect(()=>{
    if (peerId===row.id) return;
    const ac=new AbortController();
    atlas.detail(peerId,ac.signal).then(r=>{
      if (!ac.signal.aborted) {setPeer(r.data);setSecond(r.data.engines.length?0:-1);}
    }).catch(e=>{if (!ac.signal.aborted) setError(e.message);});
    return ()=>ac.abort();
  },[peerId,row.id]);
  const engines = row.engines;
  const cross = peerId !== row.id;
  if (!engines.length) return <p className="empty-paper">该车系的动力数据暂未收录。</p>;
  const a = engines[first], b = peer?.engines[second];
  const fields = [...new Set([...Object.keys(a.specs), ...Object.keys(b?.specs || {})])];
  const selectEngine = (compare: boolean) => <select value={compare ? second : first} aria-label={compare ? '对比动力' : '动力版本'} onChange={e => {
    if (compare) setSecond(+e.target.value);
    else { setFirst(+e.target.value); if (!cross && +e.target.value===second) setSecond(-1); }
  }}>
    {compare && <option value={-1}>添加对比版本</option>}
    {(compare?peer?.engines:engines)?.map((v,i) => <option key={i} value={i} disabled={compare && !cross && i===first}>{v.name}</option>)}
  </select>;
  return <>
    <div className="line-up wrap"><h3>动力配置 · {engines.length} 组</h3>
      {row.family.length>1 && <label className="compare-group">对比年款
        <select aria-label="对比年款" value={peerId} onChange={e=>{
          const next=e.target.value;
          setError('');setSecond(-1);setPeerId(next);setPeer(next===row.id?row:null);
        }}>
          <option value={row.id}>本组动力</option>
          {row.family.filter(r=>r.id!==row.id&&r.engineCount).map((r,i)=>
            <option key={r.id} value={r.id}>{i+1}. {r.generation} · {r.engineCount} 组</option>)}
        </select></label>}
      {!!b && <label className="all-switch"><input type="checkbox" checked={diff} onChange={e => setDiff(e.target.checked)}/> 只看差异</label>}
    </div>
    <div className="power-select">{selectEngine(false)}{(engines.length>1 || cross) && selectEngine(true)}</div>
    {error && <p role="alert">{error}</p>}
    {cross && !peer && !error && <p>正在加载对比年款…</p>}
    {cross && peer && <p className="minor">左侧为 {row.generation}，右侧为 <a className="link-btn" href={modelHref(peer.id)}>{peer.generation} ↗</a>。按选定的动力版本比较，横线表示缺少记录。</p>}
    <div className="scroll-table"><table>
      <thead><tr><th>项目</th><th>{cross && <small>{years(row)}<br/></small>}{a.name}</th>{b && <th>{cross && peer && <small>{years(peer)}<br/></small>}{b.name}</th>}</tr></thead>
      <tbody>{fields.map(field => {
        const different = b && a.specs[field] !== b.specs[field];
        if (b && diff && !different) return null;
        return <tr key={field} className={different?'selected':''}><td>{field}</td><td>{a.specs[field] ?? '—'}</td>{b && <td>{b.specs[field] ?? '—'}</td>}</tr>;
      })}</tbody>
    </table></div>
    {(!fields.length || (b && diff && fields.every(k=>a.specs[k]===b.specs[k]))) && <p>当前没有可展示的参数或差异。</p>}
  </>;
}

function Family({row}:{row:CatalogDetail}) {
  const {family}=row;
  const yearsFound=family.filter(r=>r.from).map(r=>r.from);
  return <section className="family">
    <h2>{row.localModel||row.name} · 全球年款索引</h2>
    <p className="muted">{yearsFound.length>0 ? '本库收录自 '+yearsFound[0]+' 年起的资料，' : ''}共 {family.length} 组、{family.reduce((n,v)=>n+v.engineCount,0)} 条动力记录。同年不同车身和中期改款可能分别成组，年份区间允许重叠。点击年款即可查阅详细参数。</p>
    {family.map(r=><a href={modelHref(r.id)} key={r.id} className={r.id===row.id?'current':''}>
      <span>{years(r)}</span>
      <div><h3>{r.generation==='代际未收录'?r.name:r.generation} {r.chassis} {r.id===row.id && <small>正在查看</small>}</h3>
        <p>{[r.fuels.join(' / '),r.drive.join(' / '),r.engineCount?r.engineCount+' 组动力':'动力待补'].filter(Boolean).join('　·　')}</p></div>
      <b>{r.minHp!=null && (r.minHp===r.maxHp?r.minHp:r.minHp+'–'+r.maxHp)+' HP'}</b>
      <ArrowUpRight size={16}/>
    </a>)}
  </section>;
}

export function ModelPage({hash,ctx}: {hash:string; ctx: AtlasContext}) {
  const [,id,view] = hash.split('?')[0].split('/');
  const [visitedMarket, setVisitedMarket] = useState(false);
  useEffect(() => { if (view === 'matches') setVisitedMarket(true); }, [view]);
  const [row, setRow] = useState<CatalogDetail | null>(null);
  const [error,setError] = useState('');
  useEffect(() => {
    const ac = new AbortController();
    atlas.detail(id,ac.signal).then(r => { if (!ac.signal.aborted) setRow(r.data); })
      .catch(e=> {if (!ac.signal.aborted) setError(e.message);});
    return () => ac.abort();
  },[id]);
  if (!row) return <div className="book-page"><a href="#atlas">返回车型馆</a><p>{error || '载入中…'}</p></div>;
  const title = catalogName(row);
  const heading = row.localModel ? row.brand + ' ' + row.localModel : title;
  const fullName = row.generation === '代际未收录' ? title : row.brand + ' ' + row.generation;
  return <div className="book-page">
    <div className="line-up">
      <a href={'#atlas?scope=world&q='+encodeURIComponent(title)} className="link-btn"><ArrowLeft size={16}/> 同车系其他年款</a>
      <Notebook ctx={ctx} id={row.id} title={fullName}/>
    </div>
    <div className="model-head"><div className="kicker">{row.brand}　/　{years(row)}</div><h1>{heading}</h1><p>{row.chassis && row.chassis + '　·　'}{row.generation}　·　全球基础档案</p></div>
    {row.stories?.length>0 && <StoryShelf rows={row.stories} small/>}
    {isE89(row) && <p className="muted">全球目录可能漏列国内配置。例如早期 30i 在国内提供 6 挡自动。请结合精选档案的原厂资料和实车配置单核对。</p>}
    <div className="model-tabs">
      <a className={!view?'solid':'line-btn'} href={modelHref(id)}>技术参数</a>
      <a className={view==='lineage'?'solid':'line-btn'} href={modelHref(id)+'/lineage'}>车系沿革 · {row.family.length}</a>
      <a className={view==='matches'?'solid':'line-btn'} href={modelHref(id)+'/matches'}>匹配车源</a>
    </div>
    <div hidden={view !== 'matches'}>
      {(visitedMarket || view === 'matches') && <Matches ctx={ctx} initialQuery={hash.split('?')[1]} filter={{catalogId: row.id, brand: row.brand, model: row.name, from: row.from, to: row.to, generation: row.chassis}} title={row.localModel && row.from ? heading + ' · ' + years(row) : fullName}/>}
    </div>
    {view==='lineage' && <Family row={row}/>}
    <div hidden={view === 'matches'||view==='lineage'}><PowerTable row={row}/></div>
    <Credit/>
  </div>;
}
