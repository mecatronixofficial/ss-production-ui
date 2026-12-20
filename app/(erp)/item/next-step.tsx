"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Droplets, Factory, ReceiptIndianRupee, Sparkles, type LucideIcon } from "lucide-react";
import { qs } from "@/lib/api";
import { ADMIN_ROLES } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { QuickStartDialog } from "../production/quick-start";
import type { Process } from "../production/start-dialog";

const EMPTY = 0.0005;

/** A stock position: one item, lot and warehouse. */
export type StockRow = { category: string; itemCode: string; itemName?: string; lotNo?: string | null; warehouseId: string; unit: string; balanceKg: number };

type Step = { label: string; icon: LucideIcon; tone: string; title: string } & ({ process: Process } | { sell: true });

/** What a material goes to next: yarn is knitted, grey fabric dyed, dyed fabric compacted, finished fabric sold. */
const NEXT: Record<string, Step> = {
  YARN: { process: "knitting", label: "Start knitting", icon: Factory, tone: "is-knit", title: "Knit this yarn into grey fabric" },
  GREY_FABRIC: { process: "dyeing", label: "Start dyeing", icon: Droplets, tone: "is-dye", title: "Send this grey fabric to dyeing" },
  DYED_FABRIC: { process: "compacting", label: "Start compacting", icon: Sparkles, tone: "is-compact", title: "Send this dyed fabric to compacting" },
  FINISHED_FABRIC: { sell: true, label: "Sell", icon: ReceiptIndianRupee, tone: "is-sell", title: "Make a sale of this finished fabric" },
};

/** The next step for a material, when there is one (other materials, e.g. chemicals, have none). */
export const nextStepOf = (category: string) => NEXT[category];

/**
 * The button for a stock row's next step: opens Production's start window with this stock chosen, or a new sale with
 * this line on it. Admins only (they start production and make sales); nothing for stock that is used up.
 */
export function NextStepButton({ row, onStarted, size = "sm" }: { row: StockRow; onStarted?: () => void; size?: "sm" | "md" }) {
  const { user } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const step = NEXT[row.category];
  if (!step || !user || !ADMIN_ROLES.includes(user.role) || row.balanceKg <= EMPTY || row.unit.toUpperCase() !== "KG") return null;
  const Icon = step.icon;
  const className = cn("next-step", step.tone, size === "md" && "is-md");

  if ("sell" in step) {
    return (
      <Link className={className} title={step.title} href={`/sales/new${qs({ warehouse: row.warehouseId, category: row.category, itemCode: row.itemCode, lotNo: row.lotNo || undefined, unit: row.unit })}`}>
        <Icon size={13} aria-hidden /> {step.label}
      </Link>
    );
  }
  return (
    <>
      <button type="button" className={className} title={step.title} onClick={() => setOpen(true)}>
        <Icon size={13} aria-hidden /> {step.label}
      </button>
      {open && (
        <QuickStartDialog
          initial={{ process: step.process, itemCode: row.itemCode, warehouseId: row.warehouseId, lotNo: row.lotNo ?? null, category: row.category, lockWarehouse: true, lockProcess: true }}
          onClose={() => setOpen(false)}
          onStarted={(flow) => {
            setOpen(false);
            onStarted?.();
            router.push(`/production${qs({ batch: flow.flowNo })}`);
          }}
        />
      )}
    </>
  );
}

/**
 * The one next-step button at the top of a warehouse, for the material shown: Start knitting on Yarn, Start dyeing on
 * Grey fabric, Start compacting on Dyed fabric, Sell on Finished fabric. The stock is chosen in the window that opens.
 */
export function TopStepButton({ category, warehouseId, onStarted }: { category: string; warehouseId: string; onStarted?: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const step = NEXT[category];
  if (!step || !user || !ADMIN_ROLES.includes(user.role)) return null;
  const Icon = step.icon;
  const className = cn("next-step is-md", step.tone);
  if ("sell" in step) {
    return (
      <Link className={className} title={step.title} href={`/sales/new${qs({ warehouse: warehouseId })}`}>
        <Icon size={15} aria-hidden /> {step.label}
      </Link>
    );
  }
  return (
    <>
      <button type="button" className={className} title={step.title} onClick={() => setOpen(true)}>
        <Icon size={15} aria-hidden /> {step.label}
      </button>
      {open && (
        <QuickStartDialog
          initial={{ process: step.process, warehouseId, lockWarehouse: true, lockProcess: true }}
          onClose={() => setOpen(false)}
          onStarted={(flow) => {
            setOpen(false);
            onStarted?.();
            router.push(`/production${qs({ batch: flow.flowNo })}`);
          }}
        />
      )}
    </>
  );
}
