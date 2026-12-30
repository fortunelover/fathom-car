import { useMemo, useState } from 'react';
import { BarChart3, Star } from 'lucide-react';
import type { MarketAnalytics, MarketPoint, MarketReferencePoint } from '../types';
import { formatWan } from '../constants';

interface Props {
  data: MarketAnalytics | null;
  loading?: boolean;
  onSelectSeries: (series: string) => void;
  onOpenListing: (id: string) => void;
}

function yearColor(year: number | null): string {
  if (!year) return '#64748b';
  if (year >= 2023) return '#1d5bbf';
  if (year >= 2020) return '#0e8a5f';
  if (year >= 2017) return '#c96a16';
  return '#64748b';
}

export function MarketScatter({ data, loading, onSelectSeries, onOpenListing }: Props) {
  const [hoverPoint, setHoverPoint] = useState<MarketPoint | null>(null);
  const [hoverRef, setHoverRef] = useState<MarketReferencePoint | null>(null);
  const [showRejected, setShowRejected] = useState(false);

  const chart = useMemo(() => {
    if (!data) return null;
    const pts = showRejected ? data.points : data.points.filter(p => !p.rejected);
    const refsWithKm = data.references.filter(r => r.kmWan != null && r.priceWan > 0);
    const refsNoKm = data.references.filter(r => r.kmWan == null && r.priceWan > 0);

    const allX = [...pts.map(p => p.kmWan), ...refsWithKm.map(r => r.kmWan!)];
    const allY = [...pts.map(p => p.priceWan), ...refsWithKm.map(r => r.priceWan), ...refsNoKm.map(r => r.priceWan)];
    if (!allX.length || !allY.length) return { pts, refsWithKm, refsNoKm, empty: true as const };

    const rawMinX = Math.min(...allX, 0);
    const rawMaxX = Math.max(...allX, 1);
    const rawMinY = Math.min(...allY);
    const rawMaxY = Math.max(...allY);

    const padX = Math.max(0.5, (rawMaxX - rawMinX) * 0.1);
    const padY = Math.max(0.8, (rawMaxY - rawMinY) * 0.14);
    const minX = Math.max(0, Math.floor((rawMinX - padX) * 2) / 2);
    const maxX = Math.ceil((rawMaxX + padX) * 2) / 2;
    const minY = Math.max(0, Math.floor((rawMinY - padY) * 2) / 2);
    const maxY = Math.ceil((rawMaxY + padY) * 2) / 2;

    const W = 720;
    const H = 310;
    const m = { top: 20, right: 24, bottom: 42, left: 54 };
    const innerW = W - m.left - m.right;
    const innerH = H - m.top - m.bottom;

    const sx = (v: number) => m.left + ((v - minX) / Math.max(0.1, maxX - minX)) * innerW;
    const sy = (v: number) => m.top + innerH - ((v - minY) / Math.max(0.1, maxY - minY)) * innerH;

    const xTicks = Array.from({ length: 6 }, (_, i) => Number((minX + ((maxX - minX) * i) / 5).toFixed(1)));
    const yTicks = Array.from({ length: 5 }, (_, i) => Number((minY + ((maxY - minY) * i) / 4).toFixed(1)));

    return { empty: false as const, W, H, m, innerW, innerH, sx, sy, xTicks, yTicks, pts, refsWithKm, refsNoKm };
  }, [data, showRejected]);

  const seriesOptions = data?.seriesOptions.slice(0, 12) || [];

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#1d5bbf]" />
            <h3 className="font-semibold text-slate-900 text-[15px]">同车系行情分布（价格 × 里程）</h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            点击任意圆点查看详情 · 虚线为库内中位价 · 阴影为 P25–P75 主流区间 · 红星为已核实成交参考
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showRejected}
            onChange={e => setShowRejected(e.target.checked)}
            className="rounded border-slate-300 text-[#1d5bbf]"
          />
          显示已淘汰车源
        </label>
      </div>

      {seriesOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-4">
          <button
            type="button"
            onClick={() => onSelectSeries('')}
            className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
              !data?.series
                ? 'bg-[#1d5bbf] text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            全部车系
          </button>
          {seriesOptions.map(s => (
            <button
              key={s.name}
              type="button"
              onClick={() => onSelectSeries(s.name)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                data?.series === s.name
                  ? 'bg-[#1d5bbf] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {s.name} <span className="opacity-70">{s.count}</span>
            </button>
          ))}
        </div>
      )}

      {data && data.stats.count > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
            <div className="text-[11px] text-slate-500">有效样本</div>
            <div className="text-base font-semibold tabular-nums text-slate-900">{data.stats.count} 台</div>
          </div>
          <div className="rounded-xl bg-blue-50/60 border border-blue-100 px-3 py-2">
            <div className="text-[11px] text-[#1d5bbf]">中位价</div>
            <div className="text-base font-semibold tabular-nums text-[#1d5bbf]">{formatWan(data.stats.medianPriceWan)}</div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
            <div className="text-[11px] text-slate-500">P25–P75 区间</div>
            <div className="text-sm font-semibold tabular-nums text-slate-800 mt-0.5">
              {data.stats.p25PriceWan != null && data.stats.p75PriceWan != null
                ? `${data.stats.p25PriceWan}–${data.stats.p75PriceWan} 万`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
            <div className="text-[11px] text-slate-500">最低价 / 降价车</div>
            <div className="text-sm font-semibold tabular-nums text-slate-800 mt-0.5">
              {formatWan(data.stats.lowestPriceWan)} · <span className="text-emerald-700">{data.stats.droppedCount} 台降</span>
            </div>
          </div>
        </div>
      )}

      <div className="relative w-full">
        {loading ? (
          <div className="h-[260px] flex items-center justify-center text-sm text-slate-400">正在计算行情分布…</div>
        ) : !chart || chart.empty ? (
          <div className="h-[220px] flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-sm text-slate-500">
            <BarChart3 className="w-7 h-7 text-slate-300 mb-2" />
            <span>暂无足够的价格与里程样本</span>
            <span className="text-xs text-slate-400 mt-1">可在「车源库」拉取瓜子或到「盯车目标」运行巡检</span>
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${chart.W} ${chart.H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label="二手车价格里程散点图"
          >
            {/* Gridlines */}
            {chart.yTicks.map(y => (
              <g key={'y-' + y}>
                <line
                  x1={chart.m.left}
                  y1={chart.sy(y)}
                  x2={chart.W - chart.m.right}
                  y2={chart.sy(y)}
                  stroke="#e2e8f0"
                  strokeWidth={1}
                />
                <text x={chart.m.left - 8} y={chart.sy(y) + 4} textAnchor="end" fontSize={11} fill="#64748b">
                  {y}
                </text>
              </g>
            ))}
            {chart.xTicks.map(x => (
              <g key={'x-' + x}>
                <line
                  x1={chart.sx(x)}
                  y1={chart.m.top}
                  x2={chart.sx(x)}
                  y2={chart.H - chart.m.bottom}
                  stroke="#f1f5f9"
                  strokeWidth={1}
                />
                <text x={chart.sx(x)} y={chart.H - chart.m.bottom + 18} textAnchor="middle" fontSize={11} fill="#64748b">
                  {x}
                </text>
              </g>
            ))}

            {/* Axis labels */}
            <text x={chart.m.left + chart.innerW / 2} y={chart.H - 6} textAnchor="middle" fontSize={11} fill="#475569">
              表显里程（万公里）
            </text>
            <text x={14} y={chart.m.top + chart.innerH / 2} textAnchor="middle" fontSize={11} fill="#475569" transform={`rotate(-90 14 ${chart.m.top + chart.innerH / 2})`}>
              价格（万元）
            </text>

            {/* P25–P75 shaded band */}
            {data?.stats.p25PriceWan != null && data?.stats.p75PriceWan != null && (
              <rect
                x={chart.m.left}
                y={chart.sy(data.stats.p75PriceWan)}
                width={chart.innerW}
                height={Math.max(2, chart.sy(data.stats.p25PriceWan) - chart.sy(data.stats.p75PriceWan))}
                fill="#1d5bbf"
                fillOpacity={0.07}
              />
            )}

            {/* Median dashed line */}
            {data?.stats.medianPriceWan != null && (
              <g>
                <line
                  x1={chart.m.left}
                  y1={chart.sy(data.stats.medianPriceWan)}
                  x2={chart.W - chart.m.right}
                  y2={chart.sy(data.stats.medianPriceWan)}
                  stroke="#1d5bbf"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  opacity={0.75}
                />
                <text
                  x={chart.W - chart.m.right - 2}
                  y={chart.sy(data.stats.medianPriceWan) - 5}
                  textAnchor="end"
                  fontSize={10}
                  fill="#1d5bbf"
                  fontWeight={600}
                >
                  中位 {data.stats.medianPriceWan} 万
                </text>
              </g>
            )}

            {/* References without km -> subtle horizontal lines */}
            {chart.refsNoKm.map(ref => (
              <g key={'rline-' + ref.id} onMouseEnter={() => { setHoverRef(ref); setHoverPoint(null); }} onMouseLeave={() => setHoverRef(null)}>
                <line
                  x1={chart.m.left}
                  y1={chart.sy(ref.priceWan)}
                  x2={chart.W - chart.m.right}
                  y2={chart.sy(ref.priceWan)}
                  stroke="#c8352d"
                  strokeWidth={1}
                  strokeDasharray="2 4"
                  opacity={0.45}
                />
              </g>
            ))}

            {/* Listing points */}
            {chart.pts.map(pt => {
              const cx = chart.sx(pt.kmWan);
              const cy = chart.sy(pt.priceWan);
              if (pt.rejected) {
                return (
                  <g
                    key={pt.id}
                    className="cursor-pointer opacity-50 hover:opacity-100"
                    onMouseEnter={() => { setHoverPoint(pt); setHoverRef(null); }}
                    onMouseLeave={() => setHoverPoint(null)}
                    onClick={() => onOpenListing(pt.id)}
                  >
                    <line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} stroke="#64748b" strokeWidth={1.8} />
                    <line x1={cx + 4} y1={cy - 4} x2={cx - 4} y2={cy + 4} stroke="#64748b" strokeWidth={1.8} />
                  </g>
                );
              }
              const color = yearColor(pt.year);
              return (
                <g
                  key={pt.id}
                  className="cursor-pointer"
                  onMouseEnter={() => { setHoverPoint(pt); setHoverRef(null); }}
                  onMouseLeave={() => setHoverPoint(null)}
                  onClick={() => onOpenListing(pt.id)}
                >
                  {pt.starred && (
                    <circle cx={cx} cy={cy} r={9} fill="none" stroke="#c96a16" strokeWidth={2} />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={hoverPoint?.id === pt.id ? 7 : 5.5}
                    fill={color}
                    fillOpacity={0.85}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                </g>
              );
            })}

            {/* Verified deal references with km -> crimson star */}
            {chart.refsWithKm.map(ref => {
              const cx = chart.sx(ref.kmWan!);
              const cy = chart.sy(ref.priceWan);
              return (
                <g
                  key={'ref-' + ref.id}
                  transform={`translate(${cx}, ${cy})`}
                  className="cursor-pointer"
                  onMouseEnter={() => { setHoverRef(ref); setHoverPoint(null); }}
                  onMouseLeave={() => setHoverRef(null)}
                >
                  <polygon
                    points="0,-8 2.3,-2.5 8,-2.2 3.5,1.6 4.9,7.2 0,4.1 -4.9,7.2 -3.5,1.6 -8,-2.2 -2.3,-2.5"
                    fill="#c8352d"
                    stroke="#ffffff"
                    strokeWidth={1}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {(hoverPoint || hoverRef) && (
          <div className="absolute right-3 top-2 max-w-[260px] rounded-xl bg-[#0f1f33]/95 text-white text-xs px-3 py-2.5 shadow-lg pointer-events-none">
            {hoverPoint && (
              <>
                <div className="font-semibold leading-snug mb-1">{hoverPoint.title}</div>
                <div className="tabular-nums text-blue-200 font-semibold text-sm">
                  {hoverPoint.priceWan} 万 · {hoverPoint.kmWan} 万公里
                </div>
                <div className="text-slate-300 mt-0.5">
                  {hoverPoint.year ? `${hoverPoint.year}年上牌 · ` : ''}{hoverPoint.city || '地点待核'}
                  {hoverPoint.priceDropWan > 0 ? ` · ↓降${hoverPoint.priceDropWan}万` : ''}
                </div>
                {hoverPoint.rejected && (
                  <div className="text-amber-300 mt-0.5">已淘汰：{hoverPoint.rejectReason}</div>
                )}
              </>
            )}
            {hoverRef && (
              <>
                <div className="inline-flex items-center gap-1 text-red-300 font-medium mb-0.5">
                  <Star className="w-3 h-3 fill-current" /> 成交参考 · {hoverRef.source}
                </div>
                <div className="font-semibold leading-snug">{hoverRef.name}</div>
                <div className="text-slate-300 mt-0.5">{hoverRef.spec || '配置未披露'}</div>
                <div className="tabular-nums text-emerald-300 font-semibold mt-0.5">
                  {hoverRef.priceWan} 万{hoverRef.kmWan != null ? ` · ${hoverRef.kmWan} 万公里` : ' · 里程未披露'}
                </div>
                <div className="text-slate-400">{hoverRef.city || '城市未披露'}{hoverRef.date ? ` · ${hoverRef.date}` : ''}</div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 mt-3 pt-3 border-t border-slate-100">
        <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-[#1d5bbf]" />2023+</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-[#0e8a5f]" />2020–2022</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-[#c96a16]" />2017–2019</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-[#64748b]" />≤2016 / 未知</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-3 h-3 rounded-full border-2 border-[#c96a16]" />已收藏</span>
        <span className="inline-flex items-center gap-1.5"><Star className="w-3 h-3 text-[#c8352d] fill-[#c8352d]" />成交参考</span>
      </div>
    </div>
  );
}
