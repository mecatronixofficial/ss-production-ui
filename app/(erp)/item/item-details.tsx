"use client";

import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Boxes, Factory, History, Layers, ReceiptIndianRupee, Route, ShoppingCart, Warehouse as WarehouseIcon } from "lucide-react";
import { qs } from "@/lib/api";
import { STATUS_LABEL, statusTone, type PurchaseStatus } from "@/lib/purchases";
import type { StockCategory } from "@/lib/types";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDate, humanize, money, toNumber } from "@/lib/utils";
import { quantity } from "@/lib/warehouses";
import { Badge } from "@/components/ui/badge";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { BatchJourney, ItemSummary, RunsTable, SalesTable, type JourneyBatch, type JourneyRun, type JourneySale, type MovementTotal } from "./item-journey";
import { YarnStorySection, type YarnStory } from "./yarn-story";
import { ReceiveCheck } from "@/components/ui/receive-check";
import { NextStepButton, nextStepOf } from "./next-step";
import { PartyCard } from "./party-card";
import { KnittingSection, type ItemKnitting } from "../warehouses/track/knitting-section";
import { trackHref } from "../warehouses/store";
import "../warehouses/track/track.css";
import "./item-page.css";

type ItemDetails = {
  itemCode: string;
  itemName: string;
  otherNames: string[];
  categories: StockCategory[];
  stock: Array<{
    category: StockCategory;
    lotNo: string | null;
    unit: string;
    quantityIn: number;
    quantityOut: number;
    balanceKg: number;
    warehouseId: string;
    warehouse: { code: string; name: string } | null;
  }>;
  purchases: Array<{
    id: string;
    purchaseOrder: { id: string; poNo: string; orderDate: string; status: PurchaseStatus; supplier: { code: string; name: string } };
    quantity: number;
    unit: string;
    rate: number;
    /** Its details as ordered (count, quality, shade…). */
    specs: Array<{ label: string; value: string }>;
    receipts: Array<{
      receiptNo: string;
      receivedAt: string;
      lotNo: string | null;
      challanNo: string | null;
      warehouse: { code: string };
      quantity: number;
      /** What was checked on arrival. */
      dcQuantity: number | null;
      packages: string | null;
      packageCount: number | null;
      details: string | null;
      checks: Array<{ label: string; ordered: string; ok: boolean; received?: string }>;
    }>;
  }>;
  /** What the item is: count, quality, shade… as ordered; fabric type, dia, GSM, colour… as made; mill and DC for yarn received. */
  specs: Array<{ label: string; value: string }>;
  movements: Array<{
    id: string;
    createdAt: string;
    txnType: string;
    lotNo: string | null;
    quantityIn: string;
    quantityOut: string;
    unit: string;
    referenceType: string;
    referenceId: string;
    notes: string | null;
    warehouse: { code: string };
  }>;
  movementsCapped: boolean;
  /** Production batches this code went into as yarn, or came out of as finished fabric. */
  batches: Array<{
    flowNo: string;
    status: string;
    fabricType: string | null;
    fabricDiameter: string | null;
    fabricGsm: string | null;
    purchasedWeightKg: number;
    dyeingDeliveryKg: number | null;
    officeDeliveryKg: number | null;
    finalDeliveredKg: number | null;
  }>;
  /** Knitting machine runs this code was loaded on as yarn, or knitted as grey fabric. */
  knittingRuns: Array<{
    runNo: string;
    status: "RUNNING" | "FINISHED";
    startedAt: string;
    finishedAt: string | null;
    yarnKg: number;
    outputKg: number | null;
    thisYarnKg: number;
    machine: { code: string };
  }>;
  /** Every movement added up by type, for the summary (received, made, used, sold, moved). */
  totals: MovementTotal[];
  /** Each batch it went into or is, from yarn to delivery. */
  journey: JourneyBatch[];
  /** Knitting runs outside those batches that used it or knitted it. */
  runs: JourneyRun[];
  /** Sales of the code and of fabric made from it. */
  sales: JourneySale[];
  /** The yarn behind the code (itself, or the yarn a batch, lot or run was made from), receipt to delivery. */
  yarnStory: YarnStory | null;
};

const EMPTY = 0.0005;

/**
 * The page with one item's full details. Codes can hold spaces, colons and slashes, so the code goes in the query.
 * `warehouse` is the warehouse it was opened from: highlighted in the stock table and used by the back link.
 */
export const itemHref = (code: string, warehouseId?: string) => `/item${qs({ code, warehouse: warehouseId || undefined })}`;

function Section({ id, icon: Icon, title, caption, children }: { id: string; icon: typeof Boxes; title: string; caption?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="ip-section">
      <header className="ip-section__head">
        <span className="ip-section__icon"><Icon size={15} /></span>
        <div className="min-w-0">
          <h3 className="ip-section__title">{title}</h3>
          {caption && <p className="ip-section__caption">{caption}</p>}
        </div>
      </header>
      <div className="ip-section__body">{children}</div>
    </section>
  );
}

/** A day as "18 Dec 2026", to group the movements by. */
const dayKey = (value: string) => formatDate(value);

/** Everything about one item code: name, material, stock in every warehouse, where it was bought, and its movements. */
export function ItemDetailsView({ itemCode, currentWarehouseId, showPrices = true }: { itemCode: string; currentWarehouseId?: string; showPrices?: boolean }) {
  const { data, error, reload } = useApiQuery<ItemDetails>(`/inventory/item${qs({ code: itemCode })}`);
  // The knitting jobs (machines page) behind a yarn or grey fabric code of the stores.
  const { data: knitting, loading: knitLoading } = useApiQuery<ItemKnitting>(`/knit/for-item${qs({ code: itemCode })}`);
  const knitJobs = knitting?.jobs.length ? knitting : null;

  if (!data) {
    if (!error) return <Loading />;
    // A store code (e.g. YN26-0001) has no stock ledger here: show its knitting, with a link to its warehouse page.
    if (knitLoading && !knitting) return <Loading />;
    if (!knitting?.section) return <ErrorState message={error} onRetry={() => void reload()} />;
    return (
      <div className="ip">
        <header className="ip-hero">
          <div className="ip-hero__main">
            <p className="ip-hero__eyebrow"><span className="ip-hero__cat">{humanize(knitting.section)}</span></p>
            <h2 className="ip-hero__code">{itemCode}</h2>
            <p className="ip-hero__name"><Link href={trackHref(itemCode)} className="hover:underline">Open in warehouse: stock, challans and where it went</Link></p>
          </div>
        </header>
        {knitJobs ? <div className="tk"><KnittingSection data={knitJobs} itemCode={itemCode} /></div> : <div className="ip-empty">Not knitted yet.</div>}
      </div>
    );
  }

  const held = data.stock.filter((row) => Math.abs(row.balanceKg) > EMPTY);
  const totals: Record<string, number> = {};
  for (const row of held) totals[row.unit] = (totals[row.unit] ?? 0) + row.balanceKg;
  const inStock = Object.entries(totals).map(([unit, value]) => quantity(value, unit)).join(" · ") || "Nothing";
  const holding = [...new Set(held.map((row) => row.warehouse?.code ?? "?"))];
  const negative = held.some((row) => row.balanceKg < -EMPTY);
  /** Stock that can go on to its next step (knit, dye, compact or sell), the warehouse it was opened from first. */
  const ready = data.stock
    .filter((row) => row.balanceKg > EMPTY && row.unit.toUpperCase() === "KG" && nextStepOf(row.category))
    .sort((a, b) => Number(b.warehouseId === currentWarehouseId) - Number(a.warehouseId === currentWarehouseId));

  const story = data.yarnStory;
  const isYarn = !!story && story.code === data.itemCode;
  const receivedKg = isYarn ? story.yarn.receivedKg : data.stock.filter((r) => r.unit.toUpperCase() === "KG").reduce((t, r) => t + r.quantityIn, 0);
  const stockKg = held.filter((r) => r.unit.toUpperCase() === "KG").reduce((t, r) => t + r.balanceKg, 0);
  const stockPct = receivedKg > EMPTY ? Math.max(0, Math.min(100, (stockKg / receivedKg) * 100)) : 0;
  // Movements by day, newest first, for the timeline.
  const days: Array<[string, ItemDetails["movements"]]> = [];
  for (const m of data.movements) {
    const key = dayKey(m.createdAt);
    const last = days[days.length - 1];
    if (last && last[0] === key) last[1].push(m);
    else days.push([key, [m]]);
  }
  const nav = [
    { id: "ip-stock", label: "Stock", count: data.stock.length },
    story && { id: "ip-story", label: isYarn ? "Yarn story" : "Yarn", count: story.batches.length || null },
    data.journey.length > 0 && { id: "ip-journey", label: "Production", count: data.journey.length },
    knitJobs && { id: "ip-knit", label: "Knitting jobs", count: knitJobs.jobs.length },
    data.runs.length > 0 && { id: "ip-runs", label: "Knitting runs", count: data.runs.length },
    data.sales.length > 0 && { id: "ip-sales", label: "Sold", count: data.sales.length },
    { id: "ip-purchases", label: "Purchases", count: data.purchases.length },
    { id: "ip-moves", label: "Movements", count: data.movements.length },
  ].filter((x): x is { id: string; label: string; count: number | null } => !!x);

  return (
    <div className="ip">
      <header className="ip-hero">
        <div className="ip-hero__main">
          <p className="ip-hero__eyebrow">
            {data.categories.map((category) => <span key={category} className="ip-hero__cat">{humanize(category)}</span>)}
            {story && !isYarn && <span>made from yarn <Link href={itemHref(story.code)} className="ip-hero__yarn">{story.code}</Link></span>}
          </p>
          <h2 className="ip-hero__code">{data.itemCode}</h2>
          <p className="ip-hero__name">{data.itemName}</p>
          {data.otherNames.length > 0 && <p className="ip-hero__also">Also entered as {data.otherNames.join(", ")}</p>}
          {data.specs.length > 0 && (
            <dl className="ip-hero__specs">
              {data.specs.map((s) => (
                <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>
              ))}
            </dl>
          )}
        </div>
        <div className="ip-hero__side">
          <p className="ip-hero__label">In stock now</p>
          <p className={cn("ip-hero__stock", negative && "is-negative")}>{inStock}</p>
          {receivedKg > EMPTY && (
            <>
              <div className="ip-gauge" aria-label={`${Math.round(stockPct)}% of ${quantity(receivedKg, "KG")} still in stock`}><span style={{ width: `${stockPct}%` }} /></div>
              <p className="ip-hero__note">{Math.round(stockPct)}% of {quantity(receivedKg, "KG")} {isYarn ? "received" : "in"}</p>
            </>
          )}
          <p className="ip-hero__note"><WarehouseIcon size={12} /> {holding.length ? `Held in ${holding.join(", ")}` : "In no warehouse"}</p>
          {ready.length > 0 && (
            <div className="ip-hero__action">
              <NextStepButton size="md" row={{ ...ready[0], itemCode: data.itemCode }} onStarted={() => void reload()} />
            </div>
          )}
        </div>
      </header>

      {isYarn && story.received.map((r) => <PartyCard key={r.receiptNo} received={r} canOpenParty={showPrices} />)}

      <nav className="ip-nav" aria-label="Sections">
        {nav.map((n) => (
          <a key={n.id} href={`#${n.id}`}>{n.label}{n.count ? <b>{n.count}</b> : null}</a>
        ))}
      </nav>

      <div className="ip-top">
        <Section id="ip-stock" icon={WarehouseIcon} title="Stock by warehouse and lot" caption={data.stock.length ? "Where this code is, and what came in and went out of each." : undefined}>
          {data.stock.length === 0 ? (
            <div className="ip-empty">No stock movements yet.</div>
          ) : (
            <div className="ip-stock">
              {data.stock.map((row) => {
                const pct = row.quantityIn > EMPTY ? Math.max(0, Math.min(100, (row.balanceKg / row.quantityIn) * 100)) : 0;
                return (
                  <article key={`${row.warehouseId}|${row.category}|${row.lotNo}|${row.unit}`} className={cn("ip-stock__card", row.warehouseId === currentWarehouseId && "is-here", Math.abs(row.balanceKg) <= EMPTY && "is-empty")}>
                    <div className="ip-stock__top">
                      <b title={row.warehouse?.name}>{row.warehouse?.code ?? "—"}</b>
                      <span>{humanize(row.category)}{row.lotNo ? ` · lot ${row.lotNo}` : ""}</span>
                    </div>
                    <p className={cn("ip-stock__bal", row.balanceKg < -EMPTY && "is-negative")}>{quantity(row.balanceKg, row.unit)}</p>
                    <div className="ip-gauge is-light"><span style={{ width: `${pct}%` }} /></div>
                    <p className="ip-stock__io">
                      <span><ArrowDownLeft size={12} /> {quantity(row.quantityIn, row.unit)}</span>
                      <span><ArrowUpRight size={12} /> {quantity(row.quantityOut, row.unit)}</span>
                    </p>
                    <div className="ip-stock__act"><NextStepButton row={{ ...row, itemCode: data.itemCode }} onStarted={() => void reload()} /></div>
                  </article>
                );
              })}
            </div>
          )}
        </Section>
        {data.totals.length > 0 && (
          <Section id="ip-summary" icon={Layers} title="In and out, all time">
            <ItemSummary totals={data.totals} />
          </Section>
        )}
      </div>

      {data.yarnStory && (
        <Section
          id="ip-story"
          icon={Route}
          title={data.yarnStory.code === data.itemCode ? `Yarn story · ${data.yarnStory.code}` : `Made from yarn ${data.yarnStory.code}`}
          caption="How much yarn came in and was used, which fabrics were knitted from it, every colour (sub-code), and the weight at each step: loss, equal or gain."
        >
          <YarnStorySection story={data.yarnStory} />
        </Section>
      )}

      {data.journey.length > 0 && (
        <Section
          id="ip-journey"
          icon={Factory}
          title={`Production journey (${data.journey.length} batch${data.journey.length === 1 ? "" : "es"})`}
          caption="What was made: knitting (every machine run, start and finish), dyeing, compacting and where the fabric went."
        >
          <div className="space-y-3">
            {data.journey.map((batch) => (
              <BatchJourney key={batch.flowNo} batch={batch} itemCode={data.itemCode} showPrices={showPrices} />
            ))}
          </div>
        </Section>
      )}

      {knitJobs && (
        <section id="ip-knit" className="tk">
          <KnittingSection data={knitJobs} itemCode={data.itemCode} />
        </section>
      )}

      {data.runs.length > 0 && (
        <Section id="ip-runs" icon={Layers} title="Knitting runs" caption="Machine runs that used this code as yarn, or knitted it as grey fabric.">
          <RunsTable runs={data.runs} showPrices={showPrices} />
        </Section>
      )}

      {data.sales.length > 0 && (
        <Section id="ip-sales" icon={ReceiptIndianRupee} title={`Sold (${data.sales.length})`} caption="Every sale of this code and of the fabric made from it.">
          <SalesTable sales={data.sales} itemCode={data.itemCode} showPrices={showPrices} />
        </Section>
      )}

      <Section id="ip-purchases" icon={ShoppingCart} title="Purchased on" caption="Purchase orders for this code and the receipts that brought it in.">
        {data.purchases.length === 0 ? (
          <div className="ip-empty">Not bought on a purchase order (entered in stock directly).</div>
        ) : (
          <ul className="space-y-2">
            {data.purchases.map((line) => (
              <li key={line.id} className="rounded-xl border bg-white p-3 text-sm">
                <p className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {/* Only admins (who see prices) can open the Purchases page. */}
                    {showPrices ? (
                      <Link href={`/purchases/${line.purchaseOrder.id}`} className="text-[#1b3c55] hover:underline">{line.purchaseOrder.poNo}</Link>
                    ) : (
                      line.purchaseOrder.poNo
                    )}{" "}
                    · {line.purchaseOrder.supplier.name}{" "}
                    <Badge tone={statusTone(line.purchaseOrder.status)}>{STATUS_LABEL[line.purchaseOrder.status]}</Badge>
                  </span>
                  <span className="text-xs text-gray-500">Ordered {formatDate(line.purchaseOrder.orderDate)}</span>
                </p>
                <p className="mt-1 text-xs text-gray-600">
                  {quantity(line.quantity, line.unit)}{showPrices && <> at {money(line.rate)} / {line.unit} = <strong>{money(line.quantity * line.rate)}</strong></>}
                </p>
                {line.specs.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-1">
                    <span className="text-[11px] font-semibold text-gray-500">Ordered as</span>
                    {line.specs.map((s) => <span key={s.label} className="rounded-full bg-[#eef4f8] px-2 text-[11px] font-semibold text-[#35546b]">{s.label} {s.value}</span>)}
                  </p>
                )}
                {line.receipts.length > 0 && (
                  <ul className="mt-2 space-y-1.5 text-xs text-gray-600">
                    {line.receipts.map((r) => {
                      const off = r.checks.filter((c) => !c.ok);
                      return (
                        <li key={r.receiptNo} className="rounded-lg bg-gray-50 px-2.5 py-1.5">
                          <p className="flex flex-wrap justify-between gap-2">
                            <span>{r.receiptNo} · {formatDate(r.receivedAt)} · {r.warehouse.code}{r.challanNo ? ` · DC ${r.challanNo}` : ""}{r.lotNo ? ` · lot ${r.lotNo}` : ""}</span>
                            <span className="font-semibold">{quantity(r.quantity, line.unit)}</span>
                          </p>
                          {(r.dcQuantity !== null || r.packages || r.details || r.checks.length > 0) && (
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                              {r.dcQuantity !== null && <span>On DC {quantity(r.dcQuantity, line.unit)} <ReceiveCheck sent={r.dcQuantity} received={r.quantity} unit={line.unit.toUpperCase()} /></span>}
                              {r.packages && <span>· {r.packages}{r.packageCount !== null && r.packages !== String(r.packageCount) ? ` = ${r.packageCount}` : ""} bags / rolls</span>}
                              {r.details && <span>· {r.details}</span>}
                              {r.checks.length > 0 && (off.length ? (
                                <span className="font-semibold text-rose-700">· Differs: {off.map((c) => `${c.label} ordered ${c.ordered}, came ${c.received || "different"}`).join("; ")}</span>
                              ) : (
                                <span className="font-semibold text-emerald-700">· All {r.checks.length} details as ordered</span>
                              ))}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        id="ip-moves"
        icon={History}
        title={`Movements ${data.movementsCapped ? `(latest ${data.movements.length})` : `(${data.movements.length})`}`}
        caption="Every stock in and out for this code, newest first."
      >
        {days.length === 0 ? (
          <div className="ip-empty">No movements yet.</div>
        ) : (
          <ol className="ip-timeline">
            {days.map(([day, moves]) => (
              <li key={day} className="ip-timeline__day">
                <p className="ip-timeline__date">{day}</p>
                <ul>
                  {moves.map((m) => {
                    const inQty = toNumber(m.quantityIn);
                    const isIn = inQty > 0;
                    return (
                      <li key={m.id} className={cn("ip-move", isIn ? "is-in" : "is-out")}>
                        <span className="ip-move__dot" aria-hidden>{isIn ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}</span>
                        <span className="ip-move__what">
                          <b>{humanize(m.txnType)}</b>
                          <small title={m.notes || undefined}>{m.notes || humanize(m.referenceType)}</small>
                        </span>
                        <span className="ip-move__where">{m.warehouse.code}{m.lotNo ? ` · lot ${m.lotNo}` : ""}<small>{new Date(m.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</small></span>
                        <span className="ip-move__qty">{isIn ? `+${quantity(inQty, m.unit)}` : `−${quantity(toNumber(m.quantityOut), m.unit)}`}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}
