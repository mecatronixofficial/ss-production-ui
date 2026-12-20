"use client";

import Link from "next/link";
import { Cog, Factory, Layers } from "lucide-react";
import { cn, formatDate, gsmText, kg } from "@/lib/utils";
import { jobHref } from "../../masters/machines/knit";
import { trackHref } from "../store";

type KnitMachine = {
  code: string;
  name: string;
  type: string | null;
  fabricName: string;
  dia: string | null;
  gauge: string | null;
  gsm: string | null;
  loopLength: string | null;
  yarnLoadedKg: number | null;
  yarnUsedKg: number;
  yarnReturnKg: number | null;
  fabricKg: number;
  rolls: number;
  running: boolean;
  startDate: string;
  stopDate: string | null;
  fabricCode: string | null;
};
type KnitJobOfItem = {
  id: string;
  jobNo: string;
  status: "RUNNING" | "COMPLETED";
  startDate: string;
  completedAt: string | null;
  colour: string | null;
  yarns: Array<{ code: string; count: string; weightKg: number; bags: number }>;
  thisYarnKg: number;
  share: number;
  yarnUsedKg: number;
  fabricKg: number;
  rolls: number;
  lossKg: number | null;
  machines: KnitMachine[];
  /** Grey fabric of the job received without a machine's GF code (older jobs). */
  otherFabrics?: Array<{ code: string; name: string; weightKg: number }>;
};
/** `/knit/for-item`: the knitting behind a yarn (every job it went into) or a grey fabric code (the machine that made it). */
export type ItemKnitting = { section: "YARN" | "GREY_FABRIC" | null; jobs: KnitJobOfItem[] };

const dash = (v: string | null | undefined) => v || "—";

/**
 * On a yarn's track page: every knitting job its yarn went into, how much yarn was used and fabric made, and each
 * machine's fabric in full (name, count, dia, GG, GSM, loop, rolls, start, finish, its GF code). On a grey fabric's:
 * the job and machine that knitted it, with the yarn it was made from.
 */
export function KnittingSection({ data, itemCode }: { data: ItemKnitting; itemCode: string }) {
  const yarn = data.section === "YARN";
  const jobs = data.jobs;
  const totals = {
    used: jobs.reduce((t, j) => t + j.yarnUsedKg, 0),
    fabric: jobs.reduce((t, j) => t + j.fabricKg, 0),
    rolls: jobs.reduce((t, j) => t + j.machines.reduce((r, m) => r + m.rolls, 0), 0),
    machines: new Set(jobs.flatMap((j) => j.machines.map((m) => m.code))).size,
  };
  const pct = totals.used > 0 ? Math.round((totals.fabric / totals.used) * 1000) / 10 : null;

  return (
    <section className="tk-card tk-knit">
      <header className="tk-card__head">
        <Factory size={15} /> {yarn ? `Knitted from ${itemCode}` : `How ${itemCode} was knitted`}
        <span className="tk-knit__count">{jobs.length} job{jobs.length === 1 ? "" : "s"} · {totals.machines} machine{totals.machines === 1 ? "" : "s"}</span>
      </header>

      {yarn && (
        <div className="tk-knit__sum">
          <div><small>Knitting jobs</small><b>{jobs.length}</b><span>on {totals.machines} machine{totals.machines === 1 ? "" : "s"}</span></div>
          <div><small>Yarn used</small><b>{kg(totals.used)}</b></div>
          <div className="is-fabric"><small>Fabric made</small><b>{kg(totals.fabric)}</b>{pct !== null && <span>{pct}% of the yarn used</span>}</div>
          <div><small>Rolls</small><b>{totals.rolls}</b></div>
        </div>
      )}

      <div className="tk-knit__jobs">
        {jobs.map((j) => {
          const counts = [...new Set(j.yarns.map((y) => y.count))].join(" + ");
          return (
            <article key={j.id} className="tk-knit__job">
              <div className="tk-knit__jobhead">
                <Link href={jobHref(j.id)} className="tk-knit__jobno">{j.jobNo}</Link>
                <span className={cn("tk-knit__state", j.status === "COMPLETED" ? "is-done" : "is-run")}>{j.status === "COMPLETED" ? "Completed" : "Knitting"}</span>
                <span className="tk-knit__dates">{formatDate(j.startDate)} → {j.completedAt ? formatDate(j.completedAt) : "now"}</span>
                <span className="tk-knit__yarns">
                  Yarn {j.yarns.map((y) => (
                    <Link key={y.code} href={trackHref(y.code)} className={cn("tk-knit__chip", y.code === itemCode && "is-this")}>{y.code} · {y.count} · {kg(y.weightKg)}</Link>
                  ))}
                </span>
              </div>
              <dl className="tk-knit__nums">
                <div><dt>Yarn used</dt><dd>{kg(j.yarnUsedKg)}</dd></div>
                <div><dt>Fabric made</dt><dd className="is-fabric">{kg(j.fabricKg)}</dd></div>
                <div><dt>Rolls</dt><dd>{j.rolls}</dd></div>
                {j.lossKg !== null && <div><dt>Knitting loss</dt><dd className={cn(j.lossKg > 0.0005 && "is-loss")}>{kg(Math.max(0, j.lossKg))}</dd></div>}
                {yarn && j.share < 0.9999 && <div><dt>This yarn&apos;s part</dt><dd>{Math.round(j.share * 100)}%</dd></div>}
                {j.colour && <div><dt>Colour</dt><dd>{j.colour}</dd></div>}
              </dl>
              <div className="tk-knit__scroll">
                <table className="tk-knit__table">
                  <thead>
                    <tr>
                      <th>Machine</th>
                      <th>Fabric</th>
                      <th>Count</th>
                      <th>Dia</th>
                      <th>GG</th>
                      <th>GSM</th>
                      <th>Loop</th>
                      <th className="num">Yarn used</th>
                      <th className="num">Fabric</th>
                      <th className="num">Rolls</th>
                      <th>Started</th>
                      <th>Finished</th>
                      <th>Fabric code</th>
                    </tr>
                  </thead>
                  <tbody>
                    {j.machines.map((m) => (
                      <tr key={m.code}>
                        <td><span className="tk-knit__machine"><Cog size={12} /> <b>{m.code}</b></span><small>{[m.name, m.type].filter(Boolean).join(" · ")}</small></td>
                        <td><span className="tk-knit__fabric"><Layers size={12} /> {m.fabricName}</span></td>
                        <td>{dash(counts)}</td>
                        <td>{dash(m.dia)}</td>
                        <td>{dash(m.gauge)}</td>
                        <td>{gsmText(m.gsm) || "—"}</td>
                        <td>{dash(m.loopLength)}</td>
                        <td className="num">{kg(m.yarnUsedKg)}{m.yarnLoadedKg !== null && <small>of {kg(m.yarnLoadedKg)} loaded</small>}</td>
                        <td className="num"><b>{kg(m.fabricKg)}</b></td>
                        <td className="num">{m.rolls}</td>
                        <td>{formatDate(m.startDate)}</td>
                        <td>{m.stopDate ? formatDate(m.stopDate) : <span className="tk-knit__state is-run">Running</span>}</td>
                        <td>{m.fabricCode ? <Link href={trackHref(m.fabricCode)} className={cn("tk-knit__chip", m.fabricCode === itemCode && "is-this")}>{m.fabricCode}</Link> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
