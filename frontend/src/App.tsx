import { useEffect, useState } from 'react';
import { Plus, UserCircle2, Search, Compass, LibraryBig, ChartNoAxesCombined, Warehouse, NotebookPen } from 'lucide-react';
import { atlas } from './atlas/api';
import type { Note, AtlasContext } from './atlas/api';
import { Discover } from './atlas/Discover';
import { China, ChinaModel } from './atlas/China';
import { Catalog, ModelPage } from './atlas/Catalog';
import { Research } from './atlas/Notebook';
import './atlas/atlas.css';
import { api } from './api';
import type { CarListing, DealReference, ListingDetailResponse, OverviewAnalytics, RouteView } from './types';
import { OverviewPage } from './pages/OverviewPage';
import { ListingsPage } from './pages/ListingsPage';
import { WatchlistPage } from './pages/WatchlistPage';
import { CandidatesPage } from './pages/CandidatesPage';
import { ReferencesPage } from './pages/ReferencesPage';
import { RejectedPage } from './pages/RejectedPage';
import { DetailDrawer } from './components/DetailDrawer';
import { CompareView } from './components/CompareView';
import { QuickAddModal } from './components/QuickAddModal';
import { ReferenceImportModal } from './components/ReferenceImportModal';
import { ResearchModal } from './components/ResearchModal';
import { XhsAccountModal } from './components/XhsAccountModal';

function parseHash(): { view: RouteView; xhs?: boolean } {
  const h = window.location.hash.replace(/^#/, '');
  if (h === 'overview') return { view: 'overview' };
  if (!h || h === 'atlas' || h.startsWith('atlas?')) return { view: 'atlas' };
  if (h.startsWith('model/')) return { view: 'model' };
  if (h === 'research') return { view: 'research' };
  if (h === 'xiaohongshu') return { view: 'references', xhs: true };
  if (h === 'listings' || h === 'car') return { view: 'listings' };
  if (h === 'watchlist') return { view: 'watchlist' };
  if (h === 'candidates' || h === 'car/candidates') return { view: 'candidates' };
  if (h === 'references' || h === 'car/references') return { view: 'references' };
  if (h === 'rejected') return { view: 'rejected' };
  return { view: 'discover' };
}

export default function App() {
  const [hash, setHash] = useState(() => window.location.hash.slice(1));
  const [notes, setNotes] = useState<Note[]>([]);
  const [researchTarget, setResearchTarget] = useState('');
  const [view, setView] = useState<RouteView>(() => parseHash().view);
  const [listingsSeries, setListingsSeries] = useState('');
  const [counts, setCounts] = useState<OverviewAnalytics['totals'] | null>(null);
  const [ocrEnabled, setOcrEnabled] = useState(false);
  const [canResearch, setCanResearch] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  // Overlays
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [activeDetail, setActiveDetail] = useState<ListingDetailResponse | null>(null);
  const [compareItems, setCompareItems] = useState<CarListing[] | null>(null);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [refModal, setRefModal] = useState<{ open: boolean; editing?: DealReference | null; suggestedName?: string }>({ open: false });
  const [showResearch, setShowResearch] = useState(false);
  const [showXhs, setShowXhs] = useState(() => Boolean(parseHash().xhs));
  const [toast, setToast] = useState('');

  function showToast(msg: string) {
    setToast(msg);
  }

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  function refreshMeta() {
    api.overview().then(r => setCounts(r.totals)).catch(() => {});
    api.references().then(r => { setOcrEnabled(r.ocr); setCanResearch(r.canResearch); }).catch(() => {});
  }

  useEffect(() => {
    refreshMeta();
  }, [refreshTick]);

  useEffect(() => {
    let active = true;
    atlas.notes().then(r => { if (active) setNotes(r.notes); }).catch(e => { if (active) showToast(e.message); });
    const onHash = (event: HashChangeEvent) => {
      const before = new URL(event.oldURL).hash.slice(1).split('?')[0].split('/');
      const after = window.location.hash.slice(1);
      setHash(after);
      const next = after.split('?')[0].split('/');
      if (before[0] !== next[0] || (['model','story'].includes(next[0]) && before[1] !== next[1])) window.scrollTo(0, 0);
      else if (next[0]==='model' && next[1]?.startsWith('cn-') && before[2]!==next[2] && window.scrollY>210)
        document.querySelector('.sg-nav')?.scrollIntoView({block:'start'});
      else if (((next[0] === 'discover' && before[2] !== next[2]) || (next[0] === 'story' && before[3] !== next[3])) && window.scrollY > 80)
        document.querySelector('.chapter-nav')?.scrollIntoView({block: 'start'});
      const parsed = parseHash();
      setView(parsed.view);
      if (parsed.xhs) setShowXhs(true);
    };
    window.addEventListener('hashchange', onHash);
    return () => { active = false; window.removeEventListener('hashchange', onHash); };
  }, []);

  function navigate(next: RouteView, extra?: { series?: string }) {
    setListingsSeries(extra?.series || '');
    window.location.hash = '#' + next;
    setView(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  async function openListing(id: string) {
    setDrawerOpen(true);
    setDrawerLoading(true);
    try {
      const res = await api.listingDetail(id);
      setActiveDetail(res);
    } catch (e: any) {
      setDrawerOpen(false);
      showToast(e.message || '打开详情失败');
    } finally {
      setDrawerLoading(false);
    }
  }

  async function handleToggleStar(item: CarListing) {
    try {
      const res = await api.star(item.id, !item.starred);
      if (activeDetail?.item.id === item.id) setActiveDetail(res);
      showToast(res.item.starred ? '已加入看车清单' : '已移出看车清单');
      setRefreshTick(t => t + 1);
    } catch (e: any) {
      showToast(e.message);
    }
  }

  const ctx: AtlasContext = {
    notes, onNote: (id, note) => setNotes(prev => [...(note ? [note] : []), ...prev.filter(n => n.id !== id)]),
    refreshTick, onToast: showToast, onOpenListing: openListing, onChanged: () => setRefreshTick(t => t+1),
    onResearch: target => { setResearchTarget(target); setShowResearch(true); }, onQuickAdd: () => setShowQuickAdd(true),
  };
  const nav = [
    { key:'discover', title:'发现', icon:Compass, views:['discover'] },
    { key:'atlas', title:'车型馆', icon:LibraryBig, views:['atlas','model'] },
    { key:'listings', title:'市场', icon:ChartNoAxesCombined, views:['listings','overview'] },
    { key:'candidates', title:'我的车库', icon:Warehouse, views:['candidates','watchlist','rejected'] },
    { key:'research', title:'研究室', icon:NotebookPen, views:['research','references'] },
  ];
  const subNav: [RouteView, string, number?][] =
    ['listings','overview'].includes(view) ? [['listings','车源库', counts?.activeListings],['overview','总览与行情']] :
    ['watchlist','candidates','rejected'].includes(view) ? [['candidates','看车清单', counts?.starredCount],['watchlist','盯车目标',counts?.watchlistCount],['rejected','淘汰池',counts?.rejectedCount]] :
    ['research','references'].includes(view) ? [['research','收藏与笔记',notes.length],['references','成交参考',counts?.referencesCount]] : [];
  const Directory = new URLSearchParams(hash.split('?')[1]).get('scope')==='world' ? Catalog : China;
  const Model = hash.startsWith('model/cn-') ? ChinaModel : ModelPage;
  const legacy = !['discover','atlas','research','model'].includes(view);

  return (
    <div className="fathom">
      <header className="mast">
        <div className="mast-inner">
          <a href="#atlas" className="wordmark" aria-label="Fathom 看车首页">
            <svg viewBox="0 0 30 24" aria-hidden="true"><path fill="currentColor" d="M8 1h22l-2.5 5.5h-22zM4.6 9H21l-2.5 5.5H2.1zM1.4 17H10l-2.6 6H0z"/></svg>
            FATHOM
          </a>
          <nav aria-label="主导航">{nav.map(n => <a key={n.key} href={'#'+n.key}
            onClick={() => { if (n.key==='listings') setListingsSeries(''); }}
            aria-current={n.views.includes(view) ? 'page' : undefined}>
            <n.icon size={18}/>{n.title}
          </a>)}</nav>
          <div className="mast-tools">
            <a href="#atlas" aria-label="搜索车型" title="搜索车型"><Search size={19}/></a>
            <button aria-label="小红书账号" title="小红书账号" onClick={() => setShowXhs(true)}><UserCircle2 size={20}/></button>
            <button className="add-clue" onClick={ctx.onQuickAdd}><Plus size={15}/> 录入车源</button>
          </div>
        </div>
      </header>
      {subNav.length > 0 && <nav className="sub-nav" aria-label="分区导航">
        {subNav.map(([key,label,badge]) => <a key={key} href={'#'+key} aria-current={view===key?'page':undefined}>
          {label} {badge ? <span>{badge}</span> : null}
        </a>)}
      </nav>}
      <main className={legacy ? 'legacy max-w-[1380px] mx-auto px-4 md:px-7 py-5 md:py-7' : 'atlas'}>
          {view === 'discover' && <Discover ctx={ctx} hash={hash}/>}
          {view === 'atlas' && <Directory hash={hash} onFilter={next => {
            window.history.replaceState(null, '', '#' + next);
            setHash(next);
          }}/>}
          {view === 'model' && <Model key={hash.split('?')[0].split('/')[1]} hash={hash} ctx={ctx}/>}
          {view === 'research' && <Research ctx={ctx}/>}
          {view === 'overview' && (
            <OverviewPage
              onNavigate={navigate}
              onOpenListing={openListing}
              onToast={showToast}
              refreshTick={refreshTick}
            />
          )}
          {view === 'listings' && (
            <ListingsPage
              initialSeries={listingsSeries}
              onOpenListing={openListing}
              onToggleStar={handleToggleStar}
              onToast={showToast}
              refreshTick={refreshTick}
            />
          )}
          {view === 'watchlist' && (
            <WatchlistPage
              onNavigate={navigate}
              onToast={showToast}
              onDataChanged={() => setRefreshTick(t => t + 1)}
            />
          )}
          {view === 'candidates' && (
            <CandidatesPage
              onOpenListing={openListing}
              onToggleStar={handleToggleStar}
              onCompare={setCompareItems}
              onToast={showToast}
              refreshTick={refreshTick}
            />
          )}
          {view === 'references' && (
            <ReferencesPage
              onImport={editing => setRefModal({ open: true, editing })}
              onResearch={() => ctx.onResearch('')}
              onToast={showToast}
              refreshTick={refreshTick}
            />
          )}
          {view === 'rejected' && (
            <RejectedPage
              onOpenListing={openListing}
              onRestored={() => setRefreshTick(t => t + 1)}
              onToast={showToast}
              refreshTick={refreshTick}
            />
          )}
      </main>

      {/* Overlays */}
      {drawerOpen && (
        <DetailDrawer
          detail={activeDetail}
          loading={drawerLoading}
          onClose={() => { setDrawerOpen(false); setActiveDetail(null); }}
          onChange={next => {
            setActiveDetail(next);
            setRefreshTick(t => t + 1);
          }}
          onAddReference={suggestedName => {
            setRefModal({ open: true, suggestedName });
          }}
          onToast={showToast}
        />
      )}

      {compareItems && (
        <CompareView
          items={compareItems}
          onClose={() => setCompareItems(null)}
          onOpenDetail={openListing}
        />
      )}

      {showQuickAdd && (
        <QuickAddModal
          ocrEnabled={ocrEnabled}
          onClose={() => setShowQuickAdd(false)}
          onImported={detail => {
            setShowQuickAdd(false);
            setActiveDetail(detail);
            setDrawerOpen(true);
            setRefreshTick(t => t + 1);
          }}
          onToast={showToast}
        />
      )}

      {refModal.open && (
        <ReferenceImportModal
          ocrEnabled={ocrEnabled}
          editing={refModal.editing}
          initialName={refModal.suggestedName}
          onClose={() => setRefModal({ open: false })}
          onSaved={(_rows, msg) => {
            setRefModal({ open: false });
            showToast(msg);
            setRefreshTick(t => t + 1);
          }}
        />
      )}

      {showResearch && (
        <ResearchModal
          canResearch={canResearch}
          initialTarget={researchTarget}
          onClose={() => setShowResearch(false)}
          onToast={showToast}
        />
      )}

      {showXhs && (
        <XhsAccountModal
          onClose={() => {
            setShowXhs(false);
            if (window.location.hash === '#xiaohongshu') {
              window.history.replaceState(null, '', '#references');
            }
          }}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="fixed top-5 right-5 z-[70] max-w-sm rounded-xl bg-[#0f1f33] text-white text-xs font-medium px-4 py-2.5 shadow-lg border border-slate-700 animate-modal-in"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
