import { useEffect, useRef, useState } from 'react';
import { X, RefreshCw, QrCode, UserCheck } from 'lucide-react';
import { api } from '../api';
import type { XhsState } from '../types';

interface Props {
  onClose: () => void;
}

export function XhsAccountModal({ onClose }: Props) {
  const [state, setState] = useState<XhsState | null>(null);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<XhsState | null>(null);

  function stopPoll() {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  async function run(action: string, body: Record<string, unknown> = {}) {
    if (action !== 'poll') setLoading(true);
    try {
      const { state: next } = await api.xhsAction(action, body);
      if (['waiting', 'scanned'].includes(next.phase)) {
        const merged: XhsState = {
          ...next,
          qr: next.qr || pendingRef.current?.qr,
          userCode: next.userCode || pendingRef.current?.userCode,
        };
        pendingRef.current = merged;
        setState(merged);
        stopPoll();
        timerRef.current = window.setTimeout(() => {
          run('poll', { attempt: merged.attempt });
        }, Math.max(800, (next.after ?? 3000) + 100));
      } else {
        stopPoll();
        pendingRef.current = null;
        setState(next);
      }
    } catch {
      stopPoll();
      setState({ phase: 'error', error: '无法连接本机账号服务，请通过 127.0.0.1:13024 本机预览访问。' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    run('status');
    return () => {
      stopPoll();
      if (pendingRef.current?.attempt) {
        api.xhsAction('cancel', { attempt: pendingRef.current.attempt }).catch(() => {});
      }
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" onClick={onClose} className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px]" aria-label="关闭" />
      <div className="relative w-full max-w-[440px] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-modal-in">
        <header className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">小红书账号绑定</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="p-5 space-y-4 text-sm text-slate-700">
          {loading || !state ? (
            <div className="py-10 flex items-center justify-center gap-2 text-slate-500">
              <RefreshCw className="w-4 h-4 animate-spin" /> 正在检查本机授权状态…
            </div>
          ) : state.phase === 'setup' ? (
            <div className="space-y-3 text-xs leading-relaxed">
              <div className="font-semibold text-slate-900 text-sm">需先配置小红书开放平台应用</div>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-600">
                <li>在小红书开放平台创建「车机 / Web 应用」并申请 basic_info 权限。</li>
                <li>在本机双击项目根目录的 <code>配置小红书授权.cmd</code> 输入 app_id 和 app_secret。</li>
                <li>凭据通过当前 Windows 账号 DPAPI 加密保存于 <code>data/</code>。</li>
              </ol>
              <button type="button" onClick={() => run('status')} className="px-4 py-2 rounded-lg bg-[#1d5bbf] text-white font-semibold">
                检查配置
              </button>
            </div>
          ) : state.phase === 'ready' ? (
            <div className="space-y-3 text-center py-4">
              {state.notice && <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg py-2">{state.notice}</p>}
              <QrCode className="w-10 h-10 text-[#1d5bbf] mx-auto" />
              <p className="text-xs text-slate-500">使用小红书 App 扫码绑定（仅确认身份，不包含读帖权限）。</p>
              <button type="button" onClick={() => run('start')} className="px-5 py-2 rounded-xl bg-[#1d5bbf] text-white text-xs font-semibold hover:bg-[#164798]">
                获取授权二维码
              </button>
            </div>
          ) : (state.phase === 'waiting' || state.phase === 'scanned') ? (
            <div className="space-y-3 text-center py-2">
              <div className="font-semibold">{state.phase === 'scanned' ? '已扫码，请在手机确认' : '用小红书 App 扫码'}</div>
              {state.qr && <img src={state.qr} alt="小红书授权二维码" className="w-48 h-48 mx-auto border border-slate-200 rounded-xl p-2" />}
              <div className="text-xs text-slate-600">验证码：<b className="text-base tracking-wider">{state.userCode}</b></div>
              <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-lg border border-slate-300 text-xs">取消</button>
            </div>
          ) : state.phase === 'bound' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                <UserCheck className="w-5 h-5" /> {state.name || '已绑定小红书账号'}
              </div>
              <div className="text-xs text-slate-500 space-y-1 bg-slate-50 p-3 rounded-xl">
                <div>绑定时间：{state.boundAt ? new Date(state.boundAt).toLocaleString('zh-CN', { hour12: false }) : '—'}</div>
                <div>上次核验：{state.checkedAt ? new Date(state.checkedAt).toLocaleString('zh-CN', { hour12: false }) : '未核验'}</div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => run('check', { binding: state.binding })} className="px-3.5 py-2 rounded-lg bg-[#1d5bbf] text-white text-xs font-semibold">
                  核验账号
                </button>
                <button type="button" onClick={() => run('forget', { binding: state.binding })} className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs text-slate-700">
                  清除本机绑定
                </button>
                <button type="button" onClick={() => run('revoke', { binding: state.binding })} className="px-3.5 py-2 rounded-lg border border-red-200 text-xs text-red-600">
                  解除平台授权
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-slate-600">
              <p className="text-red-600">{state.error || '未完成操作'}</p>
              <button type="button" onClick={() => run('status')} className="px-4 py-2 rounded-lg border border-slate-300 font-semibold">
                返回重试
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
