"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BarChart3, Cog, Factory, LayoutGrid, Moon, PenLine, Play, Plus, Search, Square, Sun, X } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast-store";
import { ADMIN_ROLES } from "@/lib/navigation";
import { useApiQuery } from "@/lib/use-api-query";
import { useNewParam } from "@/lib/use-new-param";
import { cn, errorMessage, formatDate, kg } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { EntryDialog } from "./entry-dialog";
import { JobDrawer } from "./job-drawer";
import { KnitReport } from "./knit-report";
import { MachineForm } from "./machine-form";
import { StartJobDialog } from "./start-job-dialog";
import { StopDialog } from "./stop-dialog";
import { SHIFT_HOURS, STATUS_TEXT, STOP_TEXT, currentShift, machineHref, runText, specText, type Board, type BoardMachine, type JobMachine, type KnitJob } from "./knit";
import "../../warehouses/warehouse.css";
import "./knit.css";

type View = "floor" | "reports";
const VIEWS: Array<{ id: View; label: string; icon: typeof LayoutGrid }> = [
  { id: "floor", label: "Machines", icon: LayoutGrid },
  { id: "reports", label: "Reports", icon: BarChart3 },
];
const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);
type Filter = "all" | "running" | "idle" | "paused" | "down";
const FILTERS: Array<{ id: Filter; label: string; dot: string }> = [
  { id: "all", label: "All", dot: "" },
  { id: "running", label: "Running", dot: "is-running" },
  { id: "paused", label: "Paused", dot: "is-paused" },
  { id: "idle", label: "Idle", dot: "is-idle" },
  { id: "down", label: "Down", dot: "is-down" },
];
/** Which filter a machine falls under: paused = has a job but is off; down = repair or maintenance without a job. */
const filterOf = (m: BoardMachine): Exclude<Filter, "all"> => m.status === "RUNNING" ? "running" : m.job ? "paused" : m.status === "IDLE" ? "idle" : "down";

/**
 * The knitting floor: every machine and the job on it. Start knitting with yarn from the store, the fabric and one or
 * more machines; enter the fabric each Day or Night shift; complete it into the grey fabric store. Reports by day or
 * by machine.
 */
function MachinesPage() {
  const { user } = useAuth();
  const isAdmin = !!user && ADMIN_ROLES.includes(user.role);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: View = VIEWS.some((v) => v.id === params.get("view")) ? (params.get("view") as View) : "floor";
  const openJobId = params.get("job");
  const setParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) if (v === null) next.delete(k); else next.set(k, v);
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  const now = currentShift();
  const board = useApiQuery<Board>(`/knit/board?date=${now.date}`);
  const [starting, setStarting] = useState<string[] | null>(null);
  const [entryJob, setEntryJob] = useState<{ job: KnitJob; machineId?: string } | null>(null);
  const [stopping, setStopping] = useState<{ job: KnitJob; machine: JobMachine } | null>(null);
  const [editing, setEditing] = useState<BoardMachine | "new" | null>(null);
  const [query, setQuery] = useState("");
  const filter: Filter = FILTERS.some((f) => f.id === params.get("show")) ? (params.get("show") as Filter) : "all";
  useNewParam(() => setStarting([]));

  const machines = useMemo(() => board.data?.machines ?? [], [board.data]);
  const jobs = useMemo(() => board.data?.jobs ?? [], [board.data]);
  const fabricNames = useMemo(() => [...new Set(jobs.flatMap((j) => j.machines.map((m) => m.fabricName)))].sort(), [jobs]);
  const running = machines.filter((m) => m.status === "RUNNING").length;
  const idle = machines.filter((m) => m.status === "IDLE").length;
  const down = machines.length - running - idle;
  const jobOf = (m: BoardMachine) => jobs.find((j) => j.id === m.job?.id);
  const runOf = (m: BoardMachine) => jobOf(m)?.machines.find((x) => x.id === m.id);
  const yarnStock = board.data?.yarnStock;
  const q = query.trim().toLowerCase();
  const found = machines.filter((m) => !q || [m.code, m.name, m.type, m.job?.jobNo, m.job?.fabricName].some((v) => v?.toLowerCase().includes(q)));
  const countOf = (f: Filter) => (f === "all" ? found.length : found.filter((m) => filterOf(m) === f).length);
  const shown = filter === "all" ? found : found.filter((m) => filterOf(m) === filter);

  const refresh = () => void board.reload();
  // A paused machine runs its job again.
  const runAgain = async (m: BoardMachine) => {
    if (!m.job) return;
    try {
      await api(`/knit/jobs/${m.job.id}/machines/${m.id}/resume`, { method: "POST", silent: true });
      toast.success(`${m.code} is knitting ${m.job.jobNo} again.`);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e, "Could not run the machine again"));
    }
  };

  if (!board.data) return board.error ? <ErrorState message={board.error} onRetry={() => void board.reload()} /> : <Loading />;
  const today = board.data.today;

  return (
    <div className="wh2 kn">
      <section className="wh2-hero kn-hero">
        <div className="wh2-hero__row">
          <div className="min-w-0">
            <p className="wh2-eyebrow">Knitting</p>
            <h1 className="wh2-hero__title">Knitting floor</h1>
            <p className="wh2-hero__sub">Start a machine with yarn and fabric, enter the fabric after every shift, and finish it into the grey fabric store.</p>
          </div>
          <div className="wh2-hero__actions">
            <button type="button" className="wh2-btn is-in" onClick={() => setStarting([])}>
              <span className="wh2-btn__icon"><Play size={18} /></span>
              <span><b>Start knitting</b><small>Yarn · fabric · machines</small></span>
            </button>
            <button type="button" className="wh2-btn is-out" onClick={() => setEditing("new")}>
              <span className="wh2-btn__icon"><Plus size={18} /></span>
              <span><b>Add machine</b><small>{machines.length} on the floor</small></span>
            </button>
          </div>
        </div>
        <div className="wh2-hero__row is-bottom">
          <div className={cn("kn-now", now.shift === "DAY" ? "is-day" : "is-night")}>
            {now.shift === "DAY" ? <Sun size={18} /> : <Moon size={18} />}
            <span><b>{now.shift === "DAY" ? "Day shift" : "Night shift"} now</b><small>{SHIFT_HOURS[now.shift]} · {formatDate(now.date)}</small></span>
          </div>
          <dl className="wh2-hero__stats">
            <div><dt>Running</dt><dd><span className="kn-dot is-running" /> {running}</dd></div>
            <div><dt>Idle</dt><dd><span className="kn-dot is-idle" /> {idle}</dd></div>
            {down > 0 && <div><dt>Down</dt><dd><span className="kn-dot is-down" /> {down}</dd></div>}
            <div><dt>Today day</dt><dd>{kg(today.dayKg)}</dd></div>
            <div><dt>Today night</dt><dd>{kg(today.nightKg)}</dd></div>
            <div><dt>Today total</dt><dd>{kg(Math.round((today.dayKg + today.nightKg) * 1000) / 1000)}</dd></div>
          </dl>
        </div>
      </section>

      <div className="kn-tabs" role="tablist" aria-label="Show">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => setParams({ view: v.id === "floor" ? null : v.id })}>
            <v.icon size={15} /> {v.label}
          </button>
        ))}
      </div>

      {view === "floor" && yarnStock && (
        <section className="kn-stock" aria-label="Yarn stock">
          <div className="kn-stock__box"><small>Warehouse yarn</small><b>{kg(yarnStock.warehouseKg)}</b><span>Physically in the yarn store</span></div>
          <div className="kn-stock__box is-machine"><small>At machines</small><b>{kg(yarnStock.atMachinesKg)}</b><span>Estimated: loaded − fabric − returned</span></div>
          <div className="kn-stock__box is-total"><small>Total estimated</small><b>{kg(yarnStock.totalKg)}</b><span>Warehouse + machines · waste counted when a machine finishes</span></div>
        </section>
      )}

      {view === "floor" &&
        (!machines.length ? (
          <div className="wh2-empty"><span className="wh2-empty__icon"><Factory size={26} /></span><p className="wh2-empty__title">No machines yet</p><p className="wh2-empty__text">Add your knitting machines to start.</p><button type="button" className="wh2-mini is-in" onClick={() => setEditing("new")}><Plus size={14} /> Add machine</button></div>
        ) : (
          <>
          <div className="kn-toolbar">
            <label className="kn-find">
              <Search size={15} />
              <input type="search" placeholder="Search machine, fabric, job no…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search machines" />
              {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
            </label>
            <div className="kn-filters" role="tablist" aria-label="Show machines">
              {FILTERS.filter((f) => f.id === "all" || f.id === filter || countOf(f.id) > 0).map((f) => (
                <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => setParams({ show: f.id === "all" ? null : f.id })}>
                  {f.dot && <span className={cn("kn-dot", f.dot)} />}{f.label} <em>{countOf(f.id)}</em>
                </button>
              ))}
            </div>
          </div>
          {!shown.length && <p className="kn-none">{q ? `No machine matches “${query.trim()}”.` : "No machines here."}</p>}
          <div className="kn-grid">
            {shown.map((m) => {
              const state = m.status.toLowerCase();
              const paused = !!m.job && m.status !== "RUNNING";
              return (
                <article key={m.id} className={cn("kn-card", `is-${state}`)}>
                  <header className="kn-card__head">
                    <span className={cn("kn-dot", m.status === "RUNNING" ? "is-running" : m.status === "IDLE" ? "is-idle" : m.status === "PAUSED" ? "is-paused" : "is-down")} />
                    <Link href={machineHref(m.id)} className="kn-card__code">{m.code}</Link>
                    <span className="kn-card__state">{paused && m.stopReason ? STOP_TEXT[m.stopReason] : STATUS_TEXT[m.status]}</span>
                    <button type="button" className="wh2-icon" aria-label={`Edit ${m.code}`} onClick={() => setEditing(m)}><Cog size={15} /></button>
                  </header>
                  <p className="kn-card__name">{[m.name, m.type, m.dia && `${m.dia} dia`, m.gauge && `${m.gauge} GG`].filter(Boolean).join(" · ")}</p>

                  {m.job ? (
                    <>
                      <button type="button" className="kn-card__job" onClick={() => setParams({ job: m.job!.id })}>
                        <span className="kn-card__fabric">{m.job.fabricName}</span>
                        <span className="kn-card__spec"><span className="kn-mono">{m.job.jobNo}</span>{specText(m.job) ? ` · ${specText(m.job)}` : ""}</span>
                        <span className="kn-card__kg"><b>{kg(m.fabricKg)}</b> knitted here{m.job.machineCount > 1 ? ` · ${kg(m.job.jobFabricKg)} on all ${m.job.machineCount}` : ""}</span>
                        <span className="kn-card__meter">
                          <span className="kn-card__bar"><span style={{ width: `${pct(m.job.jobFabricKg, m.job.yarnKg)}%` }} /></span>
                          <small>{Math.round(pct(m.job.jobFabricKg, m.job.yarnKg))}% of {kg(m.job.yarnKg)} yarn</small>
                        </span>
                        {runOf(m) && <span className="kn-card__run">{runText(runOf(m)!)} · {kg(runOf(m)!.avgPerDayKg)} a day · {m.yarnLeftKg != null ? `${kg(m.yarnLeftKg)} yarn left of ${kg(m.yarnKg ?? 0)} loaded` : `${kg(jobOf(m)!.yarnLeftKg)} yarn left`}</span>}
                      </button>
                      <div className="kn-card__today">
                        <span className={cn("is-day", now.shift === "DAY" && "is-now")}><Sun size={13} /> {m.todayDayKg ? kg(m.todayDayKg) : "—"}</span>
                        <span className={cn("is-night", now.shift === "NIGHT" && "is-now")}><Moon size={13} /> {m.todayNightKg ? kg(m.todayNightKg) : "—"}</span>
                      </div>
                      {paused && <p className="kn-card__paused">Machine off{m.stopNote ? `: ${m.stopNote}` : ""} · {m.job.jobNo} goes on when it runs again.</p>}
                      <div className="kn-card__foot">
                        {paused && <button type="button" className="kn-btn is-gold" onClick={() => void runAgain(m)}><Play size={14} /> Run again</button>}
                        <button type="button" className="kn-btn is-ink" onClick={() => { const j = jobOf(m); if (j) setEntryJob({ job: j, machineId: m.id }); }}><PenLine size={14} /> Enter fabric</button>
                        <button type="button" className="kn-btn is-soft" onClick={() => { const j = jobOf(m); const r = runOf(m); if (j && r) setStopping({ job: j, machine: r }); }}><Square size={13} /> Stop</button>
                      </div>
                    </>
                  ) : (
                    <div className="kn-card__idle">
                      <p>{m.status === "IDLE" ? "Ready for a new job." : `Under ${m.status === "BREAKDOWN" ? "repair" : "maintenance"}.`}</p>
                      {m.status === "IDLE" && <button type="button" className="kn-btn is-gold" onClick={() => setStarting([m.id])}><Play size={14} /> Start</button>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          </>
        ))}

      {view === "reports" && <KnitReport machines={machines} />}

      {starting && <StartJobDialog machines={machines} preselect={starting} fabricNames={fabricNames} onClose={() => setStarting(null)} onSaved={(job) => { setStarting(null); refresh(); setParams({ job: job.id }); }} />}
      {stopping && <StopDialog job={stopping.job} machine={stopping.machine} onClose={() => setStopping(null)} onSaved={(job) => { setStopping(null); refresh(); if (job.status === "COMPLETED") setParams({ job: job.id }); }} />}
      {entryJob && <EntryDialog job={entryJob.job} machineId={entryJob.machineId} onClose={() => setEntryJob(null)} onSaved={() => { setEntryJob(null); refresh(); }} />}
      {editing && <MachineForm machine={editing === "new" ? null : editing} codes={machines.map((m) => m.code)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
      {openJobId && <JobDrawer jobId={openJobId} isAdmin={isAdmin} onClose={() => setParams({ job: null })} onChanged={refresh} />}
    </div>
  );
}

export default function MachinesRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <MachinesPage />
    </Suspense>
  );
}
