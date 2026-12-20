"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Factory, FileText, LayoutGrid, List, MapPin, PackageOpen, PackagePlus, Printer, ScanLine, Search, Settings2, Star, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { ADMIN_ROLES, GODOWN_EDIT_ROLES } from "@/lib/navigation";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { useQueryFlag } from "@/lib/use-new-param";
import type { Warehouse } from "@/lib/types";
import { cn, formatDate, kg, money } from "@/lib/utils";
import { defaultWarehouse } from "@/lib/warehouses";
import { useAuth } from "@/components/auth-provider";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { ChallanDialog } from "./challan-dialog";
import { DeliverDialog } from "./deliver-dialog";
import { ReceiveDialog } from "./receive-dialog";
import { WarehousesDialog } from "./warehouses-dialog";
import { jobHref, type YarnOut } from "../masters/machines/knit";
import { STATUS_LABEL, STORES, countText, isStore, storeOf, trackHref, type StoreChallan, type StoreItem, type StoreSection, type StoreSummary } from "./store";
import { YarnRegister } from "../yarn-received/yarn-register";
import "./warehouse.css";

/** `dc`: the yarn received register (every mill DC), only in the Yarn store. */
type View = "stock" | "all" | "in" | "out" | "dc";
const VIEWS: Array<{ id: View; label: string; icon: typeof ArrowDownLeft }> = [
  { id: "stock", label: "In stock", icon: PackageOpen },
  { id: "all", label: "All codes", icon: ScanLine },
  { id: "in", label: "Received", icon: ArrowDownLeft },
  { id: "out", label: "Delivered", icon: ArrowUpRight },
  { id: "dc", label: "Yarn received", icon: PackagePlus },
];

type Layout = "list" | "cards";
const LAYOUT_KEY = "wh-layout";

/** The item's price for admins: value of what is left, and its rate. */
const priceText = (i: StoreItem) => (i.rate !== null && i.rate !== undefined ? `${money(i.rate)} / ${i.rateOn === "UNIT" ? i.unit : "KG"}` : null);

const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);

/**
 * One warehouse at a time (the default one unless another is picked; admins add warehouses and pick the default),
 * with its four stores (yarn, grey fabric, finished fabric, materials). Material comes in on a received
 * challan, each lot under a new code of its store; it goes out by code on a delivery challan. Any code can be tracked.
 */
function WarehousePage() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const showPrices = !!user && ADMIN_ROLES.includes(user.role);
  const canEdit = !!user && GODOWN_EDIT_ROLES.includes(user.role);

  const warehouses = useApiQuery<Warehouse[]>("/masters/warehouses");
  const picked = params.get("wh");
  const list = warehouses.data ?? [];
  const current = list.find((w) => w.id === picked) ?? defaultWarehouse(list);
  /** Left out for the default warehouse: the API shows that one. */
  const whId = picked && list.some((w) => w.id === picked) ? picked : "";
  const whQs = whId ? `&warehouseId=${whId}` : "";
  const [managing, setManaging] = useState(false);

  const section: StoreSection = isStore(params.get("store")) ? (params.get("store") as StoreSection) : "YARN";
  const asked = VIEWS.find((v) => v.id === params.get("view"))?.id ?? "stock";
  const view: View = asked === "dc" && section !== "YARN" ? "stock" : asked;
  const isRegister = view === "dc";
  const store = storeOf(section);
  const go = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const [find, setFind] = useState("");
  // Cards or a compact list, remembered on this device.
  const [layout, setLayout] = useState<Layout>("list");
  useEffect(() => {
    const saved = window.localStorage.getItem(LAYOUT_KEY);
    if (saved === "cards" || saved === "list") setLayout(saved);
  }, []);
  const pickLayout = (next: Layout) => {
    setLayout(next);
    window.localStorage.setItem(LAYOUT_KEY, next);
  };
  const [track, setTrack] = useState("");
  const [receiving, setReceiving] = useState(false);
  const [delivering, setDelivering] = useState<StoreItem[] | null>(null);
  // `?challan=<id>` (a shared link) opens that challan.
  const [openChallan, setOpenChallan] = useState<string | null>(() => params.get("challan"));
  useQueryFlag("receive", () => setReceiving(true));
  useQueryFlag("deliver", () => setDelivering([]));

  const summary = useApiQuery<StoreSummary[]>(`/store/summary${whId ? `?warehouseId=${whId}` : ""}`);
  const yarnOut = useApiQuery<YarnOut>(section === "YARN" ? "/knit/yarn-out" : null);
  const isItems = view === "stock" || view === "all";
  const items = useApiQuery<StoreItem[]>(isItems ? `/store/items?section=${section}${view === "all" ? "&stock=all" : ""}${whQs}` : null);
  const challans = useApiQuery<StoreChallan[]>(isItems || isRegister ? null : `/store/challans?section=${section}&kind=${view === "in" ? "RECEIVED" : "DELIVERY"}${whQs}`);

  const q = find.trim().toUpperCase();
  const shownItems = useMemo(() => (items.data ?? []).filter((i) => !q || `${i.code} ${i.name} ${i.receivedFrom ?? ""} ${i.receivedChallan?.challanNo ?? ""}`.toUpperCase().includes(q)), [items.data, q]);
  const shownChallans = useMemo(
    () => (challans.data ?? []).filter((c) => !q || [c.challanNo, c.party, c.partyRef, c.vehicleNo, ...c.lines.flatMap((l) => [l.code, l.name])].some((v) => v?.toUpperCase().includes(q))),
    [challans.data, q],
  );

  const all = summary.data ?? [];
  const grandKg = all.reduce((t, s) => t + s.balanceKg, 0);
  const grandCodes = all.reduce((t, s) => t + s.items, 0);
  const grandValue = all.reduce((t, s) => t + (s.value ?? 0), 0);

  const reloadAll = () => {
    void summary.reload();
    if (section === "YARN") void yarnOut.reload();
    if (isItems) void items.reload();
    else if (!isRegister) void challans.reload();
  };
  const saved = (c: StoreChallan) => {
    setReceiving(false);
    setDelivering(null);
    // Show where it went: its store, and its warehouse if that is not the one on screen.
    const otherWarehouse = c.warehouse && c.warehouse.id !== current?.id ? c.warehouse.id : null;
    if (c.section !== section || otherWarehouse) go({ ...(c.section !== section ? { store: c.section } : {}), ...(otherWarehouse ? { wh: otherWarehouse } : {}) });
    reloadAll();
    setOpenChallan(c.id);
  };
  const remove = async (c: StoreChallan) => {
    const ok = await confirmDialog({
      title: `Cancel ${c.challanNo}?`,
      description: c.kind === "DELIVERY" ? "Its items go back into stock." : "Its items and their codes are removed. Refused if any of them has already gone out.",
      confirmLabel: "Cancel challan",
      tone: "danger",
    });
    if (!ok) return;
    await api(`/store/challans/${c.id}`, { method: "DELETE" });
    toast.success(`${c.challanNo} cancelled.`, "Challan cancelled");
    reloadAll();
  };
  const goTrack = (e: React.FormEvent) => {
    e.preventDefault();
    if (track.trim()) router.push(trackHref(track.trim().toUpperCase()));
  };

  return (
    <div className="wh2">
      <section className="wh2-hero">
        {(list.length > 1 || showPrices) && (
          <div className="wh2-whbar" role="radiogroup" aria-label="Warehouse">
            {list.filter((w) => w.active !== false || w.id === current?.id).map((w) => (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={w.id === current?.id}
                className={cn("wh2-whbar__opt", w.active === false && "is-inactive")}
                title={[w.name, w.location, w.isDefault && "Default warehouse"].filter(Boolean).join(" · ")}
                onClick={() => go({ wh: w.isDefault ? "" : w.id })}
              >
                {w.isDefault && <Star size={12} aria-label="Default" />}
                <b>{w.code}</b> {w.name}
              </button>
            ))}
            {showPrices && (
              <button type="button" className="wh2-whbar__manage" onClick={() => setManaging(true)}>
                <Settings2 size={14} /> Manage warehouses
              </button>
            )}
          </div>
        )}
        <div className="wh2-hero__row">
          <div className="min-w-0">
            <p className="wh2-eyebrow">{current ? `${current.code} · ${current.name}${current.isDefault ? " · Default" : ""}` : "Warehouse"}</p>
            <h1 className="wh2-hero__title">Stock &amp; challans</h1>
            {current?.location ? (
              <p className="wh2-hero__where"><MapPin size={13} /> {current.location}</p>
            ) : (
              <p className="wh2-hero__sub">Every lot gets its own code when it comes in. Every movement gets a challan.</p>
            )}
          </div>
          {canEdit && (
            <div className="wh2-hero__actions">
              <button type="button" className="wh2-btn is-in" onClick={() => setReceiving(true)}>
                <span className="wh2-btn__icon"><ArrowDownLeft size={16} /></span>
                <span><b>Receive</b><small>Received challan</small></span>
              </button>
              <button type="button" className="wh2-btn is-out" onClick={() => setDelivering([])}>
                <span className="wh2-btn__icon"><ArrowUpRight size={16} /></span>
                <span><b>Deliver</b><small>Delivery challan</small></span>
              </button>
            </div>
          )}
        </div>
        <div className="wh2-hero__row is-bottom">
          <form className="wh2-scan" onSubmit={goTrack}>
            <ScanLine size={18} />
            <input aria-label="Track a code" placeholder="Track a code: YN26-0001" value={track} onChange={(e) => setTrack(e.target.value.toUpperCase())} />
            <button type="submit" disabled={!track.trim()}>Track <ArrowRight size={14} /></button>
          </form>
          <dl className="wh2-hero__stats">
            <div><dt>{current ? `In ${current.code}` : "In all stores"}</dt><dd>{summary.data ? kg(grandKg) : "…"}</dd></div>
            <div><dt>Live codes</dt><dd>{summary.data ? grandCodes : "…"}</dd></div>
            {showPrices && <div><dt>Stock value</dt><dd>{summary.data ? money(grandValue) : "…"}</dd></div>}
          </dl>
        </div>
      </section>

      <div className="wh2-stores" role="tablist" aria-label="Store">
        {STORES.map((s) => {
          const t = all.find((x) => x.section === s.id);
          return (
            <button key={s.id} type="button" role="tab" aria-selected={section === s.id} className={cn("wh2-store", s.tone)} onClick={() => go({ store: s.id })}>
              <span className="wh2-store__top">
                <span className="wh2-store__icon"><s.icon size={15} /></span>
                <span className="wh2-store__prefix">{s.prefix}</span>
              </span>
              <span className="wh2-store__name">{s.label}</span>
              <span className="wh2-store__kg">{t ? kg(t.balanceKg) : "…"}</span>
              <span className="wh2-store__meta">{t ? `${t.items} code${t.items === 1 ? "" : "s"} · ${t.balanceCount} count${t?.value ? ` · ${money(t.value)}` : ""}` : " "}</span>
              {s.id === "YARN" && !!yarnOut.data?.yarnLeftKg && <span className="wh2-store__meta">+ {kg(yarnOut.data.yarnLeftKg)} at knitting</span>}
              <span className="wh2-store__gauge" aria-hidden><span style={{ width: `${pct(t?.balanceKg ?? 0, grandKg)}%` }} /></span>
            </button>
          );
        })}
      </div>

      <section className={cn("wh2-panel", store.tone)}>
        <header className="wh2-panel__head">
          <div className="wh2-tabs" role="tablist" aria-label="Show">
            {VIEWS.filter((v) => v.id !== "dc" || section === "YARN").map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => go({ view: v.id })}>
                <v.icon size={14} /> {v.label}
              </button>
            ))}
          </div>
          {isItems && (
            <div className="wh2-layout" role="radiogroup" aria-label="Show as">
              <button type="button" role="radio" aria-checked={layout === "list"} title="List" onClick={() => pickLayout("list")}><List size={15} /></button>
              <button type="button" role="radio" aria-checked={layout === "cards"} title="Cards" onClick={() => pickLayout("cards")}><LayoutGrid size={15} /></button>
            </div>
          )}
          {!isRegister && (
            <label className="wh2-find">
              <Search size={15} />
              <input placeholder={isItems ? `Search code, ${section === "YARN" ? "count" : "name"} or party` : "Search challan, party or code"} value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
          )}
        </header>

        {section === "YARN" && isItems && !!yarnOut.data?.jobs.length && (
          <div className="wh2-knitting">
            <p className="wh2-knitting__head">
              <Factory size={15} /> <b>At knitting</b>
              <span>{kg(yarnOut.data.yarnKg)} given · {kg(yarnOut.data.fabricKg)} knitted · <b>{kg(yarnOut.data.yarnLeftKg)} yarn still at the machines</b></span>
            </p>
            <div className="wh2-knitting__rows">
              {yarnOut.data.jobs.map((j) => (
                <Link key={j.id} href={jobHref(j.id)} className="wh2-knitting__row">
                  <span className="min-w-0">
                    <b className="kn-mono">{j.jobNo}</b> {j.fabricName}
                    <small>{j.yarns.map((y) => y.code).join(", ")} · {j.machines.map((m) => `${m.code}${m.running ? "" : " (stopped)"}`).join(", ")} · since {formatDate(j.startDate)}</small>
                  </span>
                  <span className="wh2-knitting__nums"><small>{kg(j.yarnKg)} given · {kg(j.fabricKg)} knitted</small><b>{kg(j.yarnLeftKg)} left</b></span>
                  <span className="wh2-meter" aria-hidden><span style={{ width: `${pct(j.yarnLeftKg, j.yarnKg)}%` }} /></span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {isRegister ? (
          <YarnRegister embedded />
        ) : isItems ? (
          !items.data ? (
            items.error ? <ErrorState message={items.error} onRetry={() => void items.reload()} /> : <Loading />
          ) : !shownItems.length ? (
            <EmptyState icon={<store.icon size={26} />} title={q ? "Nothing matches" : `${store.label} store is empty`} text={q ? "Try another code or name." : canEdit ? "Receive material to give it its first code." : "Nothing has been received yet."} action={!q && canEdit ? <button type="button" className="wh2-mini is-in" onClick={() => setReceiving(true)}><ArrowDownLeft size={14} /> Receive</button> : null} />
          ) : layout === "list" ? (
            <div className="wh2-table-wrap">
              <table className="wh2-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>{section === "YARN" ? "Count" : "Item"}</th>
                    <th>Party · received</th>
                    <th className="num">Left</th>
                    <th className="num">Received</th>
                    {showPrices && <th className="num">Value</th>}
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shownItems.map((i) => (
                    <tr key={i.id} className={cn(`is-${i.status.toLowerCase()}`)}>
                      <td><Link href={trackHref(i.code)} className="wh2-code">{i.code}</Link></td>
                      <td className="wh2-table__name" title={i.name}>{i.name}</td>
                      <td className="wh2-table__party">
                        <span className="block truncate" title={i.receivedFrom ?? undefined}>{i.receivedFrom ?? "—"}</span>
                        <small>{formatDate(i.receivedAt)}{i.receivedChallan ? ` · ${i.receivedChallan.challanNo}` : ""}</small>
                      </td>
                      <td className="num">
                        <b>{kg(i.balanceKg)}</b>
                        <small>{countText(i.balanceCount, i.unit)}</small>
                        <span className="wh2-meter is-thin" aria-hidden><span style={{ width: `${pct(i.balanceKg, i.weightKg)}%` }} /></span>
                      </td>
                      <td className="num text-gray-600">{kg(i.weightKg)}<small>{countText(i.count, i.unit)}</small></td>
                      {showPrices && (
                        <td className="num">
                          {i.value ? <b>{money(i.value)}</b> : <span className="text-gray-400">—</span>}
                          {priceText(i) && <small>{priceText(i)}</small>}
                        </td>
                      )}
                      <td><span className={cn("wh2-pill", `is-${i.status.toLowerCase()}`)}>{STATUS_LABEL[i.status]}</span></td>
                      <td className="text-right">
                        {canEdit && i.status !== "OUT" ? (
                          <button type="button" className="wh2-mini is-out" onClick={() => setDelivering([i])}><ArrowUpRight size={13} /> Deliver</button>
                        ) : (
                          <Link href={trackHref(i.code)} className="wh2-mini">Track <ArrowRight size={13} /></Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="wh2-items">
              {shownItems.map((i) => {
                const left = pct(i.balanceKg, i.weightKg);
                return (
                  <article key={i.id} className={cn("wh2-item", `is-${i.status.toLowerCase()}`)}>
                    <div className="wh2-item__top">
                      <Link href={trackHref(i.code)} className="wh2-code">{i.code}</Link>
                      <span className="wh2-pill">{STATUS_LABEL[i.status]}</span>
                    </div>
                    <p className="wh2-item__name" title={i.name}>{i.name}</p>
                    {i.receivedFrom && <p className="wh2-item__party" title={i.receivedFrom}>{i.receivedFrom}</p>}
                    <div className="wh2-meter" aria-label={`${Math.round(left)}% left`}><span style={{ width: `${left}%` }} /></div>
                    <div className="wh2-item__nums">
                      <div><small>Left</small><b>{kg(i.balanceKg)}</b><span>{countText(i.balanceCount, i.unit)}</span></div>
                      <div className="text-right"><small>Received</small><b>{kg(i.weightKg)}</b><span>{countText(i.count, i.unit)}</span></div>
                    </div>
                    {showPrices && (
                      <div className="wh2-item__price">
                        <span>{priceText(i) ?? "No price"}</span>
                        <b>{i.value ? money(i.value) : "—"}</b>
                      </div>
                    )}
                    <div className="wh2-item__foot">
                      <span className="min-w-0 truncate">{formatDate(i.receivedAt)}{i.receivedChallan ? ` · ${i.receivedChallan.challanNo}` : ""}</span>
                      {canEdit && i.status !== "OUT" ? (
                        <button type="button" className="wh2-mini is-out" onClick={() => setDelivering([i])}><ArrowUpRight size={13} /> Deliver</button>
                      ) : (
                        <Link href={trackHref(i.code)} className="wh2-mini">Track <ArrowRight size={13} /></Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : !challans.data ? (
          challans.error ? <ErrorState message={challans.error} onRetry={() => void challans.reload()} /> : <Loading />
        ) : !shownChallans.length ? (
          <EmptyState icon={<FileText size={26} />} title={q ? "Nothing matches" : `No ${view === "in" ? "received" : "delivery"} challans yet`} text={q ? "Try another number, party or code." : `They are made when material is ${view === "in" ? "received" : "delivered"}.`} />
        ) : (
          <div className="wh2-tickets">
            {shownChallans.map((c) => (
              <article key={c.id} className={cn("wh2-ticket", c.kind === "RECEIVED" ? "is-in" : "is-out")}>
                <button type="button" className="wh2-ticket__stub" onClick={() => setOpenChallan(c.id)}>
                  {c.kind === "RECEIVED" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                  <b>{c.challanNo}</b>
                  <span>{formatDate(c.date)}</span>
                </button>
                <div className="wh2-ticket__body">
                  <p className="wh2-ticket__party"><small>{c.kind === "RECEIVED" ? "From" : "To"}</small> {c.party}</p>
                  <p className="wh2-ticket__meta">{[c.partyRef && `Their DC ${c.partyRef}`, c.vehicleNo, c.notes].filter(Boolean).join(" · ") || " "}</p>
                  <div className="wh2-ticket__codes">
                    {c.lines.slice(0, 8).map((l) => <Link key={l.id} href={trackHref(l.code)} className="wh2-chip" title={l.name}>{l.code}</Link>)}
                    {c.lines.length > 8 && <span className="wh2-chip is-more">+{c.lines.length - 8}</span>}
                  </div>
                </div>
                <div className="wh2-ticket__sum">
                  <b>{kg(c.totalKg)}</b>
                  <span>{c.totalCount} count · {c.lines.length} code{c.lines.length === 1 ? "" : "s"}</span>
                  {showPrices && !!c.totalAmount && <span className="font-semibold text-[#1b3c55]">{money(c.totalAmount)}</span>}
                  <span className="wh2-ticket__actions">
                    <button type="button" className="wh2-icon" aria-label={`Open ${c.challanNo}`} onClick={() => setOpenChallan(c.id)}><Printer size={15} /></button>
                    {showPrices && <button type="button" className="wh2-icon is-danger" aria-label={`Cancel ${c.challanNo}`} onClick={() => void remove(c)}><Trash2 size={15} /></button>}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {receiving && <ReceiveDialog section={section} warehouse={current} showPrices={showPrices} onClose={() => setReceiving(false)} onSaved={saved} />}
      {delivering && <DeliverDialog section={delivering[0]?.section ?? section} warehouse={current} items={delivering} onClose={() => setDelivering(null)} onSaved={saved} />}
      {openChallan && <ChallanDialog challanId={openChallan} onClose={() => setOpenChallan(null)} />}
      {managing && (
        <WarehousesDialog
          onClose={() => setManaging(false)}
          onChanged={() => {
            void warehouses.reload();
            reloadAll();
          }}
        />
      )}
    </div>
  );
}

function EmptyState({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="wh2-empty">
      <span className="wh2-empty__icon">{icon}</span>
      <p className="wh2-empty__title">{title}</p>
      <p className="wh2-empty__text">{text}</p>
      {action}
    </div>
  );
}

export default function WarehousesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <WarehousePage />
    </Suspense>
  );
}
