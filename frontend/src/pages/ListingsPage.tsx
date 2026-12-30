import { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  DownloadCloud,
  RotateCcw,
} from 'lucide-react';
import { api } from '../api';
import type { CarListing, ListingsQueryResult } from '../types';
import { CITY_CHOICES } from '../constants';
import { ListingCard } from '../components/ListingCard';

interface Props {
  initialSeries?: string;
  onOpenListing: (id: string) => void;
  onToggleStar: (item: CarListing) => void;
  onToast: (msg: string) => void;
  refreshTick: number;
}

export function ListingsPage({ initialSeries = '', onOpenListing, onToggleStar, onToast, refreshTick }: Props) {
  // Warehouse filters
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [series, setSeries] = useState(initialSeries);
  const [maxPrice, setMaxPrice] = useState('');
  const [maxKm, setMaxKm] = useState('');
  const [minYear, setMinYear] = useState('');
  const [sort, setSort] = useState('newest');
  const [hideRejected, setHideRejected] = useState(true);
  const [priceDropOnly, setPriceDropOnly] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<ListingsQueryResult | null>(null);
  const [loading, setLoading] = useState(true);

  // Live Guazi sync bar
  const [syncCity, setSyncCity] = useState('sz');
  const [syncQuery, setSyncQuery] = useState('');
  const [syncPage, setSyncPage] = useState(1);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (initialSeries) setSeries(initialSeries);
  }, [initialSeries]);

  async function loadWarehouse() {
    setLoading(true);
    try {
      const data = await api.listings({
        q,
        city,
        series,
        maxPrice,
        maxKm,
        minYear,
        sort,
        hideRejected,
        priceDropOnly,
        localOnly,
        verifiedOnly,
        page,
        pageSize: 12,
      });
      setResult(data);
    } catch (e: any) {
      onToast(e.message || '读取车库失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWarehouse();
  }, [city, series, sort, hideRejected, priceDropOnly, localOnly, verifiedOnly, page, refreshTick]);

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    loadWarehouse();
  }

  function resetFilters() {
    setQ('');
    setCity('');
    setSeries('');
    setMaxPrice('');
    setMaxKm('');
    setMinYear('');
    setSort('newest');
    setPriceDropOnly(false);
    setLocalOnly(false);
    setVerifiedOnly(false);
    setHideRejected(true);
    setPage(1);
  }

  async function handleSyncGuazi(e: React.FormEvent) {
    e.preventDefault();
    setSyncing(true);
    try {
      const res = await api.syncGuaziCatalog({
        city: syncCity,
        q: syncQuery.trim() || undefined,
        page: syncPage,
        refresh: true,
      });
      onToast(`已同步「${res.rows.scope}」：拉取 ${res.synced.total} 台，新增 ${res.synced.added} 台，降价 ${res.synced.dropped} 台`);
      setPage(1);
      await loadWarehouse();
    } catch (err: any) {
      onToast(err.message || '拉取瓜子失败');
    } finally {
      setSyncing(false);
    }
  }

  const years = Array.from({ length: 18 }, (_, i) => new Date().getFullYear() - i);

  return (
    <div className="space-y-5">
      {/* Title */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">车源库</h1>
          <p className="text-sm text-slate-500 mt-1">
            共 <b className="text-slate-800 tabular-nums">{result?.total ?? '—'}</b> 台匹配车源 · 记录在库天数与历次报价
          </p>
        </div>
      </div>

      {/* Live Guazi multi-city sync bar */}
      <form
        onSubmit={handleSyncGuazi}
        className="bg-gradient-to-r from-[#0f294a] to-[#1a4d8f] rounded-2xl p-4 text-white flex flex-wrap items-center gap-3 shadow-sm"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-blue-100 shrink-0">
          <DownloadCloud className="w-4 h-4 text-blue-300" />
          在线拉取瓜子入库
        </div>
        <select
          value={syncCity}
          onChange={e => setSyncCity(e.target.value)}
          className="rounded-xl bg-white/15 border border-white/25 text-white text-xs px-3 py-2 focus:outline-none focus:bg-white/20"
        >
          {CITY_CHOICES.map(c => (
            <option key={c.code} value={c.code} className="text-slate-900">
              {c.label}站
            </option>
          ))}
        </select>
        <input
          value={syncQuery}
          onChange={e => setSyncQuery(e.target.value)}
          placeholder="输入品牌或车系，如 汉兰达 2.0T（留空拉城市首页）"
          className="flex-1 min-w-[200px] rounded-xl bg-white/12 border border-white/25 text-white placeholder:text-blue-200/70 text-xs px-3.5 py-2 focus:outline-none focus:bg-white/20"
        />
        <select
          value={syncPage}
          onChange={e => setSyncPage(Number(e.target.value))}
          className="rounded-xl bg-white/15 border border-white/25 text-white text-xs px-2.5 py-2 focus:outline-none"
        >
          <option value={1} className="text-slate-900">第 1 页</option>
          <option value={2} className="text-slate-900">第 2 页</option>
          <option value={3} className="text-slate-900">第 3 页</option>
        </select>
        <button
          type="submit"
          disabled={syncing}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-[#164798] text-xs font-bold hover:bg-blue-50 disabled:opacity-70 transition shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? '拉取中…' : '拉取并入库'}
        </button>
      </form>

      {/* Filter Card */}
      <form onSubmit={handleFilterSubmit} className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
        <div className="flex flex-wrap gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="搜车型、配置、城市、车商…"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#1d5bbf]"
            />
          </div>
          <select value={city} onChange={e => { setCity(e.target.value); setPage(1); }} className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white">
            <option value="">全部城市</option>
            {(result?.facets.cities || []).map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={series} onChange={e => { setSeries(e.target.value); setPage(1); }} className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white max-w-[180px]">
            <option value="">全部车系</option>
            {(result?.facets.series || []).map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <input
            type="number"
            step="0.5"
            min="0"
            value={maxPrice}
            onChange={e => setMaxPrice(e.target.value)}
            placeholder="预算≤万"
            className="w-24 rounded-xl border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
          />
          <input
            type="number"
            step="0.5"
            min="0"
            value={maxKm}
            onChange={e => setMaxKm(e.target.value)}
            placeholder="里程≤万km"
            className="w-28 rounded-xl border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
          />
          <select value={minYear} onChange={e => { setMinYear(e.target.value); setPage(1); }} className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white">
            <option value="">上牌年份</option>
            {years.map(y => <option key={y} value={y}>{y}年+</option>)}
          </select>
          <select value={sort} onChange={e => { setSort(e.target.value); setPage(1); }} className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white font-medium">
            <option value="newest">最新采集</option>
            <option value="price_asc">价格从低到高</option>
            <option value="price_desc">价格从高到低</option>
            <option value="deviation_asc">低于中位价优先</option>
            <option value="drop_desc">降价幅度最大</option>
            <option value="mileage_asc">里程最少</option>
            <option value="year_desc">上牌最新</option>
            <option value="days_desc">挂牌最久</option>
          </select>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798]">
            筛选
          </button>
          <button type="button" onClick={resetFilters} className="px-2.5 py-2 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50" title="重置筛选">
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Quick toggle chips */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {[
            { label: '仅看降价车', active: priceDropOnly, toggle: () => { setPriceDropOnly(v => !v); setPage(1); } },
            { label: '仅看本地车', active: localOnly, toggle: () => { setLocalOnly(v => !v); setPage(1); } },
            { label: '仅看已核详情', active: verifiedOnly, toggle: () => { setVerifiedOnly(v => !v); setPage(1); } },
            { label: '隐藏已淘汰', active: hideRejected, toggle: () => { setHideRejected(v => !v); setPage(1); } },
          ].map(chip => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.toggle}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                chip.active
                  ? 'bg-blue-50 border-blue-300 text-[#1d5bbf]'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </form>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-pulse">
              <div className="aspect-[16/10] bg-slate-200" />
              <div className="p-3.5 space-y-2.5">
                <div className="h-4 bg-slate-200 rounded w-4/5" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
                <div className="h-6 bg-slate-200 rounded w-1/3 mt-3" />
              </div>
            </div>
          ))}
        </div>
      ) : !result?.items.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-16 text-center text-slate-500 space-y-2">
          <Search className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="font-semibold text-slate-800">没有符合条件的车源</div>
          <p className="text-xs text-slate-400">可尝试放宽预算/里程，或在上方直接从瓜子多城市站拉取新样本</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {result.items.map(item => (
              <ListingCard
                key={item.id}
                item={item}
                onOpen={onOpenListing}
                onToggleStar={onToggleStar}
              />
            ))}
          </div>

          {result.totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 pt-2">
              <button
                type="button"
                disabled={result.page <= 1}
                onClick={() => { setPage(p => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" /> 上一页
              </button>
              <span className="text-xs text-slate-500 tabular-nums">
                第 <b className="text-slate-900">{result.page}</b> / {result.totalPages} 页
              </span>
              <button
                type="button"
                disabled={result.page >= result.totalPages}
                onClick={() => { setPage(p => Math.min(result.totalPages, p + 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium disabled:opacity-40"
              >
                下一页 <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
