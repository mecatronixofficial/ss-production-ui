"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRightLeft, BarChart3, CalendarDays, Clock, Download, Droplets, LayoutGrid, PackageCheck, Printer, Search, Send, Undo2, Warehouse, Wind, X } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { downloadCsv } from "@/lib/csv";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, errorMessage, formatDate, kg } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { currentShift } from "../masters/machines/knit";
import { trackHref } from "../warehouses/store";
import { ChallanDialog } from "../warehouses/challan-dialog";
import { PeriodPicker, elapsedDays, periodTitle, rangeOf, type Period } from "../masters/machines/period";
import { CompactedDialog, CompactingDialog, DyedToCompactingDialog, SendDialog, Steps } from "./dialogs";
import { TransferChallanDialog } from "./transfer-challan";
import { STATUS_TEXT, lossKgText, lossPctText, lossText, lossTone, lossWord, round3, type DyeContext, type DyeLot, type DyeStatus } from "./types";
import "../warehouses/warehouse.css";
import "../masters/machines/knit.css";
import "./dyeing.css";

type View = "board" | "reports";
type StepKind = "dyed" | "compacting" | "compacted";
/** DC / RC numbers as "WDC-2026-000012, …". */
const nos = (list: Array<{ challanNo: string | null } | null | undefined>) => list.map((c) => c?.challanNo).filter(Boolean).join(", ");

/** DC / RC numbers that open the challan, in the Challans page's printed layout. */
function ChallanNos({ list, onOpen }: { list: Array<{ id: string; challanNo: string | null } | null | undefined>; onOpen: (id: string) => void }) {
  const shown = list.filter((c): c is { id: string; challanNo: string | null } => !!c);
  if (!shown.length) return <>—</>;
  return <>{shown.map((c, i) => <span key={c.id}>{i > 0 && ", "}<button type="button" className="kn-mono kn-link" onClick={() => onOpen(c.id)}>{c.challanNo ?? "challan"}</button></span>)}</>;
}
const COLUMNS: Array<{ status: DyeStatus; icon: typeof Droplets; hint: string }> = [
  { status: "AT_DYEING", icon: Droplets, hint: "Grey fabric at the dyeing mill (out on a DC)" },
  // Old lots only: dyed fabric now goes straight from the dyeing company to compacting.
  { status: "DYED", icon: Warehouse, hint: "Dyed fabric in the warehouse (old lots): send them to compacting" },
  { status: "AT_COMPACTING", icon: Wind, hint: "Dyed, sent from the dyeing company to compacting (transfer challan)" },
  { status: "COMPLETED", icon: PackageCheck, hint: "In the finished fabric store on an RC (last 60 days)" },
];
const daysSince = (d: string) => Math.max(0, Math.round((Date.now() - Date.parse(`${d}T00:00:00`)) / 86_400_000));
/** Days at a mill after which a lot is shown as late. */
const LATE_DAYS: Partial<Record<DyeStatus, number>> = { AT_DYEING: 15, AT_COMPACTING: 7 };
/** Completed lots shown in the column before "Show all". */
const DONE_SHOWN = 8;
/** The colour name as a CSS colour for the swatch ("NAVY" → navy), or null when it is not one. */
const swatch = (colour: string) => {
  const v = colour.trim().toLowerCase().replace(/\s+/g, "");
  return v && typeof CSS !== "undefined" && CSS.supports("color", v) ? v : null;
};
/** Days the lot has been at its current mill (null when it is not at one). */
const daysAt = (l: DyeLot) => l.status === "AT_DYEING" ? daysSince(l.sentDate) : l.status === "AT_COMPACTING" ? daysSince(l.compactingSentDate ?? l.dyedDate ?? l.sentDate) : null;
const matches = (l: DyeLot, q: string) =>
  !q || [l.lotNo, l.colour, l.fabricName, l.dyeingMill, l.compactingMill, l.transferNo, l.finishNo, l.finishedCode, l.dyedMillRef, l.dyeingMillRef, ...l.greys.map((g) => g.code), ...l.issueChallans.map((c) => c.challanNo)]
    .some((v) => v?.toLowerCase().includes(q));

/**
 * Dyeing & compacting: grey fabric to a dyeing mill on a delivery challan (DC, new or an existing DC no.); when dyeing
 * is completed the dyed fabric goes straight from the dyeing company to a compacting company on a transfer challan
 * (company use only, nothing through the warehouse); finished fabric into the finished fabric store on an RC. Each step's weight and loss is kept,
 * with reports by day, week, month or year.
 */
function DyeingPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: View = params.get("view") === "reports" ? "reports" : "board";
  const openId = params.get("lot");
  const setParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) if (v === null) next.delete(k); else next.set(k, v);
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  const lots = useApiQuery<DyeLot[]>("/dyeing/lots");
  const context = useApiQuery<DyeContext>("/dyeing/context");
  const [sending, setSending] = useState(false);
  const [step, setStep] = useState<{ lot: DyeLot; kind: StepKind } | null>(null);
  /** A DC / RC open to print or share; the one a step just made opens by itself. */
  const [challanId, setChallanId] = useState<string | null>(null);
  /** A lot whose transfer challan (dyeing → compacting) is open; the one just made opens by itself. */
  const [transferId, setTransferId] = useState<string | null>(null);
  /** A lot whose compacting-completed challan (office use) is open. */
  const [finishId, setFinishId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const stage = (params.get("stage") as DyeStatus | null) ?? null;
  const [showAllDone, setShowAllDone] = useState(false);
  /** A lot opened from the report that may not be on the board (finished long ago). */
  const [reportLot, setReportLot] = useState<DyeLot | null>(null);
  const stepSaved = (challan: { id: string } | null | undefined) => {
    setStep(null);
    refresh();
    if (challan) setChallanId(challan.id);
  };
  const refresh = () => { void lots.reload(); void context.reload(); };

  const all = useMemo(() => lots.data ?? [], [lots.data]);
  const of = (s: DyeStatus) => all.filter((l) => l.status === s);
  const atDyeingKg = round3(of("AT_DYEING").reduce((t, l) => t + l.greyKg, 0));
  const atCompactingKg = round3(of("AT_COMPACTING").reduce((t, l) => t + (l.dyedKg ?? 0), 0));
  const dyedInWarehouseKg = round3(of("DYED").reduce((t, l) => t + (l.dyedKg ?? 0), 0));
  const month = currentShift().date.slice(0, 7);
  const doneThisMonth = of("COMPLETED").filter((l) => l.finishedDate?.slice(0, 7) === month);
  const monthLoss = round3(doneThisMonth.reduce((t, l) => t + (l.totalLossKg ?? 0), 0));
  const monthGrey = round3(doneThisMonth.reduce((t, l) => t + l.greyKg, 0));
  const greyInStore = round3((context.data?.greys ?? []).reduce((t, g) => t + g.balanceKg, 0));
  const openLot = all.find((l) => l.id === openId) ?? (reportLot?.id === openId ? reportLot : undefined);
  const q = query.trim().toLowerCase();
  const columns = COLUMNS.filter((c) => c.status !== "DYED" || of("DYED").length > 0);
  const shownColumns = stage && columns.some((c) => c.status === stage) ? columns.filter((c) => c.status === stage) : columns;
  const lateCount = all.filter((l) => { const d = daysAt(l); const max = LATE_DAYS[l.status]; return d != null && max != null && d > max; }).length;

  if (!lots.data || !context.data) {
    const err = lots.error || context.error;
    return err ? <ErrorState message={err} onRetry={refresh} /> : <Loading />;
  }

  return (
    <div className="wh2 kn dy">
      <section className="wh2-hero kn-hero">
        <div className="wh2-hero__row">
          <div className="min-w-0">
            <p className="wh2-eyebrow">Dyeing &amp; Compacting</p>
            <h1 className="wh2-hero__title">Dyeing floor</h1>
            <p className="wh2-hero__sub">Grey fabric → dyeing (DC) → compacting (transfer challan) → finished fabric store (office challan). Every step&apos;s KG and loss is recorded.</p>
          </div>
          <div className="wh2-hero__actions">
            <button type="button" className="wh2-btn is-in" onClick={() => setSending(true)}>
              <span className="wh2-btn__icon"><Send size={18} /></span>
              <span><b>Send to dyeing</b><small>{kg(greyInStore)} grey in store</small></span>
            </button>
          </div>
        </div>
        <div className="wh2-hero__row is-bottom">
          <dl className="wh2-hero__stats">
            <div><dt>At dyeing</dt><dd>{kg(atDyeingKg)} · {of("AT_DYEING").length}</dd></div>
            {of("DYED").length > 0 && <div><dt>Dyed in warehouse (old)</dt><dd>{kg(dyedInWarehouseKg)} · {of("DYED").length}</dd></div>}
            <div><dt>At compacting</dt><dd>{kg(atCompactingKg)} · {of("AT_COMPACTING").length}</dd></div>
            <div><dt>Finished this month</dt><dd>{kg(doneThisMonth.reduce((t, l) => t + (l.finishedKg ?? 0), 0))}</dd></div>
            {doneThisMonth.length > 0 && <div><dt>{lossWord(monthLoss)} this month</dt><dd>{lossPctText(monthLoss, monthGrey)}</dd></div>}
            {lateCount > 0 && <div><dt>Late at a mill</dt><dd className="dy-hero-late"><Clock size={14} /> {lateCount}</dd></div>}
          </dl>
        </div>
      </section>

      <div className="kn-tabs" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={view === "board"} onClick={() => setParams({ view: null })}><LayoutGrid size={15} /> Lots</button>
        <button type="button" role="tab" aria-selected={view === "reports"} onClick={() => setParams({ view: "reports" })}><BarChart3 size={15} /> Reports</button>
      </div>

      {view === "board" && (
        <>
          <div className="dy-toolbar">
            <label className="dy-find">
              <Search size={15} />
              <input type="search" placeholder="Search lot, colour, fabric, mill, DC no…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search lots" />
              {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
            </label>
            <div className="dy-stages" role="tablist" aria-label="Stage">
              <button type="button" role="tab" aria-selected={!stage} onClick={() => setParams({ stage: null })}>All <em>{all.filter((l) => matches(l, q)).length}</em></button>
              {columns.map(({ status, icon: Icon }) => (
                <button key={status} type="button" role="tab" aria-selected={stage === status} className={`is-${status.toLowerCase()}`} onClick={() => setParams({ stage: stage === status ? null : status })}>
                  <Icon size={14} /> {STATUS_TEXT[status]} <em>{of(status).filter((l) => matches(l, q)).length}</em>
                </button>
              ))}
            </div>
          </div>

          <div className={cn("dy-board", shownColumns.length === 1 && "is-single", shownColumns.length === 3 && "is-three")}>
            {shownColumns.map(({ status, icon: Icon, hint }) => {
              const list = of(status).filter((l) => matches(l, q));
              const limited = status === "COMPLETED" && !showAllDone && !q && list.length > DONE_SHOWN;
              const shown = limited ? list.slice(0, DONE_SHOWN) : list;
              const colKg = round3(list.reduce((t, l) => t + (status === "AT_DYEING" ? l.greyKg : status === "COMPLETED" ? l.finishedKg ?? 0 : l.dyedKg ?? 0), 0));
              return (
                <section key={status} className={cn("dy-col", `is-${status.toLowerCase()}`)}>
                  <header>
                    <span className="dy-col__icon"><Icon size={15} /></span>
                    <b>{STATUS_TEXT[status]}</b>
                    <em>{list.length}</em>
                    {list.length > 0 && <strong className="dy-col__kg">{kg(colKg)}</strong>}
                    <small>{hint}</small>
                  </header>
                  {!list.length && <p className="dy-col__none">{q ? `No lot matches “${query.trim()}”.` : status === "AT_DYEING" ? "Nothing at dyeing. Send grey fabric to start." : "None."}</p>}
                  <div className="dy-col__cards">
                    {shown.map((l) => {
                      const days = daysAt(l);
                      const late = days != null && days > (LATE_DAYS[status] ?? Infinity);
                      const sw = swatch(l.colour);
                      return (
                        <article key={l.id} className={cn("dy-card", late && "is-late")}>
                          <button type="button" className="dy-card__main" onClick={() => setParams({ lot: l.id })}>
                            <span className="dy-card__top">
                              <b className="kn-mono">{l.lotNo}</b>
                              <span className="dy-colour">{sw && <i style={{ background: sw }} aria-hidden />}{l.colour}</span>
                            </span>
                            <span className="dy-card__fabric">{l.fabricName}</span>
                            <span className="dy-card__kg">
                              <span>Grey <b>{kg(l.greyKg)}</b></span>
                              {l.dyedKg != null && <span>Dyed <b>{kg(l.dyedKg)}</b></span>}
                              {l.finishedKg != null && <span>Finished <b>{kg(l.finishedKg)}</b></span>}
                            </span>
                            <span className="dy-card__where">
                              {status === "AT_DYEING" && <>{l.dyeingMill} · DC {nos(l.issueChallans) || "—"}</>}
                              {status === "DYED" && <>{l.dyedCode ?? "—"} · RC {l.dyedChallan?.challanNo ?? "—"}</>}
                              {status === "AT_COMPACTING" && <>{l.dyeingMill} → {l.compactingMill ?? "—"}{l.transferNo ? ` · ${l.transferNo}` : l.compactingChallan?.challanNo ? ` · DC ${l.compactingChallan.challanNo}` : ""}</>}
                              {status === "COMPLETED" && <>{l.finishedCode ?? ""} · {l.finishNo ?? (l.finishedChallan?.challanNo ? `RC ${l.finishedChallan.challanNo}` : "—")} · {formatDate(l.finishedDate ?? l.sentDate)}</>}
                            </span>
                            <span className="dy-card__chips">
                              {days != null && <span className={cn("dy-chip", late && "is-late")}><Clock size={11} /> {days} day{days === 1 ? "" : "s"}{late ? " · late" : ""}</span>}
                              {l.dyeingLossKg != null && status !== "COMPLETED" && <span className={cn("dy-chip", lossTone(l.dyeingLossKg))}>Dyeing {lossWord(l.dyeingLossKg)} {lossPctText(l.dyeingLossKg, l.greyKg, l.dyeingLossPct)}</span>}
                              {status === "COMPLETED" && <span className={cn("dy-chip", lossTone(l.totalLossKg))}>Total {lossWord(l.totalLossKg)} {lossPctText(l.totalLossKg ?? 0, l.greyKg, l.totalLossPct)}</span>}
                            </span>
                          </button>
                          {status !== "COMPLETED" && (
                            <div className="dy-card__foot">
                              <NextStep lot={l} size={13} onStep={(kind) => setStep({ lot: l, kind })} />
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                  {limited && <button type="button" className="dy-col__more" onClick={() => setShowAllDone(true)}>Show all {list.length}</button>}
                </section>
              );
            })}
          </div>
        </>
      )}

      {view === "reports" && <DyeReport onOpen={(l) => { setReportLot(l); setParams({ lot: l.id }); }} />}

      {sending && <SendDialog context={context.data} onClose={() => setSending(false)} onSaved={(sent) => { setSending(false); refresh(); if (sent.length === 1) setParams({ lot: sent[0].id }); if (sent[0]?.issueChallans[0]) setChallanId(sent[0].issueChallans[0].id); }} />}
      {step?.kind === "dyed" && <DyedToCompactingDialog lot={step.lot} context={context.data} onClose={() => setStep(null)} onSaved={(l) => { setStep(null); refresh(); setTransferId(l.id); }} />}
      {step?.kind === "compacting" && <CompactingDialog lot={step.lot} context={context.data} onClose={() => setStep(null)} onSaved={(l) => stepSaved(l.compactingChallan)} />}
      {step?.kind === "compacted" && <CompactedDialog lot={step.lot} context={context.data} onClose={() => setStep(null)} onSaved={(l) => { setStep(null); refresh(); setFinishId(l.id); }} />}
      {openLot && <LotDrawer lot={openLot} onClose={() => setParams({ lot: null })} onStep={(kind) => setStep({ lot: openLot, kind })} onChanged={refresh} onChallan={setChallanId} onTransfer={() => setTransferId(openLot.id)} onFinish={() => setFinishId(openLot.id)} />}
      {challanId && <ChallanDialog challanId={challanId} onClose={() => setChallanId(null)} />}
      {transferId && <TransferChallanDialog lotId={transferId} onClose={() => setTransferId(null)} />}
      {finishId && <TransferChallanDialog lotId={finishId} kind="finish" onClose={() => setFinishId(null)} />}
    </div>
  );
}

/** The next step's button for a lot not completed. */
function NextStep({ lot, size, onStep }: { lot: DyeLot; size: number; onStep: (kind: StepKind) => void }) {
  if (lot.status === "AT_DYEING") return <button type="button" className="kn-btn is-gold" onClick={() => onStep("dyed")}><Droplets size={size} /> Dyeing done · to compacting</button>;
  if (lot.status === "DYED") return <button type="button" className="kn-btn is-gold" onClick={() => onStep("compacting")}><Wind size={size} /> Send to compacting · DC</button>;
  if (lot.status === "AT_COMPACTING") return <button type="button" className="kn-btn is-gold" onClick={() => onStep("compacted")}><PackageCheck size={size} /> Compacting done</button>;
  return null;
}

/** One lot: its steps with dates, mills, weights and losses; next step or undo. Charges are on the Fabric profit page. */
function LotDrawer({ lot, onClose, onStep, onChanged, onChallan, onTransfer, onFinish }: { lot: DyeLot; onClose: () => void; onStep: (kind: StepKind) => void; onChanged: () => void; onChallan: (id: string) => void; onTransfer: () => void; onFinish: () => void }) {
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    const text =
      lot.status === "AT_DYEING" ? { title: `Cancel ${lot.lotNo}?`, description: `Its ${kg(lot.greyKg)} grey fabric goes back into the grey fabric store.`, confirmLabel: "Cancel lot" } :
      lot.status === "DYED" ? { title: `Take back dyeing of ${lot.lotNo}?`, description: `Its received challan ${lot.dyedChallan?.challanNo ?? ""} is cancelled and ${lot.dyedCode ?? "the dyed fabric"} leaves the warehouse (refused if any of it has gone out). The lot is at dyeing again.`, confirmLabel: "Take back" } :
      lot.status === "AT_COMPACTING" && lot.dyedChallan ? { title: `Take back sending ${lot.lotNo} to compacting?`, description: lot.compactingChallan?.picked ? `It stops using ${lot.compactingChallan.challanNo}; that DC stays with the warehouse. The lot is dyed, in the warehouse again.` : `Its delivery challan ${lot.compactingChallan?.challanNo ?? ""} is cancelled and the dyed fabric is back in the warehouse.`, confirmLabel: "Take back" } :
      lot.status === "AT_COMPACTING" ? { title: `Take back dyeing of ${lot.lotNo}?`, description: `The dyed weight and compacting company are cleared${lot.transferNo ? ` and transfer challan ${lot.transferNo} is cancelled` : ""}. The lot is at dyeing again.`, confirmLabel: "Take back" } :
      { title: `Take back compacting of ${lot.lotNo}?`, description: `Its finished fabric ${lot.finishedCode ?? ""} leaves the finished fabric store (refused if any of it has gone out) and the lot is at compacting again${lot.finishNo ? ` (office challan ${lot.finishNo} cancelled)` : ""}.`, confirmLabel: "Take back" };
    if (!(await confirmDialog({ ...text, tone: "danger" }))) return;
    setBusy(true);
    try {
      await api(`/dyeing/lots/${lot.id}/undo`, { method: "POST", silent: true });
      const back = lot.status === "COMPLETED" ? "at compacting" : lot.status === "AT_COMPACTING" && lot.dyedChallan ? "dyed, in the warehouse" : "at dyeing";
      toast.success(lot.status === "AT_DYEING" ? `${lot.lotNo} cancelled.${lot.issueChallans.some((c) => c.picked) ? "" : " Grey fabric back in the store."}` : `${lot.lotNo} is ${back} again.`);
      onChanged();
      if (lot.status === "AT_DYEING") onClose();
    } catch (e) {
      toast.error(errorMessage(e, "Could not take it back"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="kn-drawer dy-drawer" aria-describedby={undefined}>
          <header className={cn("kn-drawer__head", lot.status === "COMPLETED" && "is-done")}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="kn-eyebrow">{STATUS_TEXT[lot.status]}</p>
                <Dialog.Title className="kn-drawer__title">{lot.colour} · {lot.fabricName}</Dialog.Title>
                <p className="kn-drawer__sub"><span className="kn-mono">{lot.lotNo}</span> · sent {formatDate(lot.sentDate)}</p>
              </div>
              <Dialog.Close className="kn-drawer__close" aria-label="Close"><X size={18} /></Dialog.Close>
            </div>
          </header>
          <div className="kn-drawer__body">
            <ol className="dy-timeline">
              <li className="is-done">
                <b><Send size={14} /> Sent to dyeing · {formatDate(lot.sentDate)}</b>
                <span>{lot.dyeingMill}{lot.dyeingMillRef ? ` · DC ${lot.dyeingMillRef}` : ""}</span>
                <span>{kg(lot.greyKg)} grey · {lot.greyRolls} rolls · DC <ChallanNos list={lot.issueChallans} onOpen={onChallan} />{lot.issueChallans.some((c) => c.picked) ? " (warehouse DC)" : ""}</span>
                <ul className="dy-greylist">
                  {lot.greys.map((g) => <li key={g.itemId}><Link href={trackHref(g.code)} className="kn-mono kn-link">{g.code}</Link> {g.name} · {kg(g.weightKg)}{g.rolls ? ` · ${g.rolls} rolls` : ""}</li>)}
                </ul>
              </li>
              <li className={cn(lot.dyedDate ? "is-done" : "is-now")}>
                <b><Droplets size={14} /> Dyeing {lot.dyedDate ? `completed · ${formatDate(lot.dyedDate)}` : "in progress"}</b>
                {lot.dyedDate ? (
                  <>
                    <span>{kg(lot.dyedKg ?? 0)} dyed{lot.dyedRolls != null ? ` · ${lot.dyedRolls} rolls` : ""} · {lossWord(lot.dyeingLossKg)} {lossKgText(lot.dyeingLossKg ?? 0)} ({lossPctText(lot.dyeingLossKg ?? 0, lot.greyKg, lot.dyeingLossPct)}) · {lot.dyeingDays} days</span>
                    {lot.dyedMillRef && <span>Dyeing company&apos;s DC no {lot.dyedMillRef}</span>}
                    {lot.transferNo && <span>Sent straight to {lot.compactingMill} · transfer challan <button type="button" className="kn-mono kn-link" onClick={onTransfer}>{lot.transferNo}</button> (company use)</span>}
                    {lot.dyedChallan && <span>Into the warehouse as {lot.dyedCode ? <Link href={trackHref(lot.dyedCode)} className="kn-mono kn-link">{lot.dyedCode}</Link> : "—"} · RC <ChallanNos list={[lot.dyedChallan]} onOpen={onChallan} /></span>}
                  </>
                ) : (
                  <span>At {lot.dyeingMill} for {daysSince(lot.sentDate)} days.</span>
                )}
              </li>
              <li className={cn(lot.finishedDate ? "is-done" : lot.status === "AT_COMPACTING" ? "is-now" : "is-later")}>
                <b><Wind size={14} /> Compacting {lot.finishedDate ? `completed · ${formatDate(lot.finishedDate)}` : lot.status === "AT_COMPACTING" ? "in progress" : lot.status === "DYED" ? "· not sent yet" : ""}</b>
                <span>{lot.compactingMill ?? "Mill set when it is sent"}{lot.compactingMillRef ? ` · mill DC ${lot.compactingMillRef}` : ""}</span>
                {lot.compactingChallan && <span>Sent {lot.compactingSentDate ? formatDate(lot.compactingSentDate) : ""} · DC <ChallanNos list={[lot.compactingChallan]} onOpen={onChallan} />{lot.compactingChallan.picked ? " (warehouse DC)" : ""}</span>}
                {(lot.compactingInwardNo || lot.compactingOutwardNo) && <span>{[lot.compactingInwardNo && `Inward no ${lot.compactingInwardNo}`, lot.compactingOutwardNo && `Outward no ${lot.compactingOutwardNo}`].filter(Boolean).join(" · ")}</span>}
                {lot.finishedDate && (
                  <span>{kg(lot.finishedKg ?? 0)} finished{lot.finishedRolls != null ? ` · ${lot.finishedRolls} rolls` : ""}{lot.finishedGsm ? ` · GSM ${lot.finishedGsm}` : ""}{lot.finishedWidth ? ` · ${lot.finishedWidth}` : ""} · {lossWord(lot.compactingLossKg)} {lossKgText(lot.compactingLossKg ?? 0)} ({lossPctText(lot.compactingLossKg ?? 0, lot.dyedKg ?? 0, lot.compactingLossPct)}) · {lot.compactingDays} days</span>
                )}
              </li>
              <li className={cn(lot.finishedDate ? "is-done" : "is-later")}>
                <b><PackageCheck size={14} /> Finished fabric store</b>
                <span>{lot.finishedCode ? <>As <Link href={trackHref(lot.finishedCode)} className="kn-mono kn-link">{lot.finishedCode}</Link>{lot.finishNo ? <> · office challan <button type="button" className="kn-mono kn-link" onClick={onFinish}>{lot.finishNo}</button></> : lot.finishedChallan && <> · RC <ChallanNos list={[lot.finishedChallan]} onOpen={onChallan} /></>}</> : "When compacting is completed."}</span>
              </li>
            </ol>

            <Steps
              rows={[
                ["Grey sent", kg(lot.greyKg)],
                ["Dyed", lot.dyedKg != null ? kg(lot.dyedKg) : "—"],
                [`Dyeing ${lossWord(lot.dyeingLossKg)}`, lossText(lot.dyeingLossKg, lot.greyKg, lot.dyeingLossPct, false), lossTone(lot.dyeingLossKg)],
                ["Finished", lot.finishedKg != null ? kg(lot.finishedKg) : "—"],
                [`Compacting ${lossWord(lot.compactingLossKg)}`, lossText(lot.compactingLossKg, lot.dyedKg ?? 0, lot.compactingLossPct, false), lossTone(lot.compactingLossKg)],
                [`Total ${lossWord(lot.totalLossKg)}`, lossText(lot.totalLossKg, lot.greyKg, lot.totalLossPct, false), lossTone(lot.totalLossKg)],
              ]}
            />
            {lot.notes && <p className="text-sm text-gray-600">{lot.notes}</p>}

            <div className="dy-drawer__actions">
              <NextStep lot={lot} size={14} onStep={onStep} />
              {lot.transferNo && <button type="button" className="kn-btn" onClick={onTransfer}><ArrowRightLeft size={14} /> Transfer challan</button>}
              {lot.finishNo && <button type="button" className="kn-btn" onClick={onFinish}><PackageCheck size={14} /> Compacting challan</button>}
              <button type="button" className="kn-text-btn" disabled={busy} onClick={() => void undo()}><Undo2 size={13} /> {lot.status === "AT_DYEING" ? "Cancel lot" : "Take back last step"}</button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Dyeing & compacting for a day, week, month, year or range: grey sent, dyed and finished in those days, the losses
 * of lots dyed and finished then, by mill and lot by lot (charges are on the Fabric profit page).
 */
function DyeReport({ onOpen }: { onOpen: (lot: DyeLot) => void }) {
  const [period, setPeriod] = useState<Period>("month");
  const [at, setAt] = useState(currentShift().date);
  const [custom, setCustom] = useState(() => ({ from: `${currentShift().date.slice(0, 7)}-01`, to: currentShift().date }));
  const { from, to } = rangeOf(period, at, custom);
  const valid = !!from && !!to && from <= to;
  const { data, error, reload } = useApiQuery<DyeLot[]>(valid ? `/dyeing/lots?from=${from}&to=${to}` : null);
  const inRange = (d: string | null) => !!d && d >= from && d <= to;
  const lots = data ?? [];
  const sent = lots.filter((l) => inRange(l.sentDate));
  const dyed = lots.filter((l) => inRange(l.dyedDate));
  const done = lots.filter((l) => inRange(l.finishedDate));
  const sum = (list: DyeLot[], pick: (l: DyeLot) => number | null) => round3(list.reduce((t, l) => t + (pick(l) ?? 0), 0));
  const greySent = sum(sent, (l) => l.greyKg);
  const dyedKg = sum(dyed, (l) => l.dyedKg);
  const dyeLoss = sum(dyed, (l) => l.dyeingLossKg);
  const dyedFromGrey = sum(dyed, (l) => l.greyKg);
  const finishedKg = sum(done, (l) => l.finishedKg);
  const compLoss = sum(done, (l) => l.compactingLossKg);
  const finishedFromDyed = sum(done, (l) => l.dyedKg);
  const days = valid ? elapsedDays(from, to) : 1;

  // By mill: dyeing mills by the lots dyed, compacting mills by the lots finished.
  const mills = useMemo(() => {
    const map = new Map<string, { mill: string; kind: string; lots: number; inKg: number; outKg: number; lossKg: number }>();
    const add = (mill: string, kind: string, inKg: number, outKg: number, loss: number) => {
      const key = `${kind}|${mill}`;
      const m = map.get(key) ?? { mill, kind, lots: 0, inKg: 0, outKg: 0, lossKg: 0 };
      m.lots++;
      m.inKg += inKg;
      m.outKg += outKg;
      m.lossKg += loss;
      map.set(key, m);
    };
    for (const l of dyed) add(l.dyeingMill, "Dyeing", l.greyKg, l.dyedKg ?? 0, l.dyeingLossKg ?? 0);
    for (const l of done) add(l.compactingMill ?? "—", "Compacting", l.dyedKg ?? 0, l.finishedKg ?? 0, l.compactingLossKg ?? 0);
    return [...map.values()].sort((a, b) => a.kind.localeCompare(b.kind) || b.inKg - a.inKg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, from, to]);

  const exportCsv = () =>
    downloadCsv(
      `dyeing-${from}-to-${to}.csv`,
      ["Lot", "Fabric", "Colour", "Status", "Sent", "Dyeing mill", "Grey KG", "Grey rolls", "Dyed on", "Dyed KG", "Dyeing loss KG (- = gain)", "Dyeing loss % (- = gain)", "Compacting mill", "Finished on", "Finished KG", "Compacting loss KG (- = gain)", "Compacting loss % (- = gain)", "Total loss KG (- = gain)", "Total loss % (- = gain)", "FF code"],
      lots.map((l) => [l.lotNo, l.fabricName, l.colour, STATUS_TEXT[l.status], l.sentDate, l.dyeingMill, l.greyKg, l.greyRolls, l.dyedDate ?? "", l.dyedKg ?? "", l.dyeingLossKg ?? "", l.dyeingLossPct ?? "", l.compactingMill ?? "", l.finishedDate ?? "", l.finishedKg ?? "", l.compactingLossKg ?? "", l.compactingLossPct ?? "", l.totalLossKg ?? "", l.totalLossPct ?? "", l.finishedCode ?? ""]),
    );

  return (
    <section className="kn-report">
      <div className="kn-report__bar print:hidden">
        <div className="kn-report__controls">
          <PeriodPicker period={period} onPeriod={setPeriod} at={at} onAt={setAt} custom={custom} onCustom={setCustom} />
          <button type="button" className="kn-icon-btn" onClick={exportCsv} disabled={!lots.length} aria-label="Download CSV"><Download size={16} /></button>
          <button type="button" className="kn-icon-btn" onClick={() => window.print()} aria-label="Print"><Printer size={16} /></button>
        </div>
      </div>
      <div className="kn-report__sheet">
        <div className="kn-report__head">
          <h3 className="kn-report__title">Dyeing &amp; compacting · {valid ? periodTitle(period, from, to) : "—"}</h3>
          {valid && <span className="kn-report__range"><CalendarDays size={13} /> {formatDate(from)} → {formatDate(to)} · {days} day{days === 1 ? "" : "s"}</span>}
        </div>
        {!valid ? (
          <p className="kn-none">Pick a valid range of days.</p>
        ) : !data ? (
          error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />
        ) : (
          <>
            <div className="kn-report__kpis is-wide">
              <div><span><small>Grey sent to dyeing</small><b>{kg(greySent)}</b><em className="dy-kpi-sub">{sent.length} lot{sent.length === 1 ? "" : "s"} · {kg(greySent / days)} a day</em></span></div>
              <div><span><small>Dyed received</small><b>{kg(dyedKg)}</b><em className="dy-kpi-sub">from {kg(dyedFromGrey)} grey</em></span></div>
              <div className="is-night"><span><small>Dyeing {lossWord(dyeLoss)}</small><b>{lossText(dyeLoss, dyedFromGrey, undefined, false)}</b></span></div>
              <div className="is-total"><span><small>Finished (compacted)</small><b>{kg(finishedKg)}</b></span></div>
              <div className="is-night"><span><small>Compacting {lossWord(compLoss)}</small><b>{lossText(compLoss, finishedFromDyed, undefined, false)}</b></span></div>
              <div><span><small>Finished lots · total {lossWord(sum(done, (l) => l.totalLossKg))}</small><b>{done.length} · {lossPctText(sum(done, (l) => l.totalLossKg), sum(done, (l) => l.greyKg))}</b></span></div>
            </div>

            {mills.length > 0 && (
              <>
                <p className="kn-section">By mill</p>
                <div className="kn-table-wrap">
                  <table className="kn-table is-report dy-rtable">
                    <thead><tr><th>Mill</th><th>Work</th><th className="text-right">Lots</th><th className="text-right">KG in</th><th className="text-right">KG out</th><th className="text-right">Loss / gain</th></tr></thead>
                    <tbody>
                      {mills.map((m) => (
                        <tr key={`${m.kind}|${m.mill}`}>
                          <td className="is-head"><b>{m.mill}</b></td><td data-label="Work">{m.kind}</td><td data-label="Lots" className="text-right">{m.lots}</td>
                          <td data-label="KG in" className="text-right tabular-nums">{kg(m.inKg)}</td><td data-label="KG out" className="text-right tabular-nums">{kg(m.outKg)}</td>
                          <td data-label="Loss" className="text-right tabular-nums">{lossText(round3(m.lossKg), m.inKg)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <p className="kn-section">Lots</p>
            {!lots.length ? (
              <p className="kn-none">No lots sent, dyed or finished in these days.</p>
            ) : (
              <div className="kn-table-wrap">
                <table className="kn-table is-report dy-rtable">
                  <thead>
                    <tr><th>Lot</th><th>Colour</th><th>Status</th><th className="text-right">Grey</th><th className="text-right">Dyed</th><th className="text-right">Dyeing loss</th><th className="text-right">Finished</th><th className="text-right">Compacting loss</th><th className="text-right">Total loss</th></tr>
                  </thead>
                  <tbody>
                    {lots.map((l) => (
                      <tr key={l.id} className="is-click" onClick={() => onOpen(l)}>
                        <td className="is-head whitespace-nowrap"><b className="kn-mono">{l.lotNo}</b><small className="block text-gray-500">{l.fabricName} · sent {formatDate(l.sentDate)}</small></td>
                        <td data-label="Colour">{l.colour}</td>
                        <td data-label="Status">{STATUS_TEXT[l.status]}</td>
                        <td data-label="Grey" className="text-right tabular-nums">{kg(l.greyKg)}</td>
                        <td data-label="Dyed" className="text-right tabular-nums">{l.dyedKg != null ? kg(l.dyedKg) : "—"}</td>
                        <td data-label="Dyeing loss" className="text-right tabular-nums">{lossText(l.dyeingLossKg, l.greyKg, l.dyeingLossPct)}</td>
                        <td data-label="Finished" className="text-right tabular-nums">{l.finishedKg != null ? kg(l.finishedKg) : "—"}</td>
                        <td data-label="Compacting loss" className="text-right tabular-nums">{lossText(l.compactingLossKg, l.dyedKg ?? 0, l.compactingLossPct)}</td>
                        <td data-label="Total loss" className="text-right tabular-nums">{lossText(l.totalLossKg, l.greyKg, l.totalLossPct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-gray-500">Grey sent counts lots sent in these days; dyed and dyeing loss, lots dyed in these days; finished and compacting loss, lots finished in these days.</p>
          </>
        )}
      </div>
    </section>
  );
}

export default function DyeingRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <DyeingPage />
    </Suspense>
  );
}
