"use client";
import { entryDate } from "@/lib/entry-date";
import { EntryDateInput } from "@/components/ui/entry-date-input";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, PackagePlus, Plus, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import type { Warehouse } from "@/lib/types";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { useRefreshOnReturn } from "@/lib/use-refresh-on-return";
import { useAddTrip } from "@/lib/add-new-trip";
import { cn, errorMessage, kg, money } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ReceiveCheck } from "@/components/ui/receive-check";
import { keepDialogForOpenDropdown, SearchableSelect } from "@/components/ui/searchable-select";
import { defaultWarehouseId } from "@/lib/warehouses";

export type ReceiptLine = { id: string; count: string; bags: string | null; bagCount: number | null; weightKg: number; dcWeightKg: number | null; ratePerKg: number | null; /** The price entered for the whole count. */ amount?: number | null; itemCode: string };
/** `GET /inventory/yarn-receipts/:id`: one delivery with its counts. */
export type YarnReceipt = {
  id: string;
  receiptNo: string;
  receivedAt: string;
  dcNo: string;
  millName: string;
  agentName: string | null;
  warehouseId: string;
  vehicleNo: string | null;
  notes: string | null;
  lines: ReceiptLine[];
  /** Its received challan, made when it was saved. */
  challan?: { id: string; no: string } | null;
};
/** `mills`: every active party plus names used before; `parties`: just the parties. */
type Directory = { mills: string[]; parties?: string[]; agents: string[]; counts: string[] };
/** `amount`: the price of the whole count, not per KG. */
type Line = { id?: string; itemCode?: string; count: string; bags: string; dcWeightKg: string; weightKg: string; amount: string; /** The optional DC weight box is shown. */ dcOpen?: boolean };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** "30+9" → 39. */
const bagsOf = (bags: string) => bags.split("+").map((p) => p.trim()).filter(Boolean).reduce((t, p) => t + Number(p), 0);
const emptyLine = (): Line => ({ count: "", bags: "", dcWeightKg: "", weightKg: "", amount: "" });
const lineAmount = (l: ReceiptLine) => l.amount ?? (l.ratePerKg === null ? null : Math.round(l.ratePerKg * l.weightKg * 100) / 100);

/**
 * Receiving yarn as the register keeps it: the date, the mill's DC number, the mill and the agent (Direct when bought
 * straight from the mill), the warehouse, and each count on the DC with its bags (as written, e.g. 30+9), weight and,
 * for admins, rate. Each count goes into stock under a yarn code of its own (01SS26…). Also corrects a delivery.
 */
export function ReceiveYarnDialog({ receipt, showPrices, onClose, onSaved }: { receipt?: YarnReceipt; showPrices: boolean; onClose: () => void; onSaved: (saved: YarnReceipt) => void }) {
  const editing = !!receipt;
  const { data: directory, reload: reloadDirectory } = useApiQuery<Directory>("/inventory/yarn-receipts/directory");
  useRefreshOnReturn(reloadDirectory);
  const { data: warehouses = [] } = useApiQuery<Warehouse[]>("/masters/warehouses");
  const active = warehouses.filter((w) => w.active !== false || w.id === receipt?.warehouseId);
  const [f, setF] = useState({
    receivedAt: receipt ? receipt.receivedAt.slice(0, 10) : entryDate(),
    dcNo: receipt?.dcNo ?? "",
    millName: receipt?.millName ?? "",
    agentName: receipt?.agentName ?? "Direct",
    warehouseId: receipt?.warehouseId ?? "",
    vehicleNo: receipt?.vehicleNo ?? "",
    notes: receipt?.notes ?? "",
  });
  const [lines, setLines] = useState<Line[]>(
    receipt
      ? receipt.lines.map((l) => ({ id: l.id, itemCode: l.itemCode, count: l.count, bags: l.bags ?? "", dcWeightKg: l.dcWeightKg === null ? "" : String(l.dcWeightKg), weightKg: String(l.weightKg), amount: lineAmount(l) === null ? "" : String(lineAmount(l)) }))
      : [emptyLine()],
  );
  const set = (changes: Partial<typeof f>) => setF((current) => ({ ...current, ...changes }));
  const setLine = (index: number, changes: Partial<Line>) => setLines((current) => current.map((l, i) => (i === index ? { ...l, ...changes } : l)));
  // "+ Add new party / count" (new deliveries): the form is kept while Parties or Settings adds it, then reopened with it picked.
  const addNew = useAddTrip("yarn-receive", "receiveYarn", { f, lines }, (draft, added, field) => {
    if (receipt) return;
    setF(added && field === "party" ? { ...draft.f, millName: added } : draft.f);
    const at = field.startsWith("line:") ? Number(field.slice(5)) : -1;
    setLines(added && at >= 0 ? draft.lines.map((l, i) => (i === at ? { ...l, count: added.toUpperCase() } : l)) : draft.lines);
  });
  const canAddNew = showPrices && !receipt;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const known = directory?.parties ?? directory?.mills ?? [];
  const newParty = !!directory && !!f.millName.trim() && !known.some((name) => name.trim().toLowerCase() === f.millName.trim().toLowerCase());
  const warehouseId = f.warehouseId || defaultWarehouseId(active.filter((w) => w.active !== false));

  const totalKg = lines.reduce((t, l) => t + (Number(l.weightKg) || 0), 0);
  const totalBags = lines.reduce((t, l) => t + (/^[\d\s+]*$/.test(l.bags) ? bagsOf(l.bags) : 0), 0);
  const totalAmount = lines.reduce((t, l) => t + (Number(l.amount) || 0), 0);
  const problem =
    !f.receivedAt ? "Enter the date." :
    !f.dcNo.trim() ? "Enter the DC number." :
    !f.millName.trim() ? "Choose the party or type a new one." :
    !warehouseId ? "Choose the warehouse it came into." :
    lines.some((l) => !l.count.trim()) ? "Enter the count of every line." :
    lines.some((l) => l.bags.trim() && !/^\s*\d+(\s*\+\s*\d+)*\s*$/.test(l.bags)) ? "Write bags as numbers, e.g. 12 or 30+9." :
    lines.some((l) => !(Number(l.weightKg) > 0)) ? "Enter the weight weighed here (KG) of every line." :
    lines.some((l) => l.dcWeightKg.trim() && !(Number(l.dcWeightKg) > 0)) ? "The DC weight must be a number above 0." :
    lines.some((l) => l.amount.trim() && !Number.isFinite(Number(l.amount))) ? "Enter the price as a number." :
    "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const body = {
        receivedAt: f.receivedAt,
        dcNo: f.dcNo.trim(),
        millName: f.millName.trim(),
        agentName: f.agentName.trim() || undefined,
        warehouseId,
        vehicleNo: f.vehicleNo.trim() || undefined,
        notes: f.notes.trim() || undefined,
        lines: lines.map((l) => ({
          id: l.id,
          count: l.count.trim(),
          bags: l.bags.replace(/\s+/g, "") || undefined,
          weightKg: Math.round(Number(l.weightKg) * 1000) / 1000,
          dcWeightKg: l.dcWeightKg.trim() ? Math.round(Number(l.dcWeightKg) * 1000) / 1000 : undefined,
          amount: showPrices && l.amount.trim() ? Math.round(Number(l.amount) * 100) / 100 : undefined,
        })),
      };
      const saved = await api<YarnReceipt>(editing ? `/inventory/yarn-receipts/${receipt.id}` : "/inventory/yarn-receipts", { method: editing ? "PATCH" : "POST", body: JSON.stringify(body), silent: true });
      toast.success(
        editing
          ? `DC ${saved.dcNo} corrected.`
          : `DC ${saved.dcNo} received: ${saved.lines.map((l) => `${l.itemCode} ${l.count}`).join(", ")}. Write these codes on the bags.${saved.challan ? ` Received challan ${saved.challan.no}.` : ""}`,
        editing ? "Yarn receipt saved" : "Yarn received",
      );
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not save the yarn receipt"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="users-dialog yarn-dialog" aria-describedby="yarn-dialog-caption" onEscapeKeyDown={keepDialogForOpenDropdown}>
          <div className="users-dialog__head">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-base font-bold text-[#123f35]"><PackagePlus size={17} /> {editing ? `Correct ${receipt.receiptNo}` : "Receive yarn"}</Dialog.Title>
              <Dialog.Description id="yarn-dialog-caption" className="text-xs text-gray-500">
                {editing ? "Weights can change only while that yarn is still in stock." : "One party DC: pick or add the party and each count, with bags, weight and price. Each count goes into stock with its own yarn code (01SS26…)."}
              </Dialog.Description>
            </div>
            <Dialog.Close className="users-dialog__close" aria-label="Close" disabled={busy}><X size={16} /></Dialog.Close>
          </div>
          <form className="users-dialog__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={17} />{error}</div>}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block"><span className="erp-label">Receipt / entry date *</span><EntryDateInput max={today()} value={f.receivedAt} onChange={(e) => set({ receivedAt: e.target.value })} /></label>
              <label className="block"><span className="erp-label">DC no *</span><Input maxLength={60} placeholder="Party's delivery challan" value={f.dcNo} onChange={(e) => set({ dcNo: e.target.value })} /></label>
              <label className="block">
                <span className="erp-label">Warehouse *</span>
                <select className="erp-input" value={warehouseId} onChange={(e) => set({ warehouseId: e.target.value })}>
                  <option value="">Select warehouse</option>
                  {active.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
                </select>
              </label>
              <div>
                <span className="erp-label">Party *</span>
                <SearchableSelect placeholder="Search party or type a new one" options={directory?.parties ?? directory?.mills ?? []} addNew={canAddNew ? addNew("party", "party") : undefined} value={f.millName} onChange={(millName) => set({ millName })} />
                {newParty && <span className="mt-1 block text-[11px] font-semibold text-emerald-700">New party: added to Parties when you save.</span>}
              </div>
              <div><span className="erp-label">Agent name</span><SearchableSelect placeholder="Direct, or the agent" options={["Direct", ...(directory?.agents ?? [])]} value={f.agentName} onChange={(agentName) => set({ agentName })} /></div>
              <label className="block"><span className="erp-label">Vehicle</span><Input maxLength={40} placeholder="Optional" value={f.vehicleNo} onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} /></label>
            </div>

            <div className="yarn-lines">
              {lines.map((line, index) => {
                const newCount = !!line.count.trim() && !!directory && !directory.counts.some((c) => c.toLowerCase() === line.count.trim().toLowerCase());
                const showDc = line.dcOpen || !!line.dcWeightKg;
                return (
                  <div key={line.id ?? `new-${index}`} className="yarn-count">
                    <div className="yarn-count__head">
                      <span>Count {index + 1}{line.itemCode ? <span className="yarn-lines__code ml-2">{line.itemCode}</span> : null}</span>
                      {lines.length > 1 && (
                        <button type="button" className="yarn-lines__remove" aria-label={`Remove count ${index + 1}`} onClick={() => setLines((current) => current.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
                      )}
                    </div>
                    <div className={cn("yarn-count__fields", showPrices && "has-price")}>
                      <div className="min-w-0">
                        <span className="erp-label">Yarn count *</span>
                        <SearchableSelect placeholder="Pick or add, e.g. 36'S VL" options={directory?.counts ?? []} addNew={canAddNew ? addNew("count", `line:${index}`) : undefined} value={line.count} onChange={(count) => setLine(index, { count: count.toUpperCase() })} />
                        {newCount && <span className="mt-0.5 block text-[11px] font-semibold text-emerald-700">New count: added when you save</span>}
                      </div>
                      <label className="block min-w-0">
                        <span className="erp-label">No of bags</span>
                        <Input inputMode="numeric" placeholder="e.g. 39 or 30+9" value={line.bags} onChange={(e) => setLine(index, { bags: e.target.value.replace(/[^\d+\s]/g, "") })} />
                      </label>
                      <label className="block min-w-0">
                        <span className="erp-label">Weight (KG) *</span>
                        <Input inputMode="decimal" placeholder="Total KG" value={line.weightKg} onChange={(e) => setLine(index, { weightKg: e.target.value.replace(/[^\d.]/g, "") })} />
                      </label>
                      {showPrices && (
                        <label className="block min-w-0">
                          <span className="erp-label">Price (₹)</span>
                          <Input inputMode="decimal" placeholder="Total ₹" value={line.amount} onChange={(e) => setLine(index, { amount: e.target.value.replace(/[^\d.]/g, "") })} />
                          {Number(line.amount) > 0 && Number(line.weightKg) > 0 && <span className="mt-0.5 block text-[11px] text-gray-500">≈ {money(Number(line.amount) / Number(line.weightKg))} / KG</span>}
                        </label>
                      )}
                    </div>
                    {showDc ? (
                      <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                        Weight on the DC (KG)
                        <Input className="h-8 w-32" inputMode="decimal" placeholder="as on DC" value={line.dcWeightKg} onChange={(e) => setLine(index, { dcWeightKg: e.target.value.replace(/[^\d.]/g, "") })} />
                        {line.dcWeightKg && Number(line.weightKg) > 0 && <ReceiveCheck sent={Number(line.dcWeightKg)} received={Number(line.weightKg)} unit="KG" />}
                      </label>
                    ) : (
                      <button type="button" className="mt-2 text-xs font-semibold text-[#8a5a12] hover:underline" onClick={() => setLine(index, { dcOpen: true })}>+ Check against the DC weight</button>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button type="button" className="yarn-lines__add" onClick={() => setLines((current) => [...current, emptyLine()])}><Plus size={14} /> Add another count on this DC</button>
                <span className="text-xs text-gray-600"><b>{totalBags}</b> bags · <b>{kg(totalKg)}</b>{showPrices && totalAmount > 0 ? <> · <b>{money(totalAmount)}</b></> : null}</span>
              </div>
            </div>

            <label className="block"><span className="erp-label">Notes</span><Input maxLength={500} placeholder="Optional: torn bags, short weight…" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>

            <div className="users-dialog__foot items-center">
              <p className={cn("mr-auto text-xs", problem ? "font-semibold text-amber-700" : "text-gray-500")}>{problem || `${lines.length} count${lines.length === 1 ? "" : "s"} into stock with a received challan.`}</p>
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={busy || !!problem}>{busy ? "Saving…" : editing ? "Save changes" : "Receive yarn"}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
