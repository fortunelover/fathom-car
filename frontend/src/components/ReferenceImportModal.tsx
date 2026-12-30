import { useState } from 'react';
import { X, Upload, Trash2, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { extractDealDrafts, extractShareLink, isXhsUrl, type DealDraft } from '../utils/deals';
import type { DealReference } from '../types';

interface Props {
  ocrEnabled: boolean;
  initialText?: string;
  initialName?: string;
  editing?: DealReference | null;
  onClose: () => void;
  onSaved: (rows: DealReference[], msg: string) => void;
}

export function ReferenceImportModal({ ocrEnabled, initialText = '', initialName = '', editing, onClose, onSaved }: Props) {
  const [step, setStep] = useState<'input' | 'review'>(editing ? 'review' : 'input');
  const [rawText, setRawText] = useState(initialText);
  const [source, setSource] = useState(editing?.source || '');
  const [city, setCity] = useState(editing?.city || '');
  const [url, setUrl] = useState(editing?.url || '');
  const [fileName, setFileName] = useState(editing?.file || '');
  const [imgPreview, setImgPreview] = useState<string | null>(null);
  const [rows, setRows] = useState<DealDraft[]>(
    editing
      ? [{ group: 'car', name: editing.name, spec: editing.spec, price: editing.price, km: editing.km, area: null, date: editing.date, quote: editing.quote, alert: '' }]
      : [],
  );
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleOcrFile(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 16 * 1024 * 1024) {
      setError('请选择 16MB 内的 PNG/JPEG/WebP 截图');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      setImgPreview(dataUrl);
      setFileName(file.name);
      if (ocrEnabled) {
        const { text } = await api.ocr(dataUrl.split(',')[1]);
        setRawText(prev => [prev, text].filter(Boolean).join('\n'));
      }
    } catch (e: any) {
      setError(e.message || '处理截图失败');
    } finally {
      setBusy(false);
    }
  }

  function proceed(blank = false) {
    setError('');
    const foundLink = url || extractShareLink(rawText);
    if (!source && foundLink) {
      if (isXhsUrl(foundLink)) setSource('小红书');
      else { try { setSource(new URL(foundLink).hostname); } catch {} }
    }
    if (!url && foundLink) setUrl(foundLink);
    if (!blank && !rawText.replace(foundLink, '').trim()) {
      setError('请粘贴成交原文，或点击「手动填写」');
      return;
    }
    const drafts = blank
      ? [{ group: 'car' as const, name: initialName, spec: '', price: null, km: null, area: null, date: '', quote: rawText.slice(0, 800), alert: '' }]
      : extractDealDrafts(rawText);
    if (drafts.length === 1 && !drafts[0].name && initialName) drafts[0].name = initialName;
    setRows(drafts);
    setReviewed(false);
    setStep('review');
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!reviewed) {
      setError('请勾选确认已逐条核对来源、金额和单位');
      return;
    }
    setBusy(true);
    try {
      const payloadRows = rows.map(r => ({
        group: 'car',
        ...(editing ? { id: editing.id, updatedAt: editing.updatedAt } : {}),
        file: fileName,
        source: source.trim(),
        city: city.trim(),
        url: url.trim(),
        name: r.name,
        spec: r.spec,
        price: r.price,
        km: r.km ?? '',
        date: r.date,
        quote: r.quote,
        note: editing?.note || '',
      }));
      const res = await api.saveReferences({ rows: payloadRows, reviewed: true });
      const msg = editing
        ? '参考记录已更新'
        : `已保存 ${res.saved} 条` + (res.skipped ? `，跳过 ${res.skipped} 条重复` : '');
      onSaved(res.rows, msg);
    } catch (err: any) {
      setError(err.message || '保存失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" onClick={onClose} className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]" aria-label="关闭" />
      <div className="relative w-full max-w-[660px] max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col animate-modal-in overflow-hidden">
        <header className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold text-slate-900">
            {editing ? '编辑成交参考' : step === 'input' ? '导入二手车成交参考' : `核对成交参考（${rows.length} 条）`}
          </h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2">{error}</div>}

          {step === 'input' ? (
            <>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">原文或分享文字（一行一笔，自动排除首付/挂牌/车商收购）</span>
                <textarea
                  rows={5}
                  value={rawText}
                  onChange={e => setRawText(e.target.value)}
                  placeholder="例如：丰田 汉兰达 2021款 2.0T 四驱 4.8万公里 裸车成交 16.2万 2026-11-15"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-[#1d5bbf]"
                />
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50">
                  {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {ocrEnabled ? '选截图（本机 OCR 识别）' : '附截图对照'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => handleOcrFile(e.target.files?.[0])} />
                </label>
                <span className="text-[11px] text-slate-400">原图不落盘，识别后请核对小数点</span>
              </div>

              {imgPreview && <img src={imgPreview} alt="" className="max-h-56 rounded-xl border border-slate-200 object-contain" />}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">信息来源</span>
                  <input value={source} onChange={e => setSource(e.target.value)} placeholder="如：小红书 · 买家自述" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">城市（未披露可留空）</span>
                  <input value={city} onChange={e => setCity(e.target.value)} placeholder="深圳" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">原文链接</span>
                  <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                </label>
              </div>
            </>
          ) : (
            <form id="ref-review-form" onSubmit={submitReview} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">信息来源 *</span>
                  <input required value={source} onChange={e => setSource(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">城市</span>
                  <input value={city} onChange={e => setCity(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">原文链接</span>
                  <input type="url" value={url} onChange={e => setUrl(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                </label>
              </div>

              {imgPreview && <img src={imgPreview} alt="" className="max-h-48 rounded-xl border border-slate-200 object-contain" />}

              {rows.map((r, i) => (
                <fieldset key={i} className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1d5bbf]">第 {i + 1} 条</span>
                    {!editing && rows.length > 1 && (
                      <button type="button" onClick={() => setRows(prev => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {r.alert && <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1.5">{r.alert}</div>}
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700">原文摘录 *</span>
                    <textarea required rows={2} value={r.quote} onChange={e => setRows(prev => prev.map((x, idx) => idx === i ? { ...x, quote: e.target.value } : x))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <label className="space-y-1 col-span-2 sm:col-span-1">
                      <span className="text-slate-600">品牌车系 *</span>
                      <input required value={r.name} onChange={e => setRows(prev => prev.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600">年款配置</span>
                      <input value={r.spec} onChange={e => setRows(prev => prev.map((x, idx) => idx === i ? { ...x, spec: e.target.value } : x))} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600">成交价(万元) *</span>
                      <input required type="number" step="0.0001" min="0.0001" value={r.price ?? ''} onChange={e => setRows(prev => prev.map((x, idx) => idx === i ? { ...x, price: e.target.value ? Number(e.target.value) : null } : x))} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600">里程(整公里)</span>
                      <input type="number" min="0" value={r.km ?? ''} onChange={e => setRows(prev => prev.map((x, idx) => idx === i ? { ...x, km: e.target.value === '' ? null : Number(e.target.value) } : x))} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums" />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600">成交日(可空)</span>
                      <input type="date" value={r.date} onChange={e => setRows(prev => prev.map((x, idx) => idx === i ? { ...x, date: e.target.value } : x))} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs" />
                    </label>
                  </div>
                </fieldset>
              ))}

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} className="rounded border-slate-300 text-[#1d5bbf]" />
                我已逐条核对来源、裸车成交金额、里程和单位
              </label>
            </form>
          )}
        </div>

        <footer className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0 bg-slate-50/70">
          {step === 'input' ? (
            <>
              <button type="button" onClick={() => proceed(true)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white">
                手动填写
              </button>
              <button type="button" onClick={() => proceed(false)} className="px-4 py-2 rounded-lg bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798]">
                提取并核对
              </button>
            </>
          ) : (
            <>
              {!editing && (
                <button type="button" onClick={() => setStep('input')} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white">
                  返回原文
                </button>
              )}
              <button type="submit" form="ref-review-form" disabled={busy} className="px-4 py-2 rounded-lg bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798]">
                {busy ? '保存中…' : '确认保存'}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
