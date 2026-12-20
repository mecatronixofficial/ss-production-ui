"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Cog, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { toast } from "@/lib/toast-store";
import { errorMessage } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import type { BoardMachine } from "./knit";

const STATES = [
  ["IDLE", "Ready"],
  ["MAINTENANCE", "Maintenance"],
  ["BREAKDOWN", "Breakdown"],
] as const;

/** Adds a knitting machine or edits one: code, name, make, and whether it is ready or under repair. */
export function MachineForm({ machine, codes, onClose, onSaved }: { machine: BoardMachine | null; codes: string[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    code: machine?.code ?? "",
    name: machine?.name ?? "",
    type: machine?.type ?? "",
    dia: machine?.dia ?? "",
    gauge: machine?.gauge ?? "",
    manufacturer: machine?.manufacturer ?? "",
    capacity: machine?.capacityKg ? String(machine.capacityKg) : "",
    status: machine && machine.status !== "RUNNING" ? machine.status : "IDLE",
  });
  const set = (changes: Partial<typeof f>) => setF((current) => ({ ...current, ...changes }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = !!machine?.job;
  const code = f.code.trim().toUpperCase();
  const capacityKg = Number(f.capacity);
  const problem =
    !f.name.trim() ? "Enter the machine name." :
    f.capacity.trim() && !(capacityKg > 0) ? "Enter the yarn capacity in KG, or leave it empty." :
    !code ? "Enter the machine code." :
    codes.some((c) => c.toUpperCase() === code && c.toUpperCase() !== machine?.code.toUpperCase()) ? `Machine ${code} already exists.` :
    "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const body = { code, name: f.name.trim(), type: f.type.trim() || undefined, dia: f.dia.trim() || undefined, gauge: f.gauge.trim() || undefined, manufacturer: f.manufacturer.trim() || undefined, ...(capacityKg > 0 ? { capacityKg: Math.round(capacityKg * 1000) / 1000 } : {}), ...(running ? {} : { status: f.status }), ...(machine ? {} : { department: "Knitting" }) };
      await api(machine ? `/masters/machines/${machine.id}` : "/masters/machines", { method: machine ? "PATCH" : "POST", body: JSON.stringify(body), silent: true });
      toast.success(machine ? `${code} saved.` : `Machine ${code} added.`);
      onSaved();
    } catch (e) {
      setError(errorMessage(e, "Could not save the machine"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!machine) return;
    const ok = await confirmDialog({ title: `Remove ${machine.code}?`, description: "It leaves the Knitting page. Its past knitting stays in the reports.", confirmLabel: "Remove machine", tone: "danger" });
    if (!ok) return;
    setBusy(true);
    try {
      await api(`/masters/machines/${machine.id}`, { method: "DELETE", silent: true });
      toast.success(`${machine.code} removed.`);
      onSaved();
    } catch (e) {
      setError(errorMessage(e, "Could not remove the machine"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="users-dialog wh2-sheet is-knit kn-small" aria-describedby={undefined}>
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge"><Cog size={19} /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">{machine ? `Edit ${machine.code}` : "Add a machine"}</Dialog.Title>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>
          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}
            <div className="wh2-fields kn-two">
              <label><span>Machine name *</span><Input maxLength={80} placeholder="e.g. Mayer 30 inch" value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
              <label><span>Machine code *</span><Input maxLength={30} placeholder="e.g. KN-05" value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} /></label>
              <label><span>Machine type</span><Input maxLength={60} placeholder="Single jersey, rib…" value={f.type} onChange={(e) => set({ type: e.target.value })} /></label>
              <label><span>Dia</span><Input maxLength={10} inputMode="decimal" placeholder="e.g. 30" value={f.dia} onChange={(e) => set({ dia: e.target.value })} /></label>
              <label><span>Gauge (GG)</span><Input maxLength={10} inputMode="decimal" placeholder="e.g. 24" value={f.gauge} onChange={(e) => set({ gauge: e.target.value })} /></label>
              <label><span>Yarn capacity (KG)</span><Input maxLength={10} inputMode="decimal" placeholder="e.g. 240" value={f.capacity} onChange={(e) => set({ capacity: e.target.value.replace(/[^\d.]/g, "") })} /></label>
              <label><span>Make</span><Input maxLength={60} placeholder="Optional" value={f.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })} /></label>
            </div>
            <div className="wh2-step">
              <p className="wh2-step__label">Machine status</p>
              {running ? (
                <p className="text-sm text-gray-600">Running {machine!.job!.jobNo}. Complete that job to change its status.</p>
              ) : (
                <div className="kn-states">
                  {STATES.map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={f.status === value} className={`kn-state is-${value.toLowerCase()}`} onClick={() => set({ status: value })}>{label}</button>
                  ))}
                </div>
              )}
            </div>
            <div className="wh2-sheet__foot">
              {machine && !running ? <button type="button" className="wh2-ghost is-danger" disabled={busy} onClick={() => void remove()}><Trash2 size={14} /> Remove</button> : null}
              <div className="flex-1" />
              <button type="button" className="wh2-ghost" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="wh2-primary" disabled={busy || !!problem}>{busy ? "Saving…" : machine ? "Save" : "Add machine"}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
