import { useEffect, useState } from 'react';
import {
  Car,
  Radar,
  TrendingDown,
  Bookmark,
  BookOpen,
  RefreshCw,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { api } from '../api';
import type { MarketAnalytics, OverviewAnalytics, RouteView } from '../types';
import { MarketScatter } from '../components/MarketScatter';
import { formatKm, coverSrc } from '../constants';

interface Props {
  onNavigate: (view: RouteView, extra?: { series?: string }) => void;
  onOpenListing: (id: string) => void;
  onToast: (msg: string) => void;
  refreshTick: number;
}

export function OverviewPage({ onNavigate, onOpenListing, onToast, refreshTick }: Props) {
  const [overview, setOverview] = useState<OverviewAnalytics | null>(null);
  const [market, setMarket] = useState<MarketAnalytics | null>(null);
  const [series, setSeries] = useState('');
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [runningAll, setRunningAll] = useState(false);

  useEffect(() => {
    api.overview().then(res => setOverview(res)).catch(e => onToast(e.message));
  }, [refreshTick]);

  useEffect(() => {
    setLoadingMarket(true);
    api.market({ series })
      .then(res => setMarket(res))
      .catch(e => onToast(e.message))
      .finally(() => setLoadingMarket(false));
  }, [series, refreshTick]);

  async function handleRunAll() {
    setRunningAll(true);
    try {
      const { results } = await api.runAllWatches();
      const added = results.reduce((s, r) => s + (r.summary.added || 0), 0);
      const dropped = results.reduce((s, r) => s + (r.summary.priceDropped || 0), 0);
      onToast(`巡检完成：${results.length} 个目标，新增 ${added} 台，降价 ${dropped} 台`);
      const ov = await api.overview();
      setOverview(ov);
      const mk = await api.market({ series });
      setMarket(mk);
    } catch (e: any) {
      onToast(e.message || '巡检失败');
    } finally {
      setRunningAll(false);
    }
  }

  const totals = overview?.totals;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">总览与行情</h1>
          <p className="text-sm text-slate-500 mt-1">
            查看同车系的挂牌分布、近期调价和已核实的成交参考
          </p>
        </div>
        <button
          type="button"
          disabled={runningAll || !totals?.watchlistCount}
          onClick={handleRunAll}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798] disabled:opacity-50 shadow-xs transition"
        >
          <RefreshCw className={`w-4 h-4 ${runningAll ? 'animate-spin' : ''}`} />
          {runningAll ? '巡检盯车中…' : '巡检全部盯车目标'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: '在库车源', value: totals?.activeListings ?? '—', icon: Car, tone: 'text-[#1d5bbf] bg-blue-50', view: 'listings' as RouteView },
          { label: '盯车目标', value: totals?.watchlistCount ?? '—', icon: Radar, tone: 'text-indigo-700 bg-indigo-50', view: 'watchlist' as RouteView },
          { label: '近期降价', value: totals?.droppedCount ?? '—', icon: TrendingDown, tone: 'text-emerald-700 bg-emerald-50', view: 'listings' as RouteView },
          { label: '看车清单', value: totals?.starredCount ?? '—', icon: Bookmark, tone: 'text-amber-700 bg-amber-50', view: 'candidates' as RouteView },
          { label: '成交参考', value: totals?.referencesCount ?? '—', icon: BookOpen, tone: 'text-rose-700 bg-rose-50', view: 'references' as RouteView },
        ].map(k => {
          const Icon = k.icon;
          return (
            <button
              key={k.label}
              type="button"
              onClick={() => onNavigate(k.view)}
              className="text-left bg-white rounded-2xl border border-slate-200/90 p-4 hover:border-blue-300 hover:shadow-sm transition flex items-center gap-3.5"
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${k.tone}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs text-slate-500">{k.label}</div>
                <div className="text-2xl font-bold tabular-nums text-slate-900 leading-tight">{k.value}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Market Scatter Plot */}
      <MarketScatter
        data={market}
        loading={loadingMarket}
        onSelectSeries={setSeries}
        onOpenListing={onOpenListing}
      />

      {/* Two side-by-side action panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Price Drops */}
        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-900 text-[15px] inline-flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-emerald-600" /> 近期降价车源
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('listings')}
              className="text-xs text-[#1d5bbf] font-medium inline-flex items-center gap-0.5 hover:underline"
            >
              查看车库 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {!overview?.topDrops.length ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-xs text-slate-400">
              <span>暂未检测到降价记录</span>
              <span className="mt-1">多次刷新车源或运行盯车巡检后会自动追踪调价</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {overview.topDrops.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenListing(item.id)}
                  className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-slate-50 rounded-lg px-2 -mx-2 transition"
                >
                  <div className="w-14 h-10 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                    {coverSrc(item.media) && <img src={coverSrc(item.media)!} alt="" className="w-full h-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 truncate">{item.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {item.licenseDate || '上牌待核'} · {item.mileageText || formatKm(item.mileageKm)} · 挂{item.daysOnMarket}天
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-[#1d5bbf] tabular-nums">{item.effectivePriceWan} 万</div>
                    <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">↓{item.priceDropWan} 万</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Newest */}
        <section className="bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-900 text-[15px] inline-flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#1d5bbf]" /> 最新入库车源
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('watchlist')}
              className="text-xs text-[#1d5bbf] font-medium inline-flex items-center gap-0.5 hover:underline"
            >
              管理盯车 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {!overview?.newestListings.length ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-xs text-slate-400">
              <span>车库为空，前往「车源库」拉取瓜子或添加盯车目标</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {overview.newestListings.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenListing(item.id)}
                  className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-slate-50 rounded-lg px-2 -mx-2 transition"
                >
                  <div className="w-14 h-10 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                    {coverSrc(item.media) && <img src={coverSrc(item.media)!} alt="" className="w-full h-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 truncate">{item.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {item.carCity || item.displayCity || item.stationCity || '地点待核'} · {item.licenseDate || '上牌待核'} · {item.mileageText || formatKm(item.mileageKm)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-[#1d5bbf] tabular-nums">
                      {item.effectivePriceWan != null ? `${item.effectivePriceWan} 万` : '待核'}
                    </div>
                    <div className="text-[11px] text-slate-400">{item.sourceLabel.replace('二手车', '')}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
