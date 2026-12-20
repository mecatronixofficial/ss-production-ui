"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Flag, PackageCheck, PauseCircle, Square, TriangleAlert, Wrench, X, ZapOff, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast-store";
import { cn, errorMessage, kg } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { shiftIndex } from "./types";
import { STOP_TEXT, currentShift, round3, type JobMachine, type KnitJob, type StopReason } from "./knit";

const decimal = (value: string) => value.replace(/[^\d.]/g, "");

/** Stopping only switches the machine off: the job goes on and the machine runs it again later. */
const PAUSES: Array<{ reason: Exclude<StopReason, "DONE">; icon: LucideIcon; hint: string }> = [
  { reason: "MAINTENANCE", icon: Wrench, hint: "Service, needles, oiling" },
  { reason: "BREAKDOWN", icon: TriangleAlert, hint: "Broken, waiting for repair" },
  { reason: "POWER", icon: ZapOff, hint: "Power cut" },
  { reason: "OTHER", icon: PauseCircle, hint: "Any other reason" },
];

/** What the Stop card is for: a pause (one of the reasons), the yarn used up, or knitting finished. */
type Mode = Exclude<StopReason, "DONE"> | "YARN_DONE" | "FINISH";

/**
 * The Stop card of a machine on a job. Maintenance, breakdown, electric off or another reason switch the machine
 * off but not the knitting: it stays on the job and runs it again. "Yarn complete" ends the job with all the yarn
 * used and keeps the record of yarn and fabric; "Finish knitting" ends it with the fabric weight and the balance
 * yarn back to the warehouse. While other machines still run the job, finishing ends only this machine's part.
 */
export function StopDialog({ job, machine, finish = false, onClose, onSaved }: { job: KnitJob; machine: JobMachine; finish?: boolean; onClose: () => void; onSaved: (job: KnitJob) => void }) {
  const othersRunning = job.machines.filter((m) => m.id !== machine.id && m.running);
  const isLast = othersRunning.length === 0;
  const alreadyOff = !machine.running;
  const [mode, setMode] = useState<Mode | null>(finish || alreadyOff ? "FINISH" : null);
  const [note, setNote] = useState("");
  const [total, setTotal] = useState(machine.fabricKg > 0 ? String(machine.fabricKg) : "");
  const [rolls, setRolls] = useState(machine.rolls > 0 ? String(machine.rolls) : "");
  // A loaded machine settles its own yarn when it finishes: its balance yarn goes back to the warehouse now.
  const loaded = machine.yarnKg != null;
  const [balance, setBalance] = useState(machine.yarnReturnKg ? String(machine.yarnReturnKg) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // It stops in the shift running now (never before the job started).
  const now = currentShift();
  const when = shiftIndex(now.date, now.shift) < shiftIndex(job.startDate, job.startShift) ? { date: job.startDate, shift: job.startShift } : now;

  const pausing = !!mode && mode !== "YARN_DONE" && mode !== "FINISH";
  const ending = mode === "YARN_DONE" || mode === "FINISH";
  const completes = ending && isLast;
  // This machine's fabric as the server keeps it: the weight typed, never below its shift entries.
  const machineKg = Math.max(Number(total) || 0, machine.enteredKg);
  const jobFabric = round3(job.machines.reduce((t, m) => t + (m.id === machine.id ? (ending ? machineKg : m.fabricKg) : m.fabricKg), 0));
  const asksBalance = mode === "FINISH" && (loaded || completes);
  const returnKg = asksBalance ? Number(balance) || 0 : 0;
  // This machine's yarn (loaded machines): loaded − fabric = left; left − back = its waste.
  const machineYarn = machine.yarnKg ?? 0;
  const machineLeftKg = round3(machineYarn - machineKg);
  const machineWasteKg = round3(machineLeftKg - returnKg);
  // The job's yarn: on a loaded job, what the other finished machines gave back counts too.
  const othersBackKg = loaded ? round3(job.machines.reduce((t, m) => t + (m.id === machine.id ? 0 : m.yarnReturnKg ?? 0), 0)) : 0;
  const jobBackKg = round3(othersBackKg + returnKg);
  const leftKg = loaded ? machineLeftKg : round3(job.yarnKg - jobFabric);
  const usedKg = round3(job.yarnKg - jobBackKg);
  const wasteKg = round3(usedKg - jobFabric);

  const problem =
    !mode ? "Pick why it stops." :
    mode === "YARN_DONE" && !isLast && !loaded ? "Other machines still knit this yarn." :
    mode === "OTHER" && !note.trim() ? "Enter the reason." :
    ending && total.trim() && (Number(total) || 0) + 0.0005 < machine.enteredKg ? `${machine.code} already has ${kg(machine.enteredKg)} entered by shift: the weight can't be less.` :
    mode === "FINISH" && !total.trim() && !(machine.enteredKg > 0) ? "Enter the fabric weight." :
    completes && !(jobFabric > 0) ? "Enter the fabric made before ending the job." :
    asksBalance && !balance.trim() ? "Enter the balance yarn going back (0 if none)." :
    returnKg > leftKg + 0.0005 ? `Only ${kg(Math.max(0, leftKg))} of yarn is left${loaded ? ` on ${machine.code}` : ""} after the fabric.` :
    "";

  const save = async () => {
    setError("");
    if (problem || !mode) return setError(problem);
    setBusy(true);
    try {
      const saved = await api<KnitJob>(`/knit/jobs/${job.id}/stop`, {
        method: "POST",
        silent: true,
        body: JSON.stringify({
          machineId: machine.id,
          date: when.date,
          shift: when.shift,
          reason: pausing ? mode : "DONE",
          ...(pausing && note.trim() ? { note: note.trim() } : {}),
          ...(ending && total.trim() ? { fabricKg: round3(Number(total) || 0) } : {}),
          ...(ending && rolls.trim() ? { rolls: Number(rolls) || 0 } : {}),
          ...(ending && loaded ? { yarnReturnKg: round3(returnKg) } : {}),
          ...(completes ? { complete: true, ...(loaded ? {} : { yarnReturnKg: round3(returnKg) }) } : {}),
        }),
      });
      toast.success(
        pausing
          ? `${machine.code} off: ${STOP_TEXT[mode as StopReason]}${note.trim() ? ` (${note.trim()})` : ""}. ${saved.jobNo} goes on; run it again when ready.`
          : completes
            ? `${saved.jobNo} done: ${kg(saved.fabricKg)} fabric from ${kg(round3(saved.yarnKg - (saved.yarnReturnKg ?? 0)))} yarn${saved.yarnReturnKg ? `, ${kg(saved.yarnReturnKg)} yarn back in the warehouse` : ""}, ${kg(saved.lossKg)} waste.`
            : `${machine.code} finished its part: ${kg(machineKg)} fabric${loaded ? `, ${kg(returnKg)} yarn back in the warehouse, ${kg(machineWasteKg)} waste` : ""}. ${othersRunning.map((m) => m.code).join(", ")} still running.`,
        pausing ? "Machine stopped" : completes ? (mode === "YARN_DONE" ? "Yarn complete" : "Knitting finished") : "Machine finished",
      );
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not stop the machine"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className={cn("users-dialog wh2-sheet is-knit kn-stop", completes && "is-complete")} aria-describedby="kn-stop-caption">
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge"><Square size={17} /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">Stop {machine.code} · {job.jobNo}</Dialog.Title>
              <Dialog.Description id="kn-stop-caption" className="wh2-sheet__caption">
                {machine.fabricName} · {kg(machine.fabricKg)} knitted here{alreadyOff ? ` · ${machine.paused && machine.stopReason ? STOP_TEXT[machine.stopReason] : "stopped"}` : ""}
              </Dialog.Description>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>

          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}

            {!alreadyOff && (
              <section className="wh2-step">
                <p className="wh2-step__label">Machine off <em>knitting goes on</em></p>
                <div className="kn-stopopts">
                  {PAUSES.map(({ reason, icon: Icon, hint }) => (
                    <button key={reason} type="button" role="radio" aria-checked={mode === reason} className={cn("kn-stopopt", `is-${reason.toLowerCase()}`, mode === reason && "is-on")} onClick={() => setMode(reason)}>
                      <Icon size={18} />
                      <b>{STOP_TEXT[reason]}</b>
                      <small>{hint}</small>
                    </button>
                  ))}
                </div>
                {pausing && (
                  <label className="kn-stop__note"><span>{mode === "OTHER" ? "Reason *" : "Note"}</span><Input maxLength={200} placeholder={mode === "OTHER" ? "e.g. No operator" : "Optional"} value={note} onChange={(e) => setNote(e.target.value)} /></label>
                )}
              </section>
            )}

            <section className="wh2-step">
              <p className="wh2-step__label">Knitting done <em>{isLast ? `ends ${job.jobNo}` : "ends this machine's part"}</em></p>
              <div className="kn-donechecks">
                <label className={cn("kn-donecheck", mode === "YARN_DONE" && "is-on", !isLast && !loaded && "is-off")}>
                  <input type="checkbox" disabled={!isLast && !loaded} checked={mode === "YARN_DONE"} onChange={(e) => setMode(e.target.checked ? "YARN_DONE" : null)} />
                  <PackageCheck size={20} />
                  <span><b>Yarn complete</b><small>{loaded ? `The ${kg(machineYarn)} loaded on ${machine.code} is used up: nothing comes back.` : isLast ? "All the yarn is used up. Keeps the record of yarn and fabric." : `${othersRunning.map((m) => m.code).join(", ")} still knitting this yarn.`}</small></span>
                </label>
                <label className={cn("kn-donecheck", mode === "FINISH" && "is-on")}>
                  <input type="checkbox" checked={mode === "FINISH"} onChange={(e) => setMode(e.target.checked ? "FINISH" : null)} />
                  <Flag size={20} />
                  <span><b>Finish knitting</b><small>{loaded ? `Enter its fabric weight and the balance yarn off ${machine.code}: it goes back to the warehouse now.` : isLast ? "Enter the fabric weight; balance yarn goes back to the warehouse." : "Enter its fabric weight; the others keep running."}</small></span>
                </label>
              </div>

              {ending && (
                <div className="kn-finish">
                  <div className="kn-finish__fields">
                    <label><span>Fabric weight on {machine.code} (KG){mode === "FINISH" ? " *" : ""}</span><Input inputMode="decimal" placeholder={machine.enteredKg > 0 ? String(machine.enteredKg) : "e.g. 900"} value={total} onChange={(e) => setTotal(decimal(e.target.value))} /></label>
                    <label><span>Rolls</span><Input inputMode="numeric" placeholder="0" value={rolls} onChange={(e) => setRolls(e.target.value.replace(/\D/g, ""))} /></label>
                    {asksBalance && (
                      <label><span>Balance yarn back{loaded ? ` from ${machine.code}` : ""} (KG) *</span><Input inputMode="decimal" placeholder={leftKg > 0 ? String(leftKg) : "0"} value={balance} onChange={(e) => setBalance(decimal(e.target.value))} /></label>
                    )}
                  </div>
                  {loaded && (
                    <dl className="kn-finish__record">
                      <div><dt>Loaded on {machine.code}</dt><dd>{kg(machineYarn)}</dd></div>
                      <div><dt>Fabric</dt><dd>{kg(machineKg)}</dd></div>
                      <div><dt>Balance on machine</dt><dd>{kg(Math.max(0, machineLeftKg))}</dd></div>
                      <div><dt>Back to warehouse</dt><dd>{kg(returnKg)}</dd></div>
                      <div className={cn("is-waste", machineWasteKg < -0.0005 && "is-bad")}><dt>Waste</dt><dd>{kg(machineWasteKg)}</dd></div>
                    </dl>
                  )}
                  {completes && loaded && <p className="kn-finish__caption">Whole job {job.jobNo}</p>}
                  {completes && (
                    <dl className="kn-finish__record">
                      <div><dt>Yarn picked</dt><dd>{kg(job.yarnKg)}</dd></div>
                      <div><dt>Yarn used</dt><dd>{kg(usedKg)}</dd></div>
                      <div><dt>Fabric made</dt><dd>{kg(jobFabric)}</dd></div>
                      {(mode === "FINISH" || jobBackKg > 0) && <div><dt>Back to warehouse</dt><dd>{kg(jobBackKg)}</dd></div>}
                      <div className={cn("is-waste", wasteKg < -0.0005 && "is-bad")}><dt>Waste</dt><dd>{kg(wasteKg)}</dd></div>
                    </dl>
                  )}
                </div>
              )}
            </section>

            <div className="wh2-sheet__foot">
              <div className="wh2-sheet__total">
                <b>{machine.code} · {pausing ? STOP_TEXT[mode as StopReason] : completes ? (mode === "YARN_DONE" ? "Yarn complete" : "Finish knitting") : ending ? "Part finished" : "Stop"}</b>
                <span>{pausing ? "Machine off, knitting goes on" : completes ? `${job.jobNo} ends` : ending ? "Others keep running" : "Pick why it stops"}</span>
                {problem && <small>{problem}</small>}
              </div>
              <button type="button" className="wh2-ghost" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="wh2-primary" disabled={busy || !!problem}>{busy ? "Saving…" : completes ? (mode === "YARN_DONE" ? "Save yarn complete" : "Finish knitting") : ending ? `Finish ${machine.code}` : `Stop ${machine.code}`}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
