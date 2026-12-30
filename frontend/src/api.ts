import type {
  ListingDetailResponse,
  ListingsQueryResult,
  MarketAnalytics,
  OverviewAnalytics,
  WatchTarget,
  WatchTargetSummary,
  DealReference,
  XhsState,
} from './types';

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    cache: 'no-store',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new Error(`服务响应异常（${res.status}）`);
  }
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `请求失败（${res.status}）`);
  }
  return data as T;
}

export const api = {
  overview: () => request<{ ok: true } & OverviewAnalytics>('/api/analytics/overview'),
  market: (params: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== ''));
    return request<{ ok: true } & MarketAnalytics>('/api/analytics/market?' + qs.toString());
  },
  listings: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === '' || v === false) continue;
      qs.set(k, v === true ? '1' : String(v));
    }
    return request<{ ok: true } & ListingsQueryResult>('/api/listings?' + qs.toString());
  },
  listingDetail: (id: string) => request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}`),
  importUrl: (url: string, star = false) =>
    request<{ ok: true } & ListingDetailResponse>('/api/listings/import-url', {
      method: 'POST',
      body: JSON.stringify({ url, star }),
    }),
  createManual: (payload: Record<string, unknown>) =>
    request<{ ok: true } & ListingDetailResponse>('/api/listings/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  star: (id: string, starred: boolean) =>
    request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}/star`, {
      method: 'POST',
      body: JSON.stringify({ starred }),
    }),
  reject: (id: string, rejected: boolean, reason = '') =>
    request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ rejected, reason }),
    }),
  recheck: (id: string) =>
    request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}/recheck`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  saveInspection: (id: string, patch: Record<string, unknown>) =>
    request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}/inspection`, {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  uploadAttachment: (id: string, filename: string, mime: string, base64: string) =>
    request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}/attachments`, {
      method: 'POST',
      body: JSON.stringify({ filename, mime, base64 }),
    }),
  deleteAttachment: (id: string, attId: string) =>
    request<{ ok: true } & ListingDetailResponse>(`/api/listings/${id}/attachments/${attId}`, {
      method: 'DELETE',
    }),
  syncGuaziCatalog: (params: { city: string; q?: string; brand?: string; series?: string; page?: number; refresh?: boolean }) => {
    const qs = new URLSearchParams({ city: params.city });
    if (params.q) qs.set('q', params.q);
    if (params.brand) qs.set('brand', params.brand);
    if (params.series) qs.set('series', params.series);
    if (params.page) qs.set('page', String(params.page));
    if (params.refresh) qs.set('refresh', '1');
    return request<{
      ok: true;
      rows: { scope: string; station: string; sampled: number; url: string; observedAt: string; stale: boolean; brands: Array<{ value: string; label: string }>; models: Array<{ value: string; label: string }> };
      synced: { total: number; added: number; dropped: number };
    }>('/api/plugins/guazi/catalog?' + qs.toString());
  },
  watchlist: () => request<{ ok: true; targets: WatchTarget[]; cities: Record<string, string> }>('/api/watchlist'),
  createWatch: (payload: Record<string, unknown>) =>
    request<{ ok: true; target: WatchTarget }>('/api/watchlist', { method: 'POST', body: JSON.stringify(payload) }),
  updateWatch: (id: string, payload: Record<string, unknown>) =>
    request<{ ok: true; target: WatchTarget }>(`/api/watchlist/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteWatch: (id: string) =>
    request<{ ok: true; removed: string }>(`/api/watchlist/${id}`, { method: 'DELETE' }),
  runWatch: (id: string) =>
    request<{ ok: true; target: WatchTarget; summary: WatchTargetSummary; changedIds: string[] }>(`/api/watchlist/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  runAllWatches: () =>
    request<{ ok: true; results: Array<{ target: WatchTarget; summary: WatchTargetSummary; changedIds: string[] }> }>('/api/watchlist/run-all', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  references: () =>
    request<{ ok: true; rows: DealReference[]; ocr: boolean; canResearch: boolean }>('/api/references'),
  saveReferences: (body: Record<string, unknown>) =>
    request<{ ok: true; rows: DealReference[]; saved: number; skipped: number }>('/api/references', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  ocr: (pngBase64: string) =>
    request<{ ok: true; text: string }>('/api/references/ocr', {
      method: 'POST',
      body: JSON.stringify({ png: pngBase64 }),
    }),
  launchResearch: (target?: string) =>
    request<{ ok: true }>('/api/market/launch', {
      method: 'POST',
      body: JSON.stringify(target ? { group: 'car', target } : { group: 'car' }),
    }),
  xhsAction: (action: string, body: Record<string, unknown> = {}) =>
    request<{ ok: true; state: XhsState }>(`/api/xhs-account/${action}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
