"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Download, IndianRupee, Mail, MapPin, Pencil, Phone, Plus, Power, Search, UserRound, Users } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { downloadCsv } from "@/lib/csv";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { finishAddTrip, safeReturn } from "@/lib/add-new-trip";
import { cn, money, todayInput } from "@/lib/utils";
import { MasterFormDialog } from "@/components/master-form-dialog";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DistributorDetail } from "./distributor-detail";
import { MillDetail } from "./mill-detail";
import { TextileDetail } from "./textile-detail";
import { blank, fields, toForm, validate, type Party } from "./party-form";

const ENDPOINT = "/masters/parties";

/** "Collect ₹…" when they owe you, "Pay ₹…" when you owe them. */
function balanceLine(balance: number) {
  if (Math.abs(balance) < 0.005) return { text: "Settled", className: "text-gray-400" };
  return balance > 0 ? { text: `Collect ${money(balance)}`, className: "text-amber-700" } : { text: `Pay ${money(-balance)}`, className: "text-red-700" };
}

/**
 * `/masters/parties`: every party in one list on the left; the one picked shows on the right with its sales,
 * purchases and production work. A party is one firm, whatever you do with it.
 * `?party=<id>` picks one (also `?distributor=`, `?mill=`, `?textile=` with that record's id, from older links);
 * `&edit=1` opens its Edit window; `?new=1` opens Add party (`&name=` fills in its name).
 */
export default function PartiesPage() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { data: parties, error, reload } = useApiQuery<Party[]>(ENDPOINT);
  const [filter, setFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [balanceFilter, setBalanceFilter] = useState<"all" | "collect" | "pay">("all");
  // The Add / Edit window: null when closed, `{ row: null }` to add, `{ row }` to edit.
  const [form, setForm] = useState<{ row: Party | null; name?: string } | null>(null);
  /** Where to go back to after adding (a challan's "+ Add new party"): the form there reopens with this party picked. */
  const [returnTo, setReturnTo] = useState<string | null>(null);
  // Bumped after a save so the account sections on the right load again.
  const [version, setVersion] = useState(0);

  const selected = useMemo(() => {
    if (!parties) return undefined;
    const id = params.get("party");
    if (id) return parties.find((p) => p.id === id);
    const supplier = params.get("distributor");
    if (supplier) return parties.find((p) => p.supplierId === supplier || p.millSupplierId === supplier);
    const mill = params.get("mill");
    if (mill) return parties.find((p) => p.millId === mill);
    const textile = params.get("textile");
    if (textile) return parties.find((p) => p.textileId === textile);
    return undefined;
  }, [parties, params]);
  const picking = ["party", "distributor", "mill", "textile"].some((key) => params.has(key));

  const select = (id: string) => router.replace(`${pathname}?party=${id}`, { scroll: false });
  const clearSelection = () => router.replace(pathname, { scroll: false });

  // `?edit=1` and `?new=1` (old links, the quick-create menu) open their window once the list is in.
  const handled = useRef("");
  useEffect(() => {
    if (!parties) return;
    const edit = params.get("edit") === "1";
    const add = params.get("new");
    if (!edit && !add) return;
    const marker = params.toString();
    if (handled.current === marker) return;
    handled.current = marker;
    if (edit && selected) setForm({ row: selected });
    // `&name=` (from a dropdown's "Add new party") fills in the name typed there.
    else if (add) {
      setForm({ row: null, name: params.get("name")?.trim() || undefined });
      setReturnTo(safeReturn(params.get("return")));
    }
    router.replace(selected ? `${pathname}?party=${selected.id}` : pathname, { scroll: false });
  }, [parties, params, selected, pathname, router]);

  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (parties ?? []).filter((p) => {
      if (statusFilter !== "all" && p.active !== (statusFilter === "active")) return false;
      if (balanceFilter === "collect" && p.balance <= 0.005) return false;
      if (balanceFilter === "pay" && p.balance >= -0.005) return false;
      const text = `${p.name} ${p.code} ${p.gst ?? ""} ${p.mobile ?? ""} ${p.alternateMobile ?? ""} ${p.contactPerson ?? ""} ${p.city ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [parties, filter, statusFilter, balanceFilter]);

  if (!parties) return error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />;

  const toCollect = parties.reduce((sum, p) => sum + Math.max(0, p.balance), 0);
  const toPay = parties.reduce((sum, p) => sum + Math.max(0, -p.balance), 0);

  const exportShown = () =>
    downloadCsv(
      `parties-${todayInput()}.csv`,
      ["Code", "Party", "Contact person", "Mobile", "Alternate mobile", "Email", "GSTIN", "Address", "City", "State", "Payment terms", "To collect (sales)", "To pay (purchases)", "Net balance", "Status"],
      shown.map((p) => [p.code, p.name, p.contactPerson, p.mobile, p.alternateMobile, p.email, p.gst, p.address, p.city, p.state, p.paymentTerms, p.receivable.toFixed(2), p.payable.toFixed(2), p.balance.toFixed(2), p.active ? "Active" : "Inactive"]),
    );

  const toggleActive = async (p: Party) => {
    const activate = !p.active;
    const ok = await confirmDialog({
      title: activate ? `Mark “${p.name}” active?` : `Mark “${p.name}” inactive?`,
      description: activate
        ? "It can be picked again for purchases, production and sales."
        : "It stays in the list with its code and history, and can be made active again at any time. It can’t be picked for new purchases, production or sales while inactive.",
      confirmLabel: activate ? "Mark active" : "Mark inactive",
      tone: activate ? undefined : "danger",
    });
    if (!ok) return;
    try {
      await api(`${ENDPOINT}/${p.id}`, { method: "PATCH", body: JSON.stringify({ active: activate }) });
      toast.success(`${p.name} marked ${activate ? "active" : "inactive"}.`);
      await reload();
      setVersion((v) => v + 1);
    } catch {
      // api() has already shown the error.
    }
  };

  return (
    <div className="parties-page grid items-start gap-4 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
      {/* Left: every party. Hidden on small screens while one is open. */}
      <aside className={cn("parties-list", picking && "max-lg:hidden")} aria-label="Parties">
        <div className="parties-list__head">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#1b3c55]">Parties</h2>
            <p className="text-xs text-gray-500">
              {parties.length} parties · {parties.filter((p) => p.active).length} active
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={exportShown} disabled={!shown.length} title="Download the parties shown" aria-label="Export">
              <Download size={14} />
            </Button>
            <Button size="sm" onClick={() => setForm({ row: null })}>
              <Plus size={15} /> Add party
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 px-3 pb-2 text-xs">
          <button type="button" className={cn("rounded-lg bg-amber-50 px-2.5 py-1.5 text-left", balanceFilter === "collect" && "ring-2 ring-amber-400")} onClick={() => setBalanceFilter((f) => (f === "collect" ? "all" : "collect"))} title="Show only parties who owe you">
            <span className="block text-gray-500">To collect</span>
            <b className="text-amber-700">{money(toCollect)}</b>
          </button>
          <button type="button" className={cn("rounded-lg bg-red-50 px-2.5 py-1.5 text-left", balanceFilter === "pay" && "ring-2 ring-red-300")} onClick={() => setBalanceFilter((f) => (f === "pay" ? "all" : "pay"))} title="Show only parties you owe">
            <span className="block text-gray-500">To pay</span>
            <b className="text-red-700">{money(toPay)}</b>
          </button>
        </div>

        <div className="flex gap-2 px-3 pb-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={15} aria-hidden />
            <Input className="pl-8" placeholder="Search name, code, GSTIN, mobile..." aria-label="Search parties" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <select className="erp-input w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="Filter by status">
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <ul className="parties-list__items">
          {shown.map((p) => {
            const line = balanceLine(p.balance);
            const isSelected = p.id === selected?.id;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={cn("parties-list__item", isSelected && "is-selected", !p.active && "opacity-60")}
                  onClick={() => select(p.id)}
                  aria-current={isSelected ? "true" : undefined}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-[#1b3c55]">{p.name}</span>
                    <span className="block truncate text-xs text-gray-500">
                      <span className="font-mono">{p.code}</span>
                      {[p.city, p.mobile].filter(Boolean).map((part) => ` · ${part}`).join("")}
                      {!p.active && " · inactive"}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-right text-xs font-semibold", line.className)}>{line.text}</span>
                </button>
              </li>
            );
          })}
          {!shown.length && (
            <li className="px-4 py-10 text-center text-sm text-gray-500">
              {parties.length ? "No party matches the search or filters." : "No parties yet. Use “Add party” to create the first one."}
            </li>
          )}
        </ul>
      </aside>

      {/* Right: the party picked. */}
      <section className={cn("min-w-0 space-y-4", !picking && "max-lg:hidden")} aria-label="Party details">
        {picking && (
          <button type="button" className="purchases-back-link lg:hidden" onClick={clearSelection}>
            <ArrowLeft size={15} /> All parties
          </button>
        )}
        {selected ? (
          <PartyAccount
            key={`${selected.id}-${version}`}
            party={selected}
            onEdit={() => setForm({ row: selected })}
            onToggleActive={() => void toggleActive(selected)}
          />
        ) : (
          <div className="parties-empty">
            <Users size={28} aria-hidden />
            <p className="font-semibold text-[#1b3c55]">{picking ? "That party wasn’t found" : "Pick a party on the left"}</p>
            <p className="text-sm text-gray-500">Its details, balance, sales, purchases and production work show here.</p>
          </div>
        )}
      </section>

      {form && (
        <MasterFormDialog<Party, typeof blank>
          prefix="suppliers"
          entity="Party"
          endpoint={ENDPOINT}
          fields={fields}
          blank={form.name ? { ...blank, name: form.name } : blank}
          toForm={toForm}
          validate={validate}
          describe={(row) => row.name}
          editing={form.row}
          rows={parties}
          icon={UserRound}
          caption="Enter the party once: you can buy from them, sell to them and send them production work."
          onClose={() => {
            setForm(null);
            if (returnTo) finishAddTrip(router, returnTo, null);
          }}
          onSaved={async (id) => {
            setForm(null);
            if (returnTo) {
              const added = id ? (await api<Party[]>(ENDPOINT).catch(() => [] as Party[])).find((p) => p.id === id)?.name : undefined;
              return finishAddTrip(router, returnTo, added ?? form.name ?? null);
            }
            void reload();
            setVersion((v) => v + 1);
            if (id) select(id);
          }}
        />
      )}
    </div>
  );
}

/** The party's header (details and net balance), then its sales, purchases and production work. */
function PartyAccount({ party: p, onEdit, onToggleActive }: { party: Party; onEdit: () => void; onToggleActive: () => void }) {
  const line = balanceLine(p.balance);
  const place = [p.city, p.state].filter(Boolean).join(", ");
  const overLimit = p.creditLimit !== null && p.creditLimit > 0 && p.receivable > p.creditLimit + 0.005;
  return (
    <>
      <div className="party-card">
        <div className="flex flex-wrap items-start gap-3">
          <span className="warehouses-page-icon"><UserRound size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 text-xl font-bold text-[#1b3c55]">
              {p.name}
              <span className="font-mono text-sm font-semibold text-gray-500">{p.code}</span>
              <Badge tone={p.active ? "success" : "warning"}>{p.active ? "Active" : "Inactive"}</Badge>
            </h2>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
              {p.contactPerson && <span className="inline-flex items-center gap-1"><UserRound size={12} /> {p.contactPerson}</span>}
              {p.mobile && <a href={`tel:${p.mobile}`} className="inline-flex items-center gap-1 hover:underline"><Phone size={12} /> {p.mobile}</a>}
              {p.alternateMobile && <a href={`tel:${p.alternateMobile}`} className="inline-flex items-center gap-1 hover:underline"><Phone size={12} /> {p.alternateMobile}</a>}
              {p.email && <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1 hover:underline"><Mail size={12} /> {p.email}</a>}
              {place && <span className="inline-flex items-center gap-1"><MapPin size={12} /> {place}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={onEdit}><Pencil size={15} /> Edit</Button>
            <Button variant="outline" onClick={onToggleActive}><Power size={15} /> {p.active ? "Deactivate" : "Activate"}</Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)]">
          <div className={cn("party-card__balance", p.balance > 0.005 && "is-collect", p.balance < -0.005 && "is-pay")}>
            <p className="text-xs font-semibold uppercase tracking-wide opacity-80"><IndianRupee size={12} className="mr-1 inline" aria-hidden />Net balance</p>
            <p className="text-2xl font-bold">{line.text}</p>
            <p className="text-xs opacity-80">They owe {money(p.receivable)} on sales · you owe {money(p.payable)} on purchases</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div><dt className="erp-label">GSTIN</dt><dd className="font-mono font-medium text-gray-800">{p.gst ?? "—"}</dd></div>
            <div><dt className="erp-label">Payment terms</dt><dd className="font-medium text-gray-800">{p.paymentTerms ?? "—"}</dd></div>
            <div><dt className="erp-label">Credit limit</dt><dd className="font-medium text-gray-800">{p.creditLimit ? money(p.creditLimit) : "Not set"}</dd></div>
            <div><dt className="erp-label">Opening balance</dt><dd className="font-medium text-gray-800">{p.openingBalance ? balanceLine(p.openingBalance).text : "—"}</dd></div>
            <div className="col-span-2"><dt className="erp-label">Address</dt><dd className="whitespace-pre-line text-gray-800">{p.address || "—"}</dd></div>
            {p.notes && <div className="col-span-2"><dt className="erp-label">Notes</dt><dd className="whitespace-pre-line text-gray-800">{p.notes}</dd></div>}
          </dl>
        </div>
        {!p.active && <p className="warehouses-inactive-note mt-3">This party is inactive: it can&apos;t be picked for new purchases, production or sales. Its history stays below.</p>}
        {overLimit && <p className="warehouses-inactive-note mt-3"><AlertTriangle size={15} className="shrink-0" /> {money(p.receivable)} is due on sales, over the credit limit of {money(p.creditLimit)}.</p>}
      </div>

      {p.textileId && <TextileDetail id={p.textileId} title="Sales" />}
      {p.supplierId && <DistributorDetail id={p.supplierId} title="Purchases" />}
      {p.millSupplierId && <DistributorDetail id={p.millSupplierId} title="Purchases from the mill (before it became a party)" />}
      {p.millId && <MillDetail id={p.millId} title="Production work" />}
    </>
  );
}
