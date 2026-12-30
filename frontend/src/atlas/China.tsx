import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { request } from '../api';
import type { AtlasContext } from './api';
import type { StoryCard } from './stories';
import { Matches } from './Matches';
import { Notebook } from './Notebook';
import { StoryShelf } from './Shelf';
import { GuideCover, SeriesGuide, Supplement, useSeriesData, type YearEntry } from './SeriesGuide';
import './china.css';

type Brand = {name:string; letter:string; count:number; pending:number};
type Series = {
  id:string; brand:string; name:string; maker:string; guide:string; years:number[];
  level:string; energy:string[]; models:number; specs:number; status:string; hit:number;
  marketBrand:string; marketModel:string;
};
export type Trim = {id?:number; title:string; year:number|null; source:string; specs:Record<string,string>; hasSpecs:boolean};
export type Book = Series & {timeline:YearEntry[];trims:Trim[]; stories:StoryCard[]};
type Directory = {
  stats:{brands:number;series:number;models:number;specs:number;pending:number;configured:number;empty:number;collectedAt:string};
  total:number; page:number; pageSize:number; brands:Brand[]; popular:Brand[]; items:Series[]; stories:StoryCard[];
};
const scopes=[['','国内目录'],['priced','有报价'],['stopped','停售'],['import','进口'],['specs','有参数'],['pending','待核实'],['all','全部索引']];
const status:Record<string,string>={priced:'有报价',stopped:'停售',record:'有记录',pending:'待核实'};
const count=(n:number)=>n.toLocaleString('zh-CN');
const span=(r:Series)=>r.years.length>1?r.years.at(-1)+' – '+r.years[0]:r.years[0]||'待补';
const model=(r:Series)=>r.name.startsWith(r.marketBrand)?r.name:r.marketBrand+' '+r.name;
const source=(v:Trim)=>v.source==='names'?'款名索引 · 未核参数':v.source==='utf6'?'utf6 · 2018 年存档':
  'PyLab.me · '+(v.source==='main'?'主表':v.source.slice(0,4)+' 年 '+Number(v.source.slice(4))+' 月存档');

function Credit() {
  return <footer className="credit">
    <p>国内目录按报价、历史指导价或国内款型清单归类，含国产、合资和进口车型。概念车、海外条目及缺少销售依据的车系列入待核实。报价与停售标记来自不同时间的快照，具体在售情况请向厂商核实。</p>
    <p>车系来自 <a href="https://www.autohome.com.cn/grade/carhtml/B.html" target="_blank" rel="noreferrer">汽车之家</a>。
      参数由 Fathom 整理自 <a href="https://github.com/swoiow/autohome" target="_blank" rel="noreferrer">PyLab.me</a>（<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）与 <a href="https://github.com/utf6/Cars_Data" target="_blank" rel="noreferrer">utf6</a>（MIT），
      部分款名参考 <a href="https://github.com/MorganAlexanderW/vehicle-model-database" target="_blank" rel="noreferrer">车型数据库</a>。名称、配置或时间范围可能缺失，未以相邻版本填补。</p>
  </footer>;
}

export function China({hash,onFilter}:{hash:string;onFilter:(s:string)=>void}) {
  const search=hash.split('?')[1]||'';
  const params=new URLSearchParams(search);
  const get=(k:string)=>params.get(k)||'';
  const q=get('q'), scope=get('scope'), letter=get('letter'), brand=get('brand');
  const [data,setData]=useState<Directory>();
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    const ac=new AbortController();
    setLoading(true);
    setError('');
    const t=setTimeout(()=>request<Directory>('/api/atlas/china?'+search,{signal:ac.signal})
      .then(r=>{if(!ac.signal.aborted)setData(r)})
      .catch(e=>{if(!ac.signal.aborted)setError(e.message)})
      .finally(()=>{if(!ac.signal.aborted)setLoading(false)}),q?145:0);
    return ()=>{clearTimeout(t);ac.abort()};
  },[search]);
  const run=(patch:Record<string,string>)=>{
    const p=new URLSearchParams(search);
    p.delete('page');
    Object.entries(patch).forEach(([k,v])=>v?p.set(k,v):p.delete(k));
    onFilter('atlas'+(p.size?'?'+p:''));
  };
  const reset=()=>onFilter('atlas');
  const turn=(page:number)=>{
    run({page:page===1?'':String(page)});
    document.getElementById('cn-results')?.scrollIntoView({block:'start'});
  };
  const stats=data?.stats;
  const available=(b:Brand)=>scope==='pending'?b.pending:scope==='all'?b.count+b.pending:b.count;
  const brands=data?.brands.filter(b=>available(b)>0)||[];
  const letters=new Set(brands.map(b=>b.letter));
  const selected=letter?brands.filter(b=>b.letter===letter):scope==='pending'?brands.slice(0,16):data?.popular;
  const pages=data?Math.max(1,Math.ceil(data.total/data.pageSize)):1;
  const world='#atlas?scope=world'+(q?'&q='+encodeURIComponent(q):'');
  return <>
    <section className="cn-banner">
      <img src="/atlas/e89/e89-9178.jpg" alt="宝马 Z4 E89 在山路上行驶"/>
      <div className="cn-in">
        <div className="cn-label">FATHOM　 /　 CHINA MODEL INDEX</div>
        <h1>国内车型馆</h1>
        <div className="cn-stats">{stats && [[stats.brands,'品牌'],[stats.series,'车系'],[stats.models,'车款记录'],[stats.specs,'有参数']].map(([n,l])=>
          <span key={l}><b>{count(+n)}</b>{l}</span>)}</div>
        <label className="cn-search"><Search size={21}/><input type="search" maxLength={120} aria-label="查找国内车型" placeholder="搜品牌、车系、年款或发动机，如 Z4 E89" value={q} onChange={e=>run({q:e.target.value})}/>
          {q && <button aria-label="清空搜索" onClick={()=>run({q:''})}><X size={18}/></button>}</label>
        <a href="#story/e89" className="cn-caption" title="图片 © BMW Group · P90109178">BMW Z4 · E89　阅读专题 <ArrowUpRight size={16}/></a>
      </div>
    </section>
    <div className="book-page cn-library">
      <section className="cn-browse">
        <div className="cn-letters">
          <button aria-pressed={!letter} onClick={()=>run({letter:'',brand:''})}>热门</button>
          {[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',...(letters.has('#')?['#']:[])].map(l=>
            <button key={l} disabled={!letters.has(l)} aria-pressed={letter===l} onClick={()=>run({letter:l,brand:''})}>{l}</button>)}
          <a className="link-btn" href={world}>全球目录 <ArrowUpRight size={14}/></a>
        </div>
        <div className="cn-brands">
          <button aria-pressed={!brand} onClick={()=>run({brand:''})}>全部品牌</button>
          {selected?.map(b=><button key={b.name} aria-pressed={brand===b.name} onClick={()=>run({brand:brand===b.name?'':b.name})}>{b.name}<small>{available(b)}</small></button>)}
        </div>
      </section>
      <section id="cn-results" aria-busy={loading}>
        <div className="cn-controls">
          <h2>{brand||'车系列表'} <small>{data && count(data.total)}</small></h2>
          <div>
            <select aria-label="品牌" value={brand} onChange={e=>run({brand:e.target.value,letter:''})}><option value="">全部品牌</option>
              {brands.map(b=><option key={b.name} value={b.name}>{b.letter}　{b.name}</option>)}</select>
            <select aria-label="范围" value={scope} onChange={e=>run({scope:e.target.value,letter:'',brand:''})}>
              {scopes.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select>
            <select aria-label="年款" value={get('year')} onChange={e=>run({year:e.target.value})}><option value="">全部年款</option>
              {Array.from({length:65},(_,i)=>new Date().getFullYear()+1-i).map(y=><option key={y} value={y}>{y} 款</option>)}</select>
            <select aria-label="能源类型" value={get('energy')} onChange={e=>run({energy:e.target.value})}><option value="">全部能源</option>
              {['纯电动','插电式混合动力','增程式','油电混合','汽油','柴油'].map(e=><option key={e}>{e}</option>)}</select>
            {search && <button className="link-btn" onClick={reset}>重置</button>}
          </div>
        </div>
        {scope==='pending' && <p>这部分记录包含海外、概念及待上市车型，未计入国内总数。</p>}
        {error && <p role="alert">{error}</p>}
        {!error && !data && <p>正在打开本地车型库…</p>}
        {!error && data && <>
          {q && data.stories.length>0 && <StoryShelf rows={data.stories} small/>}
          {!data.total ? <div className="cn-empty"><p>当前条件下没有找到车系。可放宽条件，或查找其他地区的版本。</p>
            <button className="line-btn" onClick={reset}>清除筛选</button> <button className="line-btn" onClick={()=>onFilter('atlas?scope=all&q='+encodeURIComponent(q))}>查全部索引</button> <a className="line-btn" href={world}>查全球目录</a></div> :
            <div className="cn-table">
              <div className="cn-row cn-head"><span>车系专题 / 厂商</span><span>收录年款</span><span>能源类型</span><span>款数 / 有参数</span><span>车系指导价</span><span>状态</span></div>
              {data.items.map(r=><a className="cn-row" key={r.id} href={'#model/'+r.id+'?'+new URLSearchParams({back:search,...(r.hit>=0?{pick:String(r.hit)}:{})})}>
                <div><b>{model(r)}</b><small>{[r.maker||r.brand,r.level].filter(Boolean).join(' · ')}</small></div>
                <span>{span(r)}</span><span>{r.energy.join(' / ')||'—'}</span>
                <span className="cn-count">{r.models? <>{r.models} 款 <small>/ {r.specs} 有参数</small></>:'仅车系'}</span>
                <strong>{r.guide||'—'}</strong><span className={'cn-state '+r.status}>{status[r.status]}</span><ChevronRight size={17}/>
              </a>)}
            </div>}
          {pages>1 && <div className="cn-pages">
            <button className="line-btn" disabled={data.page<=1 || loading} onClick={()=>turn(data.page-1)}><ChevronLeft size={15}/> 上一页</button>
            {data.page} / {pages}
            <button className="line-btn" disabled={data.page>=pages || loading} onClick={()=>turn(data.page+1)}>下一页 <ChevronRight size={15}/></button>
          </div>}
        </>}
      </section>
      {stats && <p className="cn-summary">{count(stats.configured)} 个车系可查参数，{count(stats.series-stats.configured-stats.empty)} 个只有车款名，{count(stats.empty)} 个仅有车系。另有 {count(stats.pending)} 个车系待核实。</p>}
      <Credit/>
    </div>
  </>;
}

const core=['厂商指导价(元)','上市时间','能源类型','级别','发动机','发动机型号','变速箱','驱动方式','最大功率(kW)','最大扭矩(N·m)','CLTC纯电续航里程(km)','电池能量(kWh)','长*宽*高(mm)','轴距(mm)','车身结构','座位数(个)','官方0-100km/h加速(s)'];
const value=(v:string)=>v==='●'?'● 标配':v==='○'?'○ 选配':v==='-'?'–':v||'未收录';
function Specs({row,initial:pick,compare:peer,choose,link}:{row:Book;initial:number;compare:number;choose:(a:number,b:number)=>void;link:(i:number,t:Trim)=>string}) {
  const [diff,setDiff]=useState(peer>=0);
  const setPick=(i:number)=>choose(i,peer===i?pick:peer);
  const [term,setTerm]=useState('');
  const trims=row.trims,a=trims[pick],b=trims[peer];
  if(!a) return <Supplement row={row}/>;
  const keys=Array.from(new Set([...core,...Object.keys(a.specs),...Object.keys(b?.specs||{})]))
    .filter(k=>(a.specs[k]||b?.specs[k])&&k.toLowerCase().includes(term.toLowerCase())&&(!b||!diff||a.specs[k]!==b.specs[k]));
  const options=trims.map((t,i)=><option key={i} value={i}>{t.title}{t.hasSpecs?'':' · 仅款名'}</option>);
  return <>
    <div className="cn-years" aria-label="年款">
      {row.years.map(y=><button aria-pressed={a.year===y} key={y} onClick={()=>setPick(trims.findIndex(t=>t.year===y))}>{y} <small>{trims.filter(t=>t.year===y).length}</small></button>)}
    </div>
    <div className="cn-choices">
      <label>查看车款<select aria-label="查看车款" value={pick} onChange={e=>setPick(+e.target.value)}>{options}</select></label>
      <label>对比车款<select aria-label="对比车款" value={peer} onChange={e=>choose(pick,+e.target.value)}><option value="-1">选择同车系另一款，可跨年对比</option>{options}</select></label>
    </div>
    <div className="cn-tools">
      <label><Search size={16}/><input aria-label="搜索参数" type="search" placeholder="搜索参数，如 轴距、气囊" value={term} onChange={e=>setTerm(e.target.value)}/></label>
      {b && <label><input type="checkbox" checked={diff} onChange={e=>setDiff(e.target.checked)}/> 只看差异</label>}
      {a.year && <a className="link-btn" href={link(pick,a)}>匹配这款车 <ArrowRight size={14}/></a>}
      <span>{keys.length} 项</span>
    </div>
    {(!a.hasSpecs||b&&!b.hasSpecs)&&<p className="cn-caution">所选车款中有仅收录名称的版本，缺失项无法比较。</p>}
    {!a.hasSpecs && <Supplement row={row}/>}
    <table className="cn-specs">
      <thead><tr><th>参数与配置</th>{(b?[a,b]:[a]).map((t,i)=><th key={i}>{t.title}<small>{source(t)}</small></th>)}</tr></thead>
      <tbody>{keys.map(k=><tr key={k} className={b&&a.specs[k]!==b.specs[k]?'different':''}>
        <td>{k==='厂商指导价(元)'?'厂商指导价':k}</td><td>{value(a.specs[k])}</td>{b&&<td>{value(b.specs[k])}</td>}
      </tr>)}</tbody>
    </table>
    {!keys.length && <p>没有符合条件的参数。</p>}
  </>;
}

export function ChinaModel({hash,ctx}:{hash:string;ctx:AtlasContext}) {
  const [,id,tab]=hash.split('?')[0].split('/');
  const query=new URLSearchParams(hash.split('?')[1]);
  const [row,setRow]=useState<Book>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const ac=new AbortController();
    request<{data:Book}>('/api/atlas/china/'+id,{signal:ac.signal})
      .then(r=>{if(!ac.signal.aborted)setRow(r.data)}).catch(e=>{if(!ac.signal.aborted)setError(e.message)});
    return ()=>ac.abort();
  },[id]);
  if (!row) return <div className="book-page"><a href="#atlas">返回车型馆</a><p>{error||'载入中…'}</p></div>;
  return <ReadBook row={row} query={query} tab={tab||''} ctx={ctx}/>;
}

function ReadBook({row,query,tab,ctx}:{row:Book;query:URLSearchParams;tab:string;ctx:AtlasContext}) {
  const id=row.id, number=id.slice(3),back=query.get('back');
  const year=Number(query.get('year'))||null;
  const variant=query.get('variant')||'';
  const initial=Number(query.get('pick')??-1);
  const first=row.trims[initial]?initial:Math.max(0,row.trims.findIndex(t=>t.hasSpecs));
  const peer=Number(query.get('peer')||-1);
  const evidence=useSeriesData(id,first);
  const href=(part:string,extra:Record<string,string>={})=>{
    const params=new URLSearchParams(query);
    if (extra.pick && extra.pick!==String(first)) {
      params.delete('variant');
      params.delete('year');
    }
    for (const [key,val] of Object.entries(extra)) {
      if (val==='') params.delete(key); else params.set(key,val);
    }
    return '#model/'+id+part+(params.size?'?'+params:'');
  };
  useEffect(()=>{
    const link=document.querySelector<HTMLElement>('.sg-nav [aria-current]');
    if (link?.parentElement && link.parentElement.scrollWidth>link.parentElement.clientWidth)
      link.parentElement.scrollLeft=link.offsetLeft-15;
  },[tab]);
  const reading={row,tab,href,pick:first,...evidence};
  const tabs=[['','专题导读'],['history','年款沿革'],['specs','配置对比'],['reviews','口碑与试驾'],['inspect','验车要点'],['matches','匹配车源']];
  return <div className="book-page cn-book sg-book">
    <div className="line-up">
      <a href={'#atlas'+(back?'?'+back:'')} className="link-btn"><ArrowLeft size={16}/> 国内车型馆</a>
      <Notebook ctx={ctx} id={id} title={model(row)}/>
    </div>
    <GuideCover {...reading}/>
    <nav className="sg-nav" aria-label="车系专题章节">
      {tabs.map(([v,title])=><a key={v} aria-current={tab===v?'page':undefined} href={href(v?'/'+v:'')}>{title}</a>)}
      {row.stories.map(s=><a className="sg-special" key={s.id} href={'#story/'+s.id}>{s.code} 专题 <ArrowUpRight size={14}/></a>)}
    </nav>
    {tab==='specs' && <Specs row={row} initial={first} compare={row.trims[peer]?peer:-1} choose={(a,b)=>{window.location.hash=href('/specs',{pick:String(a),peer:b>=0?String(b):''})}} link={(i,t)=>href('/matches',{pick:String(i),year:String(t.year),variant:t.title.replace(/^.*?\d{4}款\s*/,'').trim()})}/>}
    {tab!=='specs' && tab!=='matches' && <SeriesGuide {...reading}/>}
    {tab==='matches' && <>
      <div className="cn-years">
        <a aria-current={!year} href={href('/matches',{year:'',variant:''})}>全部年款</a>
        {row.years.map(y=><a aria-current={y===year} key={y} href={href('/matches',{year:String(y),variant:''})}>{y}</a>)}
      </div>
      {variant && <p className="cn-limit">已限定 {variant}　<a className="link-btn" href={href('/matches',{variant:''})}>查看同年全部版本</a></p>}
      <Matches ctx={ctx} initialQuery={query.toString()} title={model(row)+(year?' · '+year+' 款':'')+(variant?' '+variant:'')}
        filter={{catalogId:id,brand:row.marketBrand,model:row.marketModel,from:year,to:year,variant}}/>
    </>}
    <div className="sg-source sg-footer">
      <a target="_blank" rel="noreferrer" href={'https://car.autohome.com.cn/config/series/'+number+'.html'}>原站配置 <ArrowUpRight size={14}/></a>
      <a href={'#atlas'+(back?'?'+back:'')}>返回车型馆 <ArrowRight size={14}/></a>
      <span>导读由公开配置与年款记录整理。查看专题时按车系编号取回原站口碑和媒体资料。</span>
    </div>
    <Credit/>
  </div>;
}
