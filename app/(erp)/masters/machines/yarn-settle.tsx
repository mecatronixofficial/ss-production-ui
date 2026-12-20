"use client";

import { PackageCheck, Recycle } from "lucide-react";
import { cn, kg } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { round3 } from "./knit";

export type YarnMode = "USED" | "RETURN";

const decimal = (value: string) => value.replace(/[^\d.]/g, "");

/** The yarn to send back to the store when a job completes: none when used up, else what was typed. */
export const returnOf = (mode: YarnMode, text: string) => (mode === "USED" ? 0 : Number(text) || 0);

/**
 * Settling a job's yarn when it completes. E.g. 2000 KG given, 1800 KG fabric off the machines, 200 KG not in the
 * fabric: either the yarn was fully used (all 200 KG is waste) or some is left over and goes back into the yarn
 * store (return 150 KG, waste 50 KG).
 */
export function YarnSettle({ yarnKg, fabricKg, mode, onMode, returnText, onReturn }: { yarnKg: number; fabricKg: number; mode: YarnMode; onMode: (mode: YarnMode) => void; returnText: string; onReturn: (text: string) => void }) {
  const left = round3(yarnKg - fabricKg);
  const returnKg = returnOf(mode, returnText);
  const waste = round3(left - returnKg);
  const pct = (n: number) => (yarnKg > 0 ? `${Math.round((n / yarnKg) * 1000) / 10}%` : "");
  return (
    <div className="kn-settle">
      <div className="kn-settle__opts" role="radiogroup" aria-label="Yarn left">
        <button type="button" role="radio" aria-checked={mode === "USED"} className={cn("kn-settle__opt", mode === "USED" && "is-on")} onClick={() => onMode("USED")}>
          <PackageCheck size={18} />
          <span><b>Yarn fully used</b><small>Nothing comes back: {kg(Math.max(0, left))} is waste</small></span>
        </button>
        <button type="button" role="radio" aria-checked={mode === "RETURN"} className={cn("kn-settle__opt", mode === "RETURN" && "is-on")} onClick={() => { onMode("RETURN"); if (!returnText && left > 0) onReturn(String(left)); }}>
          <Recycle size={18} />
          <span><b>Yarn left over</b><small>Return it to the yarn store in the warehouse</small></span>
        </button>
      </div>
      <div className="kn-yarnbal is-done">
        <div><small>Yarn given</small><b>{kg(yarnKg)}</b></div>
        <div><small>Fabric made</small><b>{kg(fabricKg)}</b><span>{pct(fabricKg)} of the yarn</span></div>
        {mode === "RETURN" ? (
          <label><span>Yarn returned to store</span><Input inputMode="decimal" placeholder={left > 0 ? String(left) : "0.000"} value={returnText} onChange={(e) => onReturn(decimal(e.target.value))} /></label>
        ) : (
          <div><small>Yarn returned</small><b>None</b></div>
        )}
        <div className="is-waste"><small>Waste</small><b className={cn(waste < 0 && "text-red-600")}>{kg(waste)}</b><span>{pct(waste)} of the yarn</span></div>
      </div>
    </div>
  );
}

/** What is wrong with the yarn settlement, if anything. */
export function settleProblem(mode: YarnMode, returnText: string, yarnKg: number, fabricKg: number) {
  const left = round3(yarnKg - fabricKg);
  const returnKg = returnOf(mode, returnText);
  if (mode === "RETURN" && !(returnKg > 0)) return "Enter the yarn returned, or pick Yarn fully used.";
  if (returnKg > left + 0.0005) return `Only ${kg(Math.max(0, left))} of yarn is left after the fabric.`;
  return "";
}
