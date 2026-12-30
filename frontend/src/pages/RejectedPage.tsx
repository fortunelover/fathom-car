import { useEffect, useState } from 'react';
import { Ban, RotateCcw, Search } from 'lucide-react';
import { api } from '../api';
import type { CarListing } from '../types';
import { formatKm, shortDate, coverSrc } from '../constants';

interface Props {
  onOpenListing: (id: string) => void;
  onRestored: () => void;
  onToast: (msg: string) => void;
  refreshTick: number;
}

export function RejectedPage({ onOpenListing, onRestored, onToast, refreshTick }: Props) {
  const [items, setItems] = useState<CarListing[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.listings({ rejected: true, q, pageSize: 100 })
      .then(res => setItems(res.items))
      .catch(e => onToast(e.message))
      .finally(() => setLoading(false));
  }, [q, refreshTick]);

  async function restore(id: string) {
    try {
      await api.reject(id, false);
      onToast('已恢复车源');
      onRestored();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">淘汰池</h1>
        <p className="text-sm text-slate-500 mt-1">
          记录看过的事故车、调表车或价格虚高车源；下次在车源库再次刷到同编号会自动标灰并展示原因
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="搜索已淘汰车源或原因…"
          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
        />
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">加载中…</div>
      ) : !items.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-16 text-center text-slate-500 space-y-2">
          <Ban className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="font-semibold text-slate-800">淘汰池为空</div>
          <p className="text-xs text-slate-400">在车源详情中点击「淘汰」并选择原因后，会自动归档在这里</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
          {items.map(item => (
            <div key={item.id} className="p-4 flex items-center gap-3.5 hover:bg-slate-50 transition">
              <button type="button" onClick={() => onOpenListing(item.id)} className="w-16 h-11 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                {coverSrc(item.media) && <img src={coverSrc(item.media)!} alt="" className="w-full h-full object-cover opacity-75" />}
              </button>
              <button type="button" onClick={() => onOpenListing(item.id)} className="min-w-0 flex-1 text-left">
                <div className="text-sm font-semibold text-slate-800 truncate">{item.title}</div>
                <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {item.effectivePriceWan != null ? `${item.effectivePriceWan} 万 · ` : ''}
                  {item.licenseDate || '上牌待核'} · {item.mileageText || formatKm(item.mileageKm)} · 淘汰于 {shortDate(item.rejectedAt)}
                </div>
                <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-red-50 border border-red-100 text-red-700 text-[11px] font-medium">
                  <Ban className="w-3 h-3" /> {item.rejectReason || '暂不考虑'}
                </div>
              </button>
              <button
                type="button"
                onClick={() => restore(item.id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:text-emerald-700 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" /> 恢复
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
