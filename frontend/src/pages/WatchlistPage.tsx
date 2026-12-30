import { useEffect, useState } from 'react';
import { Radar, Plus, Play, Trash2, Edit2, MapPin, X } from 'lucide-react';
import { ScanReport } from '../atlas/Matches';
import { api } from '../api';
import type { RouteView, WatchTarget } from '../types';
import { CITY_CHOICES, shortDateTime } from '../constants';

function matchesHref(target: WatchTarget) {
  const model = target.modelFilter;
  if (!model) return '';
  const base = model.storyId ? '#story/' + encodeURIComponent(model.storyId) + '/' + (model.variant || 'all') + '/market'
    : model.catalogId ? '#model/' + encodeURIComponent(model.catalogId) + '/matches'
    : model.generation === 'E89' ? '#discover/' + (model.variant || 'all') + '/market' : '';
  if (!base) return '';
  const params = new URLSearchParams({cities: target.cities.join(','), pages: String(target.pagesPerCity)});
  if (model.catalogId?.startsWith('cn-') && model.from && model.from===model.to) params.set('year',String(model.from));
  if (model.catalogId?.startsWith('cn-') && model.variant) params.set('variant',model.variant);
  if (target.maxPriceWan != null) params.set('maxPrice', String(target.maxPriceWan));
  if (target.maxKmWan != null) params.set('maxKm', String(target.maxKmWan));
  if (target.minYear != null) params.set('minYear', String(target.minYear));
  return base + '?' + params;
}

interface Props {
  onNavigate: (view: RouteView, extra?: { series?: string }) => void;
  onToast: (msg: string) => void;
  onDataChanged: () => void;
}

export function WatchlistPage({ onNavigate, onToast, onDataChanged }: Props) {
  const [targets, setTargets] = useState<WatchTarget[]>([]);
  const [citiesMap, setCitiesMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [editing, setEditing] = useState<WatchTarget | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form fields
  const [name, setName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [cities, setCities] = useState<string[]>(['sz', 'dg', 'gz']);
  const [maxPriceWan, setMaxPriceWan] = useState('');
  const [maxKmWan, setMaxKmWan] = useState('');
  const [minYear, setMinYear] = useState('');
  const [pagesPerCity, setPagesPerCity] = useState(2);

  async function load() {
    setLoading(true);
    try {
      const data = await api.watchlist();
      setTargets(data.targets);
      setCitiesMap(data.cities);
    } catch (e: any) {
      onToast(e.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  function openNew() {
    setEditing(null);
    setName('');
    setKeyword('');
    setCities(['sz', 'dg', 'gz']);
    setMaxPriceWan('');
    setMaxKmWan('');
    setMinYear('');
    setPagesPerCity(2);
    setShowForm(true);
  }

  function openEdit(t: WatchTarget) {
    setEditing(t);
    setName(t.name);
    setKeyword(t.keyword || t.series || t.brand);
    setCities(t.cities);
    setMaxPriceWan(t.maxPriceWan != null ? String(t.maxPriceWan) : '');
    setMaxKmWan(t.maxKmWan != null ? String(t.maxKmWan) : '');
    setMinYear(t.minYear != null ? String(t.minYear) : '');
    setPagesPerCity(t.pagesPerCity || 2);
    setShowForm(true);
  }

  function toggleCity(code: string) {
    setCities(prev => prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        name,
        keyword,
        cities,
        maxPriceWan: maxPriceWan === '' ? null : Number(maxPriceWan),
        maxKmWan: maxKmWan === '' ? null : Number(maxKmWan),
        minYear: minYear === '' ? null : Number(minYear),
        pagesPerCity,
      };
      if (editing) {
        await api.updateWatch(editing.id, payload);
        onToast('盯车目标已更新');
      } else {
        await api.createWatch(payload);
        onToast('已创建盯车目标');
      }
      setShowForm(false);
      await load();
      onDataChanged();
    } catch (err: any) {
      onToast(err.message || '保存失败');
    }
  }

  async function handleRun(id: string) {
    setRunningId(id);
    try {
      const res = await api.runWatch(id);
      const s = res.summary;
      onToast(`巡检完成：匹配 ${s.matched} 台，新增 ${s.added} 台，降价 ${s.priceDropped} 台` + (s.errors?.length ? `（${s.errors.length} 城失败）` : ''));
      await load();
      onDataChanged();
    } catch (err: any) {
      onToast(err.message || '巡检失败');
    } finally {
      setRunningId(null);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteWatch(id);
      onToast('已删除盯车目标');
      await load();
      onDataChanged();
    } catch (err: any) {
      onToast(err.message || '删除失败');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">盯车目标</h1>
          <p className="text-sm text-slate-500 mt-1">
            配置想盯的车型、多城范围（如深圳+东莞+广州）与预算红线，一键巡检并沉淀新上架与降价记录
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798] shadow-xs"
        >
          <Plus className="w-4 h-4" /> 新建盯车目标
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">正在加载盯车目标…</div>
      ) : !targets.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-16 text-center space-y-3">
          <Radar className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="font-semibold text-slate-800">还没有盯车目标</div>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            例如新建「汉兰达 2.0T 四驱」，勾选深圳、东莞、广州，设定预算 ≤18万，即可一键多城抓取并追踪降价。
          </p>
          <button type="button" onClick={openNew} className="px-4 py-2 rounded-xl bg-[#1d5bbf] text-white text-xs font-semibold">
            新建第一个目标
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {targets.map(t => {
            const s = t.lastSummary;
            const isRunning = runningId === t.id;
            const matchUrl = matchesHref(t);
            return (
              <div key={t.id} className="bg-white rounded-2xl border border-slate-200/90 p-5 flex flex-col gap-3.5 hover:border-blue-300 transition">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{t.name}</h3>
                    <div className="text-xs text-slate-500 mt-0.5">关键词：{t.keyword || t.series || t.brand}</div>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => openEdit(t)} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => handleDelete(t.id)} className="w-8 h-8 rounded-lg hover:bg-red-50 flex items-center justify-center text-slate-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {t.cities.map(c => (
                    <span key={c} className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-blue-50 text-[#1d5bbf] font-medium">
                      <MapPin className="w-3 h-3" /> {citiesMap[c] || c}
                    </span>
                  ))}
                  {t.maxPriceWan != null && <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular-nums">≤ {t.maxPriceWan}万</span>}
                  {t.maxKmWan != null && <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular-nums">≤ {t.maxKmWan}万km</span>}
                  {t.minYear != null && <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular-nums">{t.minYear}年+</span>}
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">每城 {t.pagesPerCity} 页</span>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2.5 text-xs">
                  {t.lastRunAt ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-500">上次：{shortDateTime(t.lastRunAt)}</span>
                      <span className="flex items-center gap-2 font-medium tabular-nums">
                        <span className="text-slate-700">匹配 {s.matched ?? 0}</span>
                        <span className="text-[#1d5bbf]">新增 +{s.added ?? 0}</span>
                        <span className="text-emerald-700">降价 {s.priceDropped ?? 0}</span>
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-400">尚未执行巡检</span>
                  )}
                  {s.errors && s.errors.length > 0 && (
                    <div className="text-amber-700 text-[11px] mt-1">部分异常：{s.errors.join('；')}</div>
                  )}
                </div>

                {t.modelFilter && <div className="text-xs">
                  <div>车型限定　{[t.modelFilter.brand,t.modelFilter.model,t.modelFilter.generation,t.modelFilter.variant].filter(Boolean).join(' ')}</div>
                  {t.lastRunAt && !!s.review && <ScanReport summary={s}/>}
                </div>}
                <div className="flex gap-2 mt-auto pt-1">
                  <button
                    type="button"
                    disabled={runningId !== null}
                    onClick={() => handleRun(t.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798] disabled:opacity-60"
                  >
                    <Play className={`w-3.5 h-3.5 ${isRunning ? 'animate-pulse' : ''}`} />
                    {isRunning ? '多城巡检中…' : '立即巡检'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { if (matchUrl) window.location.hash = matchUrl; else onNavigate('listings'); }}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {matchUrl ? '匹配车源' : '查看车库'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button type="button" onClick={() => setShowForm(false)} className="absolute inset-0 bg-slate-900/45" aria-label="关闭" />
          <form onSubmit={handleSave} className="relative w-full max-w-[520px] bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[90dvh] overflow-y-auto animate-modal-in">
            <header className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">{editing ? '编辑盯车目标' : '新建盯车目标'}</h2>
              <button type="button" onClick={() => setShowForm(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </header>
            <div className="p-5 space-y-4 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">目标名称 *</span>
                <input required value={name} onChange={e => setName(e.target.value)} placeholder="例如：汉兰达 2.0T 四驱" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">搜索关键词 / 车系 *</span>
                <input required disabled={!!editing?.modelFilter} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="例如：汉兰达 2.0T" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <div className="space-y-1.5">
                <span className="font-semibold text-slate-700">巡检城市（可多选）</span>
                <div className="flex flex-wrap gap-1.5">
                  {CITY_CHOICES.map(c => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCity(c.code)}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
                        cities.includes(c.code)
                          ? 'bg-[#1d5bbf] text-white border-[#1d5bbf]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-600">预算上限(万)</span>
                  <input type="number" step="0.5" min="0.5" value={maxPriceWan} onChange={e => setMaxPriceWan(e.target.value)} placeholder="不限" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">里程上限(万km)</span>
                  <input type="number" step="0.5" min="0.5" value={maxKmWan} onChange={e => setMaxKmWan(e.target.value)} placeholder="不限" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">最早上牌</span>
                  <input type="number" min="1995" max="2027" value={minYear} onChange={e => setMinYear(e.target.value)} placeholder="例如 2020" className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">每城页数</span>
                  <select value={pagesPerCity} onChange={e => setPagesPerCity(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white">
                    <option value={1}>1 页</option>
                    <option value={2}>2 页</option>
                    <option value={3}>3 页</option>
                  </select>
                </label>
              </div>
            </div>
            <footer className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">取消</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798]">保存目标</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
