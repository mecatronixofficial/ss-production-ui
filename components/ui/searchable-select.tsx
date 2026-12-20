"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";

type SearchableSelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  className?: string;
  /** An "+ Add new …" at the foot of the list: `onGo` gets what was typed, to open the page that adds it. */
  addNew?: { label: string; onGo: (typed: string) => void };
};

export function SearchableSelect({ value, onChange, options, placeholder, className, addNew }: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => { setQuery(value); }, [value]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? options.filter((option) => option.toLowerCase().includes(q)) : options;
    return list.slice(0, 30);
  }, [options, query]);

  const exactMatch = options.some((option) => option.toLowerCase() === query.trim().toLowerCase());

  const select = (next: string) => {
    onChange(next);
    setQuery(next);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          className="erp-input pl-8 pr-8"
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          onFocus={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); onChange(event.target.value); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            if (event.key === "Enter") { event.preventDefault(); setOpen(false); }
          }}
        />
        <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
      </div>
      {open && (
        <div id={listId} role="listbox" className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
          {filtered.length === 0 && !query.trim() && (
            <p className="px-3 py-2 text-xs text-gray-400">Start typing to search or add a new name</p>
          )}
          {filtered.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={option.toLowerCase() === value.trim().toLowerCase()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(option)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50",
                option.toLowerCase() === value.trim().toLowerCase() && "bg-emerald-50 text-emerald-800",
              )}
            >
              <span className="truncate">{option}</span>
              {option.toLowerCase() === value.trim().toLowerCase() && <Check size={14} className="shrink-0" />}
            </button>
          ))}
          {query.trim() && !exactMatch && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(query.trim())}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              <Plus size={14} /> Add &quot;{query.trim()}&quot; as new
            </button>
          )}
          {addNew && (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setOpen(false);
                addNew.onGo(exactMatch ? "" : query.trim());
              }}
              className="sticky bottom-0 mt-1 flex w-full items-center gap-2 rounded-lg border-t border-gray-100 bg-white px-3 py-2 text-left text-sm font-semibold text-[#1b3c55] hover:bg-[#eef4f8]"
            >
              <Plus size={14} /> {addNew.label}
              <ArrowRight size={13} className="ml-auto text-gray-400" aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * For a dialog's `onEscapeKeyDown`: Escape in an open dropdown (this one, or any combobox) closes only the dropdown,
 * not the dialog around it.
 */
export function keepDialogForOpenDropdown(event: KeyboardEvent) {
  if (event.target instanceof Element && event.target.closest('[aria-expanded="true"]')) event.preventDefault();
}
