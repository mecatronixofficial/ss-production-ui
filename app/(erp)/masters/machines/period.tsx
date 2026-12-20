"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatDate, todayInput } from "@/lib/utils";
import { addDays } from "./knit";

/** The span a report covers: one day, a week (Monday to Sunday), a month, a year, or any range. */
export type Period = "day" | "week" | "month" | "year" | "custom";

export const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
  { id: "custom", label: "Custom" },
];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const lastOfMonth = (y: number, m: number) => new Date(y, m, 0).getDate();
/** Monday of the week a date is in. */
const weekStart = (d: string) => addDays(d, -((new Date(`${d}T12:00:00`).getDay() + 6) % 7));

/** The first and last day of the period around `at`. */
export function rangeOf(period: Period, at: string, custom: { from: string; to: string }) {
  const [y, m] = at.split("-").map(Number);
  if (period === "day") return { from: at, to: at };
  if (period === "week") return { from: weekStart(at), to: addDays(weekStart(at), 6) };
  if (period === "month") return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastOfMonth(y, m))}` };
  if (period === "year") return { from: `${y}-01-01`, to: `${y}-12-31` };
  return custom;
}

/** `at` moved one period back or forward. */
export function step(period: Period, at: string, by: number) {
  const [y, m] = at.split("-").map(Number);
  if (period === "day") return addDays(at, by);
  if (period === "week") return addDays(at, 7 * by);
  if (period === "month") {
    const d = new Date(y, m - 1 + by, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  }
  return `${y + by}-01-01`;
}

export function periodTitle(period: Period, from: string, to: string) {
  const [y, m] = from.split("-").map(Number);
  if (period === "day") return formatDate(from);
  if (period === "month") return `${MONTHS[m - 1]} ${y}`;
  if (period === "year") return String(y);
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** Days of the period gone by so far (a running week or month counts to today), for averages a day. */
export function elapsedDays(from: string, to: string) {
  const today = todayInput();
  return Math.max(1, dayDiff(from, to < today ? to : today < from ? from : today) + 1);
}

/** Day / Week / Month / Year / Custom tabs, with back and forward through the period (or a from–to for Custom). */
export function PeriodPicker({ period, onPeriod, at, onAt, custom, onCustom }: { period: Period; onPeriod: (p: Period) => void; at: string; onAt: (d: string) => void; custom: { from: string; to: string }; onCustom: (c: { from: string; to: string }) => void }) {
  const today = todayInput();
  const { from, to } = rangeOf(period, at, custom);
  return (
    <>
      <div className="kn-seg" role="tablist" aria-label="Period">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={period === p.id} onClick={() => onPeriod(p.id)}>{p.label}</button>
        ))}
      </div>
      {period === "custom" ? (
        <div className="kn-report__controls">
          <input type="date" className="erp-input" value={custom.from} max={custom.to} onChange={(e) => e.target.value && onCustom({ ...custom, from: e.target.value })} aria-label="From" />
          <span className="text-xs font-bold text-gray-400">TO</span>
          <input type="date" className="erp-input" value={custom.to} min={custom.from} onChange={(e) => e.target.value && onCustom({ ...custom, to: e.target.value })} aria-label="To" />
        </div>
      ) : (
        <div className="kn-stepper">
          <button type="button" aria-label="Previous" onClick={() => onAt(step(period, at, -1))}><ChevronLeft size={16} /></button>
          {period === "day" ? (
            <input type="date" className="erp-input" value={at} max={today} onChange={(e) => e.target.value && onAt(e.target.value)} aria-label="Day" />
          ) : period === "month" ? (
            <input type="month" className="erp-input" value={at.slice(0, 7)} max={today.slice(0, 7)} onChange={(e) => e.target.value && onAt(`${e.target.value}-01`)} aria-label="Month" />
          ) : period === "year" ? (
            <select className="erp-input" value={at.slice(0, 4)} onChange={(e) => onAt(`${e.target.value}-01-01`)} aria-label="Year">
              {Array.from({ length: 6 }, (_, i) => Number(today.slice(0, 4)) - i).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          ) : (
            <input type="date" className="erp-input" value={at} max={today} onChange={(e) => e.target.value && onAt(e.target.value)} aria-label="Any day of the week" title="Any day of the week" />
          )}
          <button type="button" aria-label="Next" disabled={from > today || to >= today} onClick={() => onAt(step(period, at, 1))}><ChevronRight size={16} /></button>
        </div>
      )}
    </>
  );
}
