import type { Story, StoryCard } from './stories';
import { request } from '../api';
import type { CarListing, ModelFilter, WatchTargetSummary } from '../types';

export interface CatalogRow {
  id: string;
  brand: string;
  name: string;
  generation: string;
  chassis: string;
  localModel: string;
  from: number | null;
  to: number | null;
  engineCount: number;
}
export interface CatalogDetail extends CatalogRow {
  stories: StoryCard[];
  family: (CatalogRow & {fuels:string[];drive:string[];minHp:number|null;maxHp:number|null})[];
  engines: { name: string; specs: Record<string,string> }[];
}
export interface CatalogResult {
  items: CatalogRow[];
  stories: StoryCard[];
  brands: string[];
  page: number;
  pageSize: number;
  total: number;
  stats: { brands: number; models: number; generations: number; engines: number };
}
export interface Note {
  id: string;
  title: string;
  revision: number;
  modified: string;
  note: string;
  favorite: boolean;
}
interface Match { item: CarListing; reasons: string[] }
export interface MatchResults {
  matched: Match[];
  review: Match[];
  priced: number;
  median: number | null;
}
function qs(query: Record<string, string | number | undefined | null>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== '' && value != null) params.set(key, String(value));
  }
  return params.toString();
}
const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) });
export const atlas = {
  stories: (signal:AbortSignal) => request<{stories:StoryCard[]}>('/api/atlas/stories',{signal}),
  story: (id:string,signal:AbortSignal) => request<{story:Story}>('/api/atlas/stories/'+encodeURIComponent(id),{signal}),
  search: (q: string, brand: string, page: number, signal: AbortSignal) =>
    request<CatalogResult>('/api/atlas/catalog?' + qs({ q, brand, page }), { signal }),
  detail: (id: string, signal: AbortSignal) =>
    request<{data: CatalogDetail}>('/api/atlas/catalog/' + encodeURIComponent(id), { signal }),
  matches: (filter: ModelFilter, maxPrice: string, maxKm: string, minYear: string, signal: AbortSignal) =>
    request<MatchResults>('/api/atlas/matches?' + qs({ ...filter, maxPrice, maxKm, minYear }), { signal }),
  scan: (target: object) => request<{summary: WatchTargetSummary}>('/api/atlas/scan', post(target)),
  notes: () => request<{notes: Note[]}>('/api/atlas/notes'),
  save: (value: Omit<Note, 'modified'>) => request<{note: Note | null}>('/api/atlas/notes', post(value)),
};

export interface AtlasContext {
  notes: Note[];
  onNote: (id: string, note: Note | null) => void;
  onToast: (msg: string) => void;
  refreshTick: number;
  onChanged: () => void;
  onOpenListing: (id: string) => void;
  onResearch: (target: string) => void;
  onQuickAdd: () => void;
}

export function modelHref(id: string) {
  if (id.startsWith('story-')) return '#story/' + encodeURIComponent(id.slice(6));
  return id === 'bmw-e89' ? '#story/e89' : '#model/' + encodeURIComponent(id);
}
export function years(row: CatalogRow) {
  return row.from ? (row.to === row.from ? String(row.from) : row.from + ' – ' + (row.to || '…')) : '年份待补';
}
export function catalogName(row: CatalogRow) {
  return (row.name.toLowerCase().startsWith(row.brand.toLowerCase() + ' ') ? '' : row.brand + ' ') + row.name;
}
