import type { RecapType } from "@lymi/core";

export const RECAP_NAME = "Lymi Remembered";

export const TYPE_NAMES: Record<RecapType, string> = {
  "early-bird": "Early Bird",
  daylight: "Daylight Learner",
  "lunch-break": "Lunch-break Learner",
  "golden-hour": "Golden-hour Learner",
  evening: "Evening Learner",
  "night-owl": "Night Owl",
};

const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const monthLong = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });
const monthShort = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

const at = (date: string) => new Date(`${date.length === 7 ? `${date}-01` : date}T00:00:00Z`);

export const formatDay = (date: string) => dayMonth.format(at(date));
export const formatMonth = (month: string) => monthLong.format(at(month));
export const formatMonthShort = (month: string) => monthShort.format(at(month));
export const formatNumber = (n: number) => n.toLocaleString("en");
export const formatHour = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;

export const weekday = (date: string) => (at(date).getUTCDay() + 6) % 7;

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 2, 1));
  return d.toISOString().slice(0, 7);
}
