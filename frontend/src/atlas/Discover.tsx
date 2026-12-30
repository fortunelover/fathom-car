import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Expand, SlidersHorizontal, X } from 'lucide-react';
import { storyLink } from './stories';
import type { ArchiveItem, Story, Variant } from './stories';
import { LibraryHome } from './Shelf';
import { atlas } from './api';
import type { AtlasContext } from './api';
import { Notebook } from './Notebook';
import { Matches } from './Matches';

const sections = [
  ['specs', '版本配置'], ['compare', '动力对比'], ['history', '年款历史'],
  ['reviews', '试驾与口碑'], ['ownership', '养护与验车'], ['market', '匹配车源'],
];
const variantName = (v:Variant) => v.name.replace(/^(?:s|x)Drive/i,'');
const headline = (s:Story) => s.name+' '+s.code;

function Sources({ story, ids }: { story:Story; ids:string[] }) {
  const rows = ids.map(k=>story.sources[k]);
  return <div className="source-row">{rows.map(r =>
    <a key={r.label+r.url} href={r.url} target="_blank" rel="noopener noreferrer">{r.label}<ArrowUpRight size={11}/></a>)}</div>;
}

function Gallery({story}:{story:Story}) {
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const photos = story.photos;
  const image = photos[index];
  const shift = (n: number) => setIndex(i => (i + n + photos.length) % photos.length);
  const controls = <div className="gallery-controls">
    {photos.length > 1 && <><button aria-label="上一张" onClick={() => shift(-1)}><ChevronLeft size={16}/></button>
    <span>0{index+1} <i>/</i> 0{photos.length}</span>
    <button aria-label="下一张" onClick={() => shift(1)}><ChevronRight size={16}/></button></>}
    <button aria-label={expanded ? '关闭大图' : '查看大图'} onClick={() => setExpanded(!expanded)}>{expanded ? <X size={16}/> : <Expand size={15}/>}</button>
  </div>;
  return <div className={'feature story-'+story.id+' photo-'+index}>
    {image && <img className="cover-photo" key={image.src} src={image.src} fetchPriority="high" alt={image.alt}/>}
    <div className="feature-inner">
      <div className="feature-caption">
        <div className="feature-rubric"><span/> <a href="#discover">车型知识库</a> <i/> {story.brand}</div>
        <h1>{story.name}</h1>
        <div className="hero-meta">{story.code} <span/> {story.from} – {story.to}</div>
        <div className="hero-strap">{story.subtitle}</div>
      </div>
      {image && <div className="photo-footer">
        <a href={image.url} rel="noopener noreferrer" target="_blank" title={image.credit}>{image.credit.split(' · ')[0]}　/　{image.label} <ArrowUpRight size={11}/></a>
        {!expanded && controls}
      </div>}
    </div>
    {expanded && <dialog className="lightbox" ref={el => { if (el && !el.open) el.showModal(); }}
      onCancel={() => setExpanded(false)} onKeyDown={e => {
        if (e.key === 'ArrowLeft') shift(-1);
        if (e.key === 'ArrowRight') shift(1);
      }}>
      <img src={image.src} alt={image.alt}/>
      <div className="line-up"><span>{image.label}　{image.credit}</span>{controls}</div>
    </dialog>}
  </div>;
}

function Specs({ story, variant: v }: { story:Story; variant: Variant }) {
  return <div className="specs">
    <div className="spec-top line-up wrap">
      <div><h2>{v.name} <span>{v.displacement}　{v.layout}</span></h2></div>
      <a className="link-btn" href={storyLink(story.id,v.id, 'compare')}><SlidersHorizontal size={15}/> 对比所有版本</a>
    </div>
    <dl className="figures">
      {[
        ['最大功率', v.ps, 'PS'], ['峰值扭矩', v.torque, 'N·m'], ['变速箱', v.gearbox, ''], ['0–100 km/h', v.zeroTo100, '秒'],
      ].map(([key,value,unit]) => <div key={key}><dt>{key}</dt><dd>{value??'—'}<small>{value!=null && unit}</small></dd></div>)}
    </dl>
    <p className="minor">{v.specYear} 年{story.specMarket || '中国大陆'}规格 · {v.engine} · <span className="whitespace-nowrap">收录年份 {v.years}</span></p>
    <article className="editor-note">
      <h3>{v.headline}</h3><p>{v.description}</p><Sources story={story} ids={v.sources}/>
    </article>
    <div className="chapter-title"><div className="kicker">CHINA EDITIONS</div><h2>中国大陆年款与配置</h2></div>
    {v.trims.length ? <div className="trims">
      {v.trims.map((t,i) => <article id={'reading-'+i} key={t.name + t.year}>
        <div className="line-up wrap"><h3>{t.year} 款　{t.name}</h3>{t.priceWan!=null && <span>原指导价 <b>{t.priceWan.toFixed(2)}</b> 万</span>}</div>
        <p>{t.note}</p><Sources story={story} ids={t.sources}/>
      </article>)}
    </div> : <p>暂未查到该版本在中国大陆官方上市的资料。请按车辆实际销售地区核对配置。</p>}
    <a href={storyLink(story.id,v.id,'market')} className="solid">找 {v.name} 车源 <ArrowRight size={16}/></a>
  </div>;
}

function TrimCompare({story, variant}:{story:Story; variant:Variant}) {
  const [choices,setChoices]=useState<Story[]>([story]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const ac=new AbortController();
    setLoading(true);
    atlas.stories(ac.signal)
      .then(res=>Promise.all(res.stories.filter(r=>r.id!==story.id).map(r=>atlas.story(r.id,ac.signal))))
      .then(rows=>{if (!ac.signal.aborted) setChoices([story,...rows.map(r=>r.story)]);})
      .catch(()=>{if (!ac.signal.aborted) setError('其他专题暂时无法读取，仍可对照本代年款。');})
      .finally(()=>{if (!ac.signal.aborted) setLoading(false);});
    return ()=>ac.abort();
  },[story]);
  const options=choices.flatMap(book=>book.variants.flatMap(v=>v.trims.map(t=>({v,t,book}))));
  const first=Math.max(0,options.findIndex(o=>o.v.id===variant.id && o.book===story));
  const [pair,setPair]=useState([first,(first+1)%Math.max(1,options.length)]);
  if (options.length<2) return null;
  const [a,b]=pair.map(i=>options[i].t.priceWan);
  return <div>
    <div className="chapter-title line-up wrap"><h3>国内年款对照</h3>
      {a!=null && b!=null && <span className="minor">原指导价相差 <b>{Math.abs(a-b).toFixed(2)} 万元</b></span>}
    </div>
    <p className="muted">{error || (loading?'正在读取其他专题…':'可跨代、跨车系对比。指导价为当年新车价格，技术参数按各自标注的市场和规格年展示。')}</p>
    <div className="trim-pair">
      {pair.map((which,index)=>{
        const {v,t,book}=options[which];
        return <article key={index}>
          <select aria-label={index ? '右侧年款' : '左侧年款'} value={which} onChange={e=>setPair(pair.map((num,i)=>i===index ? Number(e.target.value) : num))}>
            {choices.map(choice=><optgroup key={choice.id} label={headline(choice)}>
              {options.map((o,i)=>o.book===choice && <option key={i} disabled={i===pair[1-index]} value={i}>{o.book.code} · {o.t.year} 款 · {o.t.name.includes(o.v.name)?'':o.v.name+' '}{o.t.name}</option>)}
            </optgroup>)}
          </select>
          <div className="line-up wrap"><a href={storyLink(book.id,v.id)}><b>{headline(book)} · {v.name} ↗</b></a>{t.priceWan!=null && <span>原指导价 {t.priceWan.toFixed(2)} 万</span>}</div>
          <p>{t.note}</p><Sources story={book} ids={t.sources}/>
          <div className="pair-specs"><div className="minor">{v.specYear} 年{book.specMarket || '中国大陆'}规格</div>
            <p>{[v.engine,v.layout,v.gearbox,v.ps!=null?v.ps+' PS':'',v.torque!=null?v.torque+' N·m':''].filter(Boolean).join(' · ')}</p>
            <Sources story={book} ids={v.sources}/>
          </div>
          <a className="link-btn" href={storyLink(book.id,v.id,'market')}>找同动力车源 <ArrowRight size={14}/></a>
        </article>;
      })}
    </div>
  </div>;
}

function Compare({ story, variant }: { story:Story; variant: Variant }) {
  const [group, setGroup] = useState('');
  const engines=[...new Set(story.variants.map(v=>v.engine))];
  const rows=story.variants.filter(v=>!group || group===v.engine);
  const years=Array.from({length:story.to-story.from+1},(_,i)=>story.from+i);
  const dates=rows.map(v=>v.years.match(/(?:19|20)\d\d/g)?.map(Number) || []);
  const grid={gridTemplateColumns:'repeat('+years.length+',minmax(0,1fr))'};
  return <div>
    <div className="line-up wrap"><h2>{story.code} · {story.variants.length} 种动力</h2>
      <select value={group} aria-label="选择发动机" onChange={e => setGroup(e.target.value)}>
        <option value="">所有发动机</option>{engines.map(n => <option key={n}>{n}</option>)}
      </select></div>
    <p className="muted">按所列年份的{story.specMarket || '中国大陆'}规格比较。点击车款查看配置与来源。缺失或口径不同的数据以横线表示。</p>
    <div className="scroll-table"><table>
      <thead><tr>{['车款','规格年','发动机','排量','变速箱','功率 / PS','扭矩 / N·m','零百 / 秒'].map(t => <th key={t}>{t}</th>)}</tr></thead>
      <tbody>{rows.map(v =>
        <tr key={v.id} className={v.id === variant.id ? 'selected' : ''}>
          <td><a href={storyLink(story.id,v.id)}>{v.name} ↗</a></td><td>{v.specYear}</td><td>{v.engine}</td><td>{v.displacement}</td>
          <td>{v.gearbox}</td><td>{v.ps??'—'}</td><td>{v.torque??'—'}</td><td>{v.zeroTo100??'—'}</td>
        </tr>)}</tbody>
    </table></div>
    <TrimCompare story={story} variant={variant}/>
    <div className="chapter-title"><h3>{story.specMarket ? '欧洲市场版本时间线' : '专题收录年份'}</h3></div>
    <div className="timeline">
      <div style={grid}>{years.map(y => <span key={y}>{y}</span>)}</div>
      {rows.map((v,i) => {
        const start = Math.max(story.from, dates[i][0]);
        const end = Math.min(story.to, dates[i].at(-1)??start);
        if (!start || end<start) return null;
        return <div key={v.id} style={grid}>
          <a title={v.name+' '+v.years} className={v.id === variant.id ? 'selected' : ''} style={{gridColumn: (start-story.from+1) + ' / ' + (end-story.from+2)}} href={storyLink(story.id,v.id)}>{variantName(v)}</a>
        </div>;
      })}
    </div>
  </div>;
}

function Reading({ story, rows, history = false }: { story:Story; rows: ArchiveItem[]; history?: boolean }) {
  return <div className={history ? 'chronology' : 'articles'}>
    {rows.map((r,i) => {
      const pic = story.photos.length>1 ? story.photos[(i+story.photos.length-1)%story.photos.length] : null;
      return <article key={r.title} id={'reading-'+i} className={!history && !pic?'text-review':''}>
        {history ? <strong>{r.label}</strong> : pic ? <img loading="lazy" src={pic.src} alt={pic.alt}/> : <span>0{i+1}</span>}
        <div>{!history && <div className="kicker">{r.label}</div>}
          <h3>{r.title}</h3><p>{r.body}</p><Sources story={story} ids={r.sources}/>
        </div>
      </article>;
    })}
  </div>;
}

function Dossier({story,ctx,hash}:{story:Story;ctx:AtlasContext;hash:string}) {
  const [route,params]=hash.split('?');
  const [, , version, chapter, previous] = route.split('/');
  const tab = sections.find(([id]) => id === chapter)?.[0] ?? 'specs';
  const all = tab === 'market' && version === 'all';
  const badge = (all ? previous : version)?.replace(/^sdrive\s*/i, '').toLowerCase();
  const v = story.variants.find(o => o.id === badge) ?? story.variants.find(o=>o.id===story.defaultVariant) ?? story.variants[0];
  const target = headline(story) + (all ? '' : ' '+v.name);
  const [visitedMarket, setVisitedMarket] = useState(false);
  useEffect(() => { if (tab === 'market') setVisitedMarket(true); }, [tab]);
  useEffect(()=>{
    const marker=new URLSearchParams(params).get('read');
    if (marker==null) return;
    const node=document.getElementById('reading-'+marker);
    if (!node) return;
    node.classList.add('reading-hit');
    node.scrollIntoView({block:'center'});
    return ()=>node.classList.remove('reading-hit');
  },[params,tab,v.id]);
  return <>
    <Gallery story={story}/>
    <nav className="chapter-nav">
      <div className="chapter-wrap">
        <div className="chapter-links">
          {sections.map(([id,title]) => <a key={id} aria-current={id===tab ? 'page' : undefined} className={id==='market'?'to-market':''}
            href={all && id === 'market' ? '#' + hash : storyLink(story.id,v.id,id)}>{title} {id==='market' && <ArrowRight size={16}/>}</a>)}
        </div>
        <Notebook ctx={ctx} id={story.id==='e89'?'bmw-e89':'story-'+story.id} title={headline(story)} target={target.replace('BMW', '宝马')}/>
      </div>
    </nav>
    <div className="book-page dossier">
      {['specs','market'].includes(tab) && <div className="variants">
        {story.variants.map(m => <a key={m.id} href={storyLink(story.id,m.id,tab)} aria-current={m.id === v.id && !all ? 'true' : undefined}>
          <strong>{variantName(m)}</strong><span>{m.engine}</span>
        </a>)}
      </div>}
      {tab==='specs' && <Specs story={story} variant={v}/>}
      {tab==='compare' && <Compare story={story} variant={v}/>}
      {tab==='history' && <><h2>{headline(story)} 的年款沿革</h2><p className="lead">{story.intro}</p><Reading story={story} history rows={story.history}/></>}
      {tab==='reviews' && <><h2>开起来怎样，长期相处又如何？</h2><Reading story={story} rows={story.reviews}/></>}
      {tab==='ownership' && <><h2>带去看车现场的 {story.ownership.length} 个问题</h2><Reading story={story} rows={story.ownership}/></>}
      {(visitedMarket || tab === 'market') && <div hidden={tab !== 'market'}>
        <label className="all-switch"><input type="checkbox" checked={all} onChange={e => {
          window.location.hash = e.target.checked ? storyLink(story.id,'all','market') + '/' + v.id : storyLink(story.id,v.id,'market');
        }}/> 同时查看 {story.code} 全部动力版本</label>
        <Matches ctx={ctx} initialQuery={params} title={target} filter={{storyId:story.id,brand:story.brand,model:story.model,generation:story.code,from:story.from,to:story.to,variant:all?'':v.id}}/>
      </div>}
      <details className="source-index"><summary>查阅全部资料 · {Object.keys(story.sources).length} 条</summary>
        <Sources story={story} ids={Object.keys(story.sources)}/>
        {story.photos.map(p=><p key={p.src} className="minor"><a href={p.url} target="_blank" rel="noreferrer">{p.label} · {p.credit} ↗</a> {p.license && <a href={p.license} target="_blank" rel="noreferrer">查看授权</a>}</p>)}
      </details>
      <div className="book-footer"><a href="#discover">返回车型知识库</a>
        {story.model==='Z4' && <a href={storyLink(story.id==='e89'?'g29':'e89')}>对读 {story.id==='e89'?'G29':'E89'} ↗</a>}
        <a href={'#atlas?q='+encodeURIComponent(story.model)}>查同车系 <ArrowRight size={15}/></a></div>
    </div>
  </>;
}

function Reader({ctx, hash, id}: {ctx:AtlasContext; hash:string; id:string}) {
  const [story,setStory]=useState<Story|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const ac=new AbortController();
    atlas.story(id,ac.signal).then(r=>{if (!ac.signal.aborted) setStory(r.story);})
      .catch(e=>{if (!ac.signal.aborted) setError(e.message);});
    return ()=>ac.abort();
  },[id]);
  if (!story) return <div className="book-page"><p>{error || '正在打开档案…'}</p><a className="link-btn" href="#discover">返回知识库</a></div>;
  return <Dossier story={story} ctx={ctx} hash={hash}/>;
}

export function Discover({ctx, hash}: {ctx: AtlasContext; hash: string}) {
  const route=hash.replace(/^discover\//,'story/e89/');
  if (!route.startsWith('story/')) return <LibraryHome tick={ctx.refreshTick}/>;
  const id=route.split('?')[0].split('/')[1];
  return <Reader key={id} ctx={ctx} hash={route} id={id}/>;
}
