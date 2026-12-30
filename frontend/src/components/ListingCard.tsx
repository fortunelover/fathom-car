import { useState } from 'react';
import {
  Bookmark,
  Car,
  Check,
  MapPin,
  TrendingDown,
  ShieldAlert,
  Clock,
  Ban,
  Calculator,
  ClipboardCheck,
} from 'lucide-react';
import type { CarListing } from '../types';
import { STAGE_LABELS, coverSrc, formatKm } from '../constants';

interface Props {
  item: CarListing;
  selected?: boolean;
  showCompare?: boolean;
  onOpen: (id: string) => void;
  onToggleStar: (item: CarListing) => void;
  onToggleSelect?: (id: string) => void;
}

export function ListingCard({ item, selected, showCompare, onOpen, onToggleStar, onToggleSelect }: Props) {
  const [imgFailed, setImgFailed] = useState(false);
  const img = !imgFailed ? coverSrc(item.media) : null;
  const locText = item.carCity || (item.displayCity ? `展示·${item.displayCity}` : '地点待核');
  const dev = item.marketPosition?.deviationPct;
  const checkPct = item.inspectionSummary.checklistTotal
    ? Math.round((item.inspectionSummary.checklistDone / item.inspectionSummary.checklistTotal) * 100)
    : 0;

  return (
    <article
      className={`group relative flex flex-col bg-white rounded-2xl border transition overflow-hidden ${
        selected
          ? 'border-[#1d5bbf] ring-2 ring-[#1d5bbf]/20 shadow-sm'
          : item.rejected
          ? 'border-slate-200 bg-slate-50/70 opacity-75 hover:opacity-100'
          : 'border-slate-200/90 hover:border-blue-300 hover:shadow-md'
      }`}
    >
      {/* Cover image */}
      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="relative aspect-[16/10] w-full bg-slate-100 overflow-hidden text-left focus:outline-none"
      >
        {img ? (
          <img
            src={img}
            alt={item.title}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1">
            <Car className="w-8 h-8 stroke-[1.5]" />
            <span className="text-[11px]">暂无实拍</span>
          </div>
        )}

        {/* Top-left badges */}
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1 max-w-[80%]">
          {item.status === 'unavailable' && (
            <span className="px-2 py-0.5 rounded-md bg-slate-900/85 text-white text-[11px] font-medium">已下架</span>
          )}
          {item.rejected && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-600/90 text-white text-[11px] font-medium">
              <Ban className="w-3 h-3" /> {item.rejectReason || '已淘汰'}
            </span>
          )}
          {!item.rejected && item.priceDropWan > 0 && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-semibold shadow-xs">
              <TrendingDown className="w-3 h-3" /> ↓{item.priceDropWan}万
            </span>
          )}
          {!item.rejected && dev != null && dev <= -8 && (
            <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[11px] font-medium shadow-xs">
              低中位{Math.abs(dev)}%
            </span>
          )}
          {item.detailVerified && (
            <span className="px-2 py-0.5 rounded-md bg-white/90 text-slate-800 text-[11px] font-medium backdrop-blur-xs shadow-xs">
              已核详情
            </span>
          )}
        </div>

        {/* Bottom-left age chip */}
        {item.daysOnMarket > 0 && (
          <span className="absolute left-2.5 bottom-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900/65 text-white text-[10px] tabular-nums backdrop-blur-xs">
            <Clock className="w-2.5 h-2.5" /> 挂 {item.daysOnMarket} 天
          </span>
        )}
      </button>

      {/* Star toggle button */}
      <button
        type="button"
        onClick={() => onToggleStar(item)}
        title={item.starred ? '移出看车清单' : '加入看车清单'}
        className={`absolute right-2.5 top-2.5 w-8 h-8 rounded-full flex items-center justify-center shadow-sm backdrop-blur-xs transition ${
          item.starred
            ? 'bg-[#1d5bbf] text-white'
            : 'bg-white/92 text-slate-600 hover:text-[#1d5bbf] hover:bg-white'
        }`}
      >
        <Bookmark className={`w-4 h-4 ${item.starred ? 'fill-current' : ''}`} />
      </button>

      {/* Body */}
      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="flex flex-col flex-1 p-3.5 text-left gap-1.5 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-[#1d5bbf] transition">
            {item.title}
          </h3>
        </div>

        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>{item.licenseDate || '上牌待核'}</span>
          <span className="text-slate-300">·</span>
          <span className="tabular-nums">{item.mileageText || formatKm(item.mileageKm)}</span>
          {item.transferCount && (
            <>
              <span className="text-slate-300">·</span>
              <span>{item.transferCount}</span>
            </>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-2 mt-auto pt-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-bold tabular-nums text-[#1d5bbf] tracking-tight">
              {item.effectivePriceWan != null ? `${item.effectivePriceWan}` : '待核'}
            </span>
            {item.effectivePriceWan != null && <span className="text-xs font-medium text-[#1d5bbf]">万</span>}
            {item.priceDropWan > 0 && item.initialPriceWan != null && (
              <span className="text-[11px] text-slate-400 line-through tabular-nums">{item.initialPriceWan}万</span>
            )}
          </div>
          <span className="text-[11px] text-slate-400">
            {item.detailVerified ? '详情价' : item.listPriceWan != null ? '列表价' : ''}
          </span>
        </div>

        {item.inspectionSummary.landedTotalWan != null && (
          <div className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-2 py-0.5 self-start tabular-nums">
            <Calculator className="w-3 h-3" />
            落地约 {item.inspectionSummary.landedTotalWan} 万
          </div>
        )}

        {/* Meta footer */}
        <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-slate-100 text-[11px] text-slate-500">
          <span className={`inline-flex items-center gap-1 truncate ${item.isForeignCity || item.cityNote ? 'text-amber-700 font-medium' : ''}`}>
            <MapPin className="w-3 h-3 shrink-0" />
            {locText}
            {item.isForeignCity ? '（异地）' : ''}
          </span>
          <span className="shrink-0 text-slate-400">{item.sourceLabel.replace('二手车', '')}</span>
        </div>

        {/* Inspection progress when starred or started */}
        {(item.starred || item.inspectionSummary.checklistDone > 0) && !item.rejected && (
          <div className="flex items-center justify-between gap-2 pt-1.5 text-[11px]">
            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#1d5bbf] font-medium">
              {STAGE_LABELS[item.inspectionSummary.stage]}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500 tabular-nums">
              {item.inspectionSummary.checklistFails > 0 ? (
                <span className="inline-flex items-center gap-0.5 text-red-600 font-medium">
                  <ShieldAlert className="w-3 h-3" /> {item.inspectionSummary.checklistFails} 踩坑
                </span>
              ) : (
                <>
                  <ClipboardCheck className="w-3 h-3" /> 核查 {checkPct}%
                </>
              )}
            </span>
          </div>
        )}
      </button>

      {/* Compare selector on Candidates view */}
      {showCompare && onToggleSelect && (
        <button
          type="button"
          onClick={() => onToggleSelect(item.id)}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-t transition ${
            selected
              ? 'bg-blue-50 text-[#1d5bbf] border-blue-200'
              : 'bg-slate-50/50 text-slate-600 border-slate-100 hover:bg-blue-50/60 hover:text-[#1d5bbf]'
          }`}
        >
          <span className={`w-4 h-4 rounded flex items-center justify-center border ${selected ? 'bg-[#1d5bbf] border-[#1d5bbf] text-white' : 'border-slate-300 bg-white'}`}>
            {selected && <Check className="w-3 h-3" />}
          </span>
          {selected ? '已选对比' : '加入对比'}
        </button>
      )}
    </article>
  );
}
