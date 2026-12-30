import { storyLink } from '../atlas/stories';
import { useEffect, useState, useRef } from 'react';
import {
  X,
  ExternalLink,
  Bookmark,
  RefreshCw,
  Ban,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Upload,
  Trash2,
  Star,
  AlertTriangle,
  Calculator,
  ClipboardCheck,
  Car,
  FileEdit,
} from 'lucide-react';
import type {
  CheckStatus,
  CostBreakdown,
  ListingDetailResponse,
  StageKey,
} from '../types';
import {
  CHECKLIST_ITEMS,
  CHECK_STATUS_META,
  REJECT_REASONS,
  STAGE_LABELS,
  STAGE_OPTIONS,
  formatKm,
  shortDate,
  shortDateTime,
} from '../constants';
import { api } from '../api';

interface Props {
  detail: ListingDetailResponse | null;
  loading: boolean;
  onClose: () => void;
  onChange: (next: ListingDetailResponse) => void;
  onAddReference: (suggestedName: string) => void;
  onToast: (msg: string) => void;
}

type TabKey = 'overview' | 'costs' | 'checklist' | 'notes';

export function DetailDrawer({ detail, loading, onClose, onChange, onAddReference, onToast }: Props) {
  const [tab, setTab] = useState<TabKey>('overview');
  const [photoIdx, setPhotoIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Local editable drafts
  const [costs, setCosts] = useState<CostBreakdown>({});
  const [stage, setStage] = useState<StageKey>('watch');
  const [note, setNote] = useState('');
  const [overrideFields, setOverrideFields] = useState<Record<string, string>>({});
  const [verifiedTick, setVerifiedTick] = useState(false);

  useEffect(() => {
    setPhotoIdx(0);
    setShowRejectBox(false);
    setRejectReason('');
    if (detail) {
      setCosts(detail.inspection.costs || {});
      setStage(detail.inspection.stage || 'watch');
      setNote(detail.inspection.note || '');
      setOverrideFields(detail.inspection.overrideFields || {});
      setVerifiedTick(false);
    }
  }, [detail?.item.id]);

  useEffect(() => {
    if (!detail) return;
    setCosts(detail.inspection.costs || {});
    setStage(detail.inspection.stage || 'watch');
    setNote(detail.inspection.note || '');
    setOverrideFields(detail.inspection.overrideFields || {});
  }, [detail?.inspection.updatedAt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) setLightboxUrl(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, lightboxUrl]);

  const item = detail?.item;
  const photos = (item?.media || []).map(m => m.local || m.preview || m.url).filter(Boolean).map(src => (/^(?:\/|https?:)/i.test(src) ? src : '/' + src));

  const basePriceWan = Number(costs.targetPriceWan) > 0
    ? Number(costs.targetPriceWan)
    : (item?.effectivePriceWan ?? 0);
  const extraFeesYuan =
    (Number(costs.serviceFeeYuan) || 0) +
    (Number(costs.transferFeeYuan) || 0) +
    (Number(costs.prepFeeYuan) || 0) +
    (Number(costs.insuranceYuan) || 0);
  const landedWan = basePriceWan > 0 ? Number((basePriceWan + extraFeesYuan / 10000).toFixed(4)) : null;
  const savedVsAsk = item?.platformPriceWan && Number(costs.targetPriceWan) > 0
    ? Number((item.platformPriceWan - Number(costs.targetPriceWan)).toFixed(4))
    : null;
  const retentionPct = Number(costs.newCarMsrpWan) > 0 && landedWan != null
    ? Number(((landedWan / Number(costs.newCarMsrpWan)) * 100).toFixed(1))
    : null;

  async function runAction(fn: () => Promise<ListingDetailResponse>, successMsg?: string) {
    setBusy(true);
    try {
      const next = await fn();
      onChange(next);
      if (successMsg) onToast(successMsg);
    } catch (e: any) {
      onToast(e.message || '操作失败');
    } finally {
      setBusy(false);
    }
  }

  async function setChecklistStatus(cid: string, status: CheckStatus, itemNote?: string) {
    if (!item || !detail) return;
    const prev = detail.inspection.checklist[cid] || { status: 'pending', note: '' };
    const nextEntry = { status, note: itemNote !== undefined ? itemNote : prev.note };
    await runAction(() => api.saveInspection(item.id, { checklist: { [cid]: nextEntry } }));
  }

  function buildSellerQuestions(): string {
    if (!item || !detail) return '';
    const lines: string[] = [`【看车待核实清单】${item.title}`];
    if (item.platformPriceText) lines.push(`- 平台标价：${item.platformPriceText}${item.carCity ? `（${item.carCity}）` : ''}`);
    if (item.cityNote) lines.push(`- 请确认车辆真实停放城市与牌照所在地（当前有冲突：${item.cityNote}）`);
    if (item.priceNote) lines.push(`- 请确认真实裸车挂牌价（无捆绑金融/附加费）`);
    const pendingOrWarn = CHECKLIST_ITEMS.filter(def => {
      const st = detail.inspection.checklist[def.id]?.status || 'pending';
      return st === 'pending' || st === 'warn' || st === 'fail';
    });
    if (pendingOrWarn.length) {
      lines.push('');
      lines.push('请逐项确认 / 提供证明：');
      pendingOrWarn.forEach((def, idx) => {
        const cur = detail.inspection.checklist[def.id];
        const tag = cur?.status === 'warn' ? '【存疑】' : cur?.status === 'fail' ? '【风险】' : '';
        lines.push(`${idx + 1}. ${tag}${def.title}${cur?.note ? `（${cur.note}）` : ''}`);
      });
    }
    return lines.join('\n');
  }

  async function copyQuestions() {
    const text = buildSellerQuestions();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onToast('已复制待问车商清单');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('无法访问剪贴板，请手动复制');
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file || !item) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) {
      onToast('请选择 10MB 内的 JPG / PNG / WebP 图片');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      await runAction(() => api.uploadAttachment(item.id, file.name, file.type, dataUrl), '附件已保存');
      if (fileRef.current) fileRef.current.value = '';
    };
    reader.readAsDataURL(file);
  }

  const checklistStats = detail
    ? CHECKLIST_ITEMS.reduce(
        (acc, def) => {
          const st = detail.inspection.checklist[def.id]?.status || 'pending';
          acc[st]++;
          return acc;
        },
        { pending: 0, pass: 0, warn: 0, fail: 0 },
      )
    : { pending: 12, pass: 0, warn: 0, fail: 0 };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="关闭详情"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/35 backdrop-blur-[1px]"
      />

      {/* Drawer */}
      <aside className="relative w-full max-w-[640px] h-full bg-white shadow-2xl flex flex-col animate-drawer-in border-l border-slate-200">
        {loading || !item || !detail ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-500 gap-3">
            <RefreshCw className="w-6 h-6 animate-spin text-[#1d5bbf]" />
            <span className="text-sm">正在读取车源档案…</span>
          </div>
        ) : (
          <>
            {/* Header */}
            <header className="px-5 pt-4 pb-3 border-b border-slate-200 shrink-0 bg-white">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium">
                      {item.sourceLabel}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-[#1d5bbf] text-[11px] font-medium">
                      {STAGE_LABELS[detail.inspection.stage]}
                    </span>
                    {item.detailVerified && (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px] font-medium">
                        已核详情
                      </span>
                    )}
                    {item.status === 'unavailable' && (
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-medium">已下架</span>
                    )}
                    {item.rejected && (
                      <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-medium">
                        已淘汰：{item.rejectReason}
                      </span>
                    )}
                  </div>
                  <h2 className="text-[17px] font-bold text-slate-900 leading-snug">{item.title}</h2>
                  {!!detail?.related?.length && <div className="flex flex-wrap gap-3 mt-2 text-xs text-teal-800">
                    {detail.related.length===1
                      ? <a href={'#model/'+detail.related[0].id} onClick={onClose}>同年款基础参数 · {detail.related[0].generation} ↗</a>
                      : <a href={'#atlas?q='+encodeURIComponent(item.series)} onClick={onClose}>同车系有 {detail.related.length} 组年款资料，核对车身版本 ↗</a>}
                    <a href={'#model/'+detail.related[0].id+'/lineage'} onClick={onClose}>查看车系沿革 ↗</a>
                  </div>}
                  {detail?.stories?.map(story => <div key={story.id} className="flex flex-wrap gap-3 mt-2 text-xs font-semibold text-teal-800">
                    <a href={storyLink(story.id,story.variant || '','specs',story.trim?.index)} onClick={onClose}>{story.code} {story.label} · 查配置 ↗</a>
                    <a href={storyLink(story.id,story.variant || '','ownership')} onClick={onClose}>本代验车要点 ↗</a>
                    {story.trim && <a className="w-full font-normal" href={storyLink(story.id,story.variant || '','specs',story.trim.index)} onClick={onClose}>
                      按标题对应 {story.trim.year} 款 {story.trim.name}{story.trim.priceWan!=null?' · 原指导价 '+story.trim.priceWan.toFixed(2)+' 万':''} ↗
                    </a>}
                  </div>)}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Action bar */}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction(() => api.star(item.id, !item.starred), item.starred ? '已移出清单' : '已加入看车清单')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    item.starred
                      ? 'bg-[#1d5bbf] text-white border-[#1d5bbf]'
                      : 'bg-white text-slate-700 border-slate-300 hover:border-[#1d5bbf] hover:text-[#1d5bbf]'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${item.starred ? 'fill-current' : ''}`} />
                  {item.starred ? '已在清单' : '加入清单'}
                </button>

                {item.source === 'guazi' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.recheck(item.id), '已向原站重新核对')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                    核对详情价
                  </button>
                )}

                {item.url.startsWith('http') && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 transition"
                  >
                    原站链接 <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                {item.rejected ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.reject(item.id, false), '已移出淘汰池')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 ml-auto"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复车源
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowRejectBox(v => !v)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-200 text-red-600 hover:bg-red-50 ml-auto"
                  >
                    <Ban className="w-3.5 h-3.5" /> 淘汰
                  </button>
                )}
              </div>

              {showRejectBox && !item.rejected && (
                <div className="mt-3 p-3 rounded-xl bg-red-50/70 border border-red-200 space-y-2">
                  <div className="text-xs font-semibold text-red-800">选择或填写淘汰原因（下次刷到将自动标灰提醒）：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {REJECT_REASONS.map(r => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRejectReason(r)}
                        className={`px-2 py-1 rounded-md text-xs border transition ${
                          rejectReason === r
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-white text-slate-700 border-red-200 hover:border-red-400'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={rejectReason}
                      onChange={e => setRejectReason(e.target.value)}
                      placeholder="也可自定义原因…"
                      className="flex-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:border-red-400"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(() => api.reject(item.id, true, rejectReason || '暂不考虑'), '已移入淘汰池')}
                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                    >
                      确认淘汰
                    </button>
                  </div>
                </div>
              )}

              {/* Tabs */}
              <div className="flex gap-1 mt-3 -mb-3">
                {[
                  { key: 'overview' as TabKey, label: '车况概览', icon: Car },
                  { key: 'costs' as TabKey, label: '落地算账', icon: Calculator },
                  {
                    key: 'checklist' as TabKey,
                    label: `验车避坑 ${checklistStats.pass + checklistStats.warn + checklistStats.fail}/${CHECKLIST_ITEMS.length}`,
                    icon: ClipboardCheck,
                  },
                  { key: 'notes' as TabKey, label: '跟进标注', icon: FileEdit },
                ].map(t => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setTab(t.key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition ${
                        tab === t.key
                          ? 'border-[#1d5bbf] text-[#1d5bbf]'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {t.label}
                    </button>
                  );
                })}
              </div>
            </header>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {tab === 'overview' && (
                <>
                  {/* Gallery */}
                  {photos.length > 0 && (
                    <div className="space-y-2">
                      <div className="relative aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                        <img
                          src={photos[photoIdx]}
                          alt={item.title}
                          onClick={() => setLightboxUrl(photos[photoIdx])}
                          className="w-full h-full object-cover cursor-zoom-in"
                        />
                        {photos.length > 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPhotoIdx(i => (i - 1 + photos.length) % photos.length)}
                              className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-900/60 text-white flex items-center justify-center hover:bg-slate-900/80"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPhotoIdx(i => (i + 1) % photos.length)}
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-900/60 text-white flex items-center justify-center hover:bg-slate-900/80"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                            <span className="absolute right-2.5 bottom-2 px-2 py-0.5 rounded bg-slate-900/70 text-white text-[11px] tabular-nums">
                              {photoIdx + 1} / {photos.length}
                            </span>
                          </>
                        )}
                      </div>
                      {photos.length > 1 && (
                        <div className="flex gap-1.5 overflow-x-auto pb-1">
                          {photos.map((p, idx) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setPhotoIdx(idx)}
                              className={`w-16 h-11 rounded-lg overflow-hidden shrink-0 border-2 ${
                                idx === photoIdx ? 'border-[#1d5bbf]' : 'border-transparent opacity-70 hover:opacity-100'
                              }`}
                            >
                              <img src={p} alt="" className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Price & Market position card */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {detail.inspection.overrideFields?.price ? '个人手填价' : item.detailVerified ? '原站详情价' : '列表参考价'}
                      </div>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <span className="text-3xl font-bold tabular-nums text-[#1d5bbf]">
                          {item.effectivePriceWan != null ? `${item.effectivePriceWan}` : '待核'}
                        </span>
                        {item.effectivePriceWan != null && <span className="text-sm font-medium text-[#1d5bbf]">万</span>}
                        {item.priceDropWan > 0 && item.initialPriceWan != null && (
                          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                            ↓降 {item.priceDropWan} 万（原 {item.initialPriceWan}）
                          </span>
                        )}
                      </div>
                      {detail.inspection.overrideFields?.price && (
                        <div className="text-xs text-slate-500 mt-1">平台原价：{item.platformPriceText || '待核'}</div>
                      )}
                    </div>

                    <div className="text-right space-y-1">
                      {landedWan != null && (
                        <div className="text-xs font-semibold text-emerald-700 tabular-nums">
                          预估落地：{landedWan} 万
                        </div>
                      )}
                      {item.marketPosition && (
                        <div className={`text-xs font-medium tabular-nums ${
                          item.marketPosition.deviationPct <= -5 ? 'text-emerald-700' : item.marketPosition.deviationPct >= 8 ? 'text-amber-700' : 'text-slate-600'
                        }`}>
                          同系 {item.marketPosition.sampleCount} 台 · 中位 {item.marketPosition.medianPriceWan} 万
                          （{item.marketPosition.deviationPct > 0 ? '+' : ''}{item.marketPosition.deviationPct}%）
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        首采 {shortDate(item.firstSeenAt)} · 在库 {item.daysOnMarket} 天
                      </div>
                    </div>
                  </div>

                  {(item.priceNote || item.cityNote || item.isForeignCity) && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
                      {item.priceNote && <div className="flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />{item.priceNote}</div>}
                      {item.cityNote && <div className="flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />{item.cityNote}</div>}
                      {!item.cityNote && item.isForeignCity && (
                        <div className="flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                          站点为 {item.stationCity}，车辆所在地/展示地为 {item.carCity || item.displayCity}，请注意提档与跨城看车成本。
                        </div>
                      )}
                    </div>
                  )}

                  {/* Specs */}
                  <section>
                    <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">车辆档案</h3>
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      {[
                        ['车系', item.series],
                        ['首次上牌', item.licenseDate || '待核对'],
                        ['表显里程', item.mileageText || formatKm(item.mileageKm)],
                        ['车辆所在地', item.carCity || (item.cityNote ? '待核对' : '未披露')],
                        ['列表展示地', item.displayCity || '—'],
                        ['过户次数', item.transferCount || '待核对'],
                        ['平台车况', item.conditionText || '待核对'],
                        ['变速箱', item.gearbox || '—'],
                        ['能源类型', item.energy || '—'],
                        ['车身颜色', item.color || '—'],
                        ['车源编号', item.listingId || '—'],
                        ['最近核对', item.lastVerifiedAt ? shortDateTime(item.lastVerifiedAt) : '仅列表采集'],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2">
                          <dt className="text-[11px] text-slate-400">{k}</dt>
                          <dd className="text-slate-800 font-medium mt-0.5 break-words">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>

                  {/* Price History */}
                  <section>
                    <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
                      价格与状态轨迹（{detail.priceHistory.length}）
                    </h3>
                    <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                      {[...detail.priceHistory].reverse().map(h => (
                        <div key={h.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-slate-500 tabular-nums">{shortDateTime(h.observedAt)}</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                              {h.kind === 'detail' ? '详情核对' : '列表采集'}
                            </span>
                          </div>
                          <span className={`font-semibold tabular-nums ${h.status === 'unavailable' ? 'text-red-600' : 'text-slate-900'}`}>
                            {h.status === 'unavailable' ? '已下架' : h.priceWan != null ? `${h.priceWan} 万` : h.priceText || '待核'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Matched Deal References */}
                  <section>
                    <div className="flex items-center justify-between mb-2.5">
                      <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        同车系成交参考（{detail.references.length}）
                      </h3>
                      <button
                        type="button"
                        onClick={() => onAddReference(item.series || item.title.split(/\s+\d{4}款/)[0])}
                        className="text-xs font-medium text-[#1d5bbf] hover:underline"
                      >
                        + 补一条成交参考
                      </button>
                    </div>
                    {detail.references.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500 text-center">
                        暂无匹配的成交参考，可在「成交参考」导入或发起小红书调研
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {detail.references.map(r => (
                          <div key={r.id} className="rounded-xl border border-slate-200 p-3 text-xs flex items-start justify-between gap-3">
                            <div>
                              <div className="font-semibold text-slate-900 inline-flex items-center gap-1">
                                <Star className="w-3 h-3 text-red-500 fill-red-500" />
                                {r.name}
                              </div>
                              <div className="text-slate-500 mt-0.5">
                                {[r.city, r.spec, r.km != null ? formatKm(r.km) : ''].filter(Boolean).join(' · ')}
                              </div>
                              <div className="text-slate-400 mt-0.5">{r.date || '日期未披露'} · {r.source}</div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-base font-bold text-[#c8352d] tabular-nums">{r.price} 万</div>
                              {r.url && (
                                <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-[#1d5bbf] hover:underline">
                                  原帖 ↗
                                </a>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}

              {tab === 'costs' && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-gradient-to-br from-[#0f294a] to-[#1d5bbf] text-white p-5">
                    <div className="text-xs text-blue-200">预估实际落地总价</div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-4xl font-bold tabular-nums">{landedWan != null ? landedWan : '—'}</span>
                      {landedWan != null && <span className="text-base text-blue-100">万元</span>}
                    </div>
                    <div className="grid grid-cols-3 gap-3 mt-4 pt-3 border-t border-white/15 text-xs">
                      <div>
                        <div className="text-blue-200">附加费用</div>
                        <div className="font-semibold tabular-nums mt-0.5">{extraFeesYuan.toLocaleString('zh-CN')} 元</div>
                      </div>
                      <div>
                        <div className="text-blue-200">相比挂牌</div>
                        <div className="font-semibold tabular-nums mt-0.5">
                          {savedVsAsk != null ? (savedVsAsk >= 0 ? `省 ${savedVsAsk} 万` : `高 ${Math.abs(savedVsAsk)} 万`) : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-blue-200">折算残值率</div>
                        <div className="font-semibold tabular-nums mt-0.5">{retentionPct != null ? `${retentionPct}%` : '—'}</div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {[
                      { key: 'targetPriceWan', label: '预期谈后裸车价（万元）', placeholder: item.effectivePriceWan != null ? `默认挂牌 ${item.effectivePriceWan}` : '例如 11.8' },
                      { key: 'serviceFeeYuan', label: '平台 / 车商服务费（元）', placeholder: '例如 3500' },
                      { key: 'transferFeeYuan', label: '过户 / 异地提档费（元）', placeholder: '例如 800' },
                      { key: 'prepFeeYuan', label: '整备维修预算（元）', placeholder: '油水/轮胎/刹车片等' },
                      { key: 'insuranceYuan', label: '首年商业险预估（元）', placeholder: '例如 4200' },
                      { key: 'newCarMsrpWan', label: '当年新车指导价（万元）', placeholder: '选填，用于算残值率' },
                    ].map(f => (
                      <label key={f.key} className="block space-y-1">
                        <span className="font-medium text-slate-700">{f.label}</span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={(costs as any)[f.key] ?? ''}
                          onChange={e => setCosts(prev => ({
                            ...prev,
                            [f.key]: e.target.value === '' ? undefined : Number(e.target.value),
                          }))}
                          placeholder={f.placeholder}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:outline-none focus:border-[#1d5bbf]"
                        />
                      </label>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.saveInspection(item.id, { costs }), '落地费用已保存')}
                    className="w-full py-2.5 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798] transition"
                  >
                    保存落地算账
                  </button>
                </div>
              )}

              {tab === 'checklist' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <span className="text-emerald-700 font-semibold">通过 {checklistStats.pass}</span>
                      <span className="text-amber-700 font-semibold">存疑 {checklistStats.warn}</span>
                      <span className="text-red-700 font-semibold">踩坑 {checklistStats.fail}</span>
                      <span className="text-slate-500">未查 {checklistStats.pending}</span>
                    </div>
                    <button
                      type="button"
                      onClick={copyQuestions}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#1d5bbf] hover:text-[#1d5bbf]"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      复制待问车商清单
                    </button>
                  </div>

                  {(['底线排查', '实车车况', '交易与手续'] as const).map(group => (
                    <section key={group} className="space-y-2">
                      <h3 className="text-xs font-bold text-slate-700">{group}</h3>
                      <div className="space-y-2">
                        {CHECKLIST_ITEMS.filter(d => d.group === group).map(def => {
                          const cur = detail.inspection.checklist[def.id] || { status: 'pending' as CheckStatus, note: '' };
                          return (
                            <div key={def.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="text-sm font-medium text-slate-900">{def.title}</div>
                                  <div className="text-[11px] text-slate-500">{def.hint}</div>
                                </div>
                                <div className="flex gap-1 shrink-0">
                                  {(['pending', 'pass', 'warn', 'fail'] as CheckStatus[]).map(st => {
                                    const meta = CHECK_STATUS_META[st];
                                    const active = cur.status === st;
                                    return (
                                      <button
                                        key={st}
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setChecklistStatus(def.id, st)}
                                        className={`px-2 py-1 rounded-md text-[11px] font-medium border transition ${
                                          active
                                            ? `${meta.bg} ${meta.color} ring-1 ring-current/25`
                                            : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700'
                                        }`}
                                      >
                                        {meta.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                              <input
                                defaultValue={cur.note}
                                key={def.id + '-' + cur.note}
                                onBlur={e => {
                                  if (e.target.value !== cur.note) {
                                    setChecklistStatus(def.id, cur.status, e.target.value);
                                  }
                                }}
                                placeholder="补充说明（失焦自动保存）…"
                                className="w-full rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-xs focus:outline-none focus:bg-white focus:border-[#1d5bbf]"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}

                  {/* Attachments */}
                  <section className="space-y-2.5 pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-700">
                        实拍 / 维保出险报告附件（{detail.inspection.attachments.length}）
                      </h3>
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#1d5bbf] text-xs font-semibold cursor-pointer hover:bg-blue-100">
                        <Upload className="w-3.5 h-3.5" />
                        上传图片
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={e => handleFileUpload(e.target.files?.[0])}
                        />
                      </label>
                    </div>
                    {detail.inspection.attachments.length === 0 ? (
                      <p className="text-xs text-slate-400">可上传查博士报告截图、维保截图、验车细节照片（≤10MB）。</p>
                    ) : (
                      <div className="grid grid-cols-3 gap-2.5">
                        {detail.inspection.attachments.map(att => (
                          <div key={att.id} className="group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 aspect-[4/3]">
                            <img
                              src={'/' + att.url}
                              alt={att.name}
                              onClick={() => setLightboxUrl('/' + att.url)}
                              className="w-full h-full object-cover cursor-zoom-in"
                            />
                            <button
                              type="button"
                              onClick={() => runAction(() => api.deleteAttachment(item.id, att.id), '附件已删除')}
                              className="absolute right-1.5 top-1.5 w-6 h-6 rounded-full bg-slate-900/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {tab === 'notes' && (
                <div className="space-y-4">
                  <section className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">跟进阶段</div>
                    <div className="flex flex-wrap gap-2">
                      {STAGE_OPTIONS.map(opt => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setStage(opt.key)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                            stage === opt.key
                              ? 'bg-[#1d5bbf] text-white border-[#1d5bbf]'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </section>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-slate-700">看车 / 谈判备注</span>
                    <textarea
                      rows={4}
                      value={note}
                      onChange={e => setNote(e.target.value)}
                      placeholder="记录车商态度、底价空间、现场听到异响或约看时间…"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-[#1d5bbf]"
                    />
                  </label>

                  <section className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-700">手填覆盖字段（留空保留平台原值）</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {[
                        ['price', '挂牌价', item.platformPriceText || '如 12.8万'],
                        ['licenseDate', '首次上牌', item.platformLicenseDate || '如 2021-06'],
                        ['mileage', '表显里程', item.platformMileageText || '如 5.2万公里'],
                        ['city', '车辆所在地', item.platformCarCity || '如 深圳'],
                        ['transferCount', '过户次数', item.transferCount || '如 1次'],
                        ['condition', '车况摘要', item.conditionText || '如 原版原漆'],
                      ].map(([key, label, ph]) => (
                        <label key={key} className="block space-y-1">
                          <span className="text-slate-600">{label}</span>
                          <input
                            value={overrideFields[key] || ''}
                            onChange={e => setOverrideFields(prev => ({ ...prev, [key]: e.target.value }))}
                            placeholder={ph}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]"
                          />
                        </label>
                      ))}
                    </div>
                  </section>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={verifiedTick}
                      onChange={e => setVerifiedTick(e.target.checked)}
                      className="rounded border-slate-300 text-[#1d5bbf]"
                    />
                    标记为我已亲自核验原帖 / 实车（更新核验时间）
                  </label>
                  {detail.inspection.verifiedAt && (
                    <div className="text-[11px] text-slate-400">上次人工核验：{shortDateTime(detail.inspection.verifiedAt)}</div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.saveInspection(item.id, {
                      stage,
                      note,
                      overrideFields,
                      ...(verifiedTick ? { verified: true } : {}),
                    }), '跟进档案已保存')}
                    className="w-full py-2.5 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798] transition"
                  >
                    保存跟进资料
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="" className="max-w-full max-h-full object-contain rounded-lg" />
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-4 top-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
}
