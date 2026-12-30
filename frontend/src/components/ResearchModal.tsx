import { useState } from 'react';
import { X, Copy, Check, ArrowRight } from 'lucide-react';
import { api } from '../api';

interface Props {
  canResearch: boolean;
  initialTarget?: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ResearchModal({ canResearch, onClose, onToast, initialTarget = '' }: Props) {
  const [target, setTarget] = useState(initialTarget);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState('');

  const prompt = `请在本机 Fathom 看车项目按 docs/手动调研.md 执行一次二手车调研${target.trim() ? `（优先查「${target.trim()}」）` : ''}，使用 Orca 内置浏览器核对小红书原帖，查重后只收录符合条件的二手车成交参考。`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setStatus('已复制调研要求，可粘贴到 Orca 对话。');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus(prompt);
    }
  }

  async function handleLaunch() {
    setBusy(true);
    setStatus('正在向本机 Orca 发起 Codex 对话…');
    try {
      await api.launchResearch(target.trim() || undefined);
      setStatus('已发起本次调研，请在 Orca 窗口查看进度；如需登录请在浏览器完成。');
      onToast('已发起二手车小红书调研');
    } catch (e: any) {
      setStatus(e.message || '启动失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" onClick={onClose} className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]" aria-label="关闭" />
      <div className="relative w-full max-w-[500px] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-modal-in">
        <header className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">手动调研小红书成交价</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="p-5 space-y-4 text-sm text-slate-700 leading-relaxed">
          <p className="text-xs text-slate-500">
            按当前车库或指定车系，在 Orca 内置浏览器中核对小红书原帖正文，排除金融特价、首付月供和车商收购价，审核通过后自动入库。单次运行，无定时任务。
          </p>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">优先调研车系（选填）</span>
            <input
              value={target}
              onChange={e => setTarget(e.target.value)}
              placeholder="例如：汉兰达 2.0T 或 凯美瑞 2.5"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-[#1d5bbf]"
            />
          </label>

          {status && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#164798] px-3 py-2.5">
              {status}
            </div>
          )}
        </div>

        <footer className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            复制调研要求
          </button>
          {canResearch && (
            <button
              type="button"
              disabled={busy}
              onClick={handleLaunch}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798] disabled:opacity-60"
            >
              在 Orca 启动一次 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
