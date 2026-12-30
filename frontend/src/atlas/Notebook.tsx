import { useState } from 'react';
import { ArrowRight, Bookmark, Check, NotebookPen, PencilLine, X } from 'lucide-react';
import { shortDate } from '../constants';
import { atlas, modelHref } from './api';
import type { AtlasContext } from './api';

type Props = { ctx: AtlasContext; id: string; title: string; target?: string };

export function Notebook({ ctx, id, title, target }: Props) {
  const current = ctx.notes.find(n => n.id === id);
  const [draft, setDraft] = useState<{ text: string; revision: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const favorite = current?.favorite ?? false;
  async function save(pin: boolean, note: string, revision: number) {
    setBusy(true);
    try {
      const result = await atlas.save({ id, title, favorite: pin, note, revision });
      ctx.onNote(id, result.note);
      setDraft(null);
      ctx.onToast(pin !== favorite ? (pin ? '已收藏到研究室' : '已取消车型收藏') : '笔记已保存');
    } catch (error) {
      ctx.onToast((error as Error).message);
    } finally { setBusy(false); }
  }
  return <>
    <div className="notebook">
      <button className="circle-btn" type="button" aria-label={favorite ? '取消车型收藏' : '收藏车型'} title={favorite ? '取消车型收藏' : '收藏车型'}
        aria-pressed={favorite} disabled={busy || !!draft} onClick={() => save(!favorite, current?.note || '', current?.revision || 0)}>
        <Bookmark size={17} fill={favorite ? 'currentColor' : 'none'}/>
      </button>
      <button className="circle-btn" aria-label="研究笔记" title="研究笔记" onClick={() => setDraft({ text: current?.note ?? '', revision: current?.revision ?? 0 })}>
        <NotebookPen size={17}/>
      </button>
    </div>
    {draft && <dialog className="note-dialog" ref={el => { if (el && !el.open) el.showModal(); }} onCancel={e => { e.preventDefault(); if (!busy) setDraft(null); }}>
      <div className="line-up"><div className="kicker">研究笔记</div><button aria-label="关闭笔记" disabled={busy} onClick={() => setDraft(null)}><X size={20}/></button></div>
      <h2>{title}</h2>
      <textarea autoFocus maxLength={12000} rows={8} aria-label="笔记内容" placeholder="记录心仪的版本、看车心得、待核实的配置或资料链接…" value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })}/>
      <div className="line-up"><button className="link-btn" disabled={busy} onClick={() => { if (!draft.text.trim() || draft.text === current?.note || window.confirm('还有未保存的笔记，离开并调研？')) { setDraft(null); ctx.onResearch(target || title); } }}>调研同款成交价 <ArrowRight size={15}/></button>
      <button className="solid" disabled={busy} onClick={() => save(favorite, draft.text, draft.revision)}><Check size={16}/> 保存笔记</button></div>
    </dialog>}
  </>;
}

export function Research({ctx}: {ctx: AtlasContext}) {
  return <div className="book-page">
    <div className="line-up wrap">
      <div><div className="kicker">MY COLLECTION</div><h1>车型收藏与笔记</h1></div>
      <button className="solid" onClick={() => ctx.onResearch('')}><PencilLine size={16}/> 调研成交价</button>
    </div>
    <div className="notes-grid">
      {ctx.notes.map(r => <article key={r.id}>
        <div className="line-up"><span className="micro">{shortDate(r.modified)}</span><Notebook ctx={ctx} id={r.id} title={r.title}/></div>
        <a href={modelHref(r.id)}>{r.title} <ArrowRight size={18}/></a>
        <p>{r.note || '还没有笔记'}</p>
      </article>)}
    </div>
    {!ctx.notes.length && <div className="empty-paper"><Bookmark size={28}/><h2>从感兴趣的车型开始</h2><p>在车型档案中收藏或写笔记，之后就能从这里继续研究。</p>
      <a className="line-btn" href="#atlas">浏览车型馆 <ArrowRight size={15}/></a></div>}
  </div>;
}
