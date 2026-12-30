import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronRight, ExternalLink, Gauge, History, MessagesSquare, NotepadText } from 'lucide-react';
import { request } from '../api';
import { StoryShelf } from './Shelf';
import type { Book, Trim } from './China';
import './series-guide.css';

export type YearEntry = {
  year:number; count:number; configured:number; labels:string[]; price:string; summary:string;
  changes:string[]; pick:number; upgrade:null|{from:number;to:number;delta:string;gains:string[];summary:string};
};
type Dimension={name:string;score:number};
type Reviews={
  score:number|null; count:number|null; groups:{name:string;count:number}[];
  tags:{name:string;count:number;sentiment:string}[]; dimensions:Dimension[]; url:string;
  asOf:string; stale:boolean; available:boolean;
};
type Media={
  photo:string|null; name?:string; url:string; asOf:string; stale:boolean; facts:{label:string;value:string}[];
  score:number|null; dimensions:Dimension[]; articles:{title:string;url:string;date:string;kind:string}[];
};
type Guide={
  facts:[string,string][]; notes:{title:string;body:string}[]; checks:{label:string;proof:string;body:string}[];
  peers:null|{group:string;price:number;count:number;
    contrasts:{label:string;unit:string;value:number;median:number;delta:number;count:number}[];
    nearest:{name:string;index:number;id:string;title:string;price:number}[]};
};
export type GuideLink=(part:string,extra?:Record<string,string>)=>string;
type Props={row:Book;pick:number;href:GuideLink;tab:string;media?:Media|null;reviews?:Reviews|null;guide?:Guide|null};

function useResource<T>(url:string) {
  const [response,set]=useState<{url:string;data:T|null}>();
  useEffect(()=>{
    const ac=new AbortController();
    request<{data:T}>(url,{signal:ac.signal})
      .then(r=>{if(!ac.signal.aborted) set({url,data:r.data})})
      .catch(()=>{if(!ac.signal.aborted) set({url,data:null})});
    return ()=>ac.abort();
  },[url]);
  return response?.url===url?response.data:undefined;
}

export function useSeriesData(id:string,pick:number) {
  const root='/api/atlas/china/'+id+'/';
  const media=useResource<Media>(root+'media');
  const reviews=useResource<Reviews>(root+'reviews');
  const guide=useResource<Guide>(root+'guide?pick='+pick);
  return {media,reviews,guide};
}

const short=(v:Trim)=>v.title.replace(/^.*?\d{4}款\s*/,'')||v.title;
const date=(s:string)=>new Date(s).toLocaleDateString('zh-CN');
const base=(row:Book)=>'https://www.autohome.com.cn/'+row.id.slice(3)+'/';
const reviewUrl=(row:Book)=>'https://k.autohome.com.cn/'+row.id.slice(3)+'/';
const titleOf=(row:Book)=>row.name.startsWith(row.marketBrand)?row.name:row.marketBrand+' '+row.name;

export function Supplement({row,mode}:{row:Book;mode?:string}) {
  const result=useResource<{url:string;asOf:string;profiles:Guide[];timeline:YearEntry[];trims:Trim[];stale:boolean}>('/api/atlas/china/'+row.id+'/supplement');
  const [index,setIndex]=useState(0);
  const t=result?.trims[index];
  if (!t || !result) return <p className="muted">{result===undefined?'正在核对原站车系配置…':'暂未取得可核实的公开配置样本。'}</p>;
  const profile=result.profiles[index];
  return <div className="sg-sample">
    <h3>原站车系配置样本</h3>
    <p>以下资料独立于本地档案，尚未确认与所选版本相同。请按原站车型编号核对。</p>
    <select aria-label="查看在线配置样本" value={index} onChange={e=>setIndex(+e.target.value)}>
      {result.trims.map((v,i)=><option value={i} key={v.id}>{v.title}</option>)}
    </select>
    {profile?.notes.map(n=><p key={n.title}><b>{n.title}</b>　{n.body}</p>)}
    {mode==='history' && result.timeline.map(y=><p key={y.year}><b>{y.year} 款</b>　{y.summary} {y.changes.join(' · ')}</p>)}
    {profile?.checks.length>0 && <details open={mode==='inspect'}><summary>这份样本的验车要点</summary>
      {profile.checks.map(c=><p key={c.label}><b>{c.label}</b>　{c.proof}　{c.body}</p>)}</details>}
    <div className="sg-sample-data">{Object.entries(t.specs).map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}</div>
    <div className="sg-source"><a href={result.url} target="_blank" rel="noreferrer">原站配置 · #{t.id} <ExternalLink size={12}/></a>
    <span>{result.stale?'历史缓存':'获取于'} {date(result.asOf)}</span></div>
  </div>;
}

function Chapter({num,name,to,label}:{num:string;name:string;to?:string;label?:string}) {
  return <div className="sg-chapter"><h2><i>{num}</i>{name}</h2>{to && <a className="link-btn" href={to}>{label}<ArrowRight size={15}/></a>}</div>;
}

export function GuideCover({row,media,reviews,pick,href,tab}:Props) {
  const [failed,setFailed]=useState(false);
  const score=reviews?.score??media?.score;
  const year=row.trims[pick]?.year;
  const story=year?row.stories.find(s=>s.cover && year>=s.from && year<=s.to):undefined;
  const photo=story?.cover?.src || (!failed && media?.photo);
  const years=row.years.length>1?row.years.at(-1)+' – '+row.years[0]:row.years[0]||'年份待核';
  const selected=row.trims[pick];
  const status=({priced:'有报价',stopped:'停售',record:'有记录',pending:'待核实'} as Record<string,string>)[row.status];
  const guide=selected?.specs['厂商指导价(元)'];
  return <div className="sg-cover">
    <div className="sg-heading">
      <div className="kicker">车系专题　 /　 {row.maker||row.brand}　 ·　{status}</div>
      <h1>{titleOf(row)}</h1>
      <p>{[row.level,...row.energy].filter(Boolean).join('　·　')||'车型资料待补充'}</p>
      <div className="sg-numbers">
        <span>收录年款<b>{years}</b></span>
        <span>车款记录<b>{row.models} <small>款</small></b></span>
        {score?<a href={href('/reviews')}>车系口碑<b>{score.toFixed(2)} <small>/ 5</small></b></a>:<span>有参数<b>{row.specs} <small>款</small></b></span>}
      </div>
      {selected && <div className="sg-edition">
        <select value={pick} aria-label="专题车款" onChange={e=>{const t=row.trims[+e.target.value];window.location.hash=href(tab?'/'+tab:'',{pick:e.target.value,peer:'',year:tab==='matches'&&t.year?String(t.year):'',variant:tab==='matches'?short(t):''})}}>
          {row.trims.map((t,i)=><option key={i} value={i}>{t.title}{t.hasSpecs?'':' · 仅款名'}</option>)}
        </select>
        {guide && guide!=='-' && <span>当年指导价 <b>{guide}</b></span>}
      </div>}
    </div>
    <figure className={'sg-photo'+(photo?' filled':'')}>
      {photo?<><img className={story?'sg-story-photo':''} key={photo} src={photo} alt={row.name+' 车系参考图'} onError={()=>setFailed(true)}/>
        <a href={story?.cover?.url||base(row)} target="_blank" rel="noreferrer">{story?story.code+' · '+story.cover?.credit.split(' · ')[0]:'车系参考图 · 汽车之家'} <ArrowUpRight size={12}/></a></>:
        <div><span>{row.brand}</span><b>{row.marketModel}</b><small>{media===undefined?'正在读取车系参考图':'暂无可核对的车系照片'}</small></div>}
    </figure>
  </div>;
}

function Upgrade({row,entry,href}:{row:Book;entry:YearEntry;href:GuideLink}) {
  const u=entry.upgrade;
  if(!u) return null;
  const from=row.trims[u.from],to=row.trims[u.to];
  return <div className="sg-upgrade">
    <div className="sg-overline">同年选款　/　{entry.year} 款</div>
    <div className="sg-up-title"><strong>{short(from)}</strong><ArrowRight size={19}/><strong>{short(to)}</strong><em>{u.delta}</em></div>
    <div className="sg-gains">{u.gains.map(x=><span key={x}>{x}</span>)}</div>
    <p>{u.summary}</p>
    <a className="link-btn" href={href('/specs',{pick:String(u.from),peer:String(u.to)})}>展开两款配置差异 <ArrowRight size={14}/></a>
  </div>;
}

function Timeline({row,pick,href,tab}:Props) {
  return <div className="sg-timeline">
    {row.stories.length>0 && <StoryShelf rows={row.stories} small/>}
    <Chapter num="01" name="年款沿革"/>
    <p className="muted">按资料中的车型年款排列。变化对照上一个有可比参数的年款，未收录年份和版本可能影响范围。</p>
    {row.timeline.map(y=><details className="sg-year" key={y.year} open={tab==='history'&&row.trims[pick]?.year===y.year}>
      <summary><b>{y.year}</b><div><strong>{y.count} 款　{y.price && '·　'+y.price}</strong><p>{y.labels.join('　/　')||y.summary}</p></div><ChevronRight size={17}/></summary>
      <div className="sg-year-body">
        {y.labels.length>0&&<p>{y.summary}</p>}
        {y.changes.length>0 && <ul>{y.changes.map(c=><li key={c}>{c}</li>)}</ul>}
        <Upgrade row={row} entry={y} href={href}/>
        <div className="sg-edition-list">
          {row.trims.map((t,i)=>t.year===y.year&&<a key={i} href={href('',{pick:String(i),peer:'',year:'',variant:''})}>
            <span>{t.title}</span><small>{t.hasSpecs?t.specs['厂商指导价(元)']||'读专题':'仅款名'}</small><ChevronRight size={15}/>
          </a>)}
        </div>
        <a className="link-btn" href={href('/matches',{year:String(y.year),variant:''})}>匹配 {y.year} 款车源 <ArrowRight size={14}/></a>
      </div>
    </details>)}
    {!row.timeline.length && <p>本地没有可排序的年款资料。</p>}
    {!row.specs && <Supplement row={row} mode="history"/>}
    {row.trims.map((t,i)=>!t.year&&<p key={i}>{t.title}　年款未核实</p>)}
  </div>;
}

function Reputation({reviews,media,row,href,tab}:Props) {
  const full=tab==='reviews';
  const dims=reviews?.dimensions.length?reviews.dimensions:media?.dimensions||[];
  const score=reviews?.score??media?.score;
  const data=reviews?.available?reviews:media;
  const good=reviews?.tags.filter(t=>t.sentiment==='positive')||[];
  const bad=reviews?.tags.filter(t=>t.sentiment==='negative')||[];
  const tags=reviews?.tags.filter(t=>t.sentiment==='neutral')||[];
  const ranking=[...dims].sort((a,b)=>b.score-a.score);
  const top=ranking[0], last=ranking.at(-1);
  const mixed=good.length>0&&bad.length>0;
  const point=bad[0]?.name||last?.name||'';
  const prompt=/空间|座椅|坐垫|腿部|头部/.test(point)?'试坐时先调好前排驾驶姿势，再让常坐后排的人体验头部和腿部空间。':
    /噪|隔音|胎噪/.test(point)?'试乘时可以在常走的路面上关掉音乐，分别听一听前后排的声音。':
    /油耗|续航|电耗/.test(point)?'对比车主记录时，先确定气温、路况和行驶速度是否相近。':
    /智能|车机/.test(point)?'看车时用自己的手机试连，再操作导航和常用语音指令。':'';
  return <>
    <Chapter num={full?'01':'03'} name="车主怎么说" to={full?undefined:href('/reviews')} label="试驾与口碑"/>
    {(mixed||last&&top.score>last.score) && <p className="sg-advice">
      {mixed?'原站标签中，“'+good[0].name+'”被提到 '+good[0].count+' 次，“'+bad[0].name+'”被提到 '+bad[0].count+' 次。':
        '在已评分的维度中，'+top.name+'得分最高（'+top.score.toFixed(2)+'），'+last?.name+'相对较低（'+last?.score.toFixed(2)+'）。'}{prompt}
    </p>}
    {score||dims.length>0||reviews?.available?<div className="sg-reviews">
      <div className="sg-rating">
        <div className="sg-score"><strong>{score?.toFixed(2)||'—'}</strong> / 5</div>
        <b>车系口碑评分</b>
        {reviews?.count && <p>分组收录 {reviews.count.toLocaleString()} 篇口碑</p>}
        <p>口碑按车系统计，不限当前版本。篇数与评分人数可能不同。</p>
      </div>
      <div className="sg-ratings">
        {dims.map(d=><div key={d.name}><span>{d.name}</span><meter min="0" max="5" value={d.score}/><b>{d.score.toFixed(2)}</b></div>)}
      </div>
      <div className="sg-tags">
        {[good,bad,tags].map((group,i)=>group.length>0&&<div key={i}><b>{['好评集中在','车主也提到','常见印象'][i]}</b>
          <div>{group.slice(0,full?12:3).map(t=><span key={t.name} className={t.sentiment}>{t.name} <small>{t.count} 次</small></span>)}</div>
        </div>)}
        {!reviews?.tags.length && <p>原站暂未提供可核实的标签统计，可打开口碑页按年款阅读。</p>}
      </div>
    </div>:<p>{reviews===undefined?'正在读取车主口碑…':'暂无可用的车系评分，请查看原站的年款及口碑记录。'}</p>}
    {full && reviews?.groups && <div className="sg-groups">{reviews.groups.map(g=><span key={g.name}>{g.name}　{g.count} 篇</span>)}</div>}
    <div className="sg-source"><a target="_blank" rel="noreferrer" href={reviews?.available?reviews.url:score?base(row):reviewUrl(row)}>汽车之家 · 车系口碑 <ExternalLink size={12}/></a>
      {data?.asOf && <span>{data.stale?'历史缓存':'获取于'} {date(data.asOf)}</span>}</div>
    {full && <>
      <Chapter num="02" name="试驾与延伸阅读"/>
      <p className="muted">文章按车系归档，可能涉及不同年份和市场版本。点击标题阅读原文。</p>
      <div className="sg-articles">{media?.articles.map(a=><a key={a.url} href={a.url} target="_blank" rel="noreferrer">
        <small>{a.date||a.kind}</small><strong>{a.title}</strong><ArrowUpRight size={17}/></a>)}
        {!media?.articles.length && <p>{media===undefined?'正在核对原站文章…':'未取得与此车系对应的试驾文章。'}</p>}
      </div>
      <div className="sg-source"><a href={base(row)} target="_blank" rel="noreferrer">汽车之家 · 原始车系页 <ExternalLink size={12}/></a>{media?.asOf&&<span>{media.stale?'历史缓存':'获取于'} {date(media.asOf)}</span>}</div>
      {row.stories.length>0 && <><Chapter num="03" name="深度专题存档"/><StoryShelf rows={row.stories} small/></>}
    </>}
  </>;
}

function Peers({guide}:Props) {
  const data=guide?.peers;
  if(!data) return null;
  return <div className="sg-peers">
    <Chapter num="04" name="同级怎么选"/>
    <p className="muted">{data.group}。以 {data.price} 万元的当年指导价为中心，比较上下 20% 以内的 {data.count} 个其他车系。每车系只选价格最接近的一款，字段缺失的样本不参与该项中位数。</p>
    {data.contrasts.length>0 && <div className="sg-metrics">
      <div><span>对比项</span><span>当前车款</span><span>其他车系中位数</span><span>差值</span></div>
      {data.contrasts.map(c=><div key={c.label}>
        <span>{c.label}<small>{c.unit} · {c.count} 款</small></span><strong>{c.value}</strong><span>{c.median}</span>
        <span>{c.delta>0?'+':''}{c.delta}</span></div>)}
    </div>}
    <div className="sg-near">{data.nearest.map(r=><a href={'#model/'+r.id+'?pick='+r.index} key={r.id}>
      <b>{r.name}<ArrowUpRight size={15}/></b><p>{r.title}</p><strong>{r.price} 万</strong></a>)}</div>
  </div>;
}

function Checklist({guide,row,pick}:Props) {
  const [done,setDone]=useState<number[]>([]);
  const checks=guide?.checks||[];
  return <div className="sg-inspect">
    <Chapter num="01" name="带着这些问题去看车"/>
    <p>{row.trims[pick]?.title}　·　已核对 {done.length} / {checks.length}</p>
    <p className="muted">按这款车的配置整理，供现场提问。勾选只在本次查看时保留，具体车况请记到对应车源的验车清单。</p>
    {checks.map((c,i)=><label key={c.label} className={done.includes(i)?'checked':''}><input type="checkbox" checked={done.includes(i)}
      onChange={e=>setDone(e.target.checked?[...done,i]:done.filter(v=>v!==i))}/><div>
        <strong>{c.label} <small>{c.proof}</small></strong><p>{c.body}</p></div></label>)}
    {!row.trims[pick]?.hasSpecs && <Supplement row={row} mode="inspect"/>}
    {!checks.length && <p>{guide===undefined?'正在整理配置…':'缺少已核实的具体版本，先核对出厂资料、维修记录和车辆识别代号。'}</p>}
  </div>;
}

export function SeriesGuide(props:Props) {
  const {row,tab,guide,media,href,pick}=props;
  if(tab==='history') return <Timeline {...props}/>;
  if(tab==='reviews') return <Reputation {...props}/>;
  if(tab==='inspect') return <Checklist key={pick} {...props}/>;
  const selected=row.trims[pick];
  const year=row.timeline.find(x=>x.year===selected?.year);
  const primary=guide?.notes[0];
  const available=selected?.hasSpecs;
  const name=titleOf(row);
  return <>
    <div className="sg-lead">
      <div>
        <div className="sg-overline">01　 /　{primary?.title||'车系导读'}</div>
        <h2>{selected?.title||name}</h2>
        {primary?<p>{primary.body}</p>:<p>{!available?'这条记录缺少可核实的版本参数。原站资料和口碑覆盖整个车系，选车前要再核对年款和出厂配置。':year?.summary||'从下方的参数和车款记录开始查看。'}</p>}
        {guide?.notes.slice(1).map(n=><p key={n.title}><b>{n.title}</b>　{n.body}</p>)}
        <div className="sg-cta">
          {selected?.year&&<a className="solid" href={href('/matches',{year:String(selected.year),variant:short(selected)})}>匹配这款车 <ArrowRight size={15}/></a>}
          {selected && <a className="link-btn" href={href('/specs',{peer:''})}>查配置表 <ArrowRight size={14}/></a>}
        </div>
      </div>
      <aside>
        <strong><Gauge size={17}/>{available?'关键参数':'原站车系资料'}</strong>
        {available?guide?.facts.slice(0,6).map(([k,v])=><div key={k}><span>{k}</span><b>{v}</b></div>):
          media?.facts.map(f=><div key={f.label}><span>{f.label}</span><b>{f.value}</b></div>)}
        {!available && !media?.facts.length&&<p>{media===undefined?'正在读取原站资料…':'当前仅有目录记录。'}</p>}
        {available && <small>按所选车款的配置表整理</small>}
      </aside>
    </div>
    {!available && <Supplement row={row}/>}
    {row.stories.length>0 && <StoryShelf rows={row.stories} small/>}
    <Chapter num="02" name={row.timeline.length>1?"年款变了什么":"年款记录"} to={row.timeline.length?href('/history'):undefined} label={'全部 '+row.timeline.length+' 个年款'}/>
    {year?<div className="sg-evolution">
      <div><b>{year.year} 款　·　{year.count} 个版本</b><p>{year.summary}</p>
        {!year.changes.length && year.labels.length>0 && <p>{year.labels.join('　/　')}</p>}
        {year.changes.map(x=><div className="sg-change" key={x}>{x}</div>)}
      </div>
      {year.upgrade?<Upgrade row={row} entry={year} href={href}/>:<div>
        <b>{row.timeline.length>1?'相邻收录年款':'配置核对'}</b>
        <div className="sg-groups">{row.timeline.filter(t=>t!==year).sort((a,b)=>Math.abs(a.year-year.year)-Math.abs(b.year-year.year)).slice(0,5).map(t=>
          <a className="line-btn" key={t.year} href={href('',{pick:String(t.pick),peer:''})}>{t.year} 款</a>)}</div>
        <p className="muted">当前年款缺少可核对价差和配置变化的版本组合。</p></div>}
    </div>:<p>{media?.facts.find(f=>f.label==='原站年款')?.value||'未收录可核实年款，可从原始车系页查阅。'}</p>}
    <Reputation {...props}/>
    <Peers {...props}/>
    <div className="sg-jump">
      <a href={href('/history')}><History size={18}/> 读年款沿革</a>
      <a href={href('/reviews')}><MessagesSquare size={18}/> 读试驾与口碑</a>
      <a href={href('/inspect')}><NotepadText size={18}/> 验车要点 {guide?.checks.length||''}</a>
    </div>
    <div className="sg-source">
      <a href={base(row)} target="_blank" rel="noreferrer">汽车之家 · 车系资料 <ArrowUpRight size={13}/></a>
      <a href={reviewUrl(row)} target="_blank" rel="noreferrer">查看原站口碑 <ArrowUpRight size={13}/></a>
      <a href={'#atlas?scope=world&q='+encodeURIComponent(row.marketBrand+' '+row.marketModel)}>查全球版本 <ArrowRight size={13}/></a>
    </div>
  </>;
}
