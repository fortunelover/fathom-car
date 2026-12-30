// The catalogue is independent of live listings. Keep each figure tied to its market and date.
export type Source = { label: string; url: string };

export interface ChinaTrim {
  /** Mainland retail model year, separate from launch date and first registration. */
  year: number;
  name: string;
  /** Historical new-car list price, in 10,000 CNY. */
  priceWan: number | null;
  note: string;
  sources: string[];
}

export interface Variant {
  id: string;
  name: string;
  engine: string;
  displacement: string;
  layout: string;
  years: string;
  specYear: number;
  ps: number | null;
  torque: number | null;
  gearbox: string;
  zeroTo100: number | null;
  headline: string;
  description: string;
  trims: ChinaTrim[];
  sources: string[];
}

export interface ArchiveItem {
  label: string;
  title: string;
  body: string;
  sources: string[];
}

export interface ArchivePhoto {
  src: string;
  alt: string;
  label: string;
  credit: string;
  url: string;
  license?: string;
}

export interface Story {
  id: string;
  brand: string;
  model: string;
  name: string;
  code: string;
  from: number;
  to: number;
  defaultVariant?: string;
  specMarket?: string;
  sources: Record<string, Source>;
  subtitle: string;
  intro: string;
  photos: ArchivePhoto[];
  variants: Variant[];
  history: ArchiveItem[];
  reviews: ArchiveItem[];
  ownership: ArchiveItem[];
}

export interface StoryCard extends Pick<Story,'id'|'brand'|'model'|'name'|'code'|'from'|'to'|'subtitle'|'intro'> {
  cover: ArchivePhoto | null;
  variants: number;
  trims: number;
  sources: number;
  history: number;
  reviews: number;
  ownership: number;
  count?: number;
  reading: {title:string;body:string;label:string};
  hit?: StoryHit;
  more?: StoryHit[];
}

export interface StoryHit {
  title: string;
  topic: string;
  variant?: string;
  index?: number;
}

export function storyLink(id:string, version='', topic='specs', index?:number) {
  const root = '#story/' + encodeURIComponent(id);
  if (!version && topic==='specs' && index==null) return root;
  return root + '/' + (version || 'default') + '/' + topic + (index!=null ? '?read='+index : '');
}
