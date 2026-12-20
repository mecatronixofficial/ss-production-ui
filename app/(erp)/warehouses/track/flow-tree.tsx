"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, CircleDot, Droplets, Factory, GitFork, Layers, PackageCheck, RotateCcw, Table2, Truck, Warehouse, Wind } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { qs } from "@/lib/api";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, formatDate, kg } from "@/lib/utils";
import { jobHref } from "../../masters/machines/knit";
import { trackHref, type TrackedItem } from "../store";
import type { ItemKnitting } from "./knitting-section";
import { lossKgText, lossPctText, lossText, lossWord } from "../../dyeing/types";

const EMPTY = 0.0005;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pct = (part: number, of: number) => (of > 0 ? `${Math.round((part / of) * 1000) / 10}%` : "—");

type LotPart = {
  id: string;
  lotNo: string;
  status: "AT_DYEING" | "DYED" | "AT_COMPACTING" | "COMPLETED";
  colour: string;
  shade: string | null;
  process: string | null;
  share: number;
  greyKg: number;
  rolls: number;
  dyeingMill: string;
  sentDate: string;
  dyedDate: string | null;
  dyedKg: number | null;
  dyeingLossKg: number | null;
  compactingMill: string | null;
  finishedDate: string | null;
  finishedKg: number | null;
  compactingLossKg: number | null;
  finishedCode: string | null;
};
/** `/dyeing/for-greys`: where each grey fabric went: its part of every dye lot, and what is still in the store. */
type GreyFlow = { code: string; name: string; weightKg: number; balanceKg: number; toDyeingKg: number; otherOutKg: number; lots: LotPart[] };

type Tone = "yarn" | "knit" | "fabric" | "dye" | "compact" | "done" | "loss" | "store" | "out";

/** One box of the tree with its children below it, folding open and shut. */
function Node({ icon: Icon, tone, title, code, href, sub, kgText, note, children, open: startOpen = true }: { icon: LucideIcon; tone: Tone; title: ReactNode; code?: string | null; href?: string; sub?: ReactNode; kgText: string; note?: ReactNode; children?: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const kids = !!children && (Array.isArray(children) ? children.some(Boolean) : true);
  return (
    <li className={cn("ft-node", `is-${tone}`)}>
      <div className="ft-box">
        <span className="ft-box__icon"><Icon size={15} /></span>
        <div className="ft-box__main">
          <p className="ft-box__title">
            {title}
            {code && (href ? <Link href={href} className="ft-code">{code}</Link> : <span className="ft-code">{code}</span>)}
          </p>
          {sub && <p className="ft-box__sub">{sub}</p>}
        </div>
        <div className="ft-box__kg">
          <b>{kgText}</b>
          {note && <small>{note}</small>}
        </div>
        {kids && (
          <button type="button" className={cn("ft-toggle", open && "is-open")} onClick={() => setOpen((o) => !o)} aria-label={open ? "Fold" : "Open"}>
            <ChevronDown size={15} />
          </button>
        )}
      </div>
      {kids && open && <ul className="ft-kids">{children}</ul>}
    </li>
  );
}

const STATUS: Record<LotPart["status"], string> = { AT_DYEING: "At dyeing", DYED: "Dyed · in warehouse", AT_COMPACTING: "At compacting", COMPLETED: "Compacted · finished" };

/** One dye lot's part of a grey fabric: dyeing, then compacting, with each step's loss. */
function LotNode({ lot, share }: { lot: LotPart; share: number }) {
  const s = (v: number | null) => (v === null ? null : r3(v * share));
  const grey = r3(lot.greyKg * share);
  const dyed = s(lot.dyedKg);
  const finished = s(lot.finishedKg);
  return (
    <Node
      icon={Droplets}
      tone="dye"
      title={<><span className="ft-colour">{lot.colour}</span> dyed</>}
      code={lot.lotNo}
      href={`/dyeing?lot=${lot.id}`}
      sub={`${lot.dyeingMill} · sent ${formatDate(lot.sentDate)}${lot.shade ? ` · ${lot.shade}` : ""}${lot.process ? ` · ${lot.process}` : ""}`}
      kgText={kg(grey)}
      note={<span className={cn("ft-status", `is-${lot.status.toLowerCase()}`)}>{STATUS[lot.status]}</span>}
    >
      {dyed === null ? (
        <Node icon={CircleDot} tone="dye" title="Still at the dyeing company" sub="Dyed weight known when dyeing is completed" kgText={kg(grey)} />
      ) : (
        <>
          <Node
            icon={Wind}
            tone={finished !== null ? "done" : "compact"}
            title={finished !== null ? "Compacted · finished fabric" : lot.status === "DYED" ? "Dyed fabric in the warehouse" : "At compacting"}
            code={lot.finishedCode}
            href={lot.finishedCode ? trackHref(lot.finishedCode) : undefined}
            sub={finished !== null ? `${lot.compactingMill ?? "—"} · finished ${formatDate(lot.finishedDate)}` : `Dyed ${kg(dyed)} on ${formatDate(lot.dyedDate)}${lot.compactingMill ? ` · at ${lot.compactingMill}` : ""}`}
            kgText={kg(finished ?? dyed)}
            note={finished !== null ? `from ${kg(dyed)} dyed` : "not compacted yet"}
          />
          <Node icon={Droplets} tone="loss" title={`Dyeing ${lossWord(lot.dyeingLossKg)}`} kgText={lossKgText(s(lot.dyeingLossKg) ?? 0)} note={lossPctText(s(lot.dyeingLossKg) ?? 0, grey)} />
          {finished !== null && <Node icon={Wind} tone="loss" title={`Compacting ${lossWord(lot.compactingLossKg)}`} kgText={lossKgText(s(lot.compactingLossKg) ?? 0)} note={lossPctText(s(lot.compactingLossKg) ?? 0, dyed ?? 0)} />}
        </>
      )}
    </Node>
  );
}

/** A grey fabric code's branch: the dye lots it went into, what is still in the store, what went out otherwise. */
function FabricBranch({ flow, share }: { flow: GreyFlow | undefined; share: number }) {
  if (!flow) return null;
  return (
    <>
      {flow.lots.map((l) => <LotNode key={l.id} lot={l} share={share} />)}
      {flow.balanceKg > EMPTY && <Node icon={Warehouse} tone="store" title="Grey fabric in the store" sub="Not sent to dyeing yet" kgText={kg(r3(flow.balanceKg * share))} />}
      {flow.otherOutKg > EMPTY && <Node icon={Truck} tone="out" title="Grey fabric delivered elsewhere" sub="Out on a delivery challan, not in a dye lot" kgText={kg(r3(flow.otherOutKg * share))} />}
    </>
  );
}

/**
 * The tree of a yarn (or a grey fabric) code: the yarn, the knitting jobs it went into, each machine's fabric, each
 * fabric's dye lots by colour, and whether each is compacted, with the loss at every step and the totals on top.
 */
export function FlowTree({ item, knitting, mode = "tree" }: { item: TrackedItem; knitting: ItemKnitting; mode?: "tree" | "table" }) {
  const yarn = item.section === "YARN";
  const fabricCodes = [...new Set(knitting.jobs.flatMap((j) => [...j.machines.map((m) => m.fabricCode), ...(j.otherFabrics ?? []).map((f) => f.code)]).filter((c): c is string => !!c))];
  if (!yarn && !fabricCodes.includes(item.code)) fabricCodes.push(item.code);
  const { data: greys, error } = useApiQuery<GreyFlow[]>(fabricCodes.length ? `/dyeing/for-greys${qs({ codes: fabricCodes.join(",") })}` : null);
  const flowOf = new Map((greys ?? []).map((g) => [g.code, g]));

  // Totals, of this code's share all the way down.
  let fabric = 0, knitLoss = 0, atKnitting = 0, returned = 0, toDye = 0, dyed = 0, dyeLoss = 0, finished = 0, compLoss = 0, atDyeing = 0, atCompacting = 0, greyInStore = 0;
  for (const j of yarn ? knitting.jobs : []) {
    fabric += j.fabricKg;
    if (j.lossKg !== null) knitLoss += j.lossKg;
    if (j.status === "RUNNING") atKnitting += Math.max(0, j.thisYarnKg - j.yarnUsedKg);
    else returned += Math.max(0, j.thisYarnKg - j.yarnUsedKg);
  }
  if (!yarn) fabric = item.weightKg;
  // The grey fabric codes under this code, each with this code's share of it.
  const sources = yarn ? knitting.jobs.flatMap((j) => [...j.machines.map((m) => m.fabricCode), ...(j.otherFabrics ?? []).map((f) => f.code)].map((c) => ({ code: c, share: j.share }))) : [{ code: item.code, share: 1 }];
  for (const { code: c, share } of sources) {
    const f = c ? flowOf.get(c) : undefined;
    if (!f) continue;
    greyInStore += f.balanceKg * share;
    for (const l of f.lots) {
      toDye += l.greyKg * share;
      if (l.dyedKg === null) atDyeing += l.greyKg * share;
      else {
        dyed += l.dyedKg * share;
        dyeLoss += (l.dyeingLossKg ?? 0) * share;
        if (l.finishedKg === null) atCompacting += l.dyedKg * share;
        else {
          finished += l.finishedKg * share;
          compLoss += (l.compactingLossKg ?? 0) * share;
        }
      }
    }
  }
  const toKnitting = knitting.jobs.reduce((t, j) => t + (yarn ? j.thisYarnKg : 0), 0);
  const otherOut = Math.max(0, item.weightKg - item.balanceKg - toKnitting);
  const totalLoss = knitLoss + dyeLoss + compLoss;

  const jobs = knitting.jobs.map((j) => {
    const share = yarn ? j.share : 1;
    const left = Math.max(0, j.thisYarnKg - j.yarnUsedKg);
    return (
      <Node
        key={j.id}
        icon={Factory}
        tone="knit"
        title="Knitting"
        code={j.jobNo}
        href={jobHref(j.id)}
        sub={`${formatDate(j.startDate)}${j.completedAt ? ` → ${formatDate(j.completedAt)}` : " · running"} · ${j.machines.length} machine${j.machines.length === 1 ? "" : "s"}${share < 0.9995 ? ` · this yarn ${Math.round(share * 100)}% of the job` : ""}`}
        kgText={kg(yarn ? j.thisYarnKg : j.fabricKg)}
        note={yarn ? `yarn given · used ${kg(j.yarnUsedKg)}` : "fabric"}
      >
        {j.machines.map((m) => (
          <Node
            key={`${j.id}-${m.code}`}
            icon={Layers}
            tone="fabric"
            title={<>Fabric <span className="ft-dim">{m.fabricName}</span></>}
            code={m.fabricCode}
            href={m.fabricCode ? trackHref(m.fabricCode) : undefined}
            sub={[`${m.code}${m.name ? ` ${m.name}` : ""}`, m.gauge && `GG ${m.gauge}`, m.dia && `Dia ${m.dia}`, m.gsm && `GSM ${m.gsm}`, m.loopLength && `Loop ${m.loopLength}`, `${m.rolls} rolls`].filter(Boolean).join(" · ")}
            kgText={kg(r3(m.fabricKg * share))}
            note={m.running ? "knitting now" : !m.fabricCode && j.otherFabrics?.length ? "received under the job's GF code below" : "grey fabric made"}
          >
            {m.fabricCode && <FabricBranch flow={flowOf.get(m.fabricCode)} share={share} />}
          </Node>
        ))}
        {(j.otherFabrics ?? []).map((f) => (
          <Node key={`${j.id}-${f.code}`} icon={Layers} tone="fabric" title={<>Fabric <span className="ft-dim">{f.name}</span></>} code={f.code} href={trackHref(f.code)} sub="Received on the job's challan" kgText={kg(r3(f.weightKg * share))} note="grey fabric received">
            <FabricBranch flow={flowOf.get(f.code)} share={share} />
          </Node>
        ))}
        {j.lossKg !== null && <Node icon={Factory} tone="loss" title="Knitting loss" kgText={kg(j.lossKg)} note={pct(j.lossKg, j.yarnUsedKg)} />}
        {yarn && left > EMPTY && (
          j.status === "RUNNING"
            ? <Node icon={CircleDot} tone="knit" title="Yarn still at knitting" kgText={kg(left)} />
            : <Node icon={RotateCcw} tone="store" title="Yarn returned from knitting" sub="Back to the yarn store under a new code" kgText={kg(left)} />
        )}
      </Node>
    );
  });

  // The simple table: one row per fabric and colour, with each step's KG and loss.
  type Row = { key: string; job: string | null; jobId: string | null; fabricCode: string | null; fabric: string; fabricKg: number; lot: LotPart | null; share: number; left: string | null };
  const rows: Row[] = [];
  const addFabric = (base: Omit<Row, "key" | "lot" | "left">, flow: GreyFlow | undefined) => {
    const lots = flow?.lots ?? [];
    lots.forEach((l, i) => rows.push({ ...base, key: `${base.job}-${base.fabricCode}-${l.id}`, lot: l, left: null, fabricKg: i === 0 ? base.fabricKg : -1 }));
    const inStore = flow ? flow.balanceKg * base.share : 0;
    const other = flow ? flow.otherOutKg * base.share : 0;
    if (!lots.length || inStore > EMPTY || other > EMPTY) {
      const left = [inStore > EMPTY && `${kg(r3(inStore))} grey in store`, other > EMPTY && `${kg(r3(other))} delivered elsewhere`].filter(Boolean).join(" · ") || (flow ? "Not sent to dyeing" : "—");
      rows.push({ ...base, key: `${base.job}-${base.fabricCode}-left`, lot: null, left, fabricKg: lots.length ? -1 : base.fabricKg });
    }
  };
  if (yarn) {
    for (const j of knitting.jobs) {
      for (const m of j.machines) {
        if (!m.fabricCode && j.otherFabrics?.length) continue;
        addFabric({ job: j.jobNo, jobId: j.id, fabricCode: m.fabricCode, fabric: `${m.fabricName} · ${m.code}`, fabricKg: r3(m.fabricKg * j.share), share: j.share }, m.fabricCode ? flowOf.get(m.fabricCode) : undefined);
      }
      for (const f of j.otherFabrics ?? []) addFabric({ job: j.jobNo, jobId: j.id, fabricCode: f.code, fabric: f.name, fabricKg: r3(f.weightKg * j.share), share: j.share }, flowOf.get(f.code));
    }
  } else {
    addFabric({ job: null, jobId: null, fabricCode: item.code, fabric: item.name, fabricKg: item.weightKg, share: 1 }, flowOf.get(item.code));
  }
  const part = (v: number | null | undefined, share: number) => (v === null || v === undefined ? null : r3(v * share));
  const table = (
    <div className="ft-table-wrap">
      <table className="ft-table">
        <thead>
          <tr>
            {yarn && <th>Knitting</th>}
            <th>Fabric</th>
            <th className="is-num">Fabric KG</th>
            <th>Lot · colour</th>
            <th className="is-num">To dyeing</th>
            <th className="is-num">Dyed</th>
            <th className="is-num">Dyeing loss</th>
            <th className="is-num">Finished</th>
            <th className="is-num">Compacting loss</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {!rows.length && <tr><td colSpan={yarn ? 10 : 9} className="ft-none">No knitting or dyeing yet.</td></tr>}
          {rows.map((r) => {
            const l = r.lot;
            const grey = l ? part(l.greyKg, r.share) : null;
            const dyedKg = l ? part(l.dyedKg, r.share) : null;
            const dLoss = l ? part(l.dyeingLossKg, r.share) : null;
            const fin = l ? part(l.finishedKg, r.share) : null;
            const cLoss = l ? part(l.compactingLossKg, r.share) : null;
            return (
              <tr key={r.key}>
                {yarn && <td>{r.jobId ? <Link href={jobHref(r.jobId)} className="ft-code">{r.job}</Link> : "—"}</td>}
                <td>{r.fabricCode ? <Link href={trackHref(r.fabricCode)} className="ft-code">{r.fabricCode}</Link> : null} <span className="ft-dim">{r.fabric}</span></td>
                <td className="is-num">{r.fabricKg >= 0 ? kg(r.fabricKg) : ""}</td>
                {l ? (
                  <>
                    <td><Link href={`/dyeing?lot=${l.id}`} className="ft-code">{l.lotNo}</Link> <span className="ft-colour">{l.colour}</span></td>
                    <td className="is-num">{kg(grey ?? 0)}</td>
                    <td className="is-num">{dyedKg !== null ? kg(dyedKg) : "—"}</td>
                    <td className="is-num is-loss">{lossText(dLoss, grey ?? 0)}</td>
                    <td className="is-num is-done">{fin !== null ? kg(fin) : "—"}</td>
                    <td className="is-num is-loss">{lossText(cLoss, dyedKg ?? 0)}</td>
                    <td><span className={cn("ft-status", `is-${l.status.toLowerCase()}`)}>{STATUS[l.status]}</span></td>
                  </>
                ) : (
                  <td colSpan={7} className="ft-dim">{r.left}</td>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {yarn && (
            <tr className="is-sub">
              <td colSpan={10}>
                Yarn {kg(item.weightKg)} · to knitting {kg(toKnitting)} · knitting loss {kg(knitLoss)}
                {returned > EMPTY ? ` · returned ${kg(returned)}` : ""}{atKnitting > EMPTY ? ` · at knitting ${kg(atKnitting)}` : ""}{otherOut > EMPTY ? ` · delivered elsewhere ${kg(r3(otherOut))}` : ""} · in store {kg(item.balanceKg)}
              </td>
            </tr>
          )}
          <tr>
            {yarn && <td>Total</td>}
            <td>{yarn ? "" : "Total"}</td>
            <td className="is-num">{kg(fabric)}</td>
            <td />
            <td className="is-num">{kg(toDye)}</td>
            <td className="is-num">{kg(dyed)}</td>
            <td className="is-num is-loss">{lossText(dyeLoss, toDye - atDyeing)}</td>
            <td className="is-num is-done">{kg(finished)}</td>
            <td className="is-num is-loss">{lossText(compLoss, dyed)}</td>
            <td className="is-loss">Total {lossWord(totalLoss)} {lossText(totalLoss, yarn ? toKnitting : item.weightKg, undefined, false)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );

  return (
    <section className="tk-card ft">
      <header className="tk-card__head">{mode === "table" ? <><Table2 size={15} /> {item.code}: where every KG went</> : <><GitFork size={15} /> Tree of {item.code}: where every KG went</>}</header>
      <div className="ft-sum">
        {yarn && <div><small>Yarn</small><b>{kg(item.weightKg)}</b></div>}
        {yarn && <div><small>To knitting</small><b>{kg(toKnitting)}</b></div>}
        <div><small>{yarn ? "Fabric made" : "Grey fabric"}</small><b>{kg(fabric)}</b></div>
        {yarn && <div className="is-loss"><small>Knitting loss</small><b>{kg(knitLoss)}</b></div>}
        <div><small>Sent to dyeing</small><b>{kg(toDye)}</b></div>
        <div><small>Dyed</small><b>{kg(dyed)}</b></div>
        <div className="is-loss"><small>Dyeing {lossWord(dyeLoss)}</small><b>{lossKgText(dyeLoss)}</b></div>
        <div className="is-done"><small>Finished (compacted)</small><b>{kg(finished)}</b></div>
        <div className="is-loss"><small>Compacting {lossWord(compLoss)}</small><b>{lossKgText(compLoss)}</b></div>
        <div className="is-loss is-total"><small>Total {lossWord(totalLoss)}</small><b>{lossKgText(totalLoss)}</b><em>{lossPctText(totalLoss, yarn ? toKnitting : item.weightKg)}</em></div>
      </div>
      <p className="ft-where">
        {yarn && item.balanceKg > EMPTY && <span><Warehouse size={12} /> Yarn in store {kg(item.balanceKg)}</span>}
        {atKnitting > EMPTY && <span><Factory size={12} /> At knitting {kg(atKnitting)}</span>}
        {returned > EMPTY && <span><RotateCcw size={12} /> Yarn returned {kg(returned)}</span>}
        {greyInStore > EMPTY && <span><Warehouse size={12} /> Grey in store {kg(greyInStore)}</span>}
        {atDyeing > EMPTY && <span><Droplets size={12} /> At dyeing {kg(atDyeing)}</span>}
        {atCompacting > EMPTY && <span><Wind size={12} /> Dyed, not compacted {kg(atCompacting)}</span>}
        {finished > EMPTY && <span><PackageCheck size={12} /> Finished {kg(finished)}</span>}
      </p>
      {error && <p className="tk-muted px-4 pb-2">Dyeing details could not be loaded: {error}</p>}
      {mode === "table" ? table : (
      <ul className="ft-tree">
        {yarn ? (
          <Node icon={CircleDot} tone="yarn" title={<>Yarn <span className="ft-dim">count {item.name}</span></>} code={item.code} sub={`${item.receivedFrom ?? "—"} · received ${formatDate(item.receivedAt)}`} kgText={kg(item.weightKg)} note="received">
            {jobs}
            {otherOut > EMPTY && <Node icon={Truck} tone="out" title="Yarn delivered elsewhere" sub="Out on a delivery challan, not to knitting" kgText={kg(r3(otherOut))} />}
            {item.balanceKg > EMPTY && <Node icon={Warehouse} tone="store" title="Yarn balance in the store" kgText={kg(item.balanceKg)} note={pct(item.balanceKg, item.weightKg)} />}
          </Node>
        ) : (
          <Node icon={Layers} tone="fabric" title={<>Grey fabric <span className="ft-dim">{item.name}</span></>} code={item.code} sub={`${item.receivedFrom ?? "—"} · ${formatDate(item.receivedAt)}`} kgText={kg(item.weightKg)} note="made">
            <FabricBranch flow={flowOf.get(item.code)} share={1} />
          </Node>
        )}
      </ul>
      )}
    </section>
  );
}
