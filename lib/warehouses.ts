import { useEffect } from "react";
import type { Warehouse } from "@/lib/types";
import { unitQty } from "@/lib/utils";

/** The default warehouse of a list (set by admins on the Warehouse page), else its first active one. */
export const defaultWarehouse = <W extends Pick<Warehouse, "id" | "active" | "isDefault">>(list: readonly W[] | undefined): W | undefined =>
  list?.find((w) => w.isDefault && w.active !== false) ?? list?.find((w) => w.active !== false) ?? list?.[0];
/** Its id, or "" for a form field. */
export const defaultWarehouseId = (list: ReadonlyArray<Pick<Warehouse, "id" | "active" | "isDefault">> | undefined) => defaultWarehouse(list)?.id ?? "";

/** Puts the default warehouse into an empty warehouse field once the list has loaded (and again if it is emptied). */
export function useDefaultWarehouse(list: ReadonlyArray<Pick<Warehouse, "id" | "active" | "isDefault">> | undefined, value: string, set: (id: string) => void) {
  const id = defaultWarehouseId(list);
  useEffect(() => {
    if (!value && id) set(id);
    // `set` is a fresh closure each render; only the value and the default matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, id]);
}

/** A warehouse with the stock it holds now, from `/masters/warehouses/summary`. */
export type WarehouseSummary = {
  id: string;
  code: string;
  name: string;
  location: string | null;
  active: boolean;
  isDefault: boolean;
  /** Net stock per unit, e.g. { KG: 1250.5 }. */
  totals: Record<string, number>;
  /** The same per material, e.g. { YARN: { KG: 2000 } }. */
  byCategory: Record<string, Record<string, number>>;
  itemCount: number;
  /** Open purchase orders being delivered here. */
  incomingOrders: number;
  /** Stock in its stores now (yarn, grey fabric, finished fabric, materials), by store. */
  stores: Array<{ section: string; items: number; kg: number; count: number }>;
  /** Codes in stock across its stores, and their KG. */
  storeItems: number;
  storeKg: number;
  /** Has stock movements or receipts, so it can only be deactivated, not deleted. */
  used: boolean;
};

/** Each material's colour, the same on every warehouse view (tiles, stock bars, the picker and the list). */
export const MATERIAL_COLORS: Record<string, string> = {
  YARN: "#059669",
  GREY_FABRIC: "#64748b",
  DYED_FABRIC: "#2563eb",
  FINISHED_FABRIC: "#d97706",
  RAW_MATERIAL: "#0d9488",
  CHEMICAL: "#7c3aed",
  PACKING: "#be185d",
};
export const materialColor = (category: string) => MATERIAL_COLORS[category] ?? "#94a3b8";
/** KG held (only positive KG: cones, bags and other units can't be added to it). */
export const kgHeld = (totals: Record<string, number>) => Object.entries(totals).reduce((sum, [unit, value]) => sum + (unit.toUpperCase() === "KG" && value > 0 ? value : 0), 0);

/** "1,250kg 500g", "40.000 CONE". */
export const quantity = (value: number, unit: string) => unitQty(value, unit);

/** "1,250kg 500g · 40.000 CONE", or "Empty". */
export const stockText = (w: Pick<WarehouseSummary, "totals">) =>
  Object.entries(w.totals).map(([unit, value]) => quantity(value, unit)).join(" · ") || "Empty";
