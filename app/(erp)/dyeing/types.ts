import { kg } from "@/lib/utils";

/**
 * AT_DYEING: grey fabric at the dyeing mill (out on a DC). DYED: dyed fabric back in the warehouse (in on an RC).
 * AT_COMPACTING: at the compacting mill (out on a DC). COMPLETED: in the finished fabric store (in on an RC).
 */
export type DyeStatus = "AT_DYEING" | "DYED" | "AT_COMPACTING" | "COMPLETED";

export const STATUS_TEXT: Record<DyeStatus, string> = { AT_DYEING: "At dyeing", DYED: "Dyed (old · in warehouse)", AT_COMPACTING: "At compacting", COMPLETED: "Completed" };

/** A dyeing lot: grey fabric → dyeing mill → compacting mill → finished fabric store, with each step's weight. */
export type DyeLot = {
  id: string;
  lotNo: string;
  status: DyeStatus;
  fabricName: string;
  colour: string;
  shade: string | null;
  process: string | null;
  notes: string | null;
  dyeingMill: string;
  dyeingMillRef: string | null;
  dyeingRatePerKg: number | null;
  sentDate: string;
  greyKg: number;
  greyRolls: number;
  greys: Array<{ itemId: string; code: string; name: string; notes: string | null; weightKg: number; rolls: number }>;
  dyedDate: string | null;
  dyedKg: number | null;
  dyedRolls: number | null;
  dyeingCharge: number | null;
  dyeingNotes: string | null;
  /** The received challan (RC) the dyed fabric came into the warehouse on, and its FF code. */
  dyedChallan: { id: string; challanNo: string | null } | null;
  dyedCode: string | null;
  /** The dyeing company's DC no for the dyed fabric, and the transfer challan (dyeing → compacting, company use only). */
  dyedMillRef: string | null;
  transferNo: string | null;
  /** The compacting company's inward no (dyed fabric in) and outward no (finished fabric back). */
  compactingInwardNo: string | null;
  compactingOutwardNo: string | null;
  /** The compacting-completed challan (company use only). */
  finishNo: string | null;
  dyedItemId: string | null;
  dyeingLossKg: number | null;
  dyeingLossPct: number | null;
  dyeingDays: number | null;
  compactingMill: string | null;
  compactingMillRef: string | null;
  compactingRatePerKg: number | null;
  compactingSentDate: string | null;
  /** The delivery challan (DC) to compacting; `picked` when the warehouse made it. */
  compactingChallan: { id: string; challanNo: string | null; picked: boolean } | null;
  finishedDate: string | null;
  finishedKg: number | null;
  finishedRolls: number | null;
  finishedGsm: string | null;
  finishedWidth: string | null;
  compactingCharge: number | null;
  compactingNotes: string | null;
  compactingLossKg: number | null;
  compactingLossPct: number | null;
  compactingDays: number | null;
  totalLossKg: number | null;
  totalLossPct: number | null;
  charges: number;
  chargePerKg: number | null;
  issueChallans: Array<{ id: string; challanNo: string | null; picked?: boolean }>;
  finishedChallan: { id: string; challanNo: string | null } | null;
  finishedCode: string | null;
};

export type GreyStock = { id: string; code: string; name: string; unit: string; notes: string | null; balanceKg: number; balanceCount: number; warehouse: { id: string; code: string; name: string } | null };

/** A delivery challan the warehouse made, to use by its DC no.; `left` is what of each line no lot has taken yet. */
export type PickableChallan = {
  id: string;
  challanNo: string;
  date: string;
  party: string;
  warehouse: string | null;
  lines: Array<{ itemId: string; code: string; name: string; notes: string | null; weightKg: number; count: number; leftKg: number; leftCount: number }>;
};

/** `/dyeing/context`: what the forms need. */
export type DyeContext = {
  dyeingMills: string[];
  compactingMills: string[];
  processes: string[];
  greys: GreyStock[];
  warehouses: Array<{ id: string; code: string; name: string; isDefault?: boolean }>;
  /** Grey fabric DCs the warehouse made, with fabric not on a lot yet. */
  greyChallans: PickableChallan[];
  /** Finished fabric DCs carrying a dyed lot's fabric (to compacting). */
  dyedChallans: PickableChallan[];
};

export const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const decimal = (value: string) => value.replace(/[^\d.]/g, "");
/** A day in local time as YYYY-MM-DD. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Loss of a step as a % of what went in (negative when the weight went up). */
export const lossPct = (loss: number, of: number) => (of > 0 ? Math.round((loss / of) * 1000) / 10 : 0);

/**
 * A step's weight change. Loss = in − out: positive when the weight went down (a loss), negative when it went up
 * (a gain, e.g. dyed fabric heavier than the grey). Shown without a minus sign: "5kg · 5%" for a loss,
 * "+3kg · +7.5%" for a gain, with the label saying "loss" or "gain".
 */
const EPS = 0.0005;
export const isGain = (loss: number | null | undefined) => loss != null && loss < -EPS;
/** "loss" or "gain". */
export const lossWord = (loss: number | null | undefined) => (isGain(loss) ? "gain" : "loss");
/** Tone class for a loss ("is-loss") or a gain ("is-gain"). */
export const lossTone = (loss: number | null | undefined) => (isGain(loss) ? "is-gain" : "is-loss");
/** "5kg" for a loss, "+3kg" for a gain. */
export const lossKgText = (loss: number) => {
  const a = Math.abs(round3(loss));
  return a < EPS ? kg(0) : isGain(loss) ? `+${kg(a)}` : kg(a);
};
/** "5%" for a loss, "+7.5%" for a gain; pct is the saved % when there is one. */
export const lossPctText = (loss: number, of: number, pct?: number | null) => {
  const p = Math.abs(pct ?? lossPct(loss, of));
  return !p ? "0%" : isGain(loss) ? `+${p}%` : `${p}%`;
};
/** "5kg · 5%" for a loss, "+3kg · +7.5% gain" for a gain (no "gain" word when the label already says it), "—" when unknown. */
export const lossText = (loss: number | null | undefined, of: number, pct?: number | null, word = true) =>
  loss == null ? "—" : `${lossKgText(loss)} · ${lossPctText(loss, of, pct)}${word && isGain(loss) ? " gain" : ""}`;
