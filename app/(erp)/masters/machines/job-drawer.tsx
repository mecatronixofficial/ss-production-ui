"use client";

import { useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, Moon, PenLine, Play, RotateCcw, Square, Sun, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDate, kg } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { trackHref } from "../../warehouses/store";
import { EntryDialog } from "./entry-dialog";
import { StopDialog } from "./stop-dialog";
import { shiftText } from "./types";
import { STOP_TEXT, machineHref, runText, specText, type JobMachine, type KnitJob } from "./knit";

const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);

/**
 * A knitting job's full details in a side panel: fabric, yarn, each machine's fabric, every shift entry by day, and
 * the store challans. Fabric can be entered, the job completed, and (admins) reopened or cancelled.
 */
export function JobDrawer({ jobId, isAdmin, onClose, onChanged }: { jobId: string; isAdmin: boolean; onClose: () => void; onChanged: () => void }) {
  const { data: job, error, reload } = useApiQuery<KnitJob>(`/knit/jobs/${jobId}`);
  const [entering, setEntering] = useState<{ machineId?: string } | null>(null);
  const [stopping, setStopping] = useState<{ machine: JobMachine; finish?: boolean } | null>(null);
  const running = job?.status === "RUNNING";
  const runningMachines = job?.machines.filter((m) => m.running) ?? [];
  // Yarn still in the yarn store until knitted (live-stock jobs whose machines were not loaded with their own yarn).
  const inStore = !!job?.liveStock && !job?.yarnLoaded;

  const changed = () => {
    void reload();
    onChanged();
  };
  const reopen = async () => {
    if (!job) return;
    const ok = await confirmDialog({ title: `Reopen ${job.jobNo}?`, description: job.liveStock ? `The machines run it again. Its fabric ${job.fabricCode ?? ""} stays in the grey fabric store, and new entries keep moving the stock.` : `Its fabric ${job.fabricCode ?? ""} leaves the grey fabric store and the machines run it again. Refused if that fabric has been delivered.`, confirmLabel: "Reopen" });
    if (!ok) return;
    await api(`/knit/jobs/${job.id}/reopen`, { method: "POST" });
    toast.success(`${job.jobNo} is running again.`);
    changed();
  };
  const resume = async (m: JobMachine) => {
    if (!job) return;
    const ok = await confirmDialog({ title: `Run ${m.code} again?`, description: `${m.code} goes back on ${job.jobNo}. Its fabric so far stays; enter the new total when it stops.`, confirmLabel: "Run again" });
    if (!ok) return;
    await api(`/knit/jobs/${job.id}/machines/${m.id}/resume`, { method: "POST" });
    toast.success(`${m.code} is running ${job.jobNo} again.`);
    changed();
  };
  const cancel = async () => {
    if (!job) return;
    const ok = await confirmDialog({ title: `Cancel ${job.jobNo}?`, description: job.liveStock ? "Its fabric leaves the grey fabric store (refused if any has been delivered), the yarn it used goes back into the yarn store, and all its fabric entries are removed." : "Its yarn goes back into the yarn store and all its fabric entries are removed.", confirmLabel: "Cancel job", tone: "danger" });
    if (!ok) return;
    await api(`/knit/jobs/${job.id}`, { method: "DELETE" });
    toast.success(`${job.jobNo} cancelled.`);
    onChanged();
    onClose();
  };

  // Entries by day: each machine's Day and Night.
  const days = job ? [...new Set(job.entries.map((e) => e.date))].sort().reverse() : [];
  const cell = (date: string, machineId: string, shift: "DAY" | "NIGHT") => job?.entries.find((e) => e.date === date && e.machineId === machineId && e.shift === shift);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="kn-drawer" aria-describedby={undefined}>
          {!job ? (
            <div className="p-6">
              <Dialog.Title className="sr-only">Knitting job</Dialog.Title>
              {error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />}
            </div>
          ) : (
            <>
              <header className={cn("kn-drawer__head", running ? "is-running" : "is-done")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="kn-eyebrow">{running ? "Knitting now" : `Completed ${formatDate(job.completedAt)}`}</p>
                    <Dialog.Title className="kn-drawer__title">{job.fabricName}</Dialog.Title>
                    <p className="kn-drawer__sub"><span className="kn-mono">{job.jobNo}</span> · since {formatDate(job.startDate)}{specText(job) ? ` · ${specText(job)}` : ""}</p>
                  </div>
                  <Dialog.Close className="kn-drawer__close" aria-label="Close"><X size={18} /></Dialog.Close>
                </div>
                <div className="kn-drawer__meter">
                  <div className="kn-drawer__bar"><span style={{ width: `${pct(job.fabricKg, job.yarnKg)}%` }} /></div>
                  <p><b>{kg(job.fabricKg)}</b> fabric from <b>{kg(job.yarnKg)}</b> yarn · {job.rolls} rolls{running ? <> · <b>{kg(job.yarnLeftKg)}</b> {inStore ? "yarn left to knit" : "yarn still at knitting"}</> : null}</p>
                </div>
                {running && (
                  <div className="kn-drawer__actions">
                    {runningMachines.length > 0 && <button type="button" className="kn-btn is-gold" onClick={() => setEntering({})}><PenLine size={16} /> All machines</button>}
                    <button type="button" className="kn-btn is-glass" onClick={() => setStopping({ machine: runningMachines[0] ?? job.machines[0], finish: true })}><CheckCircle2 size={16} /> Finish knitting</button>
                  </div>
                )}
              </header>

              <div className="kn-drawer__body">
                <div className={cn("kn-yarnbal", !running && "is-done")}>
                  <div><small>{inStore ? "Yarn picked" : job.yarnLoaded ? "Yarn loaded" : "Yarn given"}</small><b>{kg(job.yarnKg)}</b></div>
                  <div><small>Fabric made</small><b>{kg(job.fabricKg)}</b><span>{job.yarnKg > 0 ? `${Math.round((job.fabricKg / job.yarnKg) * 1000) / 10}% of the yarn` : " "}</span></div>
                  {running ? (
                    <div><small>{inStore ? "Yarn left to knit" : "Yarn at knitting"}</small><b>{kg(job.yarnLeftKg)}</b><span>{runningMachines.length ? `on ${runningMachines.map((m) => m.code).join(", ")}` : "every machine stopped"}</span></div>
                  ) : (
                    <>
                      <div><small>{inStore ? "Not knitted, in the store" : "Yarn returned"}</small><b>{job.yarnReturnKg ? kg(job.yarnReturnKg) : "None"}</b></div>
                      {!job.liveStock && <div className="is-waste"><small>Waste</small><b>{kg(job.lossKg)}</b><span>{job.lossPct}% of the yarn</span></div>}
                    </>
                  )}
                </div>
                {(!running || (job.liveStock && job.fabricCode)) && (
                  <p className="text-xs text-gray-500">{job.liveStock && running ? "Fabric so far in the grey fabric store as" : "Fabric into the grey fabric store as"} {job.fabricCode ? <Link href={trackHref(job.fabricCode)} className="kn-mono kn-link">{job.fabricCode}</Link> : "—"}.</p>
                )}

                <section>
                  <p className="kn-section">Machines</p>
                  <div className="kn-runs">
                    {job.machines.map((m) => (
                      <article key={m.id} className={cn("kn-runcard", m.running ? "is-running" : "is-stopped")}>
                        <header>
                          <span className={cn("kn-dot", m.running ? "is-running" : "is-idle")} />
                          <Link href={machineHref(m.id)} className="min-w-0 flex-1"><b>{m.code}</b><small>{m.name}</small></Link>
                          <span className="kn-runcard__state">{m.running ? "Running" : m.paused && m.stopReason ? `${STOP_TEXT[m.stopReason]}${m.stopNote ? ` · ${m.stopNote}` : ""}` : "Finished"}</span>
                          {running && (m.running ? (
                            <>
                              <button type="button" className="kn-btn is-ink" onClick={() => setEntering({ machineId: m.id })}><PenLine size={13} /> Enter fabric</button>
                              <button type="button" className="kn-btn is-soft" onClick={() => setStopping({ machine: m })}><Square size={13} /> Stop</button>
                            </>
                          ) : (
                            <button type="button" className="kn-text-btn" onClick={() => void resume(m)}><Play size={13} /> Run again</button>
                          ))}
                        </header>
                        <p className="kn-runcard__fabric"><b>{m.fabricName}</b>{specText(m) ? ` · ${specText(m)}` : ""}</p>
                        <p className="kn-runcard__when">
                          {shiftText(m.startDate, m.startShift)} → {m.stopDate ? shiftText(m.stopDate, m.stopShift) : "now"} · <b>{runText(m)}</b>
                        </p>
                        <dl className="kn-runcard__nums">
                          <div><dt>Fabric</dt><dd>{kg(m.fabricKg)}</dd></div>
                          {m.yarnKg != null && <div><dt>Yarn loaded</dt><dd>{kg(m.yarnKg)}</dd></div>}
                          {m.yarnWasteKg != null ? (
                            <>
                              <div><dt>Yarn back</dt><dd>{kg(m.yarnReturnKg ?? 0)}</dd></div>
                              <div className="is-waste"><dt>Waste</dt><dd>{kg(m.yarnWasteKg)}</dd></div>
                            </>
                          ) : m.yarnLeftKg != null && <div><dt>Yarn left (est.)</dt><dd>{kg(m.yarnLeftKg)}</dd></div>}
                          <div><dt>A day</dt><dd>{kg(m.avgPerDayKg)}</dd></div>
                          <div className="is-day"><dt><Sun size={11} /> Day shift</dt><dd>{m.avgDayShiftKg === null ? "—" : kg(m.avgDayShiftKg)}</dd></div>
                          <div className="is-night"><dt><Moon size={11} /> Night shift</dt><dd>{m.avgNightShiftKg === null ? "—" : kg(m.avgNightShiftKg)}</dd></div>
                        </dl>
                        <p className="kn-runcard__foot">
                          {m.rolls} rolls · Day {kg(m.dayKg)} · Night {kg(m.nightKg)}
                          {m.estimated ? " · weighed at stop, spread evenly over its shifts" : ""}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>

                <section>
                  <p className="kn-section">Yarn</p>
                  <div className="flex flex-wrap gap-2">
                    {job.yarns.map((y) => (
                      <Link key={y.itemId} href={trackHref(y.code)} className="kn-yarn">
                        <span className="kn-mono">{y.code}</span>
                        <span>{y.name}</span>
                        <b>{kg(y.weightKg)}</b>
                      </Link>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-gray-500">
                    {job.liveStock ? `Yarn used so far on ${job.issueChallanNo ?? "— (none yet)"}` : `Taken on ${job.issueChallanNo ?? "—"}`}
                    {job.fabricChallanNo ? ` · fabric received on ${job.fabricChallanNo}` : ""}
                    {job.returnChallanNo ? ` · yarn returned on ${job.returnChallanNo}` : ""}
                  </p>
                </section>

                <section>
                  <p className="kn-section">Shift entries</p>
                  {!days.length ? (
                    <p className="kn-none">No fabric entered yet.{running ? " Use Enter fabric after each shift." : ""}</p>
                  ) : (
                    <div className="kn-table-wrap">
                      <table className="kn-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            {job.machines.map((m) => <th key={m.id} colSpan={2} className="text-center">{m.code}</th>)}
                            <th className="text-right">Total</th>
                          </tr>
                          <tr className="is-sub">
                            <th />
                            {job.machines.map((m) => [<th key={`${m.id}d`} className="text-right"><Sun size={11} /></th>, <th key={`${m.id}n`} className="text-right"><Moon size={11} /></th>])}
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {days.map((d) => (
                            <tr key={d}>
                              <td className="whitespace-nowrap font-semibold">{formatDate(d)}</td>
                              {job.machines.map((m) => [
                                <td key={`${m.id}d`} className="text-right">{cell(d, m.id, "DAY") ? kg(cell(d, m.id, "DAY")!.fabricKg) : "—"}</td>,
                                <td key={`${m.id}n`} className="text-right">{cell(d, m.id, "NIGHT") ? kg(cell(d, m.id, "NIGHT")!.fabricKg) : "—"}</td>,
                              ])}
                              <td className="text-right font-bold">{kg(job.entries.filter((e) => e.date === d).reduce((t, e) => t + e.fabricKg, 0))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {job.notes && <p className="text-sm text-gray-600"><b>Notes:</b> {job.notes}</p>}

                {isAdmin && (
                  <div className="kn-drawer__admin">
                    {running ? (
                      <button type="button" className="kn-text-btn is-danger" onClick={() => void cancel()}><Trash2 size={14} /> Cancel this job</button>
                    ) : (
                      <button type="button" className="kn-text-btn" onClick={() => void reopen()}><RotateCcw size={14} /> Reopen this job</button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
          {job && stopping && <StopDialog job={job} machine={stopping.machine} finish={stopping.finish} onClose={() => setStopping(null)} onSaved={() => { setStopping(null); changed(); }} />}
          {job && entering && <EntryDialog job={job} machineId={entering.machineId} onClose={() => setEntering(null)} onSaved={() => { setEntering(null); changed(); }} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
