"use client";

import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Check, Layers, Play, Plus, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, errorMessage, formatDate, kg } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { keepDialogForOpenDropdown, SearchableSelect } from "@/components/ui/searchable-select";
import type { StoreItem } from "../../warehouses/store";
import { currentShift, SHIFT_LABEL, type BoardMachine, type KnitJob } from "./knit";

type YarnLine = { itemId: string };
const blank = (): YarnLine => ({ itemId: "" });
/** A yarn in the store: its code, yarn count (the item's name, e.g. 30'S COTTON) and weight left. */
const optionOf = (i: StoreItem) => `${i.code} · ${i.name} · ${kg(i.balanceKg)}`;

/** The fabric one machine knits on the job, and the yarn loaded on it (KG, its capacity by default). */
type Fabric = { fabricName: string; gsm: string; loopLength: string; load: string };
const blankFabric = (): Fabric => ({ fabricName: "", gsm: "", loopLength: "", load: "" });
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const decimal = (value: string) => value.replace(/[^\d.]/g, "");

/**
 * Starting knitting: pick the yarn, pick the machines, and enter each machine's fabric (name, GSM, loop length) and
 * the yarn loaded on it (its capacity by default): machines on one job can knit different fabric. The rest sets
 * itself: the yarn's details from the store, each machine's Dia and GG from the machine, and the start from the shift
 * running now. Saving takes the machines' loaded yarn out of the store on a delivery challan (the rest stays there,
 * for the next machines) and sets them running.
 */
export function StartJobDialog({ machines, preselect = [], fabricNames, onClose, onSaved }: { machines: BoardMachine[]; preselect?: string[]; fabricNames: string[]; onClose: () => void; onSaved: (job: KnitJob) => void }) {
  const { data: allStock = [] } = useApiQuery<StoreItem[]>("/store/items?section=YARN");
  // The fabric name master (Settings → Fabric names & yarn counts), with names used on earlier jobs; one typed that
  // is in neither is added to the master when the job starts.
  const { data: master } = useApiQuery<Array<{ name: string; active: boolean }>>("/inventory/fabric-names");
  const fabricOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const n of [...(master ?? []).filter((m) => m.active).map((m) => m.name), ...fabricNames]) {
      const key = n.replace(/\s/g, "").toLowerCase();
      if (key && !byKey.has(key)) byKey.set(key, n);
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [master, fabricNames]);
  const stock = allStock.filter((i) => i.balanceKg > 0);
  const [fabric, setFabric] = useState<Record<string, Fabric>>({});
  const [yarns, setYarns] = useState<YarnLine[]>([blank()]);
  const [picked, setPicked] = useState<string[]>(preselect.filter((id) => machines.some((m) => m.id === id && !m.job)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setMachineFabric = (machineId: string, changes: Partial<Fabric>) =>
    setFabric((current) => ({ ...current, [machineId]: { ...(current[machineId] ?? blankFabric()), ...changes } }));
  const setYarn = (index: number, changes: Partial<YarnLine>) => setYarns((current) => current.map((l, i) => (i === index ? { ...l, ...changes } : l)));

  const byId = new Map(stock.map((i) => [i.id, i]));
  const chosen = new Set(yarns.map((y) => y.itemId));
  const pickYarn = (index: number, text: string) => {
    const q = text.trim().toUpperCase();
    const item = stock.find((i) => optionOf(i).toUpperCase() === q || i.code.toUpperCase() === q || q.startsWith(`${i.code.toUpperCase()} `));
    setYarn(index, item ? { itemId: item.id } : blank());
  };
  // A newly picked machine starts with the fabric of the machine picked before it: change it if it knits another.
  // Its yarn load starts at the machine's capacity.
  const toggle = (id: string) => {
    if (!picked.includes(id) && !fabric[id]) {
      const capacity = machines.find((m) => m.id === id)?.capacityKg;
      const load = capacity ? String(capacity) : "";
      setMachineFabric(id, picked.length ? { ...fabricOf(picked[picked.length - 1]), load } : { load });
    }
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  };
  const fabricOf = (machineId: string) => fabric[machineId] ?? blankFabric();

  // The machines' loads leave the store, from the yarns in the order picked; the rest stays for other machines.
  const lines = yarns.map((y) => ({ ...y, item: byId.get(y.itemId) }));
  const pickedYarns = lines.flatMap((l) => (l.item ? [l.item] : []));
  const yarnKg = round3(lines.reduce((t, l) => t + (l.item?.balanceKg ?? 0), 0));
  const loadOf = (machineId: string) => Number(fabricOf(machineId).load) || 0;
  const loadKg = round3(picked.reduce((t, id) => t + loadOf(id), 0));
  const leftKg = round3(yarnKg - loadKg);
  const codeOf = (id: string) => machines.find((m) => m.id === id)?.code;
  const problem =
    lines.some((l) => !l.item) ? "Pick the yarn code on every yarn line." :
    !picked.length ? "Pick at least one machine." :
    picked.some((id) => !fabricOf(id).fabricName.trim()) ? `Enter the fabric name for ${codeOf(picked.find((id) => !fabricOf(id).fabricName.trim())!)}.` :
    picked.some((id) => !(loadOf(id) > 0)) ? `Enter the yarn loaded on ${codeOf(picked.find((id) => !(loadOf(id) > 0))!)}.` :
    leftKg < -0.0005 ? `The machines are loaded with ${kg(loadKg)} but the yarn has only ${kg(yarnKg)}.` :
    "";
  // Each yarn's share of the load, in the order picked, up to what it has.
  let toTake = loadKg;
  const taken = lines.map((l) => {
    const have = l.item?.balanceKg ?? 0;
    const kgOf = round3(Math.min(have, Math.max(0, toTake)));
    toTake = round3(toTake - kgOf);
    const count = l.item ? (kgOf >= have - 0.0005 ? l.item.balanceCount : Math.floor((l.item.balanceCount * kgOf) / (have || 1))) : 0;
    return { itemId: l.itemId, weightKg: kgOf, count };
  });

  // In the order picked. Set by themselves: Dia and GG from each machine, and the start from the shift running now.
  const pickedMachines = picked.flatMap((id) => machines.filter((m) => m.id === id));
  const fabricText = [...new Set(pickedMachines.map((m) => fabricOf(m.id).fabricName.trim()).filter(Boolean))].join(" + ");
  const now = currentShift();
  const isFree = (m: BoardMachine) => !m.job && m.status !== "BREAKDOWN" && m.status !== "MAINTENANCE";
  const free = machines.filter(isFree);
  const busyMachines = machines.filter((m) => !isFree(m));

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const job = await api<KnitJob>("/knit/jobs", {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          startDate: currentShift().date,
          startShift: currentShift().shift,
          machines: pickedMachines.map((m) => {
            const mf = fabricOf(m.id);
            return { machineId: m.id, fabricName: mf.fabricName.trim(), gsm: mf.gsm.trim() || undefined, loopLength: mf.loopLength.trim() || undefined, yarnKg: round3(loadOf(m.id)) };
          }),
          yarns: taken.filter((y) => y.weightKg > 0),
        }),
      });
      toast.success(`${job.jobNo}: ${job.machines.map((m) => `${m.code} ${m.fabricName}${m.yarnKg ? ` (${kg(m.yarnKg)})` : ""}`).join(", ")}. ${kg(job.yarnKg)} yarn out of the store, ${kg(Math.max(0, leftKg))} left there.`, "Knitting started");
      onSaved(job);
    } catch (e) {
      setError(errorMessage(e, "Could not start knitting"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="users-dialog wh2-sheet is-knit kn-start-sheet" aria-describedby="kn-start-caption" onEscapeKeyDown={keepDialogForOpenDropdown}>
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge"><Play size={19} /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">Start knitting</Dialog.Title>
              <Dialog.Description id="kn-start-caption" className="wh2-sheet__caption">Enter the yarn loaded on each machine: that much leaves the yarn store now, and the balance stays there for the next machines. Fabric goes into the grey fabric store as it is entered.</Dialog.Description>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>

          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}

            <div className="kn-start">
            <div className="kn-start__pick">
            <section className="wh2-step">
              <p className="wh2-step__label"><span>1</span> Yarn <em>{kg(yarnKg)} in store</em></p>
              <div className="kn-cards is-yarns">
                {lines.map((y, index) => {
                  const item = y.item;
                  const options = stock.filter((i) => i.id === y.itemId || !chosen.has(i.id)).map(optionOf);
                  return (
                    <div key={index} className={cn("kn-card2 is-yarn", item && "is-on")}>
                      <div className="kn-card2__row">
                        <div className="min-w-0 flex-1"><SearchableSelect placeholder={stock.length ? "Search yarn code or count" : "No yarn in the store"} options={options} value={item ? item.code : ""} onChange={(text) => pickYarn(index, text)} /></div>
                        {yarns.length > 1 && <button type="button" className="wh2-icon is-danger" aria-label={`Remove yarn ${index + 1}`} onClick={() => setYarns((current) => current.filter((_, i) => i !== index))}><Trash2 size={14} /></button>}
                      </div>
                    </div>
                  );
                })}
                <button type="button" className="kn-card2 is-add" aria-label="Add yarn" title="Add yarn" onClick={() => setYarns((current) => [...current, blank()])}><Plus size={20} /></button>
              </div>
            </section>

            <section className="wh2-step">
              <p className="wh2-step__label"><span>2</span> Machines <em>{picked.length}</em></p>
              {!free.length ? (
                <p className="kn-auto">No machine is free: {machines.length ? "every machine is running or under repair." : "add a machine first."}</p>
              ) : (
                <div className="kn-cards">
                  {free.map((m) => {
                    const on = picked.includes(m.id);
                    return (
                      <div key={m.id} className={cn("kn-card2 is-machine", on && "is-on")}>
                        <button type="button" className="kn-card2__pick" aria-pressed={on} onClick={() => toggle(m.id)}>
                          <span className="kn-pick__check">{on && <Check size={13} />}</span>
                          <b>{m.code}</b>
                          <small>{[m.dia ? `${m.dia} dia` : "no Dia", m.gauge ? `${m.gauge} GG` : "no GG"].join(" · ")}</small>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {busyMachines.length > 0 && <p className="kn-auto">Not free: {busyMachines.map((m) => `${m.code} (${m.job ? m.job.jobNo : m.status.toLowerCase()})`).join(", ")}</p>}
            </section>
            </div>

            <aside className="kn-start__side wh2-step">
              <p className="wh2-step__label"><span>3</span> Selected</p>
              <div className="kn-picked">
                <div className="kn-picked__box is-yarn">
                  <p className="kn-picked__title">Yarn <em>{kg(yarnKg)}</em></p>
                  {pickedYarns.length > 0 && picked.length > 0 && (
                    <p className="kn-yarnleft">
                      <span>Loaded <b>{kg(loadKg)}</b></span>
                      <span className={cn(leftKg < -0.0005 && "is-short")}>{leftKg < -0.0005 ? <>Short by <b className="is-short">{kg(-leftKg)}</b></> : <>Stays in store <b>{kg(leftKg)}</b></>}</span>
                    </p>
                  )}
                  {!pickedYarns.length ? <p className="kn-picked__none">Pick a yarn above.</p> : pickedYarns.map((item) => (
                    <div key={item.id} className="kn-picked__item">
                      <div className="kn-picked__row">
                        <b className="kn-picked__code">{item.code}</b>
                        <dl className="kn-picked__tags">
                          <div><dt>Count</dt><dd>{item.name}</dd></div>
                          <div><dt>Weight</dt><dd>{kg(item.balanceKg)}</dd></div>
                        </dl>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="kn-picked__box is-machine">
                  <p className="kn-picked__title">Machines <em>{pickedMachines.length}</em></p>
                  {!pickedMachines.length ? <p className="kn-picked__none">Pick a machine above.</p> : pickedMachines.map((m) => {
                    const mf = fabricOf(m.id);
                    return (
                      <div key={m.id} className="kn-picked__item">
                        <div className="kn-picked__row">
                          <b className="kn-picked__code">{m.code}</b>
                          <dl className="kn-picked__tags">
                            <div><dt>Dia</dt><dd>{m.dia || "—"}</dd></div>
                            <div><dt>GG</dt><dd>{m.gauge || "—"}</dd></div>
                          </dl>
                        </div>
                        <div className={cn("kn-fabric", mf.fabricName.trim() && "is-done")}>
                          <p className="kn-fabric__title"><Layers size={13} /> Fabric{mf.fabricName.trim() ? <em>{mf.fabricName}</em> : null}</p>
                          <div className="kn-fabric__fields">
                          <label className="is-name"><span>Fabric name *</span><SearchableSelect placeholder="e.g. SINGLE JERSEY" options={fabricOptions} value={mf.fabricName} onChange={(fabricName) => setMachineFabric(m.id, { fabricName: fabricName.toUpperCase() })} /></label>
                          <label><span>GSM</span><Input maxLength={40} inputMode="decimal" placeholder="180" value={mf.gsm} onChange={(e) => setMachineFabric(m.id, { gsm: e.target.value })} /></label>
                          <label><span>Loop (LL)</span><Input maxLength={40} inputMode="decimal" placeholder="2.8" value={mf.loopLength} onChange={(e) => setMachineFabric(m.id, { loopLength: e.target.value })} /></label>
                          <label className="is-load"><span>Yarn load KG *</span><Input maxLength={12} inputMode="decimal" placeholder={m.capacityKg ? String(m.capacityKg) : "240"} value={mf.load} onChange={(e) => setMachineFabric(m.id, { load: decimal(e.target.value) })} /></label>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>

            <div className="wh2-sheet__foot">
              <div className="wh2-sheet__total">
                <b>{kg(loadKg)} loaded of {kg(yarnKg)} · {picked.length} machine{picked.length === 1 ? "" : "s"}</b>
                <span>{fabricText || "Fabric"} · starts {formatDate(now.date)}, {SHIFT_LABEL[now.shift]} shift</span>
                {problem && <small>{problem}</small>}
              </div>
              <button type="button" className="wh2-ghost" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="wh2-primary" disabled={busy || !!problem}>{busy ? "Starting…" : "Start knitting"}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
