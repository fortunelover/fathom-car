import { useEffect, useState } from 'react';
import { BookOpen, Plus, Search, ExternalLink, Trash2, Edit2, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { DealReference } from '../types';
import { compact } from '../utils/deals';
import { formatKm } from '../constants';

interface Props {
  onImport: (editing?: DealReference) => void;
  onResearch: () => void;
  onToast: (msg: string) => void;
  refreshTick: number;
}

export function ReferencesPage({ onImport, onResearch, onToast, refreshTick }: Props) {
  const [rows, setRows] = useState<DealReference[]>([]);
  const [q, setQ] = useState('');
  const [source, setSource] = useState('');
  const [onlyResearch, setOnlyResearch] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const data = await api.references();
      setRows(data.rows);
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [refreshTick]);

  const sources = [...new Set(rows.map(r => r.source))];
  const researched = rows.filter(r => /〔\d{4}年\d{1,2}月调研〕/.test(r.note));
  const filtered = (onlyResearch ? researched : rows)
    .filter(r => !source || r.source === source)
    .filter(r => !q.trim() || q.split(/\s+/).every(t => compact([r.name, r.city, r.spec, r.note, r.source, r.date].join(' ')).includes(compact(t))))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  async function handleRemove(id: string, name: string) {
    if (!window.confirm(`确定删除「${name}」的这条成交参考吗？`)) return;
    try {
      const res = await api.saveReferences({ remove: id });
      setRows(res.rows);
      onToast('已删除参考记录');
    } catch (e: any) {
      onToast(e.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">二手车成交参考</h1>
          <p className="text-sm text-slate-500 mt-1">
            共 <b className="text-slate-800 tabular-nums">{rows.length}</b> 条已核对记录（严格排除首付、金融特价与车商收购价，自动叠加至行情散点图）
          </p>
        </div>
        <button
          type="button"
          onClick={() => onImport()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798] shadow-xs"
        >
          <Plus className="w-4 h-4" /> 导入成交参考
        </button>
      </div>

      {/* Research Banner */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">
        <button
          type="button"
          onClick={onResearch}
          className="bg-gradient-to-r from-[#132e4e] to-[#1d5bbf] text-white rounded-2xl p-4 flex items-center justify-between gap-4 text-left hover:opacity-95 transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-blue-200" />
            </div>
            <div>
              <div className="font-bold text-sm">手动调研小红书成交价</div>
              <div className="text-xs text-blue-100 mt-0.5">在 Orca 内置浏览器按车系检索原帖自述裸车价，经审核脚本入库</div>
            </div>
          </div>
          <span className="text-xs font-semibold bg-white/15 px-3 py-1.5 rounded-lg shrink-0">去启动 →</span>
        </button>

        <button
          type="button"
          onClick={() => setOnlyResearch(v => !v)}
          className={`rounded-2xl border px-5 py-4 text-left transition flex flex-col justify-center ${
            onlyResearch
              ? 'bg-blue-50 border-[#1d5bbf] text-[#1d5bbf]'
              : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
          }`}
        >
          <div className="text-xs font-semibold inline-flex items-center gap-1.5">
            <BookOpen className="w-4 h-4" /> 调研记录
          </div>
          <div className="text-xs mt-1 opacity-80 tabular-nums">
            {onlyResearch ? '正在筛选调研 · 点击看全部' : `已收录 ${researched.length} 条`}
          </div>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="搜品牌车系、城市、配置或备注…"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#1d5bbf]"
          />
        </div>
        <select value={source} onChange={e => setSource(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">
          <option value="">全部来源</option>
          {sources.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">正在加载成交参考…</div>
      ) : !filtered.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-14 text-center text-sm text-slate-500">
          没有匹配的成交参考记录
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden divide-y divide-slate-100">
          {filtered.map(r => (
            <div key={r.id} className="p-4 hover:bg-slate-50/70 transition flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900 text-sm">{r.name}</span>
                  {r.city && <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px]">{r.city}</span>}
                  {r.km != null && <span className="text-[11px] text-slate-500 tabular-nums">{formatKm(r.km)}</span>}
                </div>
                <div className="text-xs text-slate-500">{r.spec || '配置未披露'}</div>
                <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">{r.quote}</div>
                {r.note && <div className="text-[11px] text-slate-400 whitespace-pre-line">{r.note}</div>}
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                <div className="text-right">
                  <div className="text-xl font-bold text-[#c8352d] tabular-nums">{r.price} <span className="text-xs font-medium">万</span></div>
                  <div className="text-[11px] text-slate-400">{r.date || '日期未披露'} · {r.source}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {r.url && (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-[#1d5bbf]" title="查看原帖">
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button type="button" onClick={() => onImport(r)} className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-[#1d5bbf]" title="编辑">
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => handleRemove(r.id, r.name)} className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600" title="删除">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
