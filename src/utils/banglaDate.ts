import type { HolidayEntry } from '../types';

export const DHAKA_TIMEZONE = 'Asia/Dhaka';

export const BANGLA_WEEKDAYS = [
  'রবিবার',     // 0 - Sunday
  'সোমবার',     // 1 - Monday
  'মঙ্গলবার',   // 2 - Tuesday
  'বুধবার',     // 3 - Wednesday
  'বৃহস্পতিবার', // 4 - Thursday
  'শুক্রবার',   // 5 - Friday (Weekly Holiday)
  'শনিবার',     // 6 - Saturday (Weekly Holiday)
] as const;

export const ENGLISH_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Returns today's date in YYYY-MM-DD formatted in Asia/Dhaka timezone.
 */
export function getDhakaTodayDateStr(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns a clean Asia/Dhaka human-readable timestamp string (e.g. "2026-12-13 02:15:30 PM BDT").
 */
export function formatDhakaDateTime(input: Date | { toDate?: () => Date } | string | null | undefined): string {
  if (!input) return 'Syncing...';
  let date: Date;
  if (typeof input === 'string') {
    date = new Date(input);
  } else if (input instanceof Date) {
    date = input;
  } else if (typeof input === 'object' && typeof input.toDate === 'function') {
    date = input.toDate();
  } else {
    return '—';
  }
  if (Number.isNaN(date.getTime())) return '—';

  return (
    new Intl.DateTimeFormat('en-GB', {
      timeZone: DHAKA_TIMEZONE,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date) + ' (BDT)'
  );
}

/**
 * Parses a YYYY-MM-DD calendar string safely without local timezone drift.
 * Returns day-of-week index 0 (Sunday) .. 6 (Saturday).
 */
export function getWeekdayIndex(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  // Noon UTC ensures no DST/offset date shift across any browser timezone
  const utcDate = new Date(Date.UTC(year, month, day, 12, 0, 0));
  return utcDate.getUTCDay();
}

export interface DateHolidayInfo {
  dateStr: string;
  weekdayIndex: number;
  banglaWeekday: string;
  englishWeekday: string;
  isWeeklyHoliday: boolean; // Friday (5) or Saturday (6)
  specialHoliday: HolidayEntry | null;
  isHoliday: boolean;
  holidayLabel: string | null;
  colorClass: string; // 'text-red-600' for holidays, 'text-slate-900' for working days
}

/**
 * Automatically derives Bengali weekday and Bangladesh holiday status/color for a transaction date.
 */
export function getBanglaDateInfo(
  dateStr: string,
  customHolidays: HolidayEntry[] = []
): DateHolidayInfo {
  const weekdayIndex = getWeekdayIndex(dateStr);
  const banglaWeekday = BANGLA_WEEKDAYS[weekdayIndex];
  const englishWeekday = ENGLISH_WEEKDAYS[weekdayIndex];
  const isWeeklyHoliday = weekdayIndex === 5 || weekdayIndex === 6; // Friday & Saturday
  const specialHoliday = customHolidays.find((h) => h.date === dateStr) ?? null;
  const isHoliday = isWeeklyHoliday || specialHoliday !== null;

  let holidayLabel: string | null = null;
  if (specialHoliday && isWeeklyHoliday) {
    holidayLabel = `Weekly Holiday & ${specialHoliday.title}`;
  } else if (specialHoliday) {
    holidayLabel = `${specialHoliday.category === 'government' ? 'Govt. Holiday' : 'Holiday'}: ${specialHoliday.title}`;
  } else if (isWeeklyHoliday) {
    holidayLabel = 'Weekly Holiday';
  }

  return {
    dateStr,
    weekdayIndex,
    banglaWeekday,
    englishWeekday,
    isWeeklyHoliday,
    specialHoliday,
    isHoliday,
    holidayLabel,
    colorClass: isHoliday ? 'text-red-600' : 'text-slate-900',
  };
}

/**
 * Formats Bangladeshi Taka (BDT / ৳) cleanly with 2 decimal precision if fractional, or clean grouping.
 */
export function formatBDT(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const hasDecimals = Math.round(abs * 100) % 100 !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${safe < 0 ? '-' : ''}৳${formatted}`;
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays, 12, 0, 0));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export type DateRangePreset = 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';

export function resolveDateRange(
  preset: DateRangePreset,
  customFrom?: string,
  customTo?: string,
  referenceToday?: string
): { from: string | null; to: string | null } {
  const today = referenceToday ?? getDhakaTodayDateStr();
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const yest = addDaysToDateStr(today, -1);
      return { from: yest, to: yest };
    }
    case 'this_week': {
      // Bangladesh week runs Sunday (0) .. Saturday (6)
      const dow = getWeekdayIndex(today);
      return { from: addDaysToDateStr(today, -dow), to: today };
    }
    case 'this_month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'custom':
      return { from: customFrom || null, to: customTo || null };
    case 'all':
    default:
      return { from: null, to: null };
  }
}

export function isDateInRange(dateStr: string, from: string | null, to: string | null): boolean {
  if (from && dateStr < from) return false;
  if (to && dateStr > to) return false;
  return true;
}

/**
 * Default seedable official Bangladesh holidays for a year (can be customized by Group Admin).
 */
export function getDefaultBangladeshHolidays(year: number): Array<{ date: string; title: string; category: 'government' }> {
  return [
    { date: `${year}-02-21`, title: 'Shaheed Day & International Mother Language Day', category: 'government' },
    { date: `${year}-03-26`, title: 'Independence & National Day', category: 'government' },
    { date: `${year}-04-14`, title: 'Pahela Baishakh (Bengali New Year)', category: 'government' },
    { date: `${year}-05-01`, title: 'May Day', category: 'government' },
    { date: `${year}-12-16`, title: 'Victory Day', category: 'government' },
    { date: `${year}-12-25`, title: 'Christmas Day', category: 'government' },
  ];
}
