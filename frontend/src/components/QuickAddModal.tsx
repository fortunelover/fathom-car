import { useState } from 'react';
import { X, Link2, MessageSquarePlus, Upload, Sparkles, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { parseClueHints } from '../utils/deals';
import type { ListingDetailResponse } from '../types';

interface Props {
  ocrEnabled: boolean;
  onClose: () => void;
  onImported: (detail: ListingDetailResponse) => void;
  onToast: (msg: string) => void;
}

export function QuickAddModal({ ocrEnabled, onClose, onImported, onToast }: Props) {
  const [mode, setMode] = useState<'url' | 'clue'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [starAfter, setStarAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Clue state
  const [rawText, setRawText] = useState('');
  const [title, setTitle] = useState('');
  const [sourceLabel, setSourceLabel] = useState('微信车商');
  const [clueUrl, setClueUrl] = useState('');
  const [price, setPrice] = useState('');
  const [mileage, setMileage] = useState('');
  const [licenseDate, setLicenseDate] = useState('');
  const [city, setCity] = useState('');
  const [condition, setCondition] = useState('');
  const [note, setNote] = useState('');
  const [verified, setVerified] = useState(false);

  async function handleUrlSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const detail = await api.importUrl(urlInput, starAfter);
      onToast(starAfter ? '已抓取详情并加入看车清单' : '已抓取并存入车源库');
      onImported(detail);
    } catch (err: any) {
      setError(err.message || '抓取失败');
    } finally {
      setBusy(false);
    }
  }

  function applyHints(text: string) {
    const h = parseClueHints(text);
    if (!title && h.title) setTitle(h.title);
    if (!price && h.price) setPrice(h.price);
    if (!mileage && h.mileage) setMileage(h.mileage);
    if (!licenseDate && h.licenseDate) setLicenseDate(h.licenseDate);
    if (!clueUrl && h.url) setClueUrl(h.url);
    if (!note) setNote(text.trim().slice(0, 600));
  }

  async function handleScreenshot(file: File | undefined) {
    if (!file || !ocrEnabled) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 16 * 1024 * 1024) {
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
      const b64 = dataUrl.split(',')[1];
      const { text } = await api.ocr(b64);
      const next = [rawText, text].filter(Boolean).join('\n');
      setRawText(next);
      applyHints(next);
      onToast('OCR 识别完成，请校对价格与里程');
    } catch (err: any) {
      setError(err.message || 'OCR 识别失败');
    } finally {
      setBusy(false);
    }
  }

  async function handleClueSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const detail = await api.createManual({
        title,
        sourceLabel,
        url: clueUrl,
        price,
        mileage,
        licenseDate,
        city,
        condition,
        note,
        verified,
      });
      onToast('线索已建档并加入看车清单');
      onImported(detail);
    } catch (err: any) {
      setError(err.message || '保存失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" onClick={onClose} className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]" aria-label="关闭" />
      <div className="relative w-full max-w-[560px] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-modal-in">
        <header className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">录入二手车源</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex border-b border-slate-100 px-5 gap-4">
          <button
            type="button"
            onClick={() => { setMode('url'); setError(''); }}
            className={`inline-flex items-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition ${
              mode === 'url' ? 'border-[#1d5bbf] text-[#1d5bbf]' : 'border-transparent text-slate-500'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" /> 瓜子单车链接
          </button>
          <button
            type="button"
            onClick={() => { setMode('clue'); setError(''); }}
            className={`inline-flex items-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition ${
              mode === 'clue' ? 'border-[#1d5bbf] text-[#1d5bbf]' : 'border-transparent text-slate-500'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" /> 微信/闲鱼/他站线索
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="mb-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2">{error}</div>
          )}

          {mode === 'url' ? (
            <form onSubmit={handleUrlSubmit} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">粘贴瓜子详情页链接或分享文字</span>
                <textarea
                  rows={3}
                  required
                  value={urlInput}
                  onChange={e => setUrlInput(e.target.value)}
                  placeholder="https://www.guazi.com/car-detail/c123456.html"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-[#1d5bbf]"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={starAfter}
                  onChange={e => setStarAfter(e.target.checked)}
                  className="rounded border-slate-300 text-[#1d5bbf]"
                />
                抓取完成后自动加入「看车清单」
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798] flex items-center justify-center gap-2"
              >
                {busy && <RefreshCw className="w-4 h-4 animate-spin" />}
                抓取详情并建档
              </button>
            </form>
          ) : (
            <form onSubmit={handleClueSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">粘贴朋友圈 / 闲鱼文字（可选）</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => applyHints(rawText)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1d5bbf] hover:underline"
                    >
                      <Sparkles className="w-3 h-3" /> 智能提取
                    </button>
                    {ocrEnabled && (
                      <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1d5bbf] cursor-pointer hover:underline">
                        <Upload className="w-3 h-3" /> OCR 截图
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => handleScreenshot(e.target.files?.[0])} />
                      </label>
                    )}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={rawText}
                  onChange={e => setRawText(e.target.value)}
                  placeholder="例如：21年汉兰达2.0T四驱豪华 4.2万公里 原版原漆 16.5万 深圳南山看车"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-[#1d5bbf]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">车型及配置 *</span>
                  <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="例如：丰田 汉兰达 2021款 2.0T 四驱豪华版" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">报价（如 16.5万）</span>
                  <input value={price} onChange={e => setPrice(e.target.value)} placeholder="16.5万" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">表显里程</span>
                  <input value={mileage} onChange={e => setMileage(e.target.value)} placeholder="4.2万公里" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">首次上牌</span>
                  <input value={licenseDate} onChange={e => setLicenseDate(e.target.value)} placeholder="2021-06" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">车辆所在地</span>
                  <input value={city} onChange={e => setCity(e.target.value)} placeholder="深圳" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">来源渠道</span>
                  <input value={sourceLabel} onChange={e => setSourceLabel(e.target.value)} placeholder="微信车商 / 闲鱼 / 懂车帝" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">车况自述</span>
                  <input value={condition} onChange={e => setCondition(e.target.value)} placeholder="原版原漆 / 局部补漆" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">原帖链接（选填）</span>
                  <input type="url" value={clueUrl} onChange={e => setClueUrl(e.target.value)} placeholder="https://…" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:border-[#1d5bbf]" />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">备注</span>
                  <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="车商微信号尾号、看车地址、待核查点…" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:border-[#1d5bbf]" />
                </label>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" required checked={verified} onChange={e => setVerified(e.target.checked)} className="rounded border-slate-300 text-[#1d5bbf]" />
                我已核实该线索对应一辆具体待售二手车
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-[#1d5bbf] text-white text-sm font-semibold hover:bg-[#164798]"
              >
                保存线索并加入清单
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
