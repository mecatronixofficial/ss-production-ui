"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, Cog, Download, Factory, IndianRupee, Moon, Printer, Sun, TrendingDown, TrendingUp, Users, Wrench } from "lucide-react";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, errorMessage, formatDate, kg, money } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { currentShift } from "../masters/machines/knit";
import { PeriodPicker, elapsedDays, periodTitle, rangeOf, type Period } from "../masters/machines/period";
import "../warehouses/warehouse.css";
import "../masters/machines/knit.css";

type ProfitMachine = { id: string; code: string; name: string; type: string | null; ratePerKg: number | null; dayKg: number; nightKg: number; fabricKg: number; rolls: number; daysRan: number; earnings: number; expenses: number };
type Profit = {
  from: string;
  to: string;
  machines: ProfitMachine[];
  machineOtherExpenses: number;
  wages: { all: number; knitting: number; workers: Array<{ name: string; department: string; amount: number }> };
};
/** Whose wages are the workers' cost: Knitting department workers only, or every wage paid. */
type WageScope = "knitting" | "all";

const r2 = (n: number) => Math.round(n * 100) / 100;
const typeOf = (m: { type: string | null }) => m.type?.trim() || "No type";

/**
 * Knitting profit for a day, week, month, year or range: each machine's fabric (from its shift entries) × its rate per
 * KG = earnings (e.g. RIB 100 KG × ₹12 = ₹1,200); less the workers' wages and the machine expenses paid in those days =
 * net profit. Rates are set per machine type here (applied to every machine of the type) or on each machine.
 */
export function KnittingProfit() {
  const [period, setPeriod] = useState<Period>("month");
  const [at, setAt] = useState(currentShift().date);
  const [custom, setCustom] = useState(() => ({ from: `${currentShift().date.slice(0, 7)}-01`, to: currentShift().date }));
  const { from, to } = rangeOf(period, at, custom);
  const valid = !!from && !!to && from <= to;
  const { data, error, reload } = useApiQuery<Profit>(valid ? `/knit/profit?from=${from}&to=${to}` : null);
  const [scope, setScope] = useState<WageScope | null>(null);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  // Knitting workers when any were paid; else every wage (departments may not be named Knitting).
  const wageScope: WageScope = scope ?? (data && data.wages.knitting > 0 ? "knitting" : "all");
  const machines = useMemo(() => (data?.machines ?? []).filter((m) => m.fabricKg > 0 || m.expenses > 0 || m.ratePerKg !== null), [data]);
  const fabricKg = Math.round(machines.reduce((t, m) => t + m.fabricKg, 0) * 1000) / 1000;
  const dayKg = machines.reduce((t, m) => t + m.dayKg, 0);
  const nightKg = machines.reduce((t, m) => t + m.nightKg, 0);
  const earnings = r2(machines.reduce((t, m) => t + m.earnings, 0));
  const wages = data ? (wageScope === "knitting" ? data.wages.knitting : data.wages.all) : 0;
  const machineExp = r2(machines.reduce((t, m) => t + m.expenses, 0) + (data?.machineOtherExpenses ?? 0));
  const net = r2(earnings - wages - machineExp);
  const days = valid ? elapsedDays(from, to) : 1;
  const noRate = machines.filter((m) => m.fabricKg > 0 && !m.ratePerKg);

  // By machine type: KG, the rate(s) now, and earnings, e.g. RIB 100 KG × ₹12 = ₹1,200.
  const types = useMemo(() => {
    const map = new Map<string, { type: string; machines: ProfitMachine[]; kg: number; earnings: number; rates: Set<number> }>();
    for (const m of data?.machines ?? []) {
      const key = typeOf(m);
      const t = map.get(key) ?? { type: key, machines: [], kg: 0, earnings: 0, rates: new Set<number>() };
      t.machines.push(m);
      t.kg += m.fabricKg;
      t.earnings += m.earnings;
      if (m.ratePerKg) t.rates.add(m.ratePerKg);
      map.set(key, t);
    }
    return [...map.values()].sort((a, b) => b.kg - a.kg || a.type.localeCompare(b.type));
  }, [data]);

  // Wages and machine expenses not tied to one machine are shared by fabric KG.
  const rows = machines.map((m) => {
    const share = fabricKg > 0 ? m.fabricKg / fabricKg : 0;
    const wageShare = r2(wages * share);
    const otherShare = r2((data?.machineOtherExpenses ?? 0) * share);
    const cost = r2(m.expenses + otherShare + wageShare);
    return { m, wageShare, otherShare, cost, net: r2(m.earnings - cost) };
  });

  const applyRate = async (type: string, list: ProfitMachine[]) => {
    const rate = Number(rates[type]);
    if (!(rate >= 0) || rates[type]?.trim() === "") return toast.error("Enter the rate per KG.");
    setSaving(type);
    try {
      for (const m of list) await api(`/masters/machines/${m.id}`, { method: "PATCH", silent: true, body: JSON.stringify({ ratePerKg: r2(rate) }) });
      toast.success(`${type}: ${money(rate)} a KG on ${list.length} machine${list.length === 1 ? "" : "s"}.`, "Rate saved");
      setRates((c) => ({ ...c, [type]: "" }));
      await reload();
    } catch (e) {
      toast.error(errorMessage(e, "Could not save the rate"));
    } finally {
      setSaving(null);
    }
  };

  const exportCsv = () =>
    downloadCsv(
      `knitting-profit-${from}-to-${to}.csv`,
      ["Machine", "Type", "Day KG", "Night KG", "Fabric KG", "Days ran", "Rate / KG", "Earnings", "Machine expenses", "Shared machine expenses", "Workers (by KG)", "Net profit"],
      rows.map(({ m, wageShare, otherShare, net }) => [m.code, typeOf(m), m.dayKg, m.nightKg, m.fabricKg, m.daysRan, m.ratePerKg ?? "", m.earnings, m.expenses, otherShare, wageShare, net]),
    );

  return (
    <div className="kn kn-profit">
      <section className="kn-report">
        <div className="kn-report__bar print:hidden">
          <div className="kn-report__controls">
            <PeriodPicker period={period} onPeriod={setPeriod} at={at} onAt={setAt} custom={custom} onCustom={setCustom} />
            <button type="button" className="kn-icon-btn" onClick={exportCsv} disabled={!rows.length} aria-label="Download CSV"><Download size={16} /></button>
            <button type="button" className="kn-icon-btn" onClick={() => window.print()} aria-label="Print"><Printer size={16} /></button>
          </div>
        </div>

        <div className="kn-report__sheet">
          <div className="kn-report__head">
            <h3 className="kn-report__title">Knitting profit · {valid ? periodTitle(period, from, to) : "—"}</h3>
            {valid && <span className="kn-report__range"><CalendarDays size={13} /> {formatDate(from)} → {formatDate(to)} · {days} day{days === 1 ? "" : "s"}</span>}
          </div>

          {!valid ? (
            <p className="kn-none">Pick a valid range of days.</p>
          ) : !data ? (
            error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />
          ) : (
            <>
              <div className="kp-flow">
                <div className="kp-box is-fabric">
                  <Factory size={18} />
                  <span><small>Fabric made</small><b>{kg(fabricKg)}</b><em><Sun size={11} /> {kg(dayKg)} · <Moon size={11} /> {kg(nightKg)} · {kg(fabricKg / days)} a day</em></span>
                </div>
                <div className="kp-box is-earn">
                  <IndianRupee size={18} />
                  <span><small>Earnings</small><b>{money(earnings)}</b><em>Fabric × rate per KG{fabricKg ? ` · avg ${money(earnings / fabricKg)} / KG` : ""}</em></span>
                </div>
                <div className="kp-box is-cost">
                  <Users size={18} />
                  <span>
                    <small>Workers</small><b>− {money(wages)}</b>
                    <em className="kp-scope print:hidden">
                      <button type="button" aria-pressed={wageScope === "knitting"} onClick={() => setScope("knitting")}>Knitting {money(data.wages.knitting)}</button>
                      <button type="button" aria-pressed={wageScope === "all"} onClick={() => setScope("all")}>All {money(data.wages.all)}</button>
                    </em>
                  </span>
                </div>
                <div className="kp-box is-cost">
                  <Wrench size={18} />
                  <span><small>Machine expenses</small><b>− {money(machineExp)}</b><em>Repairs, spares, service{data.machineOtherExpenses ? ` · ${money(data.machineOtherExpenses)} not to one machine` : ""}</em></span>
                </div>
                <div className={cn("kp-box is-net", net < 0 && "is-loss")}>
                  {net < 0 ? <TrendingDown size={18} /> : <TrendingUp size={18} />}
                  <span><small>{net < 0 ? "Net loss" : "Net profit"}</small><b>{money(net)}</b><em>{fabricKg ? `${money(net / fabricKg)} / KG · ` : ""}{money(net / days)} a day</em></span>
                </div>
              </div>
              <p className="kp-formula">{money(earnings)} earnings − {money(wages)} workers − {money(machineExp)} machine expenses = <b className={cn(net < 0 && "text-red-600")}>{money(net)}</b></p>

              {noRate.length > 0 && (
                <div className="wh2-alert is-warn"><AlertTriangle size={16} /> No rate per KG on {noRate.map((m) => m.code).join(", ")}: their {kg(noRate.reduce((t, m) => t + m.fabricKg, 0))} earns nothing until a rate is set below.</div>
              )}

              <p className="kn-section">Rates by machine type</p>
              <div className="kn-table-wrap">
                <table className="kn-table is-report">
                  <thead>
                    <tr>
                      <th>Machine type</th>
                      <th>Machines</th>
                      <th className="text-right">Fabric</th>
                      <th className="text-right">Rate / KG</th>
                      <th className="text-right">Earnings</th>
                      <th className="print:hidden">Set rate for the type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {types.map((t) => {
                      const rateList = [...t.rates];
                      return (
                        <tr key={t.type}>
                          <td><b>{t.type}</b></td>
                          <td className="text-xs text-gray-600">{t.machines.map((m) => m.code).join(", ")}</td>
                          <td className="text-right tabular-nums">{t.kg ? kg(t.kg) : "—"}</td>
                          <td className="text-right tabular-nums">{rateList.length === 0 ? <span className="text-red-600">Not set</span> : rateList.map((r) => money(r)).join(" / ")}</td>
                          <td className="text-right tabular-nums">
                            {t.kg ? (rateList.length === 1 ? <><small className="text-gray-500">{kg(t.kg)} × {money(rateList[0])} = </small><b>{money(t.earnings)}</b></> : <b>{money(t.earnings)}</b>) : "—"}
                          </td>
                          <td className="print:hidden">
                            <form className="kp-rate" onSubmit={(e) => { e.preventDefault(); void applyRate(t.type, t.machines); }}>
                              <input className="erp-input" inputMode="decimal" placeholder={rateList[0] ? String(rateList[0]) : "₹ / KG"} value={rates[t.type] ?? ""} onChange={(e) => setRates((c) => ({ ...c, [t.type]: e.target.value.replace(/[^\d.]/g, "") }))} aria-label={`Rate per KG for ${t.type}`} />
                              <button type="submit" className="kn-btn is-ink" disabled={saving === t.type || !rates[t.type]}>{saving === t.type ? "Saving…" : `Apply to ${t.machines.length}`}</button>
                            </form>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <p className="kn-section">By machine</p>
              {!rows.length ? (
                <p className="kn-none">No fabric or machine expenses in these days.</p>
              ) : (
                <div className="kn-table-wrap">
                  <table className="kn-table is-report">
                    <thead>
                      <tr>
                        <th>Machine</th>
                        <th className="text-right">Fabric</th>
                        <th className="text-right">Days ran</th>
                        <th className="text-right">Avg a day</th>
                        <th className="text-right">Rate</th>
                        <th className="text-right">Earnings</th>
                        <th className="text-right">Machine exp.</th>
                        <th className="text-right" title="Wages shared by fabric KG">Workers</th>
                        <th className="text-right">Net profit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ m, wageShare, otherShare, net: n }) => (
                        <tr key={m.id} className={cn(!m.fabricKg && "is-zero")}>
                          <td className="whitespace-nowrap"><b>{m.code}</b><small className="block text-gray-500"><Cog size={10} className="inline" /> {typeOf(m)}</small></td>
                          <td className="text-right tabular-nums">{m.fabricKg ? kg(m.fabricKg) : "—"}</td>
                          <td className="text-right tabular-nums">{m.daysRan || "—"}</td>
                          <td className="text-right tabular-nums">{m.daysRan ? kg(m.fabricKg / m.daysRan) : "—"}</td>
                          <td className="text-right tabular-nums">{m.ratePerKg ? money(m.ratePerKg) : <span className="text-red-600">—</span>}</td>
                          <td className="text-right tabular-nums">{money(m.earnings)}</td>
                          <td className="text-right tabular-nums">{m.expenses + otherShare ? `− ${money(m.expenses + otherShare)}` : "—"}</td>
                          <td className="text-right tabular-nums">{wageShare ? `− ${money(wageShare)}` : "—"}</td>
                          <td className={cn("text-right font-bold tabular-nums", n < 0 ? "text-red-600" : "text-emerald-700")}>{money(n)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td className="text-right">{kg(fabricKg)}</td>
                        <td />
                        <td className="text-right">{kg(fabricKg / days)}</td>
                        <td />
                        <td className="text-right">{money(earnings)}</td>
                        <td className="text-right">− {money(machineExp)}</td>
                        <td className="text-right">− {money(wages)}</td>
                        <td className={cn("text-right", net < 0 ? "text-red-600" : "text-emerald-700")}>{money(net)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {data.wages.workers.length > 0 && (
                <details className="kp-workers">
                  <summary>Wages paid in these days · {data.wages.workers.length} worker{data.wages.workers.length === 1 ? "" : "s"} · {money(data.wages.all)}</summary>
                  <ul>
                    {data.wages.workers.map((w, i) => (
                      <li key={i} className={cn(wageScope === "knitting" && !/knit/i.test(w.department) && "is-out")}><span>{w.name}{w.department ? <small> · {w.department}</small> : null}</span><b>{money(w.amount)}</b></li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="text-xs text-gray-500">Fabric from the shift entries on the Knitting page. Workers are the Wages expenses paid in these days; machine expenses are those entered against a machine (or a Machine category). Workers and shared machine expenses are split between machines by fabric KG.</p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
