import { useEffect, useState } from 'react';
import { Bookmark, Columns2 } from 'lucide-react';
import { api } from '../api';
import type { CarListing, StageKey } from '../types';
import { STAGE_OPTIONS } from '../constants';
import { ListingCard } from '../components/ListingCard';

interface Props {
  onOpenListing: (id: string) => void;
  onToggleStar: (item: CarListing) => void;
  onCompare: (items: CarListing[]) => void;
  onToast: (msg: string) => void;
  refreshTick: number;
}

export function CandidatesPage({ onOpenListing, onToggleStar, onCompare, onToast, refreshTick }: Props) {
  const [stage, setStage] = useState<'' | StageKey>('');
  const [items, setItems] = useState<CarListing[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.listings({ starred: true, stage: stage || undefined, pageSize: 100 })
      .then(res => {
        setItems(res.items);
        setSelectedIds(prev => prev.filter(id => res.items.some(it => it.id === id)));
      })
      .catch(e => onToast(e.message))
      .finally(() => setLoading(false));
  }, [stage, refreshTick]);

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= 4) {
        onToast('最多同时对比 4 辆车');
        return prev;
      }
      return [...prev, id];
    });
  }

  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">看车清单</h1>
          <p className="text-sm text-slate-500 mt-1">
            共 <b className="text-slate-800 tabular-nums">{items.length}</b> 辆候选 · 勾选 2–4 辆即可横向差异对比（含落地总价与验车踩坑项）
          </p>
        </div>
      </div>

      {/* Stage filter pills */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setStage('')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
            stage === '' ? 'bg-[#1d5bbf] text-white border-[#1d5bbf]' : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
          }`}
        >
          全部阶段
        </button>
        {STAGE_OPTIONS.map(s => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStage(s.key)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
              stage === s.key ? 'bg-[#1d5bbf] text-white border-[#1d5bbf]' : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-400">正在读取候选清单…</div>
      ) : !items.length ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-16 text-center text-slate-500 space-y-2">
          <Bookmark className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="font-semibold text-slate-800">{stage ? '该阶段暂无候选车' : '看车清单还是空的'}</div>
          <p className="text-xs text-slate-400">在车源库点击右上角书签即可加入，或点击左侧「录入车源」粘贴链接 / 微信线索</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map(it => (
            <ListingCard
              key={it.id}
              item={it}
              showCompare
              selected={selectedIds.includes(it.id)}
              onOpen={onOpenListing}
              onToggleStar={onToggleStar}
              onToggleSelect={toggleSelect}
            />
          ))}
        </div>
      )}

      {/* Floating Compare Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-16 md:bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-5 py-3 rounded-2xl bg-[#0f1f33] text-white shadow-xl border border-slate-700">
          <span className="text-xs font-medium tabular-nums">已选 {selectedIds.length} / 4 辆</span>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="text-xs text-slate-300 hover:text-white px-2 py-1"
          >
            清空
          </button>
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={() => onCompare(items.filter(it => selectedIds.includes(it.id)))}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-blue-500 disabled:opacity-40"
          >
            <Columns2 className="w-3.5 h-3.5" /> 对比已选车辆
          </button>
        </div>
      )}
    </div>
  );
}
