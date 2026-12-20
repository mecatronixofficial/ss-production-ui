"use client";

import { PauseCircle, TriangleAlert, Wrench, ZapOff, type LucideIcon } from "lucide-react";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDateTime } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { STOP_TEXT, type StopReason } from "./knit";

type Stop = { id: string; reason: StopReason; note: string | null; jobId: string | null; jobNo: string | null; startedAt: string; endedAt: string | null; open: boolean; minutes: number };
type Stops = { stops: Stop[]; byReason: Partial<Record<StopReason, { count: number; minutes: number }>> };

const ICON: Partial<Record<StopReason, LucideIcon>> = { MAINTENANCE: Wrench, BREAKDOWN: TriangleAlert, POWER: ZapOff, OTHER: PauseCircle };
const ORDER: StopReason[] = ["BREAKDOWN", "MAINTENANCE", "POWER", "OTHER"];

/** "2d 4h", "3h 20m", "15m". */
const duration = (minutes: number) => {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

/**
 * A machine's stop record: every time it was switched off (maintenance, breakdown, electric off or another reason),
 * when it went off and came back, how long, the job it was on and the note; with the time off by reason.
 */
export function MachineStops({ machineId, code, version, onOpenJob }: { machineId: string; code: string; version?: unknown; onOpenJob?: (jobId: string) => void }) {
  const { data } = useApiQuery<Stops>(`/knit/machines/${machineId}/stops${version ? `?v=${String(version)}` : ""}`);

  return (
    <section className="kn-jobs">
      <p className="kn-section">Stops &amp; repairs on {code}</p>
      {!data ? <Loading /> : !data.stops.length ? <p className="kn-none">No stops recorded yet.</p> : (
        <>
          <div className="kn-stoptotals">
            {ORDER.filter((r) => data.byReason[r]).map((r) => {
              const Icon = ICON[r] ?? PauseCircle;
              const t = data.byReason[r]!;
              return (
                <div key={r} className={cn("kn-stoptotal", `is-${r.toLowerCase()}`)}>
                  <Icon size={16} />
                  <span><b>{STOP_TEXT[r]}</b><small>{t.count} time{t.count === 1 ? "" : "s"} · {duration(t.minutes)} off</small></span>
                </div>
              );
            })}
          </div>
          <div className="kn-table-wrap">
            <table className="kn-table">
              <thead><tr><th>Reason</th><th>Off from</th><th>Back on</th><th className="text-right">Time off</th><th>Job</th><th>Note</th></tr></thead>
              <tbody>
                {data.stops.map((s) => (
                  <tr key={s.id}>
                    <td><span className={cn("kn-stopchip", `is-${s.reason.toLowerCase()}`)}>{STOP_TEXT[s.reason] ?? s.reason}</span></td>
                    <td className="whitespace-nowrap text-gray-600">{formatDateTime(s.startedAt)}</td>
                    <td className="whitespace-nowrap text-gray-600">{s.open ? <b className="text-amber-700">Still off</b> : formatDateTime(s.endedAt)}</td>
                    <td className="text-right font-bold">{duration(s.minutes)}</td>
                    <td>{s.jobNo ? (s.jobId && onOpenJob ? <button type="button" className="kn-mono kn-link" onClick={() => onOpenJob(s.jobId!)}>{s.jobNo}</button> : <span className="kn-mono">{s.jobNo}</span>) : <span className="text-gray-400">—</span>}</td>
                    <td className="text-gray-600">{s.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
