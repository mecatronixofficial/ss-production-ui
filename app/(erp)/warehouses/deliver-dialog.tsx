"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, ArrowUpRight, Plus, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { entryDate } from "@/lib/entry-date";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { useRefreshOnReturn } from "@/lib/use-refresh-on-return";
import { useAddTrip } from "@/lib/add-new-trip";
import { ADMIN_ROLES } from "@/lib/navigation";
import { useAuth } from "@/components/auth-provider";
import { cn, errorMessage, kg, todayInput } from "@/lib/utils";
import { EntryDateInput } from "@/components/ui/entry-date-input";
import { Input } from "@/components/ui/input";
import { keepDialogForOpenDropdown, SearchableSelect } from "@/components/ui/searchable-select";
import { StorePicker } from "./store-picker";
import { countText, storeOf, type Directory, type StoreChallan, type StoreItem, type StoreSection } from "./store";
import type { Warehouse } from "@/lib/types";
import "./warehouse.css";

type Line = { itemId: string; weightKg: string; count: string };

const optionOf = (i: StoreItem) => `${i.code} · ${i.name} · ${kg(i.balanceKg)}`;
const fullLine = (i: StoreItem): Line => ({ itemId: i.id, weightKg: String(i.balanceKg), count: String(i.balanceCount) });
const blank = (): Line => ({ itemId: "", weightKg: "", count: "" });
const decimal = (value: string) => value.replace(/[^\d.]/g, "");

/**
 * Items going out of a store, picked by their code: to whom, the vehicle, and how much of each (all of it unless
 * changed). Saving makes a delivery challan and takes it off each item's balance.
 */
export function DeliverDialog({ section: initial, warehouse, items: picked = [], onClose, onSaved }: { section: StoreSection; warehouse?: Warehouse; items?: StoreItem[]; onClose: () => void; onSaved: (challan: StoreChallan) => void }) {
  const { user } = useAuth();
  const { data: directory, reload: reloadDirectory } = useApiQuery<Directory>("/store/directory");
  useRefreshOnReturn(reloadDirectory);
  const [section, setSection] = useState<StoreSection>(initial);
  const store = storeOf(section);
  const { data: stock = [] } = useApiQuery<StoreItem[]>(`/store/items?section=${section}${warehouse ? `&warehouseId=${warehouse.id}` : ""}`);
  const [f, setF] = useState({ date: entryDate(), party: "", vehicleNo: "", notes: "" });
  const [lines, setLines] = useState<Line[]>(picked.length ? picked.map(fullLine) : [blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (changes: Partial<typeof f>) => setF((current) => ({ ...current, ...changes }));
  const setLine = (index: number, changes: Partial<Line>) => setLines((current) => current.map((l, i) => (i === index ? { ...l, ...changes } : l)));
  // "+ Add new party": the challan is kept while Parties adds it, then reopened with it picked.
  const addNew = useAddTrip("store-deliver", "deliver", { section, f, lines }, (draft, added) => {
    setSection(draft.section);
    setF(added ? { ...draft.f, party: added } : draft.f);
    setLines(draft.lines);
  });

  const byId = new Map([...picked, ...stock].map((i) => [i.id, i]));
  const chosen = new Set(lines.map((l) => l.itemId));
  const pickItem = (index: number, text: string) => {
    const q = text.trim().toUpperCase();
    const item = stock.find((i) => optionOf(i).toUpperCase() === q || i.code.toUpperCase() === q || q.startsWith(`${i.code.toUpperCase()} `));
    setLine(index, item ? fullLine(item) : blank());
  };
  const pickSection = (next: StoreSection) => {
    if (next === section) return;
    setSection(next);
    setLines([blank()]);
  };

  const totalKg = lines.reduce((t, l) => t + (Number(l.weightKg) || 0), 0);
  const totalCount = lines.reduce((t, l) => t + (Number(l.count) || 0), 0);
  const over = lines.find((l) => {
    const item = byId.get(l.itemId);
    return item && (Number(l.weightKg) > item.balanceKg + 0.0005 || Number(l.count) > item.balanceCount);
  });
  const overItem = over ? byId.get(over.itemId) : undefined;
  const problem =
    !f.date ? "Enter the date." :
    !f.party.trim() ? "Enter who it is going to." :
    lines.some((l) => !l.itemId) ? "Pick an item code on every line." :
    new Set(lines.map((l) => l.itemId)).size !== lines.length ? "An item is on two lines." :
    lines.some((l) => !(Number(l.weightKg) > 0)) ? "Enter the weight going out of every item." :
    overItem ? `${overItem.code} has only ${kg(overItem.balanceKg)} and ${countText(overItem.balanceCount, overItem.unit)} left.` :
    "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const saved = await api<StoreChallan>("/store/deliver", {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          section,
          warehouseId: warehouse?.id,
          date: f.date,
          party: f.party.trim(),
          vehicleNo: f.vehicleNo.trim() || undefined,
          notes: f.notes.trim() || undefined,
          lines: lines.map((l) => ({ itemId: l.itemId, weightKg: Math.round(Number(l.weightKg) * 1000) / 1000, count: Number(l.count) || 0 })),
        }),
      });
      toast.success(`${saved.challanNo} to ${saved.party}: ${kg(saved.totalKg)}.`, "Delivery challan made");
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not save the delivery challan"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className={cn("users-dialog wh2-sheet is-out", store.tone)} aria-describedby="wh2-deliver-caption" onEscapeKeyDown={keepDialogForOpenDropdown}>
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge"><ArrowUpRight size={20} /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">Deliver material</Dialog.Title>
              <Dialog.Description id="wh2-deliver-caption" className="wh2-sheet__caption">Pick items by code{warehouse ? <> from <b>{warehouse.code} · {warehouse.name}</b></> : null}. Makes a delivery challan and takes them out of stock.</Dialog.Description>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>

          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}

            <section className="wh2-step">
              <p className="wh2-step__label"><span>1</span> From store</p>
              <StorePicker value={section} onChange={pickSection} />
            </section>

            <section className="wh2-step">
              <p className="wh2-step__label"><span>2</span> Challan details</p>
              <div className="wh2-fields">
                <label className="is-wide"><span>Deliver to *</span><SearchableSelect placeholder="Party, mill or textile" options={directory?.partyList ?? directory?.parties ?? []} addNew={user && ADMIN_ROLES.includes(user.role) ? addNew("party", "party") : undefined} value={f.party} onChange={(party) => set({ party })} /></label>
                <label><span>Date *</span><EntryDateInput max={todayInput()} value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
                <label><span>Vehicle</span><Input maxLength={40} placeholder="Optional" value={f.vehicleNo} onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} /></label>
                <label className="is-wide"><span>Notes</span><Input maxLength={500} placeholder="Optional: for dyeing, for sale…" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
              </div>
            </section>

            <section className="wh2-step">
              <p className="wh2-step__label"><span>3</span> Codes going out <em>{lines.length}</em></p>
              <div className="wh2-lines">
                {lines.map((line, index) => {
                  const item = byId.get(line.itemId);
                  const options = stock.filter((i) => i.id === line.itemId || !chosen.has(i.id)).map(optionOf);
                  const tooMuch = item && (Number(line.weightKg) > item.balanceKg + 0.0005 || Number(line.count) > item.balanceCount);
                  return (
                    <div key={index} className={cn("wh2-line", tooMuch && "is-bad")}>
                      <div className="wh2-line__head">
                        <span className="wh2-line__no">{index + 1}</span>
                        <span className="wh2-line__code">{item ? `${item.code} · ${kg(item.balanceKg)} · ${countText(item.balanceCount, item.unit)} in stock` : "Pick a code"}</span>
                        {lines.length > 1 && <button type="button" className="wh2-icon is-danger" aria-label={`Remove line ${index + 1}`} onClick={() => setLines((current) => current.filter((_, i) => i !== index))}><Trash2 size={14} /></button>}
                      </div>
                      <div className="wh2-line__grid is-out">
                        <label className="is-name"><span>Item code *</span><SearchableSelect placeholder={stock.length ? `Search ${store.prefix}… code or name` : `Nothing in ${store.label.toLowerCase()}`} options={options} value={item ? optionOf(item) : ""} onChange={(text) => pickItem(index, text)} /></label>
                        <label><span>Weight KG *</span><Input inputMode="decimal" placeholder="0.000" disabled={!item} value={line.weightKg} onChange={(e) => setLine(index, { weightKg: decimal(e.target.value) })} /></label>
                        <label><span>Count {item && <em>{item.unit}</em>}</span><Input inputMode="numeric" placeholder="0" disabled={!item} value={line.count} onChange={(e) => setLine(index, { count: e.target.value.replace(/\D/g, "") })} /></label>
                      </div>
                    </div>
                  );
                })}
                <button type="button" className="wh2-add" onClick={() => setLines((current) => [...current, blank()])}><Plus size={15} /> Add another code</button>
              </div>
            </section>

            <div className="wh2-sheet__foot">
              <div className="wh2-sheet__total">
                <b>{kg(totalKg)}</b>
                <span>{lines.length} code{lines.length === 1 ? "" : "s"} · {totalCount} count</span>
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
