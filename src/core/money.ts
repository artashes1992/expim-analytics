// Деньги внутри системы — целые копейки. Здесь перевод из рублей и форматирование для экрана.

export function rubToKop(rub: number | string): number {
  const n = typeof rub === 'string' ? Number(rub.replace(/\s/g, '').replace(',', '.')) : rub;
  if (!Number.isFinite(n)) throw new Error(`Некорректная сумма: ${rub}`);
  return Math.round(n * 100);
}

const rubFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const rubFmtKop = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pctFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

/** 161000 → «1 610 ₽», 150050 → «1 500,50 ₽» (копейки показываются, только если они есть). */
export function formatRub(kop: number): string {
  return `${(kop % 100 === 0 ? rubFmt : rubFmtKop).format(kop / 100)}\u00a0₽`;
}

/** Со знаком: «+400 ₽», «−30 ₽». */
export function formatRubSigned(kop: number): string {
  if (kop === 0) return formatRub(0);
  return `${kop > 0 ? '+' : '−'}${formatRub(Math.abs(kop))}`;
}

export function formatPct(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : `${pctFmt.format(value)}%`;
}

/** Доля a от b в процентах или null, если b = 0. */
export function share(a: number, b: number): number | null {
  return b === 0 ? null : (100 * a) / b;
}

/** '2026-12-05' → '05.12.2026'. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/** '2026-12-05' → '05.12'. */
export function formatDateShort(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}.${m}`;
}

export function formatQty(n: number): string {
  return `${new Intl.NumberFormat('ru-RU').format(n)}\u00a0шт.`;
}

/** Русское склонение: plural(3, ['продажа', 'продажи', 'продаж']) → 'продажи'. */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}
