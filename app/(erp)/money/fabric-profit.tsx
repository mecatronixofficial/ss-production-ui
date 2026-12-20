"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarDays, ChevronDown, Download, Droplets, Factory, IndianRupee, Layers, PackageCheck, Printer, Search, TrendingDown, TrendingUp, Wind } from "lucide-react";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, errorMessage, formatDate, kg, money } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { currentShift } from "../masters/machines/knit";
import { PeriodPicker, periodTitle, rangeOf, type Period } from "../masters/machines/period";
import { trackHref } from "../warehouses/store";
import { lossKgText, lossPctText, lossWord, isGain } from "../dyeing/types";
import "../warehouses/warehouse.css";
import "../masters/machines/knit.css";
import "./fabric-profit.css";

type Step = { lossKg: number; lossPct: number; lossValue: number; charge: number | null; ratePerKg: number | null };
type FabricLot = {
  id: string;
  lotNo: string;
  finishedCode: string | null;
  fabricName: string;
  colour: string;
  dyeingMill: string;
  compactingMill: string | null;
  sentDate: string;
  finishedDate: string | null;
  greys: Array<{ code: string; name: string; weightKg: number }>;
  jobNos: string[];
  yarnCodes: string[];
  greyKg: number;
  dyedKg: number;
  finishedKg: number;
  yarn: { kg: number; cost: number; ratePerKg: number | null; complete: boolean };
  knitting: { lossKg: number | null; lossPct: number | null; lossValue: number | null; pending: boolean; charge: number; ratePerKg: number | null; lotRatePerKg: number | null; complete: boolean };
  dyeing: Step;
  compacting: Step;
  totalCost: number;
  costPerKg: number;
  sold: { kg: number; amount: number; ratePerKg: number | null; bills: Array<{ id: string; saleNo: string; date: string; party: string; status: string; kg: number; rate: number }> };
  costOfSold: number;
  profit: number;
  profitPerKg: number | null;
  stockKg: number;
  stockValue: number;
  warnings: string[];
};
type FabricProfitData = { from: string | null; to: string | null; lots: FabricLot[] };

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const sum = (list: FabricLot[], pick: (l: FabricLot) => number | null) => list.reduce((t, l) => t + (pick(l) ?? 0), 0);
/** Expected selling prices (₹ / KG) of lots not sold yet, kept in this browser. */
const PRICE_KEY = "fabric-profit-prices";
/** A step's loss %: "5%", "+2% gain" when the weight went up, "pending" when not known yet. */
const lossPctOf = (lossKg: number | null, pct: number | null) => (lossKg == null || pct == null ? "pending" : isGain(lossKg) ? `+${Math.abs(pct)}% gain` : `${Math.abs(pct)}%`);
/** Selling price: what it sold for (average), else the expected price entered here. */
const priceOf = (l: FabricLot, prices: Record<string, string>) => l.sold.ratePerKg ?? (Number(prices[l.id]) > 0 ? Number(prices[l.id]) : null);
/** Final net profit: all the finished KG at the selling price, less every cost. */
const finalNetOf = (l: FabricLot, price: number | null) => (price == null ? null : r2(price * l.finishedKg - l.totalCost));
const marginOf = (net: number, value: number) => (value > 0 ? `${Math.round((net / value) * 1000) / 10}%` : "—");
/** A loss's value: "₹1,200" for a loss, "+₹300" for a gain (the weight went up). */
const lossMoney = (value: number) => (value < -0.005 ? `+${money(-value)}` : money(value));

/**
 * Fabric profit: every finished fabric (FF code) traced back to its yarn, with the yarn cost (the knitting loss in it
 * once the knitting job is fully completed), knitting, dyeing and compacting charges, the loss at each step, and
 * what it sold for. Profit = sales − the cost of the KG sold; what is not sold yet is stock at cost.
 */
export function FabricProfit() {
  const [allTime, setAllTime] = useState(true);
  const [period, setPeriod] = useState<Period>("month");
  const [at, setAt] = useState(currentShift().date);
  const [custom, setCustom] = useState(() => ({ from: `${currentShift().date.slice(0, 7)}-01`, to: currentShift().date }));
  const { from, to } = rangeOf(period, at, custom);
  const valid = allTime || (!!from && !!to && from <= to);
  const { data, error, reload } = useApiQuery<FabricProfitData>(!valid ? null : allTime ? "/dyeing/profit" : `/dyeing/profit?from=${from}&to=${to}`);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(window.localStorage.getItem(PRICE_KEY) ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(PRICE_KEY, JSON.stringify(prices));
    } catch {
      /* private mode: prices last for this visit only */
    }
  }, [prices]);
  const setPrice = (id: string, value: string) => setPrices((c) => ({ ...c, [id]: value.replace(/[^\d.]/g, "") }));

  const q = query.trim().toLowerCase();
  const lots = useMemo(
    () => (data?.lots ?? []).filter((l) => !q || [l.finishedCode, l.lotNo, l.fabricName, l.colour, l.dyeingMill, l.compactingMill, ...l.jobNos, ...l.yarnCodes, ...l.greys.map((g) => g.code)].some((v) => v?.toLowerCase().includes(q))),
    [data, q],
  );

  const t = {
    finished: r3(sum(lots, (l) => l.finishedKg)),
    grey: r3(sum(lots, (l) => l.greyKg)),
    yarnKg: r3(sum(lots, (l) => l.yarn.kg)),
    yarn: r2(sum(lots, (l) => l.yarn.cost)),
    knit: r2(sum(lots, (l) => l.knitting.charge)),
    dye: r2(sum(lots, (l) => l.dyeing.charge)),
    comp: r2(sum(lots, (l) => l.compacting.charge)),
    cost: r2(sum(lots, (l) => l.totalCost)),
    knitLoss: r3(sum(lots, (l) => l.knitting.lossKg)),
    knitLossValue: r2(sum(lots, (l) => l.knitting.lossValue)),
    dyeLoss: r3(sum(lots, (l) => l.dyeing.lossKg)),
    dyeLossValue: r2(sum(lots, (l) => l.dyeing.lossValue)),
    compLoss: r3(sum(lots, (l) => l.compacting.lossKg)),
    compLossValue: r2(sum(lots, (l) => l.compacting.lossValue)),
    soldKg: r3(sum(lots, (l) => l.sold.kg)),
    sales: r2(sum(lots, (l) => l.sold.amount)),
    costOfSold: r2(sum(lots, (l) => l.costOfSold)),
    profit: r2(sum(lots, (l) => l.profit)),
    stockKg: r3(sum(lots, (l) => l.stockKg)),
    stockValue: r2(sum(lots, (l) => l.stockValue)),
  };
  const priced = lots.map((l) => ({ l, price: priceOf(l, prices) })).filter((x) => x.price != null);
  const finalNet = r2(priced.reduce((a, x) => a + (finalNetOf(x.l, x.price) ?? 0), 0));
  const finalValue = r2(priced.reduce((a, x) => a + x.price! * x.l.finishedKg, 0));
  const finalCost = r2(priced.reduce((a, x) => a + x.l.totalCost, 0));
  const knitLossPct = t.yarnKg > 0 && !lots.every((l) => l.knitting.pending) ? Math.round((t.knitLoss / t.yarnKg) * 1000) / 10 : null;
  const dyeLossPct = t.grey > 0 ? Math.round((t.dyeLoss / t.grey) * 1000) / 10 : 0;
  const compLossPct = t.grey - t.dyeLoss > 0 ? Math.round((t.compLoss / (t.grey - t.dyeLoss)) * 1000) / 10 : 0;
  const pending = lots.filter((l) => l.knitting.pending).length;
  const warned = lots.filter((l) => l.warnings.length).length;
  const costPerKg = t.finished ? r2(t.cost / t.finished) : 0;
  const totalLoss = r3(t.yarnKg - t.finished);

  const exportCsv = () =>
    downloadCsv(
      `fabric-profit-${allTime ? "all" : `${from}-to-${to}`}.csv`,
      ["FF code", "Lot", "Fabric", "Colour", "Finished on", "Jobs", "Yarn codes", "Yarn KG", "Yarn cost", "Knitting loss KG", "Knitting charge", "Grey KG", "Dyeing loss KG (- = gain)", "Dyeing charge", "Dyed KG", "Compacting loss KG (- = gain)", "Compacting charge", "Finished KG", "Total cost", "Cost / KG", "Sold KG", "Sales", "Cost of sold", "Profit", "Stock KG", "Stock at cost"],
      lots.map((l) => [l.finishedCode ?? "", l.lotNo, l.fabricName, l.colour, l.finishedDate ?? "", l.jobNos.join(" "), l.yarnCodes.join(" "), l.yarn.kg, l.yarn.cost, l.knitting.lossKg ?? "pending", l.knitting.charge, l.greyKg, l.dyeing.lossKg, l.dyeing.charge ?? "", l.dyedKg, l.compacting.lossKg, l.compacting.charge ?? "", l.finishedKg, l.totalCost, l.costPerKg, l.sold.kg, l.sold.amount, l.costOfSold, l.profit, l.stockKg, l.stockValue]),
    );

  return (
    <div className="kn fp">
      <section className="kn-report">
        <div className="kn-report__bar print:hidden">
          <div className="kn-report__controls">
            <div className="kn-seg" role="tablist" aria-label="Which lots">
              <button type="button" role="tab" aria-selected={allTime} onClick={() => setAllTime(true)}>All finished</button>
              <button type="button" role="tab" aria-selected={!allTime} onClick={() => setAllTime(false)}>Finished in…</button>
            </div>
            {!allTime && <PeriodPicker period={period} onPeriod={setPeriod} at={at} onAt={setAt} custom={custom} onCustom={setCustom} />}
            <button type="button" className="kn-icon-btn" onClick={exportCsv} disabled={!lots.length} aria-label="Download CSV"><Download size={16} /></button>
            <button type="button" className="kn-icon-btn" onClick={() => window.print()} aria-label="Print"><Printer size={16} /></button>
          </div>
        </div>

        <div className="kn-report__sheet">
          <div className="kn-report__head">
            <h3 className="kn-report__title">Fabric profit · {allTime ? "all finished fabric" : valid ? periodTitle(period, from, to) : "—"}</h3>
            {!allTime && valid && <span className="kn-report__range"><CalendarDays size={13} /> finished {formatDate(from)} → {formatDate(to)}</span>}
          </div>

          {!valid ? (
            <p className="kn-none">Pick a valid range of days.</p>
          ) : !data ? (
            error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />
          ) : !data.lots.length ? (
            <p className="kn-none">No finished fabric{allTime ? " yet" : " in these days"}. Fabric shows here when compacting is completed on the Dyeing page.</p>
          ) : (
            <>
              {/* Yarn → knitting → dyeing → compacting → finished, with the KG and money at each step. */}
              <div className="fp-chain">
                <div className="fp-step is-yarn"><Layers size={16} /><span><small>Yarn used</small><b>{kg(t.yarnKg)}</b><em>{money(t.yarn)}</em></span></div>
                <div className="fp-step is-knit"><Factory size={16} /><span><small>Knitting</small><b>{kg(t.grey)} grey</b><em>{money(t.knit)} · loss {kg(t.knitLoss)}{knitLossPct != null ? ` · ${knitLossPct}%` : ""}{pending ? ` · ${pending} pending` : ""}</em></span></div>
                <div className="fp-step is-dye"><Droplets size={16} /><span><small>Dyeing</small><b>{kg(r3(t.grey - t.dyeLoss))} dyed</b><em>{money(t.dye)} · {lossWord(t.dyeLoss)} {lossKgText(t.dyeLoss)} · {lossPctOf(t.dyeLoss, dyeLossPct)}</em></span></div>
                <div className="fp-step is-comp"><Wind size={16} /><span><small>Compacting</small><b>{kg(t.finished)} finished</b><em>{money(t.comp)} · {lossWord(t.compLoss)} {lossKgText(t.compLoss)} · {lossPctOf(t.compLoss, compLossPct)}</em></span></div>
                <div className="fp-step is-cost"><IndianRupee size={16} /><span><small>Total cost</small><b>{money(t.cost)}</b><em>{money(costPerKg)} / finished KG</em></span></div>
              </div>

              <div className="kp-flow">
                <div className="kp-box is-earn"><IndianRupee size={18} /><span><small>Sales</small><b>{money(t.sales)}</b><em>{kg(t.soldKg)} sold{t.soldKg ? ` · ${money(t.sales / t.soldKg)} / KG` : ""}</em></span></div>
                <div className="kp-box is-cost"><Layers size={18} /><span><small>Cost of the KG sold</small><b>− {money(t.costOfSold)}</b><em>Yarn + knitting + dyeing + compacting, losses included</em></span></div>
                <div className={cn("kp-box is-net", t.profit < 0 && "is-loss")}>{t.profit < 0 ? <TrendingDown size={18} /> : <TrendingUp size={18} />}<span><small>{t.profit < 0 ? "Net loss on sales" : "Profit on sales"}</small><b>{money(t.profit)}</b><em>{t.soldKg ? `${money(t.profit / t.soldKg)} / KG sold` : "Nothing sold yet"}</em></span></div>
                <div className={cn("kp-box is-net is-final", finalNet < 0 && "is-loss")}>{finalNet < 0 ? <TrendingDown size={18} /> : <TrendingUp size={18} />}<span><small>Final net profit</small><b>{priced.length ? money(finalNet) : "—"}</b><em>{priced.length ? `${priced.length} of ${lots.length} lots at their selling price · margin ${marginOf(finalNet, finalValue)}` : "Enter a selling price below"}</em></span></div>
                <div className="kp-box is-fabric"><PackageCheck size={18} /><span><small>Not sold · in stock</small><b>{kg(t.stockKg)}</b><em>{money(t.stockValue)} at cost</em></span></div>
              </div>

              <div className="fp-losses">
                <div className={cn(pending > 0 && "is-pending")}><small>Knitting loss</small><b>{kg(t.knitLoss)}</b><em>{money(t.knitLossValue)} of yarn{pending ? ` · ${pending} lot${pending === 1 ? "" : "s"} pending` : ""}</em></div>
                <div className={cn(isGain(t.dyeLoss) && "is-gain")}><small>Dyeing {lossWord(t.dyeLoss)}</small><b>{lossKgText(t.dyeLoss)} · {lossPctText(t.dyeLoss, t.grey)}</b><em>{lossMoney(t.dyeLossValue)}</em></div>
                <div className={cn(isGain(t.compLoss) && "is-gain")}><small>Compacting {lossWord(t.compLoss)}</small><b>{lossKgText(t.compLoss)} · {lossPctText(t.compLoss, r3(t.grey - t.dyeLoss))}</b><em>{lossMoney(t.compLossValue)}</em></div>
                <div className="is-total"><small>Total {lossWord(totalLoss)} · yarn → finished</small><b>{lossKgText(totalLoss)} · {lossPctText(totalLoss, t.yarnKg)}</b><em>{lossMoney(r2(t.knitLossValue + t.dyeLossValue + t.compLossValue))}</em></div>
              </div>
              <p className="kp-formula">{money(t.sales)} sales − {money(t.costOfSold)} cost of {kg(t.soldKg)} sold = <b className={cn(t.profit < 0 && "text-red-600")}>{money(t.profit)}</b></p>
              {priced.length > 0 && <p className="kp-formula">Final: {money(finalValue)} (finished KG × selling price) − {money(finalCost)} total cost = <b className={cn(finalNet < 0 && "text-red-600")}>{money(finalNet)}</b></p>}

              <p className="kn-section">Profit sheet</p>
              <div className="kn-table-wrap">
                <table className="kn-table fp-sheet-table">
                  <thead>
                    <tr>
                      <th>Fabric</th>
                      <th className="text-right">Finished</th>
                      <th className="text-right">Yarn</th>
                      <th className="text-right">Knitting · loss %</th>
                      <th className="text-right">Dyeing · loss %</th>
                      <th className="text-right">Compacting · loss %</th>
                      <th className="text-right">Total cost</th>
                      <th className="text-right">Selling price</th>
                      <th className="text-right">Final net profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lots.map((l) => {
                      const price = priceOf(l, prices);
                      const net = finalNetOf(l, price);
                      return (
                        <tr key={l.id}>
                          <td className="is-head"><b className="kn-mono">{l.finishedCode ?? l.lotNo}</b> <span className="fp-colour">{l.colour}</span><small className="block text-gray-500">{l.fabricName}</small></td>
                          <td data-label="Finished" className="text-right">{kg(l.finishedKg)}</td>
                          <td data-label="Yarn" className="text-right">{money(l.yarn.cost)}</td>
                          <td data-label="Knitting · loss" className="text-right">{money(l.knitting.charge)}<small className={cn("block", l.knitting.pending ? "text-amber-700" : "text-gray-500")}>{lossPctOf(l.knitting.lossKg, l.knitting.lossPct)}</small></td>
                          <td data-label="Dyeing · loss" className="text-right">{l.dyeing.charge != null ? money(l.dyeing.charge) : <span className="text-red-600">Not set</span>}<small className={cn("block", isGain(l.dyeing.lossKg) ? "text-emerald-700" : "text-gray-500")}>{lossPctOf(l.dyeing.lossKg, l.dyeing.lossPct)}</small></td>
                          <td data-label="Compacting · loss" className="text-right">{l.compacting.charge != null ? money(l.compacting.charge) : <span className="text-red-600">Not set</span>}<small className={cn("block", isGain(l.compacting.lossKg) ? "text-emerald-700" : "text-gray-500")}>{lossPctOf(l.compacting.lossKg, l.compacting.lossPct)}</small></td>
                          <td data-label="Total cost" className="text-right font-bold">{money(l.totalCost)}<small className="block text-gray-500">{money(l.costPerKg)} / KG</small></td>
                          <td data-label="Selling price" className="text-right">
                            {l.sold.ratePerKg != null ? <>{money(l.sold.ratePerKg)} / KG<small className="block text-gray-500">sold {kg(l.sold.kg)}</small></> : <PriceInput value={prices[l.id] ?? ""} onChange={(v) => setPrice(l.id, v)} />}
                          </td>
                          <td data-label="Final net profit" className={cn("text-right font-bold", net == null ? "text-gray-400" : net < 0 ? "text-red-600" : "text-emerald-700")}>
                            {net == null ? "—" : money(net)}
                            {net != null && price != null && <small className="block font-normal text-gray-500">{money(price - l.costPerKg)} / KG · {marginOf(net, price * l.finishedKg)}</small>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="is-head">Total · {lots.length} lot{lots.length === 1 ? "" : "s"}</td>
                      <td data-label="Finished" className="text-right">{kg(t.finished)}</td>
                      <td data-label="Yarn" className="text-right">{money(t.yarn)}</td>
                      <td data-label="Knitting · loss" className="text-right">{money(t.knit)}<small className="block font-normal text-gray-500">{knitLossPct != null ? `${knitLossPct}%` : "pending"}</small></td>
                      <td data-label="Dyeing · loss" className="text-right">{money(t.dye)}<small className="block font-normal text-gray-500">{lossPctOf(t.dyeLoss, dyeLossPct)}</small></td>
                      <td data-label="Compacting · loss" className="text-right">{money(t.comp)}<small className="block font-normal text-gray-500">{lossPctOf(t.compLoss, compLossPct)}</small></td>
                      <td data-label="Total cost" className="text-right">{money(t.cost)}<small className="block font-normal text-gray-500">{money(costPerKg)} / KG</small></td>
                      <td data-label="Selling price" className="text-right">{priced.length ? `${money(finalValue)}` : "—"}</td>
                      <td data-label="Final net profit" className={cn("text-right", finalNet < 0 ? "text-red-600" : "text-emerald-700")}>{priced.length ? money(finalNet) : "—"}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {pending > 0 && <div className="wh2-alert is-warn"><AlertTriangle size={16} /> {pending} lot{pending === 1 ? "'s" : "s'"} knitting job is not completed yet: knitting loss is counted only when all its yarn is knitted (or returned) and the job is completed. Until then the yarn cost is 1 KG of yarn for each KG of fabric.</div>}
              {warned > 0 && <div className="wh2-alert is-warn"><AlertTriangle size={16} /> {warned} lot{warned === 1 ? " has" : "s have"} a missing price or charge, so its cost is too low: open it below and set its knitting, dyeing or compacting rate.</div>}

              <div className="fp-bar print:hidden">
                <p className="kn-section">Finished fabric · {lots.length}</p>
                <label className="fp-find"><Search size={14} /><input type="search" placeholder="Search FF code, lot, colour, yarn, job…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search finished fabric" /></label>
              </div>
              {!lots.length && <p className="kn-none">Nothing matches “{query.trim()}”.</p>}
              <div className="fp-lots">
                {lots.map((l) => <LotRow key={l.id} lot={l} price={priceOf(l, prices)} expected={prices[l.id] ?? ""} onPrice={(v) => setPrice(l.id, v)} open={open === l.id} onToggle={() => setOpen(open === l.id ? null : l.id)} onSaved={() => void reload()} />)}
              </div>
              <p className="text-xs text-gray-500">
                Yarn cost: the yarn price × the yarn used, with the knitting loss once the knitting job is completed. Charges are set only here, per lot: knitting and dyeing rate × the grey fabric, compacting rate × the dyed fabric (knitting uses the machine rate until a lot rate is set). Each loss is valued at what a KG had cost up to that step. Sales: bills of the FF code, waiting or dispatched (before GST). Final net profit: all the finished KG at the selling price (what it sold for, or the expected price entered here, kept in this browser) less the total cost.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/** One finished fabric: a summary line; opened, each step's KG, charge and loss, the sales, and the rates to set. */
function LotRow({ lot: l, price, expected, onPrice, open, onToggle, onSaved }: { lot: FabricLot; price: number | null; expected: string; onPrice: (value: string) => void; open: boolean; onToggle: () => void; onSaved: () => void }) {
  const net = finalNetOf(l, price);
  const value = price != null ? r2(price * l.finishedKg) : null;
  return (
    <article className={cn("fp-lot", open && "is-open", l.warnings.length > 0 && "is-warn")}>
      <button type="button" className="fp-lot__head" onClick={onToggle} aria-expanded={open}>
        <span className="fp-lot__id">
          <b className="kn-mono">{l.finishedCode ?? l.lotNo}</b>
          <span className="fp-colour">{l.colour}</span>
          {l.knitting.pending && <span className="fp-tag is-pending">Knitting pending</span>}
          {l.warnings.length > 0 && <span className="fp-tag is-warn"><AlertTriangle size={11} /> {l.warnings.length}</span>}
        </span>
        <span className="fp-lot__name">{l.fabricName} · {l.lotNo}{l.finishedDate ? ` · ${formatDate(l.finishedDate)}` : ""}</span>
        <span className="fp-lot__nums">
          <span><small>Finished</small><b>{kg(l.finishedKg)}</b></span>
          <span><small>Cost / KG</small><b>{money(l.costPerKg)}</b></span>
          <span><small>Selling price</small><b>{price != null ? `${money(price)}${l.sold.ratePerKg == null ? " (exp.)" : ""}` : "—"}</b></span>
          <span className={cn("is-profit", net != null && net < 0 && "is-neg", net == null && "is-none")}><small>Net profit</small><b>{net != null ? money(net) : "—"}</b></span>
        </span>
        <ChevronDown size={16} className="fp-lot__chev" />
      </button>

      {open && (
        <div className="fp-lot__body">
          <p className="fp-trace">
            {l.yarnCodes.map((c) => <Link key={c} href={trackHref(c)} className="kn-mono kn-link">{c}</Link>)}
            {l.yarnCodes.length > 0 && <span>→</span>}
            {l.jobNos.map((j) => <span key={j} className="kn-mono">{j}</span>)}
            {l.jobNos.length > 0 && <span>→</span>}
            {l.greys.map((g) => <Link key={g.code} href={trackHref(g.code)} className="kn-mono kn-link">{g.code}</Link>)}
            <span>→</span>
            <Link href={`/dyeing?lot=${l.id}`} className="kn-mono kn-link">{l.lotNo}</Link>
            {l.finishedCode && <><span>→</span><Link href={trackHref(l.finishedCode)} className="kn-mono kn-link">{l.finishedCode}</Link></>}
          </p>

          <div className="kn-table-wrap">
            <table className="kn-table fp-table">
              <thead>
                <tr><th>Step</th><th className="text-right">KG in → out</th><th className="text-right">Loss</th><th className="text-right">Rate</th><th className="text-right">Cost</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td data-label="Step"><b>Yarn</b><small className="block text-gray-500">{l.yarnCodes.join(", ") || "Not traced"}</small></td>
                  <td data-label="KG" className="text-right">{kg(l.yarn.kg)}</td>
                  <td data-label="Loss" className="text-right">—</td>
                  <td data-label="Rate" className="text-right">{l.yarn.ratePerKg ? `${money(l.yarn.ratePerKg)} / KG` : <span className="text-red-600">No price</span>}</td>
                  <td data-label="Cost" className="text-right font-bold">{money(l.yarn.cost)}</td>
                </tr>
                <tr>
                  <td data-label="Step"><b>Knitting</b><small className="block text-gray-500">{l.jobNos.join(", ") || "No job"}</small></td>
                  <td data-label="KG" className="text-right">{kg(l.yarn.kg)} → {kg(l.greyKg)}</td>
                  <td data-label="Loss" className="text-right">{l.knitting.pending ? <span className="fp-tag is-pending">Pending</span> : <>{kg(l.knitting.lossKg ?? 0)} · {l.knitting.lossPct}%<small className="block text-gray-500">{money(l.knitting.lossValue ?? 0)} of yarn</small></>}</td>
                  <td data-label="Rate" className="text-right">
                    <RateForm lot={l} name="Knitting" field="knittingRatePerKg" baseKg={l.greyKg} current={l.knitting.lotRatePerKg ?? l.knitting.ratePerKg} onSaved={onSaved} />
                    {l.knitting.lotRatePerKg == null && (l.knitting.ratePerKg != null ? <small className="block text-gray-500">machine rate {money(l.knitting.ratePerKg)}</small> : <small className="block text-red-600">Not set</small>)}
                  </td>
                  <td data-label="Cost" className="text-right font-bold">{money(l.knitting.charge)}</td>
                </tr>
                <StepRow lot={l} name="Dyeing" mill={l.dyeingMill} inKg={l.greyKg} outKg={l.dyedKg} step={l.dyeing} field="dyeingRatePerKg" onSaved={onSaved} />
                <StepRow lot={l} name="Compacting" mill={l.compactingMill ?? "—"} inKg={l.dyedKg} outKg={l.finishedKg} step={l.compacting} field="compactingRatePerKg" onSaved={onSaved} />
              </tbody>
              <tfoot>
                <tr>
                  <td data-label="">Total cost</td>
                  <td data-label="KG" className="text-right">{kg(l.yarn.kg)} → {kg(l.finishedKg)}</td>
                  <td data-label="Loss" className="text-right">{lossKgText(r3(l.yarn.kg - l.finishedKg))} · {lossPctText(r3(l.yarn.kg - l.finishedKg), l.yarn.kg)}</td>
                  <td data-label="Per KG" className="text-right">{money(l.costPerKg)} / KG</td>
                  <td data-label="Cost" className="text-right">{money(l.totalCost)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <ol className="fp-costsheet">
            <li><span>Yarn {kg(l.yarn.kg)}{l.yarn.ratePerKg ? ` × ${money(l.yarn.ratePerKg)}` : ""}</span><b>{money(l.yarn.cost)}</b></li>
            <li><span>+ Knitting charge <em className={cn(l.knitting.pending && "is-pending")}>loss {lossPctOf(l.knitting.lossKg, l.knitting.lossPct)}</em></span><b>{money(l.knitting.charge)}</b></li>
            <li><span>+ Dyeing charge <em className={cn(isGain(l.dyeing.lossKg) && "is-gain")}>{lossWord(l.dyeing.lossKg)} {lossPctOf(l.dyeing.lossKg, l.dyeing.lossPct)}</em></span><b>{l.dyeing.charge != null ? money(l.dyeing.charge) : "Not set"}</b></li>
            <li><span>+ Compacting charge <em className={cn(isGain(l.compacting.lossKg) && "is-gain")}>{lossWord(l.compacting.lossKg)} {lossPctOf(l.compacting.lossKg, l.compacting.lossPct)}</em></span><b>{l.compacting.charge != null ? money(l.compacting.charge) : "Not set"}</b></li>
            <li className="is-sum"><span>= Total cost · {money(l.costPerKg)} / finished KG</span><b>{money(l.totalCost)}</b></li>
            <li>
              <span>Selling price {l.sold.ratePerKg != null ? `(sold, avg)` : <PriceInput value={expected} onChange={onPrice} />} × {kg(l.finishedKg)}</span>
              <b>{value != null ? money(value) : "—"}</b>
            </li>
            <li className={cn("is-net", net != null && net < 0 && "is-neg")}><span>Final net profit{net != null && price != null ? ` · ${money(price - l.costPerKg)} / KG · margin ${marginOf(net, value ?? 0)}` : ""}</span><b>{net != null ? money(net) : "Enter a selling price"}</b></li>
          </ol>

          <div className="fp-sale">
            <div><small>Sold</small><b>{kg(l.sold.kg)}</b><em>{l.sold.ratePerKg ? `${money(l.sold.ratePerKg)} / KG` : "not sold yet"}</em></div>
            <div><small>Sales</small><b>{money(l.sold.amount)}</b></div>
            <div><small>Cost of sold</small><b>− {money(l.costOfSold)}</b><em>{kg(l.sold.kg)} × {money(l.costPerKg)}</em></div>
            <div className={cn("is-profit", l.profit < 0 && "is-neg")}><small>{l.profit < 0 ? "Loss" : "Profit"}</small><b>{money(l.profit)}</b><em>{l.profitPerKg != null ? `${money(l.profitPerKg)} / KG` : "—"}</em></div>
            <div><small>In stock</small><b>{kg(l.stockKg)}</b><em>{money(l.stockValue)} at cost</em></div>
          </div>
          {l.sold.bills.length > 0 && (
            <ul className="fp-bills">
              {l.sold.bills.map((b, i) => <li key={`${b.id}-${i}`}><Link href={`/sales/${b.id}`} className="kn-mono kn-link">{b.saleNo}</Link> <span>{formatDate(b.date)} · {b.party}</span> <b>{kg(b.kg)} × {money(b.rate)}</b>{b.status === "PENDING" && <em>not dispatched</em>}</li>)}
            </ul>
          )}
          {l.warnings.length > 0 && <ul className="fp-warn">{l.warnings.map((w) => <li key={w}><AlertTriangle size={12} /> {w}</li>)}</ul>}
        </div>
      )}
    </article>
  );
}

/** Dyeing or compacting: KG in → out, the loss (or gain) and its value, and the rate per KG, which can be set here. */
function StepRow({ lot, name, mill, inKg, outKg, step, field, onSaved }: { lot: FabricLot; name: string; mill: string; inKg: number; outKg: number; step: Step; field: RateField; onSaved: () => void }) {
  return (
    <tr>
      <td data-label="Step"><b>{name}</b><small className="block text-gray-500">{mill}</small></td>
      <td data-label="KG" className="text-right">{kg(inKg)} → {kg(outKg)}</td>
      <td data-label={isGain(step.lossKg) ? "Gain" : "Loss"} className={cn("text-right", isGain(step.lossKg) && "text-emerald-700")}>{lossKgText(step.lossKg)} · {lossPctText(step.lossKg, inKg, step.lossPct)}<small className="block text-gray-500">{lossMoney(step.lossValue)}</small></td>
      <td data-label="Rate" className="text-right">
        <RateForm lot={lot} name={name} field={field} baseKg={inKg} current={step.ratePerKg} onSaved={onSaved} />
        {step.ratePerKg == null && <small className="block text-red-600">Not set</small>}
      </td>
      <td data-label="Cost" className="text-right font-bold">{step.charge != null ? money(step.charge) : "—"}</td>
    </tr>
  );
}

type RateField = "knittingRatePerKg" | "dyeingRatePerKg" | "compactingRatePerKg";

/** A lot's knitting, dyeing or compacting rate per KG: set only here (charge = rate × the KG that went into the step). */
function RateForm({ lot, name, field, baseKg, current, onSaved }: { lot: FabricLot; name: string; field: RateField; baseKg: number; current: number | null; onSaved: () => void }) {
  const [rate, setRate] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const value = Number(rate);
    if (rate.trim() === "" || !(value >= 0)) return toast.error("Enter the rate per KG.");
    setBusy(true);
    try {
      await api(`/dyeing/lots/${lot.id}/charges`, { method: "PATCH", silent: true, body: JSON.stringify({ [field]: r2(value) }) });
      toast.success(`${lot.lotNo}: ${name.toLowerCase()} ${money(value)} / KG × ${kg(baseKg)} = ${money(r2(value * baseKg))}.`, "Rate saved");
      setRate("");
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e, "Could not save the rate"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="fp-rate" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input className="erp-input" inputMode="decimal" placeholder={current != null ? String(current) : "₹ / KG"} value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))} aria-label={`${name} rate per KG for ${lot.lotNo}`} />
      <button type="submit" className="kn-btn is-ink" disabled={busy || !rate}>{busy ? "…" : "Set"}</button>
    </form>
  );
}

/** Expected selling price per KG for a lot not sold yet. */
function PriceInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <input className="erp-input fp-price" inputMode="decimal" placeholder="₹ / KG" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Expected selling price per KG" onClick={(e) => e.stopPropagation()} />;
}
