"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CalendarRange, History, ListChecks, Moon, Sun, X } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast-store";
import { cn, errorMessage, formatDate, kg } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { SHIFT_HOURS, SHIFT_LABEL, currentShift, round3, specText, type KnitJob, type Shift } from "./knit";
import { shiftIndex } from "./types";

type Line = { kg: string; rolls: string };
const decimal = (value: string) => value.replace(/[^\d.]/g, "");
/** At most this many shift boxes at once (a month of Day and Night shifts). */
const MAX_SHIFTS = 62;

/** A shift by its number (as `shiftIndex` gives it): its date and Day or Night. */
const shiftAt = (index: number): { date: string; shift: Shift } => ({
  date: new Date(Math.floor(index / 2) * 86_400_000).toISOString().slice(0, 10),
  shift: index % 2 ? "NIGHT" : "DAY",
});
const keyOf = (index: number, machineId: string) => `${index}|${machineId}`;

/** `total` split into `parts` near-equal shares to `digits` decimals that add up to it exactly (the last ones take the rest). */
const spread = (total: number, parts: number, digits: number) => {
  if (parts <= 0) return [];
  const unit = 10 ** digits;
  const whole = Math.round(total * unit);
  const base = Math.floor(whole / parts);
  const extra = whole - base * parts;
  return Array.from({ length: parts }, (_, i) => (base + (i >= parts - extra ? 1 : 0)) / unit);
};

type Mode = "SHIFTS" | "PERIOD";

/** One end of a period: a date and its Day or Night shift, kept between `min` and `max` (shift numbers). */
function PeriodEnd({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (index: number) => void }) {
  const { date, shift } = shiftAt(value);
  const clamp = (index: number) => Math.max(min, Math.min(max, index));
  return (
    <div className="kn-period__end">
      <span>{label}</span>
      <Input type="date" value={date} min={shiftAt(min).date} max={shiftAt(max).date} onChange={(e) => e.target.value && onChange(clamp(shiftIndex(e.target.value, shift)))} />
      <div className="kn-period__shifts" role="radiogroup" aria-label={`${label} shift`}>
        {(["DAY", "NIGHT"] as const).map((s) => {
          const index = shiftIndex(date, s);
          return (
            <button key={s} type="button" role="radio" aria-checked={shift === s} disabled={index < min || index > max} className={cn(shift === s && "is-on", s === "DAY" ? "is-day" : "is-night")} onClick={() => onChange(index)}>
              {s === "DAY" ? <Sun size={13} /> : <Moon size={13} />} {SHIFT_LABEL[s]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The fabric a job's machines knitted, entered as weight and rolls only. The shifts are worked out from the time:
 * one box for each shift since the last one entered (or since the job started) up to the shift running now, each
 * with its date and Day (9 AM – 9 PM) or Night (9 PM – 9 AM): entered at the end of the first shift there is one
 * box, two days later there are four. Earlier shifts can be added to correct them. Or, as one total for a period
 * (e.g. weighed two days later): from a date and shift to another, split evenly over the Day and Night shifts each
 * machine ran in between, with the averages shown. With `machineId`, only that machine; without, every machine that
 * ran in the shift. Ending the job is on the machine's Stop card.
 */
export function EntryDialog({ job, machineId, onClose, onSaved }: { job: KnitJob; machineId?: string; onClose: () => void; onSaved: (job: KnitJob) => void }) {
  const only = machineId ? job.machines.find((m) => m.id === machineId) : undefined;
  const ofMine = (e: KnitJob["entries"][number]) => (only ? e.machineId === only.id : true);

  // The shifts to fill: from the one after the last entered (or the job's first) to the one running now.
  const now = currentShift();
  const startIndex = shiftIndex(job.startDate, job.startShift);
  const nowIndex = Math.max(startIndex, shiftIndex(now.date, now.shift));
  const lastEntered = Math.max(-Infinity, ...job.entries.filter(ofMine).map((e) => shiftIndex(e.date, e.shift)));
  const firstOpen = Math.max(startIndex, nowIndex - MAX_SHIFTS + 1, Math.min(nowIndex, lastEntered >= startIndex ? lastEntered + 1 : startIndex));
  const oldest = Math.max(startIndex, nowIndex - MAX_SHIFTS + 1);
  const [first, setFirst] = useState(firstOpen);
  const boxes = Array.from({ length: nowIndex - first + 1 }, (_, i) => first + i);

  const entryOf = (index: number, id: string) => {
    const { date, shift } = shiftAt(index);
    return job.entries.find((x) => x.machineId === id && x.date === date && x.shift === shift);
  };
  // What was typed in each box; a box not touched shows what that shift already has, to correct.
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const line = (index: number, id: string): Line => {
    const typed = lines[keyOf(index, id)];
    if (typed) return typed;
    const e = entryOf(index, id);
    return { kg: e ? String(e.fabricKg) : "", rolls: e ? String(e.rolls) : "" };
  };
  const setLine = (index: number, id: string, changes: Partial<Line>) => setLines((current) => ({ ...current, [keyOf(index, id)]: { ...line(index, id), ...changes } }));

  // In a box: every machine that ran in that shift (running, or stopped after it), and any that already has it.
  const ranIn = (m: KnitJob["machines"][number], index: number) => m.running || (!!m.stopDate && index <= shiftIndex(m.stopDate, m.stopShift ?? "NIGHT"));
  const machinesIn = (index: number) => (only ? [only] : job.machines.filter((m) => ranIn(m, index) || entryOf(index, m.id)));
  const stopped = only ? [] : job.machines.filter((m) => !m.running);
  const filled = (index: number, id: string) => !!(line(index, id).kg.trim() || line(index, id).rolls.trim());
  const sent = boxes.filter((index) => machinesIn(index).some((m) => filled(index, m.id) || entryOf(index, m.id)));

  // Total fabric if saved: the boxes replace what those shifts had; a machine's final weight still counts if higher.
  const totalKg = round3(
    job.machines.reduce((t, m) => {
      const inBoxes = boxes.filter((index) => machinesIn(index).includes(m));
      const old = inBoxes.reduce((x, index) => x + (entryOf(index, m.id)?.fabricKg ?? 0), 0);
      const typed = inBoxes.reduce((x, index) => x + (Number(line(index, m.id).kg) || 0), 0);
      return t + Math.max(m.enteredKg - old + typed, m.finalKg ?? 0);
    }, 0),
  );
  const boxKg = (index: number) => machinesIn(index).reduce((t, m) => t + (Number(line(index, m.id).kg) || 0), 0);
  const newKg = round3(boxes.reduce((t, index) => t + boxKg(index), 0));
  const newRolls = boxes.reduce((t, index) => t + machinesIn(index).reduce((x, m) => x + (Number(line(index, m.id).rolls) || 0), 0), 0);
  const latest = shiftAt(nowIndex);

  // A total for a period: from / to shift, and per machine its KG and rolls, split over the shifts it ran in.
  const [mode, setMode] = useState<Mode>("SHIFTS");
  const [from, setFrom] = useState(firstOpen);
  const [to, setTo] = useState(nowIndex);
  const [totals, setTotals] = useState<Record<string, Line>>({});
  const span = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const periodMachines = only ? [only] : job.machines.filter((m) => span.some((index) => ranIn(m, index)));
  const totalOf = (id: string): Line => totals[id] ?? { kg: "", rolls: "" };
  const setTotal = (id: string, changes: Partial<Line>) => setTotals((current) => ({ ...current, [id]: { ...totalOf(id), ...changes } }));
  const plans = periodMachines.map((m) => {
    const shifts = span.filter((index) => ranIn(m, index));
    const kgTotal = Number(totalOf(m.id).kg) || 0;
    const rollTotal = Number(totalOf(m.id).rolls) || 0;
    const kgs = spread(kgTotal, shifts.length, 3);
    const rolls = spread(rollTotal, shifts.length, 0);
    const dayShifts = shifts.filter((index) => index % 2 === 0).length;
    const replaced = shifts.reduce((t, index) => t + (entryOf(index, m.id)?.fabricKg ?? 0), 0);
    return {
      machine: m,
      typed: kgTotal > 0 || rollTotal > 0,
      kgTotal,
      rollTotal,
      shifts,
      share: new Map(shifts.map((index, i) => [index, { kg: kgs[i], rolls: rolls[i] }])),
      dayShifts,
      nightShifts: shifts.length - dayShifts,
      perShift: shifts.length ? kgTotal / shifts.length : 0,
      perDay: shifts.length ? kgTotal / (shifts.length / 2) : 0,
      replaced: round3(replaced),
    };
  });
  const periodPlans = plans.filter((p) => p.typed);
  const periodKg = round3(periodPlans.reduce((t, p) => t + p.kgTotal, 0));
  const periodRolls = periodPlans.reduce((t, p) => t + p.rollTotal, 0);
  const replacedKg = round3(periodPlans.reduce((t, p) => t + p.replaced, 0));

  const problem =
    mode === "PERIOD"
      ? from > to ? "The period ends before it starts." :
        !periodPlans.length ? (only ? `Enter the total fabric KG of ${only.code}.` : "Enter the total fabric KG of at least one machine.") :
        periodPlans.some((p) => !p.shifts.length) ? `${periodPlans.find((p) => !p.shifts.length)!.machine.code} did not run in that period.` :
        ""
      : !sent.length ? (only ? `Enter the fabric KG of ${only.code}.` : "Enter the fabric KG of at least one machine.") : "";

  const save = async () => {
    setError("");
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const shifts =
        mode === "PERIOD"
          ? span
              .map((index) => ({
                ...shiftAt(index),
                lines: periodPlans.flatMap((p) => {
                  const share = p.share.get(index);
                  return share ? [{ machineId: p.machine.id, fabricKg: share.kg, rolls: share.rolls }] : [];
                }),
              }))
              .filter((x) => x.lines.length)
          : sent.map((index) => ({
              ...shiftAt(index),
              lines: machinesIn(index).map((m) => ({ machineId: m.id, fabricKg: round3(Number(line(index, m.id).kg) || 0), rolls: Number(line(index, m.id).rolls) || 0 })),
            }));
      const savedKg = mode === "PERIOD" ? periodKg : newKg;
      const saved = await api<KnitJob>(`/knit/jobs/${job.id}/entries`, {
        method: "POST",
        silent: true,
        body: JSON.stringify({ shifts }),
      });
      toast.success(
        `${only ? `${only.code} · ` : ""}${saved.jobNo}: ${kg(savedKg)} over ${shifts.length} shift${shifts.length === 1 ? "" : "s"}${mode === "PERIOD" ? " (averaged)" : ""}. ${kg(saved.fabricKg)} knitted so far${saved.liveStock ? `, in the grey fabric store as ${saved.fabricCode}; yarn store updated` : ""}.`,
        "Fabric saved",
      );
      onSaved(saved);
    } catch (e) {
      setError(errorMessage(e, "Could not save the fabric"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="users-dialog wh2-sheet is-knit kn-entry" aria-describedby="kn-entry-caption">
          <div className="wh2-sheet__head">
            <span className="wh2-sheet__badge">{latest.shift === "DAY" ? <Sun size={19} /> : <Moon size={19} />}</span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="wh2-sheet__title">Fabric made · {only ? `${only.code} · ` : ""}{job.jobNo}</Dialog.Title>
              <Dialog.Description id="kn-entry-caption" className="wh2-sheet__caption">{job.fabricName}{specText(job) ? ` · ${specText(job)}` : ""}</Dialog.Description>
            </div>
            <Dialog.Close className="wh2-sheet__close" aria-label="Close" disabled={busy}><X size={18} /></Dialog.Close>
          </div>

          <form className="wh2-sheet__body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {error && <div className="wh2-alert"><AlertTriangle size={16} />{error}</div>}

            <div className="kn-entrymode" role="tablist" aria-label="Enter fabric">
              <button type="button" role="tab" aria-selected={mode === "SHIFTS"} onClick={() => setMode("SHIFTS")}><ListChecks size={15} /><span><b>Shift by shift</b><small>Day and Night weights</small></span></button>
              <button type="button" role="tab" aria-selected={mode === "PERIOD"} onClick={() => setMode("PERIOD")}><CalendarRange size={15} /><span><b>Total for a period</b><small>One weight, averaged per shift</small></span></button>
            </div>

            {mode === "PERIOD" && (
              <section className="wh2-step">
                <p className="wh2-step__label">Period <em>{span.length} shift{span.length === 1 ? "" : "s"}</em></p>
                <div className="kn-period">
                  <PeriodEnd label="From" value={from} min={oldest} max={nowIndex} onChange={(index) => { setFrom(index); if (index > to) setTo(index); }} />
                  <PeriodEnd label="To" value={to} min={Math.max(oldest, from)} max={Math.min(nowIndex, from + MAX_SHIFTS - 1)} onChange={setTo} />
                </div>
                <div className="kn-period__machines">
                  {plans.map((p) => (
                    <div key={p.machine.id} className={cn("kn-period__machine", p.typed && "is-on")}>
                      <div className="kn-shiftbox__row is-period">
                        <span className="kn-shiftbox__code">{p.machine.code}</span>
                        <label><span>Total weight (KG)</span><Input inputMode="decimal" placeholder="0.000" value={totalOf(p.machine.id).kg} onChange={(e) => setTotal(p.machine.id, { kg: decimal(e.target.value) })} /></label>
                        <label><span>Rolls</span><Input inputMode="numeric" placeholder="0" value={totalOf(p.machine.id).rolls} onChange={(e) => setTotal(p.machine.id, { rolls: e.target.value.replace(/\D/g, "") })} /></label>
                      </div>
                      {p.shifts.length > 0 ? (
                        <dl className="kn-period__avg">
                          <div><dt>Start</dt><dd>{SHIFT_LABEL[shiftAt(p.shifts[0]).shift]} · {formatDate(shiftAt(p.shifts[0]).date)}</dd></div>
                          <div><dt>End</dt><dd>{SHIFT_LABEL[shiftAt(p.shifts[p.shifts.length - 1]).shift]} · {formatDate(shiftAt(p.shifts[p.shifts.length - 1]).date)}</dd></div>
                          <div><dt>Shifts</dt><dd><Sun size={11} /> {p.dayShifts} · <Moon size={11} /> {p.nightShifts}</dd></div>
                          <div><dt>Avg a shift</dt><dd>{kg(round3(p.perShift))}</dd></div>
                          <div><dt>Avg a day</dt><dd>{kg(round3(p.perDay))}</dd></div>
                          <div className="is-day"><dt><Sun size={11} /> Day total</dt><dd>{kg(round3(p.perShift * p.dayShifts))}</dd></div>
                          <div className="is-night"><dt><Moon size={11} /> Night total</dt><dd>{kg(round3(p.perShift * p.nightShifts))}</dd></div>
                        </dl>
                      ) : (
                        <p className="text-xs text-gray-500">Did not run in this period.</p>
                      )}
                      {p.typed && p.replaced > 0 && <p className="kn-period__warn"><AlertTriangle size={12} /> Replaces {kg(p.replaced)} already entered in these shifts.</p>}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-500">The total is split evenly over the Day and Night shifts each machine ran in the period; the reports show the share of each shift.</p>
              </section>
            )}

            {mode === "SHIFTS" && (
            <section className="wh2-step">
              <p className="wh2-step__label">{only ? `Fabric on ${only.code}` : "Fabric made"} <em>{kg(newKg)}</em></p>
              {first > oldest && (
                <button type="button" className="kn-shiftbox__earlier" onClick={() => setFirst((f) => Math.max(oldest, f - 1))}><History size={14} /> Add an earlier shift ({SHIFT_LABEL[shiftAt(first - 1).shift]}, {formatDate(shiftAt(first - 1).date)})</button>
              )}
              <div className="kn-shiftboxes">
                {boxes.map((index) => {
                  const { date, shift } = shiftAt(index);
                  const rows = machinesIn(index);
                  return (
                    <div key={index} className={cn("kn-shiftbox", shift === "DAY" ? "is-day" : "is-night")}>
                      <div className="kn-shiftbox__head">
                        {shift === "DAY" ? <Sun size={16} /> : <Moon size={16} />}
                        <div className="min-w-0 flex-1">
                          <b>{SHIFT_LABEL[shift]} shift · {formatDate(date)}</b>
                          <small>{SHIFT_HOURS[shift]}{index === nowIndex ? " · running now" : ""}</small>
                        </div>
                        <em>{kg(boxKg(index))}</em>
                      </div>
                      {rows.map((m) => (
                        <div key={m.id} className={cn("kn-shiftbox__row", rows.length === 1 && only && "is-single")}>
                          {!(rows.length === 1 && only) && <span className="kn-shiftbox__code">{m.code}</span>}
                          <label><span>Weight (KG)</span><Input inputMode="decimal" placeholder="0.000" value={line(index, m.id).kg} onChange={(e) => setLine(index, m.id, { kg: decimal(e.target.value) })} /></label>
                          <label><span>Rolls</span><Input inputMode="numeric" placeholder="0" value={line(index, m.id).rolls} onChange={(e) => setLine(index, m.id, { rolls: e.target.value.replace(/\D/g, "") })} /></label>
                        </div>
                      ))}
                      {!rows.length && <p className="text-xs text-gray-500">No machine was running.</p>}
                    </div>
                  );
                })}
              </div>
              {stopped.length > 0 && <p className="text-xs text-gray-500">Stopped: {stopped.map((m) => `${m.code} (${kg(m.fabricKg)})`).join(", ")}.</p>}
              <p className="text-xs text-gray-500">Leave a shift empty if the machine did not run. Saving a shift again replaces it.</p>
              {totalKg > job.yarnKg + 0.0005 && (
                <div className="wh2-alert is-warn"><AlertTriangle size={16} /> {kg(totalKg)} of fabric is more than the {kg(job.yarnKg)} of yarn {job.liveStock ? "picked" : "given"}. Check the weights.</div>
              )}
            </section>
            )}

            <div className="wh2-sheet__foot">
              <div className="wh2-sheet__total">
                {mode === "PERIOD" ? (
                  <>
                    <b>{kg(periodKg)} · {periodRolls} rolls</b>
                    <span>{span.length} shift{span.length === 1 ? "" : "s"} averaged{replacedKg > 0 ? ` · replaces ${kg(replacedKg)}` : ""}</span>
                  </>
                ) : (
                  <>
                    <b>{kg(newKg)} · {newRolls} rolls</b>
                    <span>{boxes.length} shift{boxes.length === 1 ? "" : "s"} · {kg(totalKg)} in all</span>
                  </>
                )}
                {problem && <small>{problem}</small>}
              </div>
              <button type="button" className="wh2-ghost" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="wh2-primary" disabled={busy || !!problem}>{busy ? "Saving…" : "Save fabric"}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
