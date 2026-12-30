import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react';
import { atlas } from './api';
import type { StoryCard } from './stories';
import { storyLink } from './stories';

export function StoryShelf({ rows, small = false }: {rows:StoryCard[]; small?:boolean}) {
  if (!rows.length) return null;
  return <div className={'story-shelf'+(small?' small-shelf':'')}>
    {rows.map(s => {
      const href = storyLink(s.id,s.hit?.variant,s.hit?.topic,s.hit?.index);
      return <article key={s.id}>
        <a href={href} className="story-thumb">
          {s.cover && <img src={s.cover.src} alt={s.cover.alt}/>}
          <span>{s.code}</span>
        </a>
        <div className="story-copy">
          <a href={href}><div className="minor">{s.from} – {s.to}　/　{s.variants} 种动力</div>
          <h3>{s.name} <ArrowUpRight size={16}/></h3>
          {s.hit ? <p className="hit">{s.hit.title}</p> : <p>{s.subtitle}</p>}</a>
          {!!s.more?.length && <details className="more-hits"><summary>另有 {s.more.length} 条相关内容</summary>
            {s.more.map((r,i)=><a key={i} href={storyLink(s.id,r.variant,r.topic,r.index)}>{r.title} ↗</a>)}
          </details>}
          <div className="shelf-links"><a href={storyLink(s.id,'','compare')}>{s.trims} 款配置</a>
          <a href={storyLink(s.id,'all','market')}>{s.count==null ? '匹配车源' : s.count ? '本地 '+s.count+' 台' : '去找车'} <ArrowRight size={12}/></a></div>
        </div>
      </article>;
    })}
  </div>;
}

export function LibraryHome({tick}:{tick:number}) {
  const [rows,setRows]=useState<StoryCard[]>([]);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState(0);
  useEffect(()=>{
    const ac=new AbortController();
    atlas.stories(ac.signal).then(r=>{if (!ac.signal.aborted) { setRows(r.stories);setError(''); }})
      .catch(e=>{if (!ac.signal.aborted) setError(e.message)});
    return ()=>ac.abort();
  },[tick]);
  if (!rows.length) return <div className="book-page"><p>{error || '正在打开车型知识库…'}</p><a className="link-btn" href="#atlas">浏览基础目录</a></div>;
  const featured=rows[selected] || rows[0];
  return <>
    <div className={'feature home-feature story-'+featured.id}>
      {featured.cover && <img key={featured.id} src={featured.cover.src} alt={featured.cover.alt} className="cover-photo" fetchPriority="high"/>}
      <div className="feature-inner">
        <div className="feature-rubric"><span/> 车型知识库 <i/> {featured.code}　/　{featured.from} – {featured.to}</div>
        <h1><a href={storyLink(featured.id)}>{featured.name}</a></h1>
        <div className="hero-strap">{featured.subtitle}</div>
        <div className="home-actions">
          <a className="solid" href={storyLink(featured.id)}>阅读档案 <ArrowRight size={16}/></a>
          <a className="link-btn" href={storyLink(featured.id,'all','market')}>匹配车源 <ArrowUpRight size={15}/></a>
        </div>
        <div className="photo-footer">
          <div className="issue-picker">{rows.map((s,i)=><button key={s.id} aria-pressed={selected===i} onClick={()=>setSelected(i)} aria-label={'切换到 '+s.name+' '+s.code}>{s.code}</button>)}</div>
          {featured.cover && <a href={featured.cover.url} target="_blank" rel="noreferrer">{featured.cover.credit.split(' · ')[0]} <ArrowUpRight size={12}/></a>}
        </div>
      </div>
    </div>
    <div className="book-page knowledge-home">
      <div className="line-up wrap">
        <div><div className="kicker">FIELD GUIDES</div><h2>精选世代专题</h2></div>
        <form role="search" onSubmit={e=>{e.preventDefault();window.location.hash='#atlas?q='+encodeURIComponent(query.trim())}}>
          <Search size={18}/><input type="search" maxLength={120} aria-label="搜索知识库" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜车系、发动机或配置，如 N52、双擎"/><button aria-label="搜索"><ArrowRight size={17}/></button>
        </form>
      </div>
      <StoryShelf rows={rows}/>
      <div className="line-up wrap"><p className="minor">精选 {rows.length} 篇人工整理的专题，收录 {rows.reduce((n,s)=>n+s.trims,0)} 款国内配置。台数来自本地车库。</p>
        <a href="#atlas" className="link-btn">浏览所有车系专题 <ArrowRight size={16}/></a>
      </div>
      <div className="chapter-title"><div className="kicker">READING LIST</div><h2>试驾与口碑精选</h2></div>
      <div className="reading-list">
        {rows.map(s=><a href={storyLink(s.id,'','reviews',0)} key={s.id}>
          <b>{s.code}</b><div><h3>{s.name}　·　{s.reading.title}</h3><p>{s.reading.body}</p></div><ArrowUpRight size={17}/>
        </a>)}
      </div>
    </div>
  </>;
}
