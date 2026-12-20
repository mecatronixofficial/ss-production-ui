"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, ArrowDownLeft, Plus, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { entryDate } from "@/lib/entry-date";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { useRefreshOnReturn } from "@/lib/use-refresh-on-return";
import { useAddTrip } from "@/lib/add-new-trip";
import { cn, errorMessage, kg, money, todayInput } from "@/lib/utils";
import { EntryDateInput } from "@/components/ui/entry-date-input";
import { Input } from "@/components/ui/input";
import { keepDialogForOpenDropdown, SearchableSelect } from "@/components/ui/searchable-select";
import { StorePicker } from "./store-picker";
import { UNITS, storeOf, type Directory, type StoreChallan, type StoreSection } from "./store";
import type { Warehouse } from "@/lib/types";
import "./warehouse.css";

/** `amount`: the price of the whole lot, not per KG or per bag. */
type Line = { name: string; weightKg: string; count: string; unit: string; amount: string };

const emptyLine = (unit: string): Line => ({ name: "", weightKg: "", count: "", unit, amount: "" });
const decimal = (value: string) => value.replace(/[^\d.]/g, "");
const lineAmount = (l: Line) => Number(l.amount) || 0;

/**
 * Receiving material into a store: who it came from, their DC / bill number, and each lot with its name, weight,
 * bags / rolls and (admins) price. Saving makes a received challan, and each lot goes into the store under a new code.
 */
export function ReceiveDialog({ section: initial, warehouse, showPrices, onClose, onSaved }: { section: StoreSection; warehouse?: Warehouse; showPrices: boolean; onClose: () => void; onSaved: (challan: StoreChallan) => void }) {
  const { data: directory, reload: reloadDirectory } = useApiQuery<Directory>("/store/directory");
  useRefreshOnReturn(reloadDirectory);
  const [section, setSection] = useState<StoreSection>(initial);
  const store = storeOf(section);
  const [f, setF] = useState({ date: entryDate(), party: "", partyRef: "", vehicleNo: "", notes: "" });
  const [lines, setLines] = useState<Line[]>([emptyLine(store.unit)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (changes: Partial<typeof f>) => setF((current) => ({ ...current, ...changes }));
  const setLine = (index: number, changes: Partial<Line>) => setLines((current) => current.map((l, i) => (i === index ? { ...l, ...changes } : l)));
  // "+ Add new party / count": the challan is kept while Parties or Settings adds it, then reopened with it picked.
  const addNew = useAddTrip("store-receive", "receive", { section, f, lines }, (draft, added, field) => {
    setSection(draft.section);
    setF(added && field === "party" ? { ...draft.f, party: added } : draft.f);
    const at = field.startsWith("line:") ? Number(field.slice(5)) : -1;
    setLines(added && at >= 0 ? draft.lines.map((l, i) => (i === at ? { ...l, name: added.toUpperCase() } : l)) : draft.lines);
  });

  const pickSection = (next: StoreSection) => {
    setSection(next);
    // Lines still on the old store's default unit follow the new store's.
    setLines((current) => current.map((l) => (l.unit === store.unit ? { ...l, unit: storeOf(next).unit } : l)));
  };

  const knownParties = directory?.partyList ?? directory?.parties ?? [];
  /** Yarn is named by its count, from the count master; other stores by the names used before. */
  const nameOptions = (section === "YARN" ? directory?.counts : undefined) ?? directory?.names[section] ?? [];
  const newParty = !!directory && !!f.party.trim() && !knownParties.some((name) => name.trim().toLowerCase() === f.party.trim().toLowerCase());
  const totalKg = lines.reduce((t, l) => t + (Number(l.weightKg) || 0), 0);
  const totalCount = lines.reduce((t, l) => t + (Number(l.count) || 0), 0);
  const totalAmount = lines.reduce((t, l) => t + lineAmount(l), 0);
  const problem =
    !f.date ? "Enter the date." :
    !f.party.trim() ? "Choose the party or type a new one." :
    lines.some((l) => !l.name.trim()) ? "Enter the name of every item." :
    lines.some((l) => !(Number(l.weightKg) > 0)) ? "Enter the weight (KG) of every item." :
    lines.some((l) => !l.unit.trim()) ? "Choose bag, roll… for every item." :
    lines.some((l) => l.amount.trim() && !Number.isFinite(Number(l.amount))) ? "Enter the price as a number." :
    "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const saved = await api<StoreChallan>("/store/receive", {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          section,
          warehouseId: warehouse?.id,
          date: f.date,
          party: f.party.trim(),
          partyRef: f.partyRef.trim() || undefined,
          vehicleNo: f.vehicleNo.trim() || undefined,
          notes: f.notes.trim() || undefined,
          lines: lines.map((l) => ({
            name: l.name.trim(),
            weightKg: Math.round(Number(l.weightKg) * 1000) / 1000,
            count: Number(l.count) || 0,
            unit: l.unit.trim().toUpperCase(),
            amount: showPrices && l.amount.trim() ? Math.round(Number(l.amount) * 100) / 100 : undefined,
          })),
        }),
      });
      toast.success(`${saved.challanNo}: ${saved.lines.map((l) => l.code).join(", ")}. Write these codes on the ${store.unit.toLowerCase()}s.`, `Received into ${store.label.toLowerCase()}`);
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not save the received challan"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className={cn("users-dialog wh2-sheet is-in", store.tone)} aria-describedby="wh2-receive-caption" onEscapeKeyDown={keepDialogForOpenDropdown}>
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge"><ArrowDownLeft size={20} /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">Receive material</Dialog.Title>
              <Dialog.Description id="wh2-receive-caption" className="wh2-sheet__caption">Makes a received challan{warehouse ? <> into <b>{warehouse.code} · {warehouse.name}</b></> : null}. Every item gets a new {store.prefix} code.</Dialog.Description>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>

          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}

            <section className="wh2-step">
              <p className="wh2-step__label"><span>1</span> Store</p>
              <StorePicker value={section} onChange={pickSection} />
            </section>

            <section className="wh2-step">
              <p className="wh2-step__label"><span>2</span> Challan details</p>
              <div className="wh2-fields">
                <label className="is-wide">
                  <span>Party *</span>
                  <SearchableSelect placeholder="Search party or type a new one" options={knownParties} addNew={showPrices ? addNew("party", "party") : undefined} value={f.party} onChange={(party) => set({ party })} />
                  {newParty && <small className="mt-0.5 block text-[11px] font-semibold text-emerald-700">New party: added to Parties when you save</small>}
                </label>
                <label><span>Date *</span><EntryDateInput max={todayInput()} value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
                <label><span>Their DC / bill no</span><Input maxLength={60} placeholder="Optional" value={f.partyRef} onChange={(e) => set({ partyRef: e.target.value })} /></label>
                <label><span>Vehicle</span><Input maxLength={40} placeholder="Optional" value={f.vehicleNo} onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} /></label>
                <label><span>Notes</span><Input maxLength={500} placeholder="Optional" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
              </div>
            </section>

            <section className="wh2-step">
              <p className="wh2-step__label"><span>3</span> Items <em>{lines.length}</em></p>
              <div className="wh2-lines">
                {lines.map((line, index) => (
                  <div key={index} className="wh2-line">
                    <div className="wh2-line__head">
                      <span className="wh2-line__no">{index + 1}</span>
                      <span className="wh2-line__code">New code · {store.prefix}…</span>
                      {lines.length > 1 && <button type="button" className="wh2-icon is-danger" aria-label={`Remove item ${index + 1}`} onClick={() => setLines((current) => current.filter((_, i) => i !== index))}><Trash2 size={14} /></button>}
                    </div>
                    <div className={cn("wh2-line__grid", showPrices && "has-price")}>
                      <label className="is-name">
                        <span>{section === "YARN" ? "Yarn count *" : "Item name *"}</span>
                        <SearchableSelect placeholder={section === "YARN" ? "Pick or add, e.g. 30'S COTTON" : section === "MATERIAL" ? "e.g. SODA ASH" : "e.g. SINGLE JERSEY"} options={nameOptions} addNew={showPrices && section === "YARN" ? addNew("count", `line:${index}`) : undefined} value={line.name} onChange={(name) => setLine(index, { name: name.toUpperCase() })} />
                        {line.name.trim() && directory && !nameOptions.some((n) => n.toLowerCase() === line.name.trim().toLowerCase()) && <small className="mt-0.5 block text-[11px] font-semibold text-emerald-700">New: added when you save</small>}
                      </label>
                      <label>
                        <span>No of {line.unit.toLowerCase()}s</span>
                        <span className="wh2-joined">
                          <Input inputMode="numeric" placeholder="0" value={line.count} onChange={(e) => setLine(index, { count: e.target.value.replace(/\D/g, "") })} />
                          <select className="erp-input" aria-label="Bags, rolls…" value={line.unit} onChange={(e) => setLine(index, { unit: e.target.value })}>
                            {[...new Set([...UNITS, ...(directory?.units ?? []), line.unit])].map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </span>
                      </label>
                      <label><span>Weight (KG) *</span><Input inputMode="decimal" placeholder="Total KG" value={line.weightKg} onChange={(e) => setLine(index, { weightKg: decimal(e.target.value) })} /></label>
                      {showPrices && (
                        <label>
                          <span>Price (₹)</span>
                          <Input inputMode="decimal" placeholder="Total ₹" value={line.amount} onChange={(e) => setLine(index, { amount: decimal(e.target.value) })} />
                          {Number(line.amount) > 0 && Number(line.weightKg) > 0 && <small className="mt-0.5 block text-[11px] text-gray-500">≈ {money(Number(line.amount) / Number(line.weightKg))} / KG</small>}
                        </label>
                      )}
                    </div>
                  </div>
                ))}
                <button type="button" className="wh2-add" onClick={() => setLines((current) => [...current, emptyLine(current[current.length - 1]?.unit ?? store.unit)])}><Plus size={15} /> Add another item</button>
              </div>
            </section>

            <div className="wh2-sheet__foot">
              <div className="wh2-sheet__total">
                <b>{kg(totalKg)}</b>
                <span>{lines.length} item{lines.length === 1 ? "" : "s"} · {totalCount} count{showPrices && totalAmount > 0 ? ` · ${money(totalAmount)}` : ""}</span>
                {problem && <small>{problem}</small>}
              </div>
              <button type="button" className="wh2-ghost" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="wh2-primary" disabled={busy || !!problem}>{busy ? "Saving…" : "Save & make challan"}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
