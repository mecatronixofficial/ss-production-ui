import { GSTIN_PATTERN, INDIAN_STATES, stateForGstin } from "@/lib/india";
import type { MasterField, MasterProblem } from "@/components/master-form-dialog";

/**
 * A party (as `/masters/parties` returns it): one firm you buy from, sell to and give job work to. The server keeps
 * its purchase (distributor), mill and sales (textile) records in step; their ids open each part of its account.
 */
export type Party = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  email: string | null;
  gst: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  paymentTerms: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
  supplierId: string | null;
  /** Purchases made from its mill before it became a party. */
  millSupplierId: string | null;
  millId: string | null;
  textileId: string | null;
  creditLimit: number | null;
  /** Plus: they owed you at the start; minus: you owed them. */
  openingBalance: number;
  /** You owe them, on purchases. */
  payable: number;
  /** They owe you, on sales. */
  receivable: number;
  /** receivable − payable. Plus: collect; minus: pay. */
  balance: number;
  openPurchaseOrders: number;
  chequesPending: number;
  lastSaleAt: string | null;
  lastOrderDate: string | null;
};

const TERMS = ["Advance", "Immediate", "7 Days", "15 Days", "30 Days", "45 Days", "60 Days", "90 Days"] as const;

export const blank = {
  name: "",
  contactPerson: "",
  mobile: "",
  alternateMobile: "",
  email: "",
  gst: "",
  address: "",
  city: "",
  state: "Tamil Nadu",
  paymentTerms: "30 Days",
  creditLimit: "",
  openingBalance: "",
  notes: "",
};
export type Form = typeof blank;

export const fields: MasterField<Form>[] = [
  { key: "name", label: "Party name", required: true, wide: true, maxLength: 160, placeholder: "e.g. Sri Murugan Textiles", section: "Party" },
  { key: "contactPerson", label: "Contact person", maxLength: 120, section: "Contact" },
  { key: "mobile", label: "Mobile", type: "tel", placeholder: "98765 43210", maxLength: 30, section: "Contact" },
  { key: "alternateMobile", label: "Alternate mobile", type: "tel", hint: "Optional", maxLength: 30, section: "Contact" },
  { key: "email", label: "Email", type: "email", maxLength: 160, section: "Contact" },
  { key: "address", label: "Address", wide: true, maxLength: 500, section: "Address & billing" },
  { key: "city", label: "City / town", maxLength: 80, section: "Address & billing" },
  { key: "state", label: "State", type: "select", options: INDIAN_STATES.map((s) => s.name), section: "Address & billing" },
  {
    key: "gst",
    label: "GSTIN",
    placeholder: "33ABCDE1234F1Z5",
    hint: "Fills the state",
    maxLength: 15,
    uppercase: true,
    section: "Address & billing",
    fills: (gst) => (GSTIN_PATTERN.test(gst) ? { state: stateForGstin(gst) ?? "" } : undefined),
  },
  { key: "paymentTerms", label: "Payment terms", type: "select", options: TERMS, section: "Address & billing" },
  { key: "openingBalance", label: "Opening balance (₹)", type: "number", placeholder: "0.00", hint: "+ they owe you, − you owe them", section: "Money" },
  { key: "creditLimit", label: "Credit limit (₹)", type: "number", placeholder: "0.00", hint: "Optional", section: "Money" },
  { key: "notes", label: "Notes", wide: true, hint: "Optional", maxLength: 500, section: "Money" },
];

const PHONE = /^\+?[0-9][0-9 ()-]{5,19}$/;
const decimals = (value: string) => (value.split(".")[1] ?? "").length;
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Mirrors the API (PartyDto, one party per name) so problems show on the field before saving. */
export function validate(f: Form, { rows, editingId }: { rows: Party[]; editingId: string | null }): MasterProblem<Form> {
  const same = rows.find((row) => row.id !== editingId && nameKey(row.name) === nameKey(f.name));
  if (same) return { key: "name", text: `${same.code} · ${same.name} already has this name${same.active ? "" : " (inactive)"}.` };
  if (f.mobile.trim() && !PHONE.test(f.mobile.trim())) return { key: "mobile", text: "Enter a valid phone number, e.g. 98765 43210." };
  if (f.alternateMobile.trim() && !PHONE.test(f.alternateMobile.trim())) return { key: "alternateMobile", text: "Enter a valid phone number." };
  if (f.gst.trim() && !GSTIN_PATTERN.test(f.gst.trim())) return { key: "gst", text: "Enter a valid 15-character GSTIN, e.g. 33ABCDE1234F1Z5." };
  for (const key of ["creditLimit", "openingBalance"] as const) {
    const value = f[key].trim();
    if (value && Math.abs(Number(value)) > 1e11) return { key, text: "The amount is too large." };
    if (value && decimals(value) > 2) return { key, text: "Amounts can have at most 2 decimals." };
  }
  if (f.creditLimit.trim() && Number(f.creditLimit) < 0) return { key: "creditLimit", text: "Credit limit can't be negative." };
  return null;
}

const s = (value: unknown) => (value == null ? "" : String(value));

export const toForm = (row: Party): Form => ({
  name: row.name,
  contactPerson: s(row.contactPerson),
  mobile: s(row.mobile),
  alternateMobile: s(row.alternateMobile),
  email: s(row.email),
  gst: s(row.gst),
  address: s(row.address),
  city: s(row.city),
  state: s(row.state),
  paymentTerms: s(row.paymentTerms),
  creditLimit: row.creditLimit ? String(row.creditLimit) : "",
  openingBalance: row.openingBalance ? String(row.openingBalance) : "",
  notes: s(row.notes),
});
