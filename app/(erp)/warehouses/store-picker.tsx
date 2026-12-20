"use client";

import { cn } from "@/lib/utils";
import { STORES, type StoreSection } from "./store";

/** The four stores as big tiles, one picked. */
export function StorePicker({ value, onChange }: { value: StoreSection; onChange: (next: StoreSection) => void }) {
  return (
    <div className="wh2-picker" role="radiogroup" aria-label="Store">
      {STORES.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={value === s.id} className={cn("wh2-picker__opt", s.tone)} onClick={() => onChange(s.id)}>
          <s.icon size={18} />
          <b>{s.label}</b>
          <small>{s.prefix} codes</small>
        </button>
      ))}
    </div>
  );
}
