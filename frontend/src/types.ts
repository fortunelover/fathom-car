export type RouteView =
  | 'discover'
  | 'atlas'
  | 'model'
  | 'research'
  | 'overview'
  | 'listings'
  | 'watchlist'
  | 'candidates'
  | 'references'
  | 'rejected';

export type StageKey = 'watch' | 'contact' | 'visit' | 'offer' | 'hold';
export type CheckStatus = 'pending' | 'pass' | 'warn' | 'fail';

export interface MediaItem {
  url: string;
  preview?: string;
  local?: string;
  type?: string;
  alt?: string;
}

export interface InspectionSummary {
  stage: StageKey;
  checklistDone: number;
  checklistTotal: number;
  checklistFails: number;
  checklistWarns: number;
  landedTotalWan: number | null;
  hasNotes: boolean;
  attachmentsCount: number;
}

export interface MarketPosition {
  medianPriceWan: number;
  sampleCount: number;
  deviationPct: number;
}

export interface CarListing {
  id: string;
  source: string;
  sourceLabel: string;
  url: string;
  listingId: string;
  title: string;
  brand: string;
  series: string;
  modelYear: number | null;
  registrationYear: number | null;
  licenseDate: string;
  platformLicenseDate: string;
  mileageKm: number | null;
  mileageText: string;
  platformMileageText: string;
  listPriceWan: number | null;
  priceWan: number | null;
  platformPriceWan: number | null;
  effectivePriceWan: number | null;
  priceText: string;
  platformPriceText: string;
  priceNote: string;
  stationCity: string;
  displayCity: string;
  carCity: string;
  platformCarCity: string;
  cityNote: string;
  isForeignCity: boolean;
  conditionText: string;
  transferCount: string;
  gearbox: string;
  color: string;
  energy: string;
  media: MediaItem[];
  status: 'active' | 'unavailable';
  detailVerified: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  lastVerifiedAt: string | null;
  checkedAt: string | null;
  starred: boolean;
  rejected: boolean;
  rejectReason: string;
  rejectedAt: string | null;
  daysOnMarket: number;
  initialPriceWan: number | null;
  currentPriceWan: number | null;
  priceDropWan: number;
  priceChangeCount: number;
  inspectionSummary: InspectionSummary;
  marketPosition: MarketPosition | null;
}

export interface PriceHistoryEntry {
  id: number;
  priceWan: number | null;
  priceText: string;
  status: string;
  kind: string;
  observedAt: string;
}

export interface CostBreakdown {
  targetPriceWan?: number;
  serviceFeeYuan?: number;
  transferFeeYuan?: number;
  prepFeeYuan?: number;
  insuranceYuan?: number;
  newCarMsrpWan?: number;
}

export interface ChecklistItemState {
  status: CheckStatus;
  note: string;
}

export interface AttachmentItem {
  id: string;
  name: string;
  url: string;
  mime: string;
  addedAt: string;
}

export interface InspectionData {
  stage: StageKey;
  note: string;
  overrideFields: Record<string, string>;
  costs: CostBreakdown;
  checklist: Record<string, ChecklistItemState>;
  attachments: AttachmentItem[];
  verifiedAt: string | null;
  updatedAt: string | null;
}

export interface DealReference {
  id: string;
  group: 'car';
  name: string;
  city: string;
  date: string;
  price: number;
  area: null;
  km: number | null;
  spec: string;
  note: string;
  source: string;
  url: string;
  file: string;
  quote: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListingDetailResponse {
  related?: {id:string;generation:string}[];
  stories?: { id:string; code:string; name:string; variant:string|null; label:string; trim?:{year:number;name:string;priceWan:number|null;index:number}|null }[];
  item: CarListing;
  priceHistory: PriceHistoryEntry[];
  inspection: InspectionData;
  references: DealReference[];
}

export interface ModelFilter {
  storyId?: string;
  catalogId?: string;
  brand: string;
  model: string;
  generation?: string;
  variant?: string;
  from?: number | null;
  to?: number | null;
}

export interface WatchTargetSummary {
  review?: number;
  reviewCandidates?: { title: string; url: string; stationCity: string; priceWan: number | null; reasons: string[] }[];
  ranAt?: string;
  cities?: string[];
  fetched?: number;
  matched?: number;
  added?: number;
  priceDropped?: number;
  priceRaised?: number;
  errors?: string[];
}

export interface WatchTarget {
  modelFilter?: ModelFilter | null;
  id: string;
  name: string;
  brand: string;
  series: string;
  keyword: string;
  cities: string[];
  maxPriceWan: number | null;
  maxKmWan: number | null;
  minYear: number | null;
  pagesPerCity: number;
  lastRunAt: string | null;
  lastSummary: WatchTargetSummary;
  createdAt: string;
  updatedAt: string;
}

export interface MarketPoint {
  id: string;
  title: string;
  series: string;
  priceWan: number;
  kmWan: number;
  year: number | null;
  city: string;
  starred: boolean;
  rejected: boolean;
  rejectReason: string;
  priceDropWan: number;
  detailVerified: boolean;
  sourceLabel: string;
}

export interface MarketReferencePoint {
  id: string;
  name: string;
  spec: string;
  city: string;
  priceWan: number;
  kmWan: number | null;
  date: string;
  source: string;
}

export interface MarketAnalytics {
  series: string;
  seriesOptions: Array<{ name: string; count: number }>;
  points: MarketPoint[];
  references: MarketReferencePoint[];
  stats: {
    count: number;
    medianPriceWan: number | null;
    p25PriceWan: number | null;
    p75PriceWan: number | null;
    lowestPriceWan: number | null;
    highestPriceWan: number | null;
    avgKmWan: number | null;
    droppedCount: number;
  };
}

export interface OverviewAnalytics {
  totals: {
    activeListings: number;
    watchlistCount: number;
    starredCount: number;
    rejectedCount: number;
    referencesCount: number;
    droppedCount: number;
  };
  topDrops: CarListing[];
  newestListings: CarListing[];
  topSeries: Array<{ name: string; count: number }>;
  cities: Record<string, string>;
}

export interface ListingsQueryResult {
  items: CarListing[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: {
    cities: string[];
    brands: string[];
    series: string[];
  };
}

export interface XhsState {
  phase: 'setup' | 'ready' | 'waiting' | 'scanned' | 'bound' | 'expired' | 'error' | 'unsupported' | 'cancelled';
  notice?: string;
  error?: string;
  qr?: string;
  userCode?: string;
  attempt?: string;
  binding?: string;
  name?: string;
  boundAt?: number;
  checkedAt?: number;
  needsCheck?: boolean;
  needsLogin?: boolean;
  ttl?: number;
  after?: number;
}
