"use client";

import { useMemo, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Droplets, FileText, PackageCheck, Search, Send, Wind, X } from "lucide-react";
import { api } from "@/lib/api";
import { useApiQuery } from "@/lib/use-api-query";
import type { TransferDoc } from "./transfer-challan";
import { toast } from "@/lib/toast-store";
import { cn, errorMessage, formatDate, kg } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { keepDialogForOpenDropdown, SearchableSelect } from "@/components/ui/searchable-select";
import { decimal, lossKgText, lossText, lossTone, lossWord, round3, today, type DyeContext, type DyeLot, type GreyStock, type PickableChallan } from "./types";

/** The dialog frame every step uses: title, caption, body, and a footer with the total and the save button. */
function Sheet({ icon, title, caption, busy, error, problem, total, sub, saveLabel, onClose, onSave, wide, children }: { icon: ReactNode; title: string; caption: string; busy: boolean; error: string; problem: string; total: ReactNode; sub: ReactNode; saveLabel: string; onClose: () => void; onSave: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className={cn("users-dialog wh2-sheet is-knit dy-sheet", wide && "is-wide")} aria-describedby="dy-caption" onEscapeKeyDown={keepDialogForOpenDropdown}>
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge">{icon}</span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">{title}</Dialog.Title>
              <Dialog.Description id="dy-caption" className="wh2-sheet__caption">{caption}</Dialog.Description>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>
          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}
            {children}
            <div className="wh2-sheet__foot">
              <div className="wh2-sheet__total">
                <b>{total}</b>
                <span>{sub}</span>
                {problem && <small>{problem}</small>}
              </div>
              <button type="button" className="wh2-ghost" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="wh2-primary" disabled={busy || !!problem}>{busy ? "Saving…" : saveLabel}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const Field = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => (
  <label className={cn(wide && "dy-wide")}><span>{label}</span>{children}</label>
);

type Row = { key: number; itemId: string; kg: string; rolls: string; colour: string };
type DcMode = "new" | "pick";
const dcTotal = (c: PickableChallan) => round3(c.lines.reduce((t, l) => t + l.weightKg, 0));

/**
 * The delivery challan a step goes out on: a new one made now (its DC no. is given on saving), or one the warehouse
 * already made, picked by its DC no. in the step's card (`DcSelect`).
 */
function DcChoice({ mode, onMode, count, store }: { mode: DcMode; onMode: (mode: DcMode) => void; count: number; store: string }) {
  return (
    <section className="dy-dc">
      <p className="dy-box__title"><FileText size={14} /> Delivery challan (DC)</p>
      <div className="kn-seg is-small" role="tablist" aria-label="Delivery challan">
        <button type="button" role="tab" aria-selected={mode === "new"} onClick={() => onMode("new")}>Make new DC</button>
        <button type="button" role="tab" aria-selected={mode === "pick"} onClick={() => onMode("pick")}>Use existing DC no.{count ? ` (${count})` : ""}</button>
      </div>
      <p className="dy-dc__hint">
        {mode === "new"
          ? `A new warehouse delivery challan is made on saving; it takes the fabric out of the ${store} store.`
          : count
            ? "Select the DC no. below. Its fabric already left the store on it, so nothing more is taken out."
            : `No delivery challan of the ${store} store is waiting to be used. Make it on the Warehouse page first, or make a new DC here.`}
      </p>
    </section>
  );
}

/** The existing DC no. to use, in place of the mill's DC no. when a new DC is not made. */
function DcSelect({ challans, value, onPick }: { challans: PickableChallan[]; value: string; onPick: (id: string) => void }) {
  return (
    <Field label="DC no. *">
      <select className="erp-input" value={value} onChange={(e) => onPick(e.target.value)} disabled={!challans.length}>
        <option value="">{challans.length ? "Select the DC no." : "No DC to use"}</option>
        {challans.map((c) => (
          <option key={c.id} value={c.id}>{c.challanNo} · {c.party} · {formatDate(c.date)} · {kg(dcTotal(c))}{c.warehouse ? ` · ${c.warehouse}` : ""}</option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Step 1: pick grey fabrics (the stock cards hide once one is picked; "Add fabric" shows them again) and give each its
 * colour and how much; the dyeing mill and its DC no. are the same for all (charges are set on the Fabric profit page). Each fabric + colour becomes a
 * lot of its own (a fabric can go in two colours, on two rows); they leave the store today on one delivery challan.
 */
export function SendDialog({ context, onClose, onSaved }: { context: DyeContext; onClose: () => void; onSaved: (lots: DyeLot[]) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [adding, setAdding] = useState(true);
  const [f, setF] = useState({ dyeingMill: "", compactingMill: "", notes: "" });
  const set = (changes: Partial<typeof f>) => setF((c) => ({ ...c, ...changes }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dcMode, setDcMode] = useState<DcMode>("new");
  const [challanId, setChallanId] = useState("");
  const picked = dcMode === "pick" ? context.greyChallans.find((c) => c.id === challanId) : undefined;

  // The fabric to pick from: the grey fabric store, or what of the picked DC is not on a lot yet.
  const source: GreyStock[] = useMemo(
    () => dcMode === "new" ? context.greys : (picked?.lines ?? []).map((l) => ({ id: l.itemId, code: l.code, name: l.name, unit: "ROLL", notes: l.notes, balanceKg: l.leftKg, balanceCount: l.leftCount, warehouse: null })),
    [dcMode, picked, context.greys],
  );
  const where = dcMode === "new" ? "in store" : "on DC";
  const byId = useMemo(() => new Map(source.map((g) => [g.id, g])), [source]);
  const changeMode = (mode: DcMode) => {
    setDcMode(mode);
    setChallanId("");
    setRows([]);
    setAdding(mode === "new");
  };
  // Picking a DC puts each of its fabrics on a row, all of what is left of it; only the colours are to be given.
  const pickDc = (id: string) => {
    const c = context.greyChallans.find((x) => x.id === id);
    setChallanId(id);
    setRows((c?.lines ?? []).filter((l) => l.leftKg > 0.0005).map((l, i) => ({ key: Date.now() + i, itemId: l.itemId, kg: String(l.leftKg), rolls: l.leftCount ? String(l.leftCount) : "", colour: "" })));
    setAdding(false);
    if (c && !f.dyeingMill.trim()) set({ dyeingMill: c.party });
  };
  const takenKg = (itemId: string, except?: number) => rows.filter((r) => r.itemId === itemId && r.key !== except).reduce((t, r) => t + (Number(r.kg) || 0), 0);
  const takenRolls = (itemId: string, except?: number) => rows.filter((r) => r.itemId === itemId && r.key !== except).reduce((t, r) => t + (Number(r.rolls) || 0), 0);
  const leftOf = (itemId: string) => round3((byId.get(itemId)?.balanceKg ?? 0) - takenKg(itemId));
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return source.filter((g) => (!t || `${g.code} ${g.name} ${g.notes ?? ""}`.toLowerCase().includes(t)));
  }, [source, q]);

  // Picking a fabric adds a row with what is left of it; the stock cards hide until "Add fabric".
  const pick = (itemId: string) => {
    const g = byId.get(itemId)!;
    const kgLeft = leftOf(itemId);
    const rollsLeft = Math.max(0, g.balanceCount - takenRolls(itemId));
    if (!(kgLeft > 0)) return;
    setRows((c) => [...c, { key: Date.now() + c.length, itemId, kg: String(kgLeft), rolls: rollsLeft ? String(rollsLeft) : "", colour: "" }]);
    setAdding(false);
    setQ("");
  };
  const setRow = (key: number, changes: Partial<Row>) => setRows((c) => c.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  const removeRow = (key: number) => {
    const next = rows.filter((r) => r.key !== key);
    setRows(next);
    if (!next.length) setAdding(true);
  };

  const greyKg = round3(rows.reduce((t, r) => t + (Number(r.kg) || 0), 0));
  const rolls = rows.reduce((t, r) => t + (Number(r.rolls) || 0), 0);
  const colours = [...new Set(rows.map((r) => r.colour.trim()).filter(Boolean))];
  const overItem = [...new Set(rows.map((r) => r.itemId))].find((id) => takenKg(id) > (byId.get(id)?.balanceKg ?? 0) + 0.0005);

  const problem =
    dcMode === "pick" && !picked ? "Select the DC no. to use." :
    !rows.length ? "Pick the grey fabric to send." :
    rows.some((r) => !(Number(r.kg) > 0)) ? `Enter the KG of ${byId.get(rows.find((r) => !(Number(r.kg) > 0))!.itemId)?.code}.` :
    overItem ? `${byId.get(overItem)?.code} has only ${kg(byId.get(overItem)?.balanceKg ?? 0)} ${dcMode === "new" ? "in the store" : `left on ${picked?.challanNo}`}.` :
    rows.some((r) => !r.colour.trim()) ? `Enter the colour of ${byId.get(rows.find((r) => !r.colour.trim())!.itemId)?.code}.` :
    !f.dyeingMill.trim() ? "Enter the dyeing mill." :
    "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const lots = await api<DyeLot[]>("/dyeing/lots", {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          date: today(),
          challanId: picked?.id,
          dyeingMill: f.dyeingMill.trim(),
          compactingMill: f.compactingMill.trim() || undefined,
          notes: f.notes.trim() || undefined,
          rows: rows.map((r) => ({ itemId: r.itemId, weightKg: round3(Number(r.kg) || 0), rolls: Number(r.rolls) || 0, colour: r.colour.trim().toUpperCase() })),
        }),
      });
      const dcNo = [...new Set(lots.flatMap((l) => l.issueChallans.map((c) => c.challanNo)).filter(Boolean))].join(", ");
      toast.success(`${lots.map((l) => `${l.lotNo} ${l.colour} ${kg(l.greyKg)}`).join(", ")} to ${f.dyeingMill.trim()} on DC ${dcNo || "—"}.`, `${lots.length} lot${lots.length === 1 ? "" : "s"} sent to dyeing`);
      onSaved(lots);
    } catch (e) {
      setError(errorMessage(e, "Could not send to dyeing"));
    } finally {
      setBusy(false);
    }
  };

  const tiles = list.filter((g) => leftOf(g.id) > 0);
  return (
    <Sheet wide icon={<Send size={18} />} title="Send to dyeing" caption="Make a new delivery challan or use a DC no. the warehouse already made, then give each grey fabric its colour. The dyeing mill and DC are the same for all." busy={busy} error={error} problem={problem} total={`${kg(greyKg)} grey · ${rolls} rolls`} sub={`${rows.length} fabric${rows.length === 1 ? "" : "s"}${colours.length ? ` · ${colours.join(", ")}` : ""}`} saveLabel={rows.length > 1 ? `Send ${rows.length} lots to dyeing` : "Send to dyeing"} onClose={onClose} onSave={() => void save()}>
      <DcChoice mode={dcMode} onMode={changeMode} count={context.greyChallans.length} store="grey fabric" />

      {(dcMode === "new" || picked) && <section className="wh2-step">
        <p className="wh2-step__label">
          <span>1</span> Fabric &amp; colour <em>{rows.length ? `${rows.length} · ${kg(greyKg)}` : `${source.length} ${where}`}</em>
          {rows.length > 0 && !adding && tiles.length > 0 && <button type="button" className="dy-change" onClick={() => setAdding(true)}>+ Add fabric</button>}
          {rows.length > 0 && adding && <button type="button" className="dy-change" onClick={() => setAdding(false)}>Done</button>}
        </p>

        {rows.length > 0 && (
          <div className="dy-rows">
            {rows.map((r) => {
              const g = byId.get(r.itemId)!;
              return (
                <div key={r.key} className="dy-row">
                  <div className="dy-row__fabric"><b className="kn-mono">{g.code}</b><span>{g.name}</span><small>{kg(g.balanceKg)} {where}</small></div>
                  <label className="is-colour"><span>Colour *</span><Input autoFocus maxLength={60} placeholder="e.g. NAVY" value={r.colour} onChange={(e) => setRow(r.key, { colour: e.target.value.toUpperCase() })} /></label>
                  <label><span>KG *</span><Input inputMode="decimal" value={r.kg} onChange={(e) => setRow(r.key, { kg: decimal(e.target.value) })} /></label>
                  <label><span>Rolls</span><Input inputMode="numeric" placeholder="0" value={r.rolls} onChange={(e) => setRow(r.key, { rolls: e.target.value.replace(/\D/g, "") })} /></label>
                  <button type="button" className="wh2-icon is-danger" aria-label={`Remove ${g.code} ${r.colour}`} onClick={() => removeRow(r.key)}><X size={14} /></button>
                </div>
              );
            })}
          </div>
        )}

        {!source.length ? (
          <p className="kn-auto">{dcMode === "new" ? "No grey fabric in the store. Knitting puts its fabric there." : "All the fabric on this DC is already on lots."}</p>
        ) : adding && (
          <>
            {source.length > 6 && <div className="dy-search"><Search size={14} /><input placeholder="Search code or fabric" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
            <div className="dy-tiles">
              {tiles.map((g) => {
                const used = rows.some((r) => r.itemId === g.id);
                return (
                  <button key={g.id} type="button" className={cn("dy-tile dy-tile__pick", used && "is-used")} onClick={() => pick(g.id)} title={g.notes ?? undefined}>
                    <b className="kn-mono">{g.code}</b>
                    <span className="dy-tile__name">{g.name}</span>
                    <em>{kg(leftOf(g.id))}{used ? " left · another colour" : g.balanceCount ? ` · ${g.balanceCount} rolls` : ""}</em>
                  </button>
                );
              })}
              {!tiles.length && <p className="kn-auto">{q ? `Nothing matches “${q}”.` : "All the grey fabric is picked."}</p>}
            </div>
          </>
        )}
      </section>}

      <div className="dy-cards2">
        <section className="dy-box">
          <p className="dy-box__title"><Droplets size={14} /> Dyeing <small>same for all</small></p>
          <div className="dy-fields">
            <Field label="Dyeing mill *"><SearchableSelect placeholder="Mill name" options={context.dyeingMills} value={f.dyeingMill} onChange={(v) => set({ dyeingMill: v })} /></Field>
            {dcMode === "pick" && <DcSelect challans={context.greyChallans} value={challanId} onPick={pickDc} />}
            <Field label="Notes"><Input maxLength={500} placeholder="Optional" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          </div>
        </section>
        <section className="dy-box is-next">
          <p className="dy-box__title"><PackageCheck size={14} /> Then compacting <small>optional now</small></p>
          <div className="dy-fields">
            <Field label="Compacting mill"><SearchableSelect placeholder="Or set when it is sent" options={context.compactingMills} value={f.compactingMill} onChange={(v) => set({ compactingMill: v })} /></Field>
          </div>
        </section>
      </div>
    </Sheet>
  );
}

/**
 * Dyeing completed and the dyed fabric sent straight from the dyeing company to a compacting company: the dyed weight,
 * rolls, the dyeing company's DC no, and the compacting company. Nothing comes into the warehouse; it makes
 * the transfer challan (company use only).
 */
export function DyedToCompactingDialog({ lot, context, onClose, onSaved }: { lot: DyeLot; context: DyeContext; onClose: () => void; onSaved: (lot: DyeLot) => void }) {
  const [f, setF] = useState({ date: today() < lot.sentDate ? lot.sentDate : today(), kg: "", rolls: lot.greyRolls ? String(lot.greyRolls) : "", dyeingDcNo: "", compactingMill: lot.compactingMill ?? "", notes: "" });
  const set = (changes: Partial<typeof f>) => setF((c) => ({ ...c, ...changes }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dyedKg = Number(f.kg) || 0;
  const loss = round3(lot.greyKg - dyedKg);
  const problem = !(dyedKg > 0) ? "Enter the dyed weight." : !f.compactingMill.trim() ? "Enter the compacting company." : f.date < lot.sentDate ? `Sent on ${formatDate(lot.sentDate)}.` : "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const saved = await api<DyeLot>(`/dyeing/lots/${lot.id}/to-compacting`, {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          date: f.date,
          dyedKg: round3(dyedKg),
          rolls: f.rolls ? Number(f.rolls) : undefined,
          dyeingDcNo: f.dyeingDcNo.trim() || undefined,
          compactingMill: f.compactingMill.trim(),
          notes: f.notes.trim() || undefined,
        }),
      });
      toast.success(`${saved.lotNo}: ${kg(saved.dyedKg ?? 0)} dyed (${lossWord(saved.dyeingLossKg)} ${lossKgText(saved.dyeingLossKg ?? 0)}) sent from ${saved.dyeingMill} to ${saved.compactingMill} · transfer challan ${saved.transferNo ?? ""}.`, "Dyeing completed");
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not save dyeing"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet icon={<Droplets size={18} />} title={`Dyeing completed · ${lot.lotNo}`} caption={`${lot.fabricName} · ${lot.colour} · ${kg(lot.greyKg)} grey sent to ${lot.dyeingMill} on ${formatDate(lot.sentDate)}`} busy={busy} error={error} problem={problem} total={`${kg(dyedKg)} dyed`} sub={`${lot.dyeingMill} → ${f.compactingMill.trim() || "compacting"} · transfer challan (company use)`} saveLabel="Save & make transfer challan" onClose={onClose} onSave={() => void save()}>
      <section className="wh2-step">
        <p className="wh2-step__label">Dyed fabric (at {lot.dyeingMill})</p>
        <div className="wh2-fields dy-fields">
          <Field label="Dyed weight (KG) *"><Input inputMode="decimal" placeholder={String(lot.greyKg)} value={f.kg} onChange={(e) => set({ kg: decimal(e.target.value) })} /></Field>
          <Field label="Rolls"><Input inputMode="numeric" value={f.rolls} onChange={(e) => set({ rolls: e.target.value.replace(/\D/g, "") })} /></Field>
          <Field label="Dyeing completed on *"><Input type="date" value={f.date} min={lot.sentDate} max={today()} onChange={(e) => e.target.value && set({ date: e.target.value })} /></Field>
          <Field label="Dyeing company's DC no."><Input maxLength={60} placeholder="Optional" value={f.dyeingDcNo} onChange={(e) => set({ dyeingDcNo: e.target.value })} /></Field>
        </div>
        <Steps rows={[["Grey sent", kg(lot.greyKg)], ["Dyed", kg(dyedKg)], [`Dyeing ${lossWord(loss)}`, dyedKg ? lossText(loss, lot.greyKg, undefined, false) : "—", dyedKg ? lossTone(loss) : undefined]]} />
      </section>
      <section className="wh2-step">
        <p className="wh2-step__label">Sent straight to compacting</p>
        <div className="wh2-fields dy-fields">
          <Field label="Compacting company *"><SearchableSelect placeholder="Company name" options={context.compactingMills} value={f.compactingMill} onChange={(v) => set({ compactingMill: v })} /></Field>
          <Field label="Notes" wide><Input maxLength={500} placeholder="Optional" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        </div>
      </section>
    </Sheet>
  );
}

/** Step 3: the dyed fabric out of the warehouse to a compacting mill, on a new DC or one picked by its DC no. */
export function CompactingDialog({ lot, context, onClose, onSaved }: { lot: DyeLot; context: DyeContext; onClose: () => void; onSaved: (lot: DyeLot) => void }) {
  const dyedOn = lot.dyedDate ?? lot.sentDate;
  const [f, setF] = useState({ date: today() < dyedOn ? dyedOn : today(), compactingMill: lot.compactingMill ?? "", notes: "" });
  const set = (changes: Partial<typeof f>) => setF((c) => ({ ...c, ...changes }));
  const [dcMode, setDcMode] = useState<DcMode>("new");
  const [challanId, setChallanId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // DCs the warehouse made with this lot's dyed fabric on them.
  const challans = useMemo(() => context.dyedChallans.filter((c) => c.lines.some((l) => l.itemId === lot.dyedItemId)), [context.dyedChallans, lot.dyedItemId]);
  const picked = dcMode === "pick" ? challans.find((c) => c.id === challanId) : undefined;
  const line = picked?.lines.find((l) => l.itemId === lot.dyedItemId);
  const min = picked && picked.date > dyedOn ? picked.date : dyedOn;
  const sendKg = line ? line.weightKg : lot.dyedKg ?? 0;
  const problem = dcMode === "pick" && !picked ? "Select the DC no. to use." : !f.compactingMill.trim() ? "Enter the compacting mill." : f.date < min ? `Not before ${formatDate(min)}.` : "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const saved = await api<DyeLot>(`/dyeing/lots/${lot.id}/compacting`, {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          date: f.date,
          challanId: picked?.id,
          compactingMill: f.compactingMill.trim(),
          notes: f.notes.trim() || undefined,
        }),
      });
      toast.success(`${saved.lotNo}: ${saved.dyedCode ?? "dyed fabric"} to ${saved.compactingMill} on DC ${saved.compactingChallan?.challanNo ?? "—"}.`, "Sent to compacting");
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not send to compacting"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet icon={<Wind size={18} />} title={`Send to compacting · ${lot.lotNo}`} caption={`${lot.fabricName} · ${lot.colour} · ${kg(lot.dyedKg ?? 0)} dyed, in the warehouse as ${lot.dyedCode ?? "—"}${lot.dyedChallan?.challanNo ? ` (RC ${lot.dyedChallan.challanNo})` : ""}`} busy={busy} error={error} problem={problem} total={`${kg(sendKg)} dyed`} sub={dcMode === "new" ? "Out of the warehouse on a new delivery challan (DC)" : picked ? `On ${picked.challanNo}` : "On the DC picked"} saveLabel={dcMode === "new" ? "Make DC & send" : "Use DC & send"} onClose={onClose} onSave={() => void save()}>
      <DcChoice mode={dcMode} onMode={(m) => { setDcMode(m); setChallanId(""); }} count={challans.length} store="finished fabric" />
      <section className="wh2-step">
        <p className="wh2-step__label">Compacting</p>
        <div className="wh2-fields dy-fields">
          <Field label="Compacting mill *"><SearchableSelect placeholder="Mill name" options={context.compactingMills} value={f.compactingMill} onChange={(v) => set({ compactingMill: v })} /></Field>
          <Field label="Sent on *"><Input type="date" value={f.date} min={min} max={today()} onChange={(e) => e.target.value && set({ date: e.target.value })} /></Field>
          {dcMode === "pick" && <DcSelect challans={challans} value={challanId} onPick={(id) => { setChallanId(id); const c = challans.find((x) => x.id === id); if (c && !f.compactingMill.trim()) set({ compactingMill: c.party }); }} />}
          <Field label="Notes" wide><Input maxLength={500} placeholder="Optional" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        </div>
      </section>
    </Sheet>
  );
}

/** Step 4: compacting completed: the finished fabric into the finished fabric store on a received challan (RC). */
export function CompactedDialog({ lot, context, onClose, onSaved }: { lot: DyeLot; context: DyeContext; onClose: () => void; onSaved: (lot: DyeLot) => void }) {
  const start = lot.compactingSentDate ?? lot.dyedDate ?? lot.sentDate;
  const [f, setF] = useState({ date: today() < start ? start : today(), kg: "", rolls: lot.dyedRolls ? String(lot.dyedRolls) : "", inwardNo: "", outwardNo: "", warehouseId: context.warehouses.find((w) => w.isDefault)?.id ?? context.warehouses[0]?.id ?? "", notes: "" });
  const set = (changes: Partial<typeof f>) => setF((c) => ({ ...c, ...changes }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const finishedKg = Number(f.kg) || 0;
  const dyedKg = lot.dyedKg ?? 0;
  const loss = round3(dyedKg - finishedKg);
  const total = round3(lot.greyKg - finishedKg);
  // The lot's yarn, fabric and dyeing DC nos and its fabric details, to check against what comes back.
  const { data: doc } = useApiQuery<TransferDoc>(`/dyeing/lots/${lot.id}/transfer`);
  const problem = !(finishedKg > 0) ? "Enter the finished weight received." : f.date < start ? `Sent to compacting on ${formatDate(start)}.` : "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const saved = await api<DyeLot>(`/dyeing/lots/${lot.id}/compacted`, {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          date: f.date,
          finishedKg: round3(finishedKg),
          rolls: f.rolls ? Number(f.rolls) : undefined,
          inwardNo: f.inwardNo.trim() || undefined,
          outwardNo: f.outwardNo.trim() || undefined,
          warehouseId: f.warehouseId || undefined,
          notes: f.notes.trim() || undefined,
        }),
      });
      toast.success(`${saved.lotNo}: ${kg(saved.finishedKg ?? 0)} finished fabric in the store as ${saved.finishedCode ?? "a new FF code"} · office challan ${saved.finishNo ?? "—"}. Total ${lossWord(saved.totalLossKg)} ${lossText(saved.totalLossKg ?? 0, saved.greyKg, saved.totalLossPct, false)}.`, "Compacting completed");
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not save compacting"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet icon={<PackageCheck size={18} />} title={`Compacting completed · ${lot.lotNo}`} caption={`${lot.fabricName} · ${lot.colour} · ${kg(dyedKg)} dyed, at ${lot.compactingMill ?? "compacting"} since ${formatDate(start)}${lot.compactingChallan?.challanNo ? ` (DC ${lot.compactingChallan.challanNo})` : ""}`} busy={busy} error={error} problem={problem} total={`${kg(finishedKg)} finished`} sub="Into the finished fabric store under a new FF code · office-use challan" saveLabel="Save & make challan" onClose={onClose} onSave={() => void save()}>
      <section className="wh2-step">
        <p className="wh2-step__label">Received fabric · at {lot.compactingMill ?? "compacting"}</p>
        <dl className="dy-refs">
          <div><dt>Yarn DC no</dt><dd>{doc ? doc.yarnDcNos.join(", ") || "—" : "…"}</dd></div>
          <div><dt>Fabric DC no</dt><dd>{lot.issueChallans.map((c) => c.challanNo).filter(Boolean).join(", ") || "—"}</dd></div>
          <div><dt>Dyeing DC no</dt><dd>{lot.dyedMillRef || "—"}</dd></div>
          {lot.transferNo && <div><dt>Transfer no</dt><dd>{lot.transferNo}</dd></div>}
          <div><dt>Inward no</dt><dd>{f.inwardNo.trim() || "—"}</dd></div>
          <div><dt>Outward no</dt><dd>{f.outwardNo.trim() || "—"}</dd></div>
        </dl>
        <dl className="dy-refs is-fabric">
          <div><dt>Fabric</dt><dd>{lot.fabricName}</dd></div>
          <div><dt>Colour</dt><dd>{[lot.colour, lot.shade].filter(Boolean).join(" · ")}</dd></div>
          {lot.process && <div><dt>Process</dt><dd>{lot.process}</dd></div>}
          <div><dt>From</dt><dd>{lot.dyeingMill}</dd></div>
          <div><dt>Dyed received</dt><dd>{kg(dyedKg)}{lot.dyedRolls != null ? ` · ${lot.dyedRolls} rolls` : ""}</dd></div>
          <div><dt>Grey</dt><dd>{kg(lot.greyKg)} · {lot.greyRolls} rolls</dd></div>
          {doc?.greys.map((g) => (
            <div key={g.itemId} className="is-wide">
              <dt>{g.code}</dt>
              <dd>{[g.fabric?.yarns.find((y) => y.party)?.party, [...new Set(g.fabric?.yarns.map((y) => y.count).filter(Boolean))].join(", "), g.fabric?.fabricNames.join(" + "), g.fabric?.gauge && `GG ${g.fabric.gauge}`, g.fabric?.gsm && `GSM ${g.fabric.gsm}`, g.fabric?.dia && `Dia ${g.fabric.dia}`, kg(g.weightKg)].filter(Boolean).join(" · ")}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="wh2-step">
        <p className="wh2-step__label">Finished fabric received</p>
        <div className="wh2-fields dy-fields">
          <Field label="Finished weight (KG) *"><Input inputMode="decimal" placeholder={String(dyedKg)} value={f.kg} onChange={(e) => set({ kg: decimal(e.target.value) })} /></Field>
          <Field label="Rolls"><Input inputMode="numeric" value={f.rolls} onChange={(e) => set({ rolls: e.target.value.replace(/\D/g, "") })} /></Field>
          <Field label="Received on *"><Input type="date" value={f.date} min={start} max={today()} onChange={(e) => e.target.value && set({ date: e.target.value })} /></Field>
          <Field label="Into warehouse">
            <select className="erp-input" value={f.warehouseId} onChange={(e) => set({ warehouseId: e.target.value })}>
              {context.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </select>
          </Field>
          <Field label="Inward no"><Input maxLength={60} placeholder="Compacting company's inward no" value={f.inwardNo} onChange={(e) => set({ inwardNo: e.target.value })} /></Field>
          <Field label="Outward no"><Input maxLength={60} placeholder="Compacting company's outward no" value={f.outwardNo} onChange={(e) => set({ outwardNo: e.target.value })} /></Field>
          <Field label="Notes"><Input maxLength={500} placeholder="Optional" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        </div>
        <Steps
          rows={[
            ["Grey sent", kg(lot.greyKg)],
            ["Dyed", `${kg(dyedKg)} · ${lossWord(lot.dyeingLossKg)} ${lossKgText(lot.dyeingLossKg ?? 0)}`],
            ["Finished", kg(finishedKg)],
            [`Compacting ${lossWord(loss)}`, finishedKg ? lossText(loss, dyedKg, undefined, false) : "—", finishedKg ? lossTone(loss) : undefined],
            [`Total ${lossWord(total)}`, finishedKg ? lossText(total, lot.greyKg, undefined, false) : "—", finishedKg ? lossTone(total) : undefined],
          ]}
        />
      </section>
    </Sheet>
  );
}

/** The weights so far, step by step. */
export function Steps({ rows }: { rows: Array<[string, string, string?]> }) {
  return (
    <dl className="dy-steps">
      {rows.map(([label, value, tone]) => (
        <div key={label} className={tone}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}
