import { Boxes, FlaskConical, Layers, Shirt, type LucideIcon } from "lucide-react";
import type { ChallanCompany } from "@/components/challan-parts";

/** The four stores of the warehouse; each gives its items codes of its own series. */
export type StoreSection = "YARN" | "GREY_FABRIC" | "FINISHED_FABRIC" | "MATERIAL";
export type ChallanKind = "RECEIVED" | "DELIVERY";
export type RateOn = "KG" | "UNIT";

export const STORES: Array<{ id: StoreSection; label: string; prefix: string; unit: string; icon: LucideIcon; tone: string }> = [
  { id: "YARN", label: "Yarn", prefix: "YN", unit: "BAG", icon: Boxes, tone: "is-yarn" },
  { id: "GREY_FABRIC", label: "Grey fabric", prefix: "GF", unit: "ROLL", icon: Layers, tone: "is-grey" },
  { id: "FINISHED_FABRIC", label: "Finished fabric", prefix: "FF", unit: "ROLL", icon: Shirt, tone: "is-finished" },
  { id: "MATERIAL", label: "Materials", prefix: "MT", unit: "BAG", icon: FlaskConical, tone: "is-material" },
];
export const storeOf = (id?: string | null) => STORES.find((s) => s.id === id) ?? STORES[0];
export const isStore = (id?: string | null): id is StoreSection => STORES.some((s) => s.id === id);

/** What a count is of. Any other can be typed too. */
export const UNITS = ["BAG", "ROLL", "BOX", "CONE", "CARTON", "DRUM", "PCS"];

export type StoreSummary = { section: StoreSection; prefix: string; items: number; balanceKg: number; balanceCount: number; value?: number };

export type StoreItem = {
  id: string;
  code: string;
  section: StoreSection;
  warehouseId: string | null;
  name: string;
  unit: string;
  weightKg: number;
  count: number;
  balanceKg: number;
  balanceCount: number;
  status: "IN_STOCK" | "PARTLY" | "OUT";
  notes: string | null;
  createdAt: string;
  /** The date on the challan it came in on, and who from. */
  receivedAt: string;
  receivedFrom: string | null;
  receivedChallan: { id: string; challanNo: string } | null;
  /** Admins only. */
  rate?: number | null;
  rateOn?: RateOn;
  value?: number | null;
};

/** A fabric line's story, on grey / finished fabric challans: the yarn (party, DC no, count), fabric names, specs, colours. */
export type LineFabric = {
  yarns: Array<{ code: string; count: string; party: string | null; dcNo: string | null }>;
  fabricNames: string[];
  gauge: string | null;
  dia: string | null;
  gsm: string | null;
  loopLength: string | null;
  colours: string[];
};
export type ChallanLine = { id: string; itemId: string; code: string; name: string; unit: string; weightKg: number; count: number; rate?: number | null; rateOn?: RateOn; amount?: number | null; fabric?: LineFabric | null };

export type StoreChallan = {
  id: string;
  challanNo: string;
  kind: ChallanKind;
  section: StoreSection;
  warehouse: StoreWarehouse | null;
  date: string;
  party: string;
  partyRef: string | null;
  vehicleNo: string | null;
  notes: string | null;
  /** Made by another page (knitting, a dyeing lot); null when made in the warehouse. */
  source?: string | null;
  createdAt: string;
  lines: ChallanLine[];
  totalKg: number;
  totalCount: number;
  totalAmount?: number;
  company?: ChallanCompany;
  /** The party in full from Parties (one challan only): `lines` as printed under its name. */
  partyDetails?: { code: string; gst: string | null; address: string | null; city: string | null; state: string | null; lines: string[] } | null;
};

/** The warehouse a challan or item is in. */
export type StoreWarehouse = { id: string; code: string; name: string; location: string | null };

export type TrackedItem = StoreItem & {
  warehouse: StoreWarehouse | null;
  history: Array<{ challanId: string; challanNo: string; kind: ChallanKind; date: string; party: string; partyRef: string | null; vehicleNo: string | null; weightKg: number; count: number; amount?: number | null }>;
};

/** `parties`: active parties plus names used on earlier challans; `partyList`: just the parties. */
export type Directory = {
  names: Record<StoreSection, string[]>;
  parties: string[];
  /** Just the parties in the Parties master. */
  partyList?: string[];
  units: string[];
  /** The yarn count master (Settings → Yarn counts). */
  counts?: string[];
};

export const STATUS_LABEL: Record<StoreItem["status"], string> = { IN_STOCK: "In stock", PARTLY: "Part delivered", OUT: "Delivered" };
export const STATUS_TONE: Record<StoreItem["status"], "success" | "warning" | "default"> = { IN_STOCK: "success", PARTLY: "warning", OUT: "default" };
export const KIND_LABEL: Record<ChallanKind, string> = { RECEIVED: "Received challan", DELIVERY: "Delivery challan" };

/** "12 BAGS", "1 ROLL". */
export const countText = (count: number, unit: string) => `${count} ${unit}${count === 1 || /S$/.test(unit) ? "" : "S"}`;
export const trackHref = (code: string) => `/warehouses/track?code=${encodeURIComponent(code)}`;
