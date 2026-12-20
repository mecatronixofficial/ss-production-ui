"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Cog, Moon, PenLine, Play, Sun } from "lucide-react";
import { ADMIN_ROLES } from "@/lib/navigation";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDate, kg } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { EntryDialog } from "../entry-dialog";
import { JobDrawer } from "../job-drawer";
import { KnitReport } from "../knit-report";
import { MachineForm } from "../machine-form";
import { MachineStops } from "../machine-stops";
import { StartJobDialog } from "../start-job-dialog";
import { STATUS_TEXT, currentShift, specText, type Board, type KnitJob } from "../knit";
import "../../../warehouses/warehouse.css";
import "../knit.css";

const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);

/** One machine: the job running on it now, its report day by day, and every job it has knitted. */
function MachinePage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isAdmin = !!user && ADMIN_ROLES.includes(user.role);
  const now = currentShift();
  const board = useApiQuery<Board>(`/knit/board?date=${now.date}`);
  const history = useApiQuery<KnitJob[]>(`/knit/jobs?machineId=${id}`);
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [entering, setEntering] = useState(false);
  const [starting, setStarting] = useState(false);
  const [editing, setEditing] = useState(false);

  // Reloads the stop record too after a change.
  const [version, setVersion] = useState(0);
  const refresh = () => {
    setVersion((v) => v + 1);
    void board.reload();
    void history.reload();
  };

  if (!board.data) return board.error ? <ErrorState message={board.error} onRetry={() => void board.reload()} /> : <Loading />;
  const machine = board.data.machines.find((m) => m.id === id);
  if (!machine) return <ErrorState title="Machine not found" message="It may have been removed." />;
  const job = board.data.jobs.find((j) => j.id === machine.job?.id);
  /** This machine's own fabric on the job. */
  const mine = job?.machines.find((m) => m.id === machine.id);
  const totalKg = (history.data ?? []).reduce((t, j) => t + (j.machines.find((m) => m.id === id)?.fabricKg ?? 0), 0);

  return (
    <div className="wh2 kn">
      <Link href="/masters/machines" className="wh2-back"><ArrowLeft size={15} /> Knitting floor</Link>

      <section className={cn("kn-mhero", `is-${machine.status.toLowerCase()}`)}>
        <div className="kn-mhero__id">
          <span className={cn("kn-dot is-lg", machine.status === "RUNNING" ? "is-running" : machine.status === "IDLE" ? "is-idle" : machine.status === "PAUSED" ? "is-paused" : "is-down")} />
          <div className="min-w-0">
            <p className="kn-eyebrow">{STATUS_TEXT[machine.status]}</p>
            <h1 className="kn-mhero__code">{machine.code}</h1>
            <p className="kn-mhero__name">{[machine.name, machine.type, machine.dia && `${machine.dia} dia`, machine.gauge && `${machine.gauge} GG`, machine.manufacturer].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" className="wh2-icon" aria-label="Edit machine" onClick={() => setEditing(true)}><Cog size={16} /></button>
        </div>
        <dl className="kn-mhero__stats">
          <div><dt><Sun size={12} /> Today day</dt><dd>{kg(machine.todayDayKg)}</dd></div>
          <div><dt><Moon size={12} /> Today night</dt><dd>{kg(machine.todayNightKg)}</dd></div>
          <div><dt>Jobs knitted</dt><dd>{history.data?.length ?? "…"}</dd></div>
          <div><dt>All fabric</dt><dd>{history.data ? kg(totalKg) : "…"}</dd></div>
        </dl>
      </section>

      {job ? (
        <section className="kn-current">
          <div className="min-w-0 flex-1">
            <p className="kn-section">Running now</p>
            <button type="button" className="kn-current__title" onClick={() => setOpenJob(job.id)}>{mine?.fabricName ?? job.fabricName}</button>
            <p className="text-sm text-gray-600"><span className="kn-mono">{job.jobNo}</span> · since {formatDate(job.startDate)}{specText(mine ?? job) ? ` · ${specText(mine ?? job)}` : ""}</p>
            <p className="mt-1 text-xs text-gray-500">Yarn {job.yarns.map((y) => y.code).join(", ")} · with {job.machines.map((m) => m.code).join(", ")}</p>
            <div className="kn-current__meter">
              <span className="kn-card__bar"><span style={{ width: `${pct(job.fabricKg, job.yarnKg)}%` }} /></span>
              <small><b>{kg(machine.fabricKg)}</b> on this machine · {kg(job.fabricKg)} of {kg(job.yarnKg)} yarn on the job</small>
            </div>
          </div>
          <div className="kn-current__actions">
            <button type="button" className="kn-btn is-ink" onClick={() => setEntering(true)}><PenLine size={15} /> Enter fabric</button>
            <button type="button" className="kn-btn is-soft" onClick={() => setOpenJob(job.id)}>Job details</button>
          </div>
        </section>
      ) : (
        <section className="kn-current is-idle">
          <p className="min-w-0 flex-1 text-sm text-gray-600">{machine.status === "IDLE" ? "No job on this machine. Start knitting to put it to work." : `This machine is under ${machine.status === "BREAKDOWN" ? "repair" : "maintenance"}.`}</p>
          {machine.status === "IDLE" && <button type="button" className="kn-btn is-gold" onClick={() => setStarting(true)}><Play size={15} /> Start knitting</button>}
        </section>
      )}

      <KnitReport machines={board.data.machines} fixedMachineId={machine.id} />

      <MachineStops machineId={machine.id} code={machine.code} version={version} onOpenJob={setOpenJob} />

      <section className="kn-jobs">
        <p className="kn-section">Jobs on {machine.code}</p>
        {!history.data ? <Loading /> : !history.data.length ? <p className="kn-none">Nothing knitted on this machine yet.</p> : (
          <div className="kn-table-wrap">
            <table className="kn-table">
              <thead><tr><th>Job</th><th>Fabric</th><th>Dates</th><th className="text-right">Here</th><th className="text-right">Job total</th><th>Status</th></tr></thead>
              <tbody>
                {history.data.map((j) => {
                  const mine = j.machines.find((m) => m.id === id);
                  return (
                    <tr key={j.id} className="is-click" onClick={() => setOpenJob(j.id)}>
                      <td className="kn-mono font-bold">{j.jobNo}</td>
                      <td><b>{j.fabricName}</b><small className="block text-gray-500">{specText(j)}</small></td>
                      <td className="whitespace-nowrap text-gray-600">{formatDate(j.startDate)}{j.completedAt ? ` → ${formatDate(j.completedAt)}` : ""}</td>
                      <td className="text-right font-bold">{kg(mine?.fabricKg ?? 0)}</td>
                      <td className="text-right">{kg(j.fabricKg)}</td>
                      <td><span className={cn("kn-chip", j.status === "RUNNING" ? "is-on" : "is-done")}>{j.status === "RUNNING" ? "Running" : "Done"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {entering && job && <EntryDialog job={job} onClose={() => setEntering(false)} onSaved={() => { setEntering(false); refresh(); }} />}
      {starting && <StartJobDialog machines={board.data.machines} preselect={[machine.id]} fabricNames={[...new Set((history.data ?? []).flatMap((j) => j.machines.map((m) => m.fabricName)))]} onClose={() => setStarting(false)} onSaved={(j) => { setStarting(false); refresh(); setOpenJob(j.id); }} />}
      {editing && <MachineForm machine={machine} codes={board.data.machines.map((m) => m.code)} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); }} />}
      {openJob && <JobDrawer jobId={openJob} isAdmin={isAdmin} onClose={() => setOpenJob(null)} onChanged={refresh} />}
    </div>
  );
}

export default function MachineRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <MachinePage />
    </Suspense>
  );
}
