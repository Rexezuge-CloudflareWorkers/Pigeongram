import type { TFunction } from 'i18next';
import { i18n } from './i18n';

/**
Number, money, duration and period formatting for service-action labels.

Amounts arrive as decimal strings in the currency's smallest unit (the
bridge never trusts a float with money), so the decimal point is placed
textually and only the grouped integer part goes through `Intl`.
*/

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 31 * DAY;
const YEAR = 365 * DAY;

/**
A whole-unit period in the reader's language, pluralised by i18next.
*/
export function formatServicePeriod(t: TFunction, seconds: number): string {
  if (seconds < MINUTE) return periodSeconds(t, Math.round(seconds));
  if (seconds < HOUR) return periodMinutes(t, Math.floor(seconds / MINUTE));
  if (seconds < DAY) return periodHours(t, Math.floor(seconds / HOUR));
  if (seconds < WEEK) return periodDays(t, Math.floor(seconds / DAY));
  if (seconds < MONTH) {
    const days = Math.floor(seconds / DAY);
    const weeks = Math.floor(days / 7);
    const rest = days % 7;
    return rest === 0 ? periodWeeks(t, weeks) : `${periodWeeks(t, weeks)} ${periodDays(t, rest)}`;
  }
  if (seconds <= MONTH * 11) return periodMonths(t, Math.floor(seconds / MONTH));
  return periodYears(t, Math.round(seconds / YEAR));
}

function periodSeconds(t: TFunction, count: number): string {
  return t('service.periodSecond', '{{count}} Seconds', { count });
}
function periodMinutes(t: TFunction, count: number): string {
  return t('service.periodMinute', '{{count}} Minutes', { count });
}
function periodHours(t: TFunction, count: number): string {
  return t('service.periodHour', '{{count}} Hours', { count });
}
function periodDays(t: TFunction, count: number): string {
  return t('service.periodDay', '{{count}} Days', { count });
}
function periodWeeks(t: TFunction, count: number): string {
  return t('service.periodWeek', '{{count}} Weeks', { count });
}
function periodMonths(t: TFunction, count: number): string {
  return t('service.periodMonth', '{{count}} Months', { count });
}
function periodYears(t: TFunction, count: number): string {
  return t('service.periodYear', '{{count}} Years', { count });
}

/**
A call duration as `m:ss`, the way every chat client renders it.
*/
export function formatServiceDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

const EXPONENTS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, XTR: 0, TON: 9 };

/**
A smallest-units amount with its currency: `1250` USD cents as `12.5 USD`.
*/
export function formatServiceMoney(amount: string | null, currency: string | null): string {
  if (amount === null || currency === null) return '';
  const exponent = EXPONENTS[currency.toUpperCase()] ?? 2;
  const negative = amount.startsWith('-');
  const digits = (negative ? amount.slice(1) : amount).replaceAll(/\D/g, '') || '0';
  const grouped = (whole: string): string => new Intl.NumberFormat(i18n.language).format(BigInt(whole));
  if (exponent === 0) return `${negative ? '-' : ''}${grouped(digits)} ${currency}`;
  const padded = digits.padStart(exponent + 1, '0');
  const whole = grouped(padded.slice(0, -exponent));
  let fraction = padded.slice(-exponent);
  while (fraction.endsWith('0')) fraction = fraction.slice(0, -1);
  if (fraction.length === 0) return `${negative ? '-' : ''}${whole} ${currency}`;
  const separator = new Intl.NumberFormat(i18n.language).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? '.';
  return `${negative ? '-' : ''}${whole}${separator}${fraction} ${currency}`;
}

/**
A whole-stars amount, grouped in the reader's language.
*/
export function formatServiceStars(stars: string | null): string {
  if (stars === null) return '';
  try {
    return new Intl.NumberFormat(i18n.language).format(BigInt(stars));
  } catch {
    return stars;
  }
}

/**
A grouped whole number for counts and scores.
*/
export function formatServiceNumber(value: number): string {
  return new Intl.NumberFormat(i18n.language).format(value);
}
