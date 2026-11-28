"use client";

import { Fragment, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";
import { cn, formatDate, kg } from "@/lib/utils";
import { currentShift } from "./types";

/** One machine on one production day, from `/knitting/report`'s `sheet`. `unsplit*`: entered as a whole day. */
export type SheetCell = {
  date: string;
  machineId: string;
  dayKg: number;
  dayRolls: number;
  nightKg: number;
  nightRolls: number;
  unsplitKg: number;
  unsplitRolls: number;
  totalKg: number;
  totalRolls: number;
};
type Machine = { id: string; code: string; name: string };
type Group = "day" | "week" | "month";
type Measure = "kg" | "rolls";
type Sums = { day: number; night: number; unsplit: number; total: number };
const ZERO: Sums = { day: 0, night: 0, unsplit: 0, total: 0 };

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** The row a production day falls in: itself, its week (from Monday) or its month. */
function bucketOf(date: string, group: Group) {
  if (group === "day") return date;
  if (group === "month") return date.slice(0, 7);
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}
function bucketLabel(key: string, group: Group, from: string, to: string) {
  if (group === "month") return `${MONTH[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  if (group === "week") {
    const end = utc(key);
    end.setUTCDate(end.getUTCDate() + 6);
    const last = iso(end) > to ? to : iso(end);
    return `${formatDate(key < from ? from : key)} – ${formatDate(last)}`;
  }
  return formatDate(key);
}

/**
 * The production sheet, like a spreadsheet: a column per machine, a row per production day (or week / month) with
 * its Day shift, Night shift and the day's total, and the totals of every machine and of the period at the bottom.
 */
export function ProductionSheet({ from, to, machines, cells, fileScope }: { from: string; to: string; machines: Machine[]; cells: SheetCell[]; fileScope: string }) {
  const [group, setGroup] = useState<Group>(() => (Date.parse(to) - Date.parse(from) > 62 * 86_400_000 ? "month" : "day"));
  const [measure, setMeasure] = useState<Measure>("kg");
  const today = currentShift().date;

  const sheet = useMemo(() => {
    const pick = (cell: SheetCell): Sums =>
      measure === "kg"
        ? { day: cell.dayKg, night: cell.nightKg, unsplit: cell.unsplitKg, total: cell.totalKg }
        : { day: cell.dayRolls, night: cell.nightRolls, unsplit: cell.unsplitRolls, total: cell.totalRolls };
    const plus = (a: Sums, b: Sums): Sums => ({ day: a.day + b.day, night: a.night + b.night, unsplit: a.unsplit + b.unsplit, total: a.total + b.total });
    // Every production day of the range up to today is a row, worked or not, as on a paper sheet.
    const keys: string[] = [];
    const last = to < today ? to : today;
    for (let d = utc(from); iso(d) <= last; d.setUTCDate(d.getUTCDate() + 1)) {
      const key = bucketOf(iso(d), group);
      if (keys[keys.length - 1] !== key) keys.push(key);
    }
    const byRow = new Map<string, Map<string, Sums>>(keys.map((key) => [key, new Map()]));
    const byMachine = new Map<string, Sums>();
    for (const cell of cells) {
      const key = bucketOf(cell.date, group);
      const row = byRow.get(key) ?? new Map<string, Sums>();
      if (!byRow.has(key)) {
        byRow.set(key, row);
        keys.push(key);
      }
      row.set(cell.machineId, plus(row.get(cell.machineId) ?? ZERO, pick(cell)));
      byMachine.set(cell.machineId, plus(byMachine.get(cell.machineId) ?? ZERO, pick(cell)));
    }
    keys.sort();
    const rows = keys.map((key) => {
      const values = byRow.get(key)!;
      const total = [...values.values()].reduce(plus, ZERO);
      return { key, values, total, worked: [...values.values()].filter((v) => v.total > 0.0005).length };
    });
    const grand = [...byMachine.values()].reduce(plus, ZERO);
    return { rows, byMachine, grand };
  }, [cells, from, to, group, measure, today]);

  const show = (value: number) => (measure === "kg" ? kg(value) : String(Math.round(value)));
  const cellText = (value: number | undefined) => (value && Math.abs(value) > 0.0005 ? show(value) : "—");
  const hasUnsplit = sheet.grand.unsplit > 0.0005;

  /** A machine's figure for a row: Day and Night apart, or one whole-day figure when it wasn't entered by shift. */
  const parts = (s: Sums | undefined) => {
    const v = s ?? ZERO;
    return v.unsplit > 0.0005 ? { whole: v.total } : { day: v.day, night: v.night };
  };

  const exportSheet = () => {
    const unit = measure === "kg" ? (v: number) => v.toFixed(3) : (v: number) => String(Math.round(v));
    const title = ["", ...machines.flatMap((m) => [m.code, ""]), "All machines"];
    const header = [group === "day" ? "Date" : group === "week" ? "Week" : "Month", ...machines.flatMap(() => ["Day", "Night"]), "Total"];
    const line = (label: string, values: Map<string, Sums>, total: Sums) => [
      label,
      ...machines.flatMap((m) => {
        const p = parts(values.get(m.id));
        return "whole" in p ? [`${unit(p.whole!)} (whole day)`, ""] : [unit(p.day!), unit(p.night!)];
      }),
      unit(total.total),
    ];
    const out: Array<Array<string | number>> = [header, ...sheet.rows.map((row) => line(bucketLabel(row.key, group, from, to), row.values, row.total))];
    out.push(line("Total", sheet.byMachine, sheet.grand));
    downloadCsv(`production-sheet-${measure}-${fileScope}-${from}-to-${to}.csv`, title, out);
  };

  const sticky = "sticky left-0 z-10";
  const machineCells = (values: Map<string, Sums>, strong = false) =>
    machines.map((m, i) => {
      const p = parts(values.get(m.id));
      const edge = cn("px-2 py-1.5 text-right", i % 2 ? "bg-black/[0.02]" : "");
      if ("whole" in p) {
        return <td key={m.id} colSpan={2} className={cn(edge, "border-r border-gray-300 italic text-gray-500")} title="Entered as a whole day, before Day and Night were recorded apart">{cellText(p.whole)}</td>;
      }
      return (
        <Fragment key={m.id}>
          <td className={cn(edge, "border-r border-gray-100", strong ? "text-amber-900" : "text-gray-800")}>{cellText(p.day)}</td>
          <td className={cn(edge, "border-r border-gray-300", strong ? "text-indigo-900" : "text-gray-800")}>{cellText(p.night)}</td>
        </Fragment>
      );
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-gray-900">Production sheet</h3>
          <p className="text-xs text-gray-500">Each machine has a Day (9 AM – 9 PM) and a Night (9 PM – 9 AM) column; the last column is all machines together.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="knit-tabs" role="group" aria-label="Rows">
            {(["day", "week", "month"] as const).map((value) => <button key={value} type="button" aria-pressed={group === value} className={cn(group === value && "is-active")} onClick={() => setGroup(value)}>By {value}</button>)}
          </div>
          <div className="knit-tabs" role="group" aria-label="Figures">
            {(["kg", "rolls"] as const).map((value) => <button key={value} type="button" aria-pressed={measure === value} className={cn(measure === value && "is-active")} onClick={() => setMeasure(value)}>{value === "kg" ? "KG" : "Rolls"}</button>)}
          </div>
          <Button size="sm" variant="outline" disabled={!machines.length} onClick={exportSheet}><Download size={14} />Export sheet</Button>
        </div>
      </div>
      {!machines.length ? (
        <p className="py-6 text-center text-sm text-gray-500">No machines in this report.</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-gray-300">
          <table className="w-max min-w-full border-collapse text-sm tabular-nums">
            <thead className="sticky top-0 z-20 text-white">
              <tr className="bg-[#123f35]">
                <th rowSpan={2} className={cn(sticky, "min-w-[140px] border-r border-white/25 bg-[#123f35] px-3 py-2 text-left align-bottom")}>{group === "day" ? "Date" : group === "week" ? "Week" : "Month"}</th>
                {machines.map((m) => (
                  <th key={m.id} colSpan={2} className="border-b border-r border-white/25 px-2 py-1.5 text-center">
                    <span className="block font-mono">{m.code}</span>
                    {m.name && m.name !== m.code && <span className="block text-[10px] font-normal text-white/70">{m.name}</span>}
                  </th>
                ))}
                <th rowSpan={2} className="min-w-[110px] bg-[#0c2e26] px-3 py-2 text-right align-bottom">Total<span className="block text-[10px] font-normal text-white/70">all machines</span></th>
              </tr>
              <tr className="bg-[#1d5446] text-[11px] uppercase tracking-wide">
                {machines.map((m) => (
                  <Fragment key={m.id}>
                    <th className="min-w-[76px] border-r border-white/15 px-2 py-1 text-right font-semibold text-amber-200">Day</th>
                    <th className="min-w-[76px] border-r border-white/25 px-2 py-1 text-right font-semibold text-indigo-200">Night</th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, index) => {
                const shade = index % 2 ? "bg-gray-50" : "bg-white";
                return (
                  <tr key={row.key} className={cn(shade, "border-b border-gray-200 hover:bg-emerald-50/50")}>
                    <td className={cn(sticky, shade, "border-r border-gray-300 px-3 py-1.5 font-semibold text-gray-900")}>
                      {bucketLabel(row.key, group, from, to)}
                      {group === "day" && <span className="ml-1.5 text-[11px] font-normal text-gray-500">{WEEKDAY[utc(row.key).getUTCDay()]}</span>}
                    </td>
                    {machineCells(row.values)}
                    <td className="bg-emerald-50 px-3 py-1.5 text-right font-bold text-[#123f35]">{cellText(row.total.total)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 bg-[#e8f0ec] font-bold">
              <tr className="border-t-2 border-[#123f35]">
                <td className={cn(sticky, "border-r border-gray-300 bg-[#e8f0ec] px-3 py-2 text-[#123f35]")}>Total</td>
                {machineCells(sheet.byMachine, true)}
                <td className="bg-[#123f35] px-3 py-2 text-right text-white">{cellText(sheet.grand.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {hasUnsplit && <p className="text-xs text-gray-500">Grey italic figures across both columns were entered as a whole day, before Day and Night were recorded apart. Enter that day again in Day-end entry to split it.</p>}
    </div>
  );
}
