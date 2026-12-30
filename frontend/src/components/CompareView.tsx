import { useState } from 'react';
import { X, ExternalLink, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { CarListing } from '../types';
import { STAGE_LABELS, coverSrc, formatKm } from '../constants';

interface Props {
  items: CarListing[];
  onClose: () => void;
  onOpenDetail: (id: string) => void;
}

interface CompareRow {
  label: string;
  values: string[];
  highlight?: 'min' | 'max';
  numericValues?: Array<number | null>;
  warnFlags?: boolean[];
  isLink?: boolean;
}

export function CompareView({ items, onClose, onOpenDetail }: Props) {
  const [onlyDiff, setOnlyDiff] = useState(false);

  const rows: CompareRow[] = [
    {
      label: '平台挂牌价',
      values: items.map(i => i.platformPriceWan != null ? `${i.platformPriceWan} 万` : '待核对'),
      highlight: 'min',
      numericValues: items.map(i => i.platformPriceWan),
    },
    {
      label: '实际落地总价',
      values: items.map(i => i.inspectionSummary.landedTotalWan != null ? `${i.inspectionSummary.landedTotalWan} 万` : '未算账'),
      highlight: 'min',
      numericValues: items.map(i => i.inspectionSummary.landedTotalWan),
    },
    {
      label: '行情偏离度',
      values: items.map(i => i.marketPosition ? `${i.marketPosition.deviationPct > 0 ? '+' : ''}${i.marketPosition.deviationPct}%（中位${i.marketPosition.medianPriceWan}万）` : '样本不足'),
      highlight: 'min',
      numericValues: items.map(i => i.marketPosition?.deviationPct ?? null),
    },
    {
      label: '跟进阶段',
      values: items.map(i => STAGE_LABELS[i.inspectionSummary.stage]),
    },
    {
      label: '验车核查进度',
      values: items.map(i => {
        const s = i.inspectionSummary;
        return `${s.checklistDone}/${s.checklistTotal}` + (s.checklistFails > 0 ? ` · ${s.checklistFails}项踩坑` : s.checklistWarns > 0 ? ` · ${s.checklistWarns}项存疑` : '');
      }),
      warnFlags: items.map(i => i.inspectionSummary.checklistFails > 0),
    },
    {
      label: '首次上牌',
      values: items.map(i => i.licenseDate || '待核对'),
      highlight: 'max',
      numericValues: items.map(i => i.registrationYear),
    },
    {
      label: '表显里程',
      values: items.map(i => i.mileageText || formatKm(i.mileageKm)),
      highlight: 'min',
      numericValues: items.map(i => i.mileageKm),
    },
    {
      label: '车辆所在地',
      values: items.map(i => i.carCity || (i.displayCity ? `展示·${i.displayCity}` : '待核对')),
      warnFlags: items.map(i => i.isForeignCity || Boolean(i.cityNote)),
    },
    {
      label: '过户次数',
      values: items.map(i => i.transferCount || '待核对'),
    },
    {
      label: '平台车况',
      values: items.map(i => i.conditionText || '待核对'),
    },
    {
      label: '变速箱 / 能源',
      values: items.map(i => [i.gearbox, i.energy].filter(Boolean).join(' / ') || '—'),
    },
    {
      label: '挂牌天数',
      values: items.map(i => `${i.daysOnMarket} 天`),
    },
    {
      label: '调价幅度',
      values: items.map(i => i.priceDropWan > 0 ? `↓降 ${i.priceDropWan} 万` : i.priceDropWan < 0 ? `↑涨 ${Math.abs(i.priceDropWan)} 万` : '无变动'),
    },
    {
      label: '来源平台',
      values: items.map(i => i.sourceLabel),
    },
    {
      label: '原站链接',
      values: items.map(i => i.url),
      isLink: true,
    },
  ];

  const visibleRows = onlyDiff
    ? rows.filter(r => r.isLink || new Set(r.values).size > 1)
    : rows;

  function bestIdx(row: CompareRow): number {
    if (!row.highlight || !row.numericValues) return -1;
    const valid = row.numericValues.filter((v): v is number => v != null);
    if (valid.length < 2) return -1;
    if (new Set(valid).size === 1) return -1;
    const target = row.highlight === 'min' ? Math.min(...valid) : Math.max(...valid);
    return row.numericValues.findIndex(v => v === target);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" onClick={onClose} className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]" aria-label="关闭对比" />
      <div className="relative w-full max-w-[1040px] max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col animate-modal-in overflow-hidden">
        <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900">横向对比（{items.length} 辆）</h2>
            <p className="text-xs text-slate-500 mt-0.5">绿色高亮当前最优指标，琥珀/红色提示异地或踩坑风险</p>
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyDiff}
                onChange={e => setOnlyDiff(e.target.checked)}
                className="rounded border-slate-300 text-[#1d5bbf]"
              />
              仅看差异项
            </label>
            <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="w-[140px] text-left align-bottom pb-4 pr-3 text-xs font-semibold text-slate-400">对比维度</th>
                {items.map(it => {
                  const img = coverSrc(it.media);
                  return (
                    <th key={it.id} className="text-left align-top pb-4 px-2 min-w-[190px]">
                      <button
                        type="button"
                        onClick={() => { onClose(); onOpenDetail(it.id); }}
                        className="w-full text-left group"
                      >
                        <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 mb-2">
                          {img && <img src={img} alt="" className="w-full h-full object-cover" />}
                        </div>
                        <div className="font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-[#1d5bbf]">
                          {it.title}
                        </div>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map(row => {
                const winner = bestIdx(row);
                return (
                  <tr key={row.label} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 text-xs font-semibold text-slate-500 whitespace-nowrap">{row.label}</td>
                    {row.values.map((val, idx) => {
                      const isWinner = winner === idx;
                      const isWarn = row.warnFlags?.[idx];
                      return (
                        <td
                          key={items[idx].id}
                          className={`py-3 px-2.5 text-xs tabular-nums rounded-lg ${
                            isWarn
                              ? 'text-red-700 bg-red-50/70 font-medium'
                              : isWinner
                              ? 'text-emerald-800 bg-emerald-50/70 font-semibold'
                              : 'text-slate-700'
                          }`}
                        >
                          {row.isLink ? (
                            val.startsWith('http') ? (
                              <a href={val} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#1d5bbf] hover:underline">
                                打开原站 <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : '手工线索'
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              {isWarn && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                              {isWinner && !isWarn && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />}
                              {val}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
