"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Check, Copy, FileText, GitFork, LayoutList, Mail, Table2, MapPin, PackageCheck, Phone, Printer, ScanLine, Truck, UserRound, Warehouse as WarehouseIcon } from "lucide-react";
import { qs } from "@/lib/api";
import { ADMIN_ROLES } from "@/lib/navigation";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDate, kg, money } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { usePartyInfo } from "../../item/party-card";
import { KnittingSection, type ItemKnitting } from "./knitting-section";
import { FlowTree } from "./flow-tree";
import { ChallanDialog } from "../challan-dialog";
import { STATUS_LABEL, countText, storeOf, trackHref, type TrackedItem } from "../store";
import "../warehouse.css";
import "./track.css";

const EMPTY = 0.0005;
const DAY = 86_400_000;
const daysBetween = (from: string, to = new Date()) => {
  const a = new Date(from);
  a.setHours(0, 0, 0, 0);
  const b = new Date(to);
  b.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / DAY));
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/**
 * `/warehouses/track?code=YN26-0001`: one store code. At the top the item (left) and the party it came from (right);
 * then how much came in, went out and is left, every challan it moved on, and who it went to.
 */
function TrackPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const isAdmin = !!user && ADMIN_ROLES.includes(user.role);
  const code = params.get("code")?.trim().toUpperCase() ?? "";
  /** Details (challans and stock) or the tree of where every KG went: yarn → knitting → fabric → dyeing → compacting. */
  const view = params.get("view") === "tree" ? "tree" : params.get("view") === "table" ? "table" : "details";
  const tree = view !== "details";
  const setView = (v: "details" | "tree" | "table") => router.replace(`/warehouses/track${qs({ code, view: v === "details" ? undefined : v })}`, { scroll: false });
  const [find, setFind] = useState(code);
  const [openChallan, setOpenChallan] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { data: item, error, reload } = useApiQuery<TrackedItem>(code ? `/store/items/${encodeURIComponent(code)}` : null);
  const { data: party } = usePartyInfo(item?.receivedFrom);
  // The knitting behind it: the jobs a yarn went into, or the machine a grey fabric was knitted on.
  const knitting = useApiQuery<ItemKnitting>(item && (item.section === "YARN" || item.section === "GREY_FABRIC") ? `/knit/for-item${qs({ code: item.code })}` : null);

  const store = storeOf(item?.section);
  const prices = item?.rate !== undefined;
  const outKg = item ? Math.max(0, item.weightKg - item.balanceKg) : 0;
  const leftPct = item && item.weightKg > 0 ? Math.round((item.balanceKg / item.weightKg) * 100) : 0;
  const received = item?.history.find((h) => h.kind === "RECEIVED");
  const deliveries = useMemo(() => item?.history.filter((h) => h.kind === "DELIVERY") ?? [], [item]);
  // Who it went to, biggest first.
  const wentTo = useMemo(() => {
    const by = new Map<string, { kg: number; count: number; times: number; last: string }>();
    for (const d of deliveries) {
      const g = by.get(d.party) ?? { kg: 0, count: 0, times: 0, last: d.date };
      by.set(d.party, { kg: g.kg + d.weightKg, count: g.count + d.count, times: g.times + 1, last: d.date > g.last ? d.date : g.last });
    }
    return [...by].map(([name, g]) => ({ name, ...g })).sort((a, b) => b.kg - a.kg);
  }, [deliveries]);
  const lastOut = deliveries.length ? deliveries[deliveries.length - 1].date : null;
  const daysIn = item ? daysBetween(item.receivedAt, item.status === "OUT" && lastOut ? new Date(lastOut) : new Date()) : 0;
  const isOut = !!item && item.balanceKg <= EMPTY;

  const backHref = item ? `/warehouses${qs({ store: item.section, wh: item.warehouse?.id })}` : "/warehouses";
  const copy = async () => {
    if (!item) return;
    await navigator.clipboard?.writeText(item.code).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  const place = party ? [party.address, party.city, party.state].filter(Boolean).join(", ") : "";
  const phones = party ? [party.mobile, party.alternateMobile].filter((p): p is string => !!p) : [];

  return (
    <div className="wh2">
      <div className={cn("tk", store.tone)}>
        <div className="tk-bar">
          <Link href={backHref} className="tk-back"><ArrowLeft size={15} /> {item ? `${store.label} store` : "Warehouse"}</Link>
          <form
            className="tk-scan"
            onSubmit={(e) => {
              e.preventDefault();
              if (find.trim()) router.replace(trackHref(find.trim().toUpperCase()));
            }}
          >
            <ScanLine size={17} />
            <input aria-label="Track a code" placeholder="Track a code: YN26-0001" value={find} onChange={(e) => setFind(e.target.value.toUpperCase())} />
            <button type="submit" disabled={!find.trim()}>Track <ArrowRight size={14} /></button>
          </form>
          {item && <button type="button" className="tk-ghost" onClick={() => window.print()}><Printer size={15} /> Print</button>}
        </div>

        {!code ? (
          <div className="tk-empty">
            <span><ScanLine size={28} /></span>
            <p className="tk-empty__title">Track any code</p>
            <p className="tk-empty__text">Type or scan the code written on the bag or roll to see what it is, who sent it, where it went and what is left.</p>
          </div>
        ) : !item ? (
          error ? <ErrorState title={`Code ${code}`} message={error} onRetry={() => void reload()} /> : <Loading />
        ) : (
          <>
            <div className="tk-top">
              {/* Left: the item itself. */}
              <section className="tk-item" aria-label={`${store.label} details`}>
                <div className="tk-item__head">
                  <p className="tk-eyebrow"><store.icon size={13} /> {store.label} details</p>
                  <span className={cn("tk-status", `is-${item.status.toLowerCase()}`)}>{STATUS_LABEL[item.status]}</span>
                </div>
                <div className="tk-item__body">
                  <div className="min-w-0 flex-1">
                    <p className="tk-code">
                      {item.code}
                      <button type="button" className="tk-copy" onClick={() => void copy()} aria-label="Copy code" title="Copy code">{copied ? <Check size={14} /> : <Copy size={14} />}</button>
                    </p>
                    <p className="tk-name">{item.section === "YARN" ? `Count ${item.name}` : item.name}</p>
                    <dl className="tk-facts">
                      <div><dt>Store</dt><dd>{store.label} · {store.prefix}</dd></div>
                      <div><dt>Packed as</dt><dd>{countText(item.count, item.unit)}</dd></div>
                      <div><dt>Weight in</dt><dd>{kg(item.weightKg)}</dd></div>
                      <div><dt>Received</dt><dd>{formatDate(item.receivedAt)}</dd></div>
                      <div><dt>Warehouse</dt><dd title={item.warehouse?.name}>{item.warehouse ? `${item.warehouse.code} · ${item.warehouse.name}` : "—"}</dd></div>
                      <div>
                        <dt>Received challan</dt>
                        <dd>{item.receivedChallan ? <button type="button" className="tk-link" onClick={() => setOpenChallan(item.receivedChallan!.id)}><FileText size={12} /> {item.receivedChallan.challanNo}</button> : "—"}</dd>
                      </div>
                      {received?.partyRef && <div><dt>Their DC</dt><dd className="font-mono">{received.partyRef}</dd></div>}
                      {received?.vehicleNo && <div><dt>Vehicle</dt><dd className="font-mono">{received.vehicleNo}</dd></div>}
                      {prices && <div><dt>Price</dt><dd>{item.rate !== null && item.rate !== undefined ? `${money(item.rate)} / ${item.rateOn === "UNIT" ? item.unit : "KG"}` : "Not entered"}</dd></div>}
                    </dl>
                    {item.notes && <p className="tk-notes">{item.notes}</p>}
                  </div>
                  <div className="tk-ring" style={{ "--p": leftPct } as React.CSSProperties} aria-label={`${leftPct}% left`}>
                    <div><b>{leftPct}%</b><span>left</span><small>{kg(item.balanceKg)}</small></div>
                  </div>
                </div>
              </section>

              {/* Right: the party it came from. */}
              <section className="tk-party" aria-label="Party">
                <p className="tk-eyebrow">Received from</p>
                {!item.receivedFrom ? (
                  <p className="tk-muted">No party on its received challan.</p>
                ) : (
                  <>
                    <div className="tk-party__who">
                      <span className="tk-party__avatar" aria-hidden>{initials(item.receivedFrom)}</span>
                      <div className="min-w-0">
                        <p className="tk-party__name">
                          {isAdmin && party ? <Link href={`/masters/parties${qs({ party: party.id })}`}>{item.receivedFrom}</Link> : item.receivedFrom}
                        </p>
                        <p className="tk-party__sub">
                          {party ? party.code : party === null ? "Not in the Parties list" : " "}
                          {party && !party.active && <span className="tk-party__off">inactive</span>}
                        </p>
                      </div>
                    </div>
                    {party && (
                      <ul className="tk-party__list">
                        {party.contactPerson && <li><UserRound size={14} /><span>{party.contactPerson}</span></li>}
                        {phones.length > 0 && <li><Phone size={14} /><span>{phones.map((p) => <a key={p} href={`tel:${p}`}>{p}</a>)}</span></li>}
                        {party.email && <li><Mail size={14} /><span><a href={`mailto:${party.email}`}>{party.email}</a></span></li>}
                        {place && <li><MapPin size={14} /><span>{place}</span></li>}
                        {party.gst && <li><span className="tk-tag">GST</span><span className="font-mono">{party.gst}</span></li>}
                        {party.paymentTerms && <li><span className="tk-tag">Terms</span><span>{party.paymentTerms}</span></li>}
                        {!party.contactPerson && !phones.length && !party.email && !place && !party.gst && <li className="tk-muted">No contact details in Parties yet.</li>}
                      </ul>
                    )}
                    {phones[0] && <a href={`tel:${phones[0]}`} className="tk-call"><Phone size={14} /> Call {phones[0]}</a>}
                  </>
                )}
              </section>
            </div>

            <div className="tk-stats">
              <div><span className="tk-stats__icon is-in"><ArrowDownLeft size={15} /></span><small>Received</small><b>{kg(item.weightKg)}</b><span>{countText(item.count, item.unit)}</span></div>
              <div><span className="tk-stats__icon is-out"><ArrowUpRight size={15} /></span><small>Delivered</small><b>{kg(outKg)}</b><span>{countText(item.count - item.balanceCount, item.unit)} · {deliveries.length} challan{deliveries.length === 1 ? "" : "s"}</span></div>
              <div><span className="tk-stats__icon is-left"><PackageCheck size={15} /></span><small>In stock</small><b>{kg(item.balanceKg)}</b><span>{countText(item.balanceCount, item.unit)}</span></div>
              <div><span className="tk-stats__icon"><CalendarDays size={15} /></span><small>{isOut ? "Was in store" : "In store for"}</small><b>{daysIn} day{daysIn === 1 ? "" : "s"}</b><span>{lastOut ? `last out ${formatDate(lastOut)}` : "nothing out yet"}</span></div>
              {prices && <div><span className="tk-stats__icon"><FileText size={15} /></span><small>Stock value</small><b>{item.value ? money(item.value) : "—"}</b><span>{item.rate !== null && item.rate !== undefined ? "at the received price" : "no price entered"}</span></div>}
            </div>

            {(item.section === "YARN" || item.section === "GREY_FABRIC") && (
              <div className="tk-views" role="tablist" aria-label="Show">
                <button type="button" role="tab" aria-selected={view === "details"} onClick={() => setView("details")}><LayoutList size={14} /> Details</button>
                <button type="button" role="tab" aria-selected={view === "tree"} onClick={() => setView("tree")}><GitFork size={14} /> Tree</button>
                <button type="button" role="tab" aria-selected={view === "table"} onClick={() => setView("table")}><Table2 size={14} /> Table</button>
              </div>
            )}

            {tree && (item.section === "YARN" || item.section === "GREY_FABRIC") ? (
              knitting.data ? <FlowTree item={item} knitting={knitting.data} mode={view === "table" ? "table" : "tree"} /> : knitting.error ? <ErrorState message={knitting.error} onRetry={() => void knitting.reload()} /> : <Loading />
            ) : (
            <>
            {knitting.data && knitting.data.jobs.length > 0 && <KnittingSection data={knitting.data} itemCode={item.code} />}

            <div className="tk-main">
              <section className="tk-card">
                <header className="tk-card__head"><Truck size={15} /> Journey of {item.code}</header>
                <ol className="tk-journey">
                  {item.history.map((h) => (
                    <li key={h.challanId} className={h.kind === "RECEIVED" ? "is-in" : "is-out"}>
                      <span className="tk-journey__dot">{h.kind === "RECEIVED" ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}</span>
                      <div className="tk-journey__card">
                        <div className="min-w-0 flex-1">
                          <p className="tk-journey__date">{formatDate(h.date)}</p>
                          <p className="tk-journey__what">{h.kind === "RECEIVED" ? "Received from" : "Delivered to"} <b>{h.party}</b></p>
                          <p className="tk-journey__meta">
                            <button type="button" className="tk-link" onClick={() => setOpenChallan(h.challanId)}><FileText size={12} /> {h.challanNo}</button>
                            {h.partyRef && <span>their DC {h.partyRef}</span>}
                            {h.vehicleNo && <span>{h.vehicleNo}</span>}
                          </p>
                        </div>
                        <div className="tk-journey__qty">
                          <b>{h.kind === "RECEIVED" ? "+" : "−"}{kg(h.weightKg)}</b>
                          <span>{countText(h.count, item.unit)}{h.amount ? ` · ${money(h.amount)}` : ""}</span>
                        </div>
                      </div>
                    </li>
                  ))}
                  <li className={isOut ? "is-done" : "is-now"}>
                    <span className="tk-journey__dot">{isOut ? <Check size={14} /> : <WarehouseIcon size={14} />}</span>
                    <div className="tk-journey__card">
                      <div className="min-w-0 flex-1">
                        <p className="tk-journey__date">Today</p>
                        <p className="tk-journey__what">{isOut ? <>All delivered: <b>nothing left in the store</b></> : <>Still in <b>{item.warehouse?.code ?? "the"} {store.label.toLowerCase()} store</b></>}</p>
                      </div>
                      <div className="tk-journey__qty"><b>{kg(Math.max(0, item.balanceKg))}</b><span>{countText(item.balanceCount, item.unit)}</span></div>
                    </div>
                  </li>
                </ol>
              </section>

              <aside className="tk-card">
                <header className="tk-card__head"><ArrowUpRight size={15} /> Where it went</header>
                {wentTo.length === 0 ? (
                  <p className="tk-muted p-4">Nothing delivered yet. All of it is in the store.</p>
                ) : (
                  <ul className="tk-went">
                    {wentTo.map((w) => (
                      <li key={w.name}>
                        <div className="tk-went__row">
                          <b title={w.name}>{w.name}</b>
                          <span>{kg(w.kg)}</span>
                        </div>
                        <div className="tk-went__bar"><span style={{ width: `${item.weightKg ? Math.min(100, (w.kg / item.weightKg) * 100) : 0}%` }} /></div>
                        <small>{countText(w.count, item.unit)} · {w.times} challan{w.times === 1 ? "" : "s"} · last {formatDate(w.last)}</small>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="tk-split" aria-label="Received, delivered and left">
                  <span className="is-out" style={{ width: `${item.weightKg ? Math.min(100, (outKg / item.weightKg) * 100) : 0}%` }} />
                  <span className="is-left" style={{ width: `${leftPct}%` }} />
                </div>
                <p className="tk-split__legend"><span className="is-out" /> Delivered {kg(outKg)} <span className="is-left" /> Left {kg(item.balanceKg)}</p>
              </aside>
            </div>
            </>
            )}
          </>
        )}
      </div>
      {openChallan && <ChallanDialog challanId={openChallan} onClose={() => setOpenChallan(null)} />}
    </div>
  );
}

export default function StoreTrackPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TrackPage />
    </Suspense>
  );
}
