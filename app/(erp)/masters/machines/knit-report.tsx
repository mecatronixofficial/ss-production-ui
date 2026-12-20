"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Check, Cog, Download, Grid3x3, ListOrdered, Moon, Printer, Sun } from "lucide-react";
import { downloadCsv } from "@/lib/csv";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDate, kg, todayInput } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { addDays, currentShift, round3, type BoardMachine, type ReportEntry } from "./knit";
import { MONTHS, PeriodPicker, dayDiff, elapsedDays as daysGone, periodTitle, rangeOf, step, type Period } from "./period";

/** How the rows go: one per machine, one per day (per month over long spans), or machines across days. */
type View = "machine" | "date" | "grid";

const VIEWS: Array<{ id: View; label: string; icon: typeof Cog }> = [
  { id: "machine", label: "By machine", icon: Cog },
  { id: "date", label: "By date", icon: ListOrdered },
  { id: "grid", label: "Machine × date", icon: Grid3x3 },
];
type Tally = { dayKg: number; nightKg: number; rolls: number; dayShifts: number; nightShifts: number; days: Set<string>; jobs: Set<string> };
const blank = (): Tally => ({ dayKg: 0, nightKg: 0, rolls: 0, dayShifts: 0, nightShifts: 0, days: new Set(), jobs: new Set() });
const add = (t: Tally, e: ReportEntry) => {
  if (e.shift === "DAY") {
    t.dayKg += e.fabricKg;
    if (e.fabricKg > 0) t.dayShifts++;
  } else {
    t.nightKg += e.fabricKg;
    if (e.fabricKg > 0) t.nightShifts++;
  }
  t.rolls += e.rolls;
  if (e.fabricKg > 0) t.days.add(e.date);
  t.jobs.add(`${e.job.jobNo} ${e.job.fabricName}`);
};
const totalOf = (t: Tally) => t.dayKg + t.nightKg;
const avg = (kgs: number, n: number) => (n > 0 ? kgs / n : 0);

/**
 * Knitting reports from the shift entries (fabric weighed at a stop or entered for a period is already averaged into
 * them). Pick the period (day, week, month, year or a range), the machines (all, one or several) and the view: per
 * machine with its averages, per date (per month over long spans), or machines across dates. Prints and exports CSV.
 */
export function KnitReport({ machines, fixedMachineId }: { machines: BoardMachine[]; fixedMachineId?: string }) {
  const today = todayInput();
  const [period, setPeriod] = useState<Period>(fixedMachineId ? "month" : "day");
  const [at, setAt] = useState(currentShift().date);
  const [custom, setCustom] = useState({ from: `${today.slice(0, 7)}-01`, to: today });
  const [view, setView] = useState<View>(fixedMachineId ? "date" : "machine");
  // Empty: every machine.
  const [picked, setPicked] = useState<string[]>(fixedMachineId ? [fixedMachineId] : []);
  const chosen = picked.length ? machines.filter((m) => picked.includes(m.id)) : machines;
  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  const { from, to } = rangeOf(period, at, custom);
  const valid = !!from && !!to && from <= to;
  const idsParam = picked.length ? `&machineIds=${picked.join(",")}` : "";
  const path = valid ? `/knit/entries?from=${from}&to=${to}${idsParam}` : null;
  const { data, error, reload } = useApiQuery<ReportEntry[]>(path);

  // Days the period has had so far (a running week or month counts to today), for the averages.
  const elapsedDays = valid ? daysGone(from, to) : 1;
  // Long spans go by month.
  const byMonth = period === "year" || (period === "custom" && valid && dayDiff(from, to) > 62);
  const buckets = useMemo(() => {
    if (!valid) return [] as Array<{ key: string; label: string; sub?: string }>;
    if (byMonth) {
      const out: Array<{ key: string; label: string; sub?: string }> = [];
      for (let d = `${from.slice(0, 7)}-01`; d <= to; d = step("month", d, 1)) out.push({ key: d.slice(0, 7), label: `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` });
      return out;
    }
    return Array.from({ length: dayDiff(from, to) + 1 }, (_, i) => {
      const d = addDays(from, i);
      return { key: d, label: formatDate(d), sub: new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short" }) };
    });
  }, [valid, byMonth, from, to]);
  const bucketOf = (date: string) => (byMonth ? date.slice(0, 7) : date);

  const { all, perMachine, perBucket, cells } = useMemo(() => {
    const all = blank();
    const perMachine = new Map<string, Tally>();
    const perBucket = new Map<string, Tally>();
    const cells = new Map<string, Tally>();
    const ids = new Set(chosen.map((m) => m.id));
    for (const e of data ?? []) {
      if (!ids.has(e.machine.id)) continue;
      const b = bucketOf(e.date);
      add(all, e);
      for (const [map, key] of [[perMachine, e.machine.id], [perBucket, b], [cells, `${e.machine.id}|${b}`]] as const) {
        const t = map.get(key) ?? blank();
        add(t, e);
        map.set(key, t);
      }
    }
    return { all, perMachine, perBucket, cells };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, chosen.map((m) => m.id).join(","), byMonth]);

  const totalKg = round3(totalOf(all));
  const ran = chosen.filter((m) => totalOf(perMachine.get(m.id) ?? blank()) > 0).length;
  const machineRows = chosen.map((m) => ({ m, t: perMachine.get(m.id) ?? blank() }));
  const bucketRows = buckets.map((b) => ({ b, t: perBucket.get(b.key) ?? blank() }));
  const topMachine = Math.max(1, ...machineRows.map((r) => totalOf(r.t)));
  const topBucket = Math.max(1, ...bucketRows.map((r) => totalOf(r.t)));
  const topCell = Math.max(1, ...[...cells.values()].map(totalOf));
  const best = machineRows.reduce<{ code: string; kg: number } | null>((b, r) => (totalOf(r.t) > (b?.kg ?? 0) ? { code: r.m.code, kg: totalOf(r.t) } : b), null);

  const who = fixedMachineId ? chosen[0]?.code ?? "Machine" : picked.length === 0 ? "All machines" : picked.length === 1 ? chosen[0]?.code : `${chosen.length} machines`;
  const title = valid ? `Knitting · ${who} · ${periodTitle(period, from, to)}` : "Knitting report";

  const exportCsv = () => {
    const name = `knitting-${(who ?? "machines").toLowerCase().replace(/\s+/g, "-")}-${from}-to-${to}-${view}.csv`;
    if (view === "machine")
      return downloadCsv(name, ["Machine", "Name", "Day KG", "Night KG", "Total KG", "Rolls", "Days ran", "Avg KG a day", "Avg Day shift KG", "Avg Night shift KG", "Share %", "Jobs"],
        machineRows.map(({ m, t }) => [m.code, m.name, round3(t.dayKg), round3(t.nightKg), round3(totalOf(t)), t.rolls, t.days.size, round3(avg(totalOf(t), t.days.size)), round3(avg(t.dayKg, t.dayShifts)), round3(avg(t.nightKg, t.nightShifts)), totalKg ? round3((totalOf(t) / totalKg) * 100) : 0, [...t.jobs].join("; ")]));
    if (view === "date")
      return downloadCsv(name, [byMonth ? "Month" : "Date", "Day KG", "Night KG", "Total KG", "Rolls", "Machines ran", "Jobs"],
        bucketRows.map(({ b, t }) => [byMonth ? b.label : b.key, round3(t.dayKg), round3(t.nightKg), round3(totalOf(t)), t.rolls, chosen.filter((m) => totalOf(cells.get(`${m.id}|${b.key}`) ?? blank()) > 0).length, [...t.jobs].join("; ")]));
    return downloadCsv(name, ["Machine", ...buckets.map((b) => (byMonth ? b.label : b.key)), "Total KG"],
      chosen.map((m) => [m.code, ...buckets.map((b) => round3(totalOf(cells.get(`${m.id}|${b.key}`) ?? blank()))), round3(totalOf(perMachine.get(m.id) ?? blank()))]));
  };

  const split = (t: Tally, top: number) => (
    <span className="kn-split" title={`Day ${kg(t.dayKg)} · Night ${kg(t.nightKg)}`}>
      <span className="is-day" style={{ width: `${(t.dayKg / top) * 100}%` }} />
      <span className="is-night" style={{ width: `${(t.nightKg / top) * 100}%` }} />
    </span>
  );

  return (
    <section className="kn-report">
      <div className="kn-report__bar print:hidden">
        <div className="kn-report__controls">
          <PeriodPicker period={period} onPeriod={setPeriod} at={at} onAt={setAt} custom={custom} onCustom={setCustom} />
          <button type="button" className="kn-icon-btn" onClick={exportCsv} disabled={!data?.length} aria-label="Download CSV"><Download size={16} /></button>
          <button type="button" className="kn-icon-btn" onClick={() => window.print()} aria-label="Print"><Printer size={16} /></button>
        </div>
      </div>

      {!fixedMachineId && (
        <div className="kn-report__machines print:hidden" role="group" aria-label="Machines">
          <button type="button" aria-pressed={!picked.length} className={cn("kn-mpick", !picked.length && "is-on")} onClick={() => setPicked([])}>{!picked.length && <Check size={12} />} All machines</button>
          {machines.map((m) => {
            const on = picked.includes(m.id);
            return (
              <button key={m.id} type="button" aria-pressed={on} className={cn("kn-mpick", on && "is-on")} onClick={() => toggle(m.id)} title={m.name}>{on && <Check size={12} />} {m.code}</button>
            );
          })}
        </div>
      )}

      <div className="kn-report__sheet">
        <div className="kn-report__head">
          <h3 className="kn-report__title">{title}</h3>
          {valid && <span className="kn-report__range"><CalendarDays size={13} /> {formatDate(from)} → {formatDate(to)} · {elapsedDays} day{elapsedDays === 1 ? "" : "s"}</span>}
        </div>
        <div className="kn-report__kpis is-wide">
          <div className="is-day"><Sun size={16} /><span><small>Day shift</small><b>{kg(round3(all.dayKg))}</b></span></div>
          <div className="is-night"><Moon size={16} /><span><small>Night shift</small><b>{kg(round3(all.nightKg))}</b></span></div>
          <div className="is-total"><span><small>Total fabric</small><b>{kg(totalKg)}</b></span></div>
          <div><span><small>Avg a day</small><b>{kg(round3(totalKg / elapsedDays))}</b></span></div>
          <div><span><small>Avg Day / Night shift</small><b>{kg(round3(avg(all.dayKg, all.dayShifts)))} / {kg(round3(avg(all.nightKg, all.nightShifts)))}</b></span></div>
          <div><span><small>Machines ran</small><b>{ran} / {chosen.length}</b></span></div>
          <div><span><small>Rolls</small><b>{all.rolls}</b></span></div>
          {chosen.length > 1 && best && <div><span><small>Top machine</small><b>{best.code} · {kg(round3(best.kg))}</b></span></div>}
        </div>

        <div className="kn-seg is-small print:hidden" role="tablist" aria-label="View">
          {VIEWS.filter((v) => !(fixedMachineId && v.id !== "date")).map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)}><v.icon size={13} /> {v.label}</button>
          ))}
        </div>

        {!path ? (
          <p className="kn-none">Pick a valid range of days.</p>
        ) : !data ? (
          error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />
        ) : !chosen.length ? (
          <p className="kn-none">No machines.</p>
        ) : view === "machine" ? (
          <div className="kn-table-wrap">
            <table className="kn-table is-report kn-rtable">
              <thead>
                <tr>
                  <th>Machine</th>
                  <th className="text-right"><Sun size={12} className="inline" /> Day</th>
                  <th className="text-right"><Moon size={12} className="inline" /> Night</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Rolls</th>
                  <th className="text-right">Days ran</th>
                  <th className="text-right">Avg a day</th>
                  <th className="text-right">Avg shift <Sun size={11} className="inline" /> / <Moon size={11} className="inline" /></th>
                  <th className="text-right">Share</th>
                  <th className="kn-col-bar">Output</th>
                  <th>Jobs</th>
                </tr>
              </thead>
              <tbody>
                {machineRows.map(({ m, t }) => {
                  const total = totalOf(t);
                  return (
                    <tr key={m.id} className={cn(!total && "is-zero")}>
                      <td className="is-head whitespace-nowrap"><b>{m.code}</b><small className="block text-gray-500">{m.name}</small></td>
                      <td data-label="Day" className="text-right tabular-nums">{t.dayKg ? kg(round3(t.dayKg)) : "—"}</td>
                      <td data-label="Night" className="text-right tabular-nums">{t.nightKg ? kg(round3(t.nightKg)) : "—"}</td>
                      <td data-label="Total" className="text-right font-bold tabular-nums">{total ? kg(round3(total)) : "—"}</td>
                      <td data-label="Rolls" className="text-right tabular-nums">{t.rolls || "—"}</td>
                      <td data-label="Days ran" className="text-right tabular-nums">{t.days.size || "—"}</td>
                      <td data-label="Avg a day" className="text-right tabular-nums">{t.days.size ? kg(round3(avg(total, t.days.size))) : "—"}</td>
                      <td data-label="Avg shift day / night" className="text-right tabular-nums whitespace-nowrap">{total ? `${kg(round3(avg(t.dayKg, t.dayShifts)))} / ${kg(round3(avg(t.nightKg, t.nightShifts)))}` : "—"}</td>
                      <td data-label="Share" className="text-right tabular-nums">{totalKg && total ? `${Math.round((total / totalKg) * 1000) / 10}%` : "—"}</td>
                      <td className="kn-col-bar is-bar">{split(t, topMachine)}</td>
                      <td data-label="Jobs" className="text-xs text-gray-600">{[...t.jobs].join(", ") || "Not running"}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="is-head">Total</td>
                  <td data-label="Day" className="text-right">{kg(round3(all.dayKg))}</td>
                  <td data-label="Night" className="text-right">{kg(round3(all.nightKg))}</td>
                  <td data-label="Total" className="text-right">{kg(totalKg)}</td>
                  <td data-label="Rolls" className="text-right">{all.rolls}</td>
                  <td data-label="Days ran" className="text-right">{all.days.size}</td>
                  <td data-label="Avg a day" className="text-right">{kg(round3(totalKg / elapsedDays))}</td>
                  <td colSpan={4} className="is-empty" />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : view === "date" ? (
          <div className="kn-table-wrap">
            <table className="kn-table is-report kn-rtable">
              <thead>
                <tr>
                  <th>{byMonth ? "Month" : "Date"}</th>
                  <th className="text-right"><Sun size={12} className="inline" /> Day</th>
                  <th className="text-right"><Moon size={12} className="inline" /> Night</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Rolls</th>
                  <th className="text-right">Machines ran</th>
                  {byMonth && <th className="text-right">Avg a day</th>}
                  <th className="kn-col-bar">Output</th>
                  <th>Jobs</th>
                </tr>
              </thead>
              <tbody>
                {bucketRows.map(({ b, t }) => {
                  const total = totalOf(t);
                  const machinesRan = chosen.filter((m) => totalOf(cells.get(`${m.id}|${b.key}`) ?? blank()) > 0).length;
                  return (
                    <tr key={b.key} className={cn(!total && "is-zero")}>
                      <td className="is-head whitespace-nowrap"><b>{b.label}</b>{b.sub && <small className="block text-gray-500">{b.sub}</small>}</td>
                      <td data-label="Day" className="text-right tabular-nums">{t.dayKg ? kg(round3(t.dayKg)) : "—"}</td>
                      <td data-label="Night" className="text-right tabular-nums">{t.nightKg ? kg(round3(t.nightKg)) : "—"}</td>
                      <td data-label="Total" className="text-right font-bold tabular-nums">{total ? kg(round3(total)) : "—"}</td>
                      <td data-label="Rolls" className="text-right tabular-nums">{t.rolls || "—"}</td>
                      <td data-label="Machines ran" className="text-right tabular-nums">{machinesRan || "—"}</td>
                      {byMonth && <td data-label="Avg a day" className="text-right tabular-nums">{t.days.size ? kg(round3(avg(total, t.days.size))) : "—"}</td>}
                      <td className="kn-col-bar is-bar">{split(t, topBucket)}</td>
                      <td data-label="Jobs" className={cn("text-xs text-gray-600", !t.jobs.size && "is-empty")}>{[...t.jobs].join(", ")}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="is-head">Total</td>
                  <td data-label="Day" className="text-right">{kg(round3(all.dayKg))}</td>
                  <td data-label="Night" className="text-right">{kg(round3(all.nightKg))}</td>
                  <td data-label="Total" className="text-right">{kg(totalKg)}</td>
                  <td data-label="Rolls" className="text-right">{all.rolls}</td>
                  <td data-label="Machines ran" className="text-right">{ran}</td>
                  {byMonth && <td data-label="Avg a day" className="text-right">{kg(round3(totalKg / elapsedDays))}</td>}
                  <td colSpan={2} className="is-empty" />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="kn-table-wrap">
            <table className="kn-table is-report is-grid">
              <thead>
                <tr>
                  <th className="kn-grid__sticky">Machine</th>
                  {buckets.map((b) => <th key={b.key} className="text-right whitespace-nowrap">{byMonth ? b.label.slice(0, 3) : b.key.slice(8)}{!byMonth && b.sub && <small className="block font-normal text-gray-400">{b.sub}</small>}</th>)}
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {chosen.map((m) => (
                  <tr key={m.id}>
                    <td className="kn-grid__sticky whitespace-nowrap"><b>{m.code}</b></td>
                    {buckets.map((b) => {
                      const t = cells.get(`${m.id}|${b.key}`);
                      const v = t ? totalOf(t) : 0;
                      return (
                        <td key={b.key} className="text-right tabular-nums kn-grid__cell" style={v ? { background: `rgba(27, 60, 85, ${0.06 + (v / topCell) * 0.3})` } : undefined} title={t ? `${m.code} · ${b.label}: Day ${kg(round3(t.dayKg))} · Night ${kg(round3(t.nightKg))}` : undefined}>
                          {v ? round3(v).toLocaleString("en-IN") : "·"}
                        </td>
                      );
                    })}
                    <td className="text-right font-bold tabular-nums">{kg(round3(totalOf(perMachine.get(m.id) ?? blank())))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="kn-grid__sticky">Total</td>
                  {buckets.map((b) => <td key={b.key} className="text-right">{round3(totalOf(perBucket.get(b.key) ?? blank())).toLocaleString("en-IN")}</td>)}
                  <td className="text-right">{kg(totalKg)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="text-xs text-gray-500">From shift entries. Fabric weighed at a stop or entered as a period total is averaged over its Day and Night shifts.</p>
      </div>
    </section>
  );
}
