import type { StageKey, CheckStatus } from './types';

export const STAGE_LABELS: Record<StageKey, string> = {
  watch: '关注中',
  contact: '已联系',
  visit: '已实看',
  offer: '议价中',
  hold: '暂缓',
};

export const STAGE_OPTIONS: Array<{ key: StageKey; label: string }> = [
  { key: 'watch', label: '关注中' },
  { key: 'contact', label: '已联系' },
  { key: 'visit', label: '已实看' },
  { key: 'offer', label: '议价中' },
  { key: 'hold', label: '暂缓' },
];

export const REJECT_REASONS = [
  '重大事故/结构件',
  '调表嫌疑',
  '泡水/火烧风险',
  '高过户/营运性质',
  '价格虚高',
  '异地看车不便',
  '车况与描述不符',
  '已售/下架',
];

export const CHECK_STATUS_META: Record<CheckStatus, { label: string; color: string; bg: string }> = {
  pending: { label: '未查', color: 'text-slate-600', bg: 'bg-slate-100 border-slate-200' },
  pass: { label: '通过', color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
  warn: { label: '存疑', color: 'text-amber-700', bg: 'bg-amber-50 border-amber-200' },
  fail: { label: '踩坑', color: 'text-red-700', bg: 'bg-red-50 border-red-200' },
};

export interface ChecklistDef {
  id: string;
  group: '底线排查' | '实车车况' | '交易与手续';
  title: string;
  hint: string;
}

export const CHECKLIST_ITEMS: ChecklistDef[] = [
  { id: 'accident', group: '底线排查', title: '无重大事故/结构件损伤', hint: '核查 ABC 柱、纵梁、防撞梁、后备箱备胎槽焊点' },
  { id: 'fire', group: '底线排查', title: '无火烧痕迹', hint: '检查机舱线束、防火墙隔音棉、座椅下方是否烧蚀' },
  { id: 'flood', group: '底线排查', title: '无泡水/涉水记录', hint: '拉全安全带到底闻霉味、看座椅滑轨生锈及点烟器底部' },
  { id: 'mileage_check', group: '底线排查', title: '里程真实无调表', hint: '对照 4S 维保、出险、年检里程及方向盘/踏板磨损度' },
  { id: 'maintenance', group: '实车车况', title: '4S 维保记录完整', hint: '看首保至今是否连续、是否有大修或异常更换总成' },
  { id: 'insurance', group: '实车车况', title: '出险理赔金额核查', hint: '查历次赔付金额与部位，区分小刮蹭与高额大赔付' },
  { id: 'paint_glass', group: '实车车况', title: '漆面/钣金/玻璃日期', hint: '测全车漆膜仪数值，核对前后风挡及四门玻璃生产日期' },
  { id: 'engine_gearbox', group: '实车车况', title: '发动机/变速箱/底盘', hint: '冷车启动无异响、换挡平顺、底盘干爽无严重渗漏' },
  { id: 'interior_tires', group: '实车车况', title: '内饰/轮胎/易损件', hint: '核对四条轮胎年份花纹、刹车片厚度及电子功能按键' },
  { id: 'transfers', group: '交易与手续', title: '过户次数与使用性质', hint: '绿本确认是否非营运、排除网约/租赁/公户频过户' },
  { id: 'docs_mortgage', group: '交易与手续', title: '绿本/钥匙/无抵押查封', hint: '确认行驶证、登记证、两把钥匙、交强险及解押状态' },
  { id: 'price_fees', group: '交易与手续', title: '服务费/过户/质保写进合同', hint: '问清平台服务费、异地提档、是否含调表/三非包退条款' },
];

export const CITY_CHOICES = [
  { code: 'sz', label: '深圳' },
  { code: 'gz', label: '广州' },
  { code: 'dg', label: '东莞' },
  { code: 'fs', label: '佛山' },
  { code: 'huizhou', label: '惠州' },
  { code: 'zh', label: '珠海' },
  { code: 'zs', label: '中山' },
  { code: 'hz', label: '杭州' },
  { code: 'sh', label: '上海' },
  { code: 'bj', label: '北京' },
  { code: 'cd', label: '成都' },
  { code: 'wh', label: '武汉' },
  { code: 'nj', label: '南京' },
  { code: 'cq', label: '重庆' },
  { code: 'tj', label: '天津' },
];

export function formatWan(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return Number(v.toFixed(digits)).toString() + ' 万';
}

export function formatKm(km: number | null | undefined): string {
  if (km == null || !Number.isFinite(km)) return '里程待核';
  if (km < 10000) return `${km} 公里`;
  return `${(km / 10000).toFixed(2).replace(/\.?0+$/, '')} 万公里`;
}

export function shortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return String(iso).replace('T', ' ').slice(0, 16);
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return String(iso).slice(0, 10);
}

export function coverSrc(media: Array<{ local?: string; preview?: string; url?: string }> | undefined): string | null {
  if (!media || !media.length) return null;
  const first = media[0];
  const src = first.local || first.preview || first.url;
  if (!src) return null;
  if (/^(?:\/|https?:\/\/)/i.test(src)) return src;
  return '/' + src;
}
