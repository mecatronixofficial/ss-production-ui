"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, MapPin, Pencil, Plus, Power, Search, Star, Trash2, Warehouse as WarehouseIcon, X } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { useApiAction } from "@/lib/use-api-action";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, kg } from "@/lib/utils";
import type { WarehouseSummary } from "@/lib/warehouses";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { STORES } from "./store";

type Form = { code: string; name: string; location: string; isDefault: boolean };
const blank: Form = { code: "", name: "", location: "", isDefault: false };
/** Same rule as the API: letters, numbers and dashes, up to 30. */
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,29}$/;
/** With more warehouses than this, the list gets a search box. */
const SEARCH_FROM = 5;

/**
 * Admins: every warehouse as a card with what its stores hold, to add, edit (in place), deactivate or delete, and to
 * pick the default one: the warehouse the Warehouse page opens on and other pages' forms pick unless another is chosen.
 */
export function WarehousesDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const summary = useApiQuery<WarehouseSummary[]>("/masters/warehouses/summary");
  /** "new", a warehouse id being edited, or null. */
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [problem, setProblem] = useState("");
  const [find, setFind] = useState("");
  const { run, busy } = useApiAction();

  const list = summary.data;
  const openForm = (target: WarehouseSummary | "new") => {
    setProblem("");
    setEditing(target === "new" ? "new" : target.id);
    setForm(target === "new" ? { ...blank, isDefault: !list?.length } : { code: target.code, name: target.name, location: target.location ?? "", isDefault: target.isDefault });
  };
  const closeForm = () => {
    setEditing(null);
    setProblem("");
  };
  const changed = () => {
    void summary.reload();
    onChanged();
  };

  const save = async () => {
    const code = form.code.trim();
    const isNew = editing === "new";
    const target = list?.find((w) => w.id === editing);
    const check =
      !code || !form.name.trim() ? "Code and name are required." :
      isNew && !CODE_PATTERN.test(code) ? "Code can use letters, numbers and dashes only (max 30), e.g. WH-2." :
      isNew && list?.some((w) => w.code.toUpperCase() === code) ? `${code} already exists.` :
      "";
    if (check) return setProblem(check);
    setProblem("");
    const ok = await run(async () => {
      if (isNew) {
        await api("/masters/warehouses", { method: "POST", body: JSON.stringify({ code, name: form.name.trim(), location: form.location.trim() || undefined, isDefault: form.isDefault || undefined }) });
        return;
      }
      if (!target) return;
      const location = form.location.trim() || null;
      if (form.name.trim() !== target.name || location !== (target.location ?? null)) {
        await api(`/masters/warehouses/${target.id}`, { method: "PATCH", body: JSON.stringify({ name: form.name.trim(), location }) });
      }
      if (form.isDefault && !target.isDefault) await api(`/masters/warehouses/${target.id}/default`, { method: "POST" });
    }, isNew ? `Warehouse ${code} added.` : `${code} saved.`);
    if (ok) {
      closeForm();
      changed();
    }
  };

  const makeDefault = async (w: WarehouseSummary) => {
    if (await run(() => api(`/masters/warehouses/${w.id}/default`, { method: "POST" }), `${w.code} is now the default warehouse.`)) changed();
  };

  const toggle = async (w: WarehouseSummary) => {
    const activate = !w.active;
    const ok = await confirmDialog({
      title: activate ? `Reactivate ${w.code}?` : `Deactivate ${w.code}?`,
      description: activate
        ? "It can take material again."
        : "It stays in the list with its history, but can't take new material. A warehouse that still holds stock can't be deactivated.",
      confirmLabel: activate ? "Reactivate" : "Deactivate",
      tone: activate ? undefined : "danger",
    });
    if (ok && (await run(() => api(`/masters/warehouses/${w.id}`, { method: "PATCH", body: JSON.stringify({ active: activate }) }), `${w.code} ${activate ? "reactivated" : "deactivated"}.`))) changed();
  };

  const remove = async (w: WarehouseSummary) => {
    const ok = await confirmDialog({ title: `Delete ${w.code}?`, description: "It has never held stock, so it's removed completely.", confirmLabel: "Delete", tone: "danger" });
    if (ok && (await run(() => api(`/masters/warehouses/${w.id}`, { method: "DELETE" }), `${w.code} deleted.`))) changed();
  };

  const q = find.trim().toUpperCase();
  const shown = (list ?? []).filter((w) => !q || [w.code, w.name, w.location].some((v) => v?.toUpperCase().includes(q)));
  const active = list?.filter((w) => w.active).length ?? 0;
  const fallback = list?.find((w) => w.isDefault);

  const formCard = (target?: WarehouseSummary) => (
    <form
      noValidate
      className="whs-card is-editing"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="whs-card__title">{target ? <><Pencil size={14} /> Edit {target.code}</> : <><Plus size={15} /> New warehouse</>}</p>
      <div className="grid gap-2.5 sm:grid-cols-[minmax(0,.7fr)_minmax(0,1fr)]">
        <Field label="Code *" hint={target ? "Can’t be changed" : "e.g. WH-2"}>
          <Input value={form.code} disabled={!!target} maxLength={30} className="uppercase" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s/g, "") })} autoFocus={!target} />
        </Field>
        <Field label="Name *">
          <Input value={form.name} maxLength={80} placeholder="Main godown" onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus={!!target} />
        </Field>
      </div>
      <Field label="Location" hint="Optional">
        <Input value={form.location} maxLength={120} placeholder="Building, floor or address" onChange={(e) => setForm({ ...form, location: e.target.value })} />
      </Field>
      {target?.isDefault ? (
        <p className="whs-note"><Star size={13} /> This is the default warehouse. To change it, make another one the default.</p>
      ) : target && !target.active ? (
        <p className="whs-note">Reactivate it to make it the default.</p>
      ) : (
        <label className="whs-check">
          <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
          <span><b>Make it the default warehouse</b><small>Pages open on it and forms pick it{fallback && !target?.isDefault ? `, instead of ${fallback.code}` : ""}.</small></span>
        </label>
      )}
      {problem && <p className="whs-problem" role="alert">{problem}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={closeForm}>Cancel</Button>
        <Button type="submit" size="sm" disabled={busy}><Check size={15} /> {busy ? "Saving…" : target ? "Save" : "Add warehouse"}</Button>
      </div>
    </form>
  );

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content
          className="users-dialog whs-dialog"
          aria-describedby="whs-caption"
          // Escape cancels an open form first, then closes.
          onEscapeKeyDown={(event) => {
            if (editing) {
              event.preventDefault();
              closeForm();
            }
          }}
        >
          <div className="users-dialog__head">
            <div className="flex min-w-0 items-center gap-3">
              <span className="whs-head__icon"><WarehouseIcon size={18} /></span>
              <div className="min-w-0">
                <Dialog.Title className="text-base font-bold text-[#1b3c55]">Manage warehouses</Dialog.Title>
                <Dialog.Description id="whs-caption" className="text-xs text-gray-500">
                  {list ? `${active} active of ${list.length}` : "Loading…"}{fallback ? ` · default ${fallback.code}` : ""}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close className="users-dialog__close" aria-label="Close"><X size={16} /></Dialog.Close>
          </div>

          <div className="users-dialog__body whs-body">
            <div className="whs-toolbar">
              {(list?.length ?? 0) > SEARCH_FROM ? (
                <label className="whs-find">
                  <Search size={14} aria-hidden />
                  <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find by code, name or place" aria-label="Find a warehouse" />
                </label>
              ) : (
                <p className="text-xs text-gray-500">The <b>default</b> warehouse is where pages open and new entries go unless another is picked.</p>
              )}
              {editing !== "new" && <Button size="sm" disabled={busy || !list} onClick={() => openForm("new")}><Plus size={15} /> Add warehouse</Button>}
            </div>

            {editing === "new" && formCard()}

            {!list ? (
              summary.error ? <ErrorState message={summary.error} onRetry={() => void summary.reload()} /> : <Loading />
            ) : !list.length ? (
              editing !== "new" && <p className="whs-empty">No warehouses yet. Add the first one: it becomes the default.</p>
            ) : !shown.length ? (
              <p className="whs-empty">No warehouse matches. <button type="button" className="font-bold underline" onClick={() => setFind("")}>Show all</button></p>
            ) : (
              <ul className="whs-list">
                {shown.map((w) =>
                  editing === w.id ? (
                    <li key={w.id}>{formCard(w)}</li>
                  ) : (
                    <li key={w.id} className={cn("whs-card", w.isDefault && "is-default", !w.active && "is-inactive")}>
                      <div className="whs-card__top">
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <b className="whs-card__code">{w.code}</b>
                            {w.isDefault && <span className="whs-badge is-default"><Star size={11} /> Default</span>}
                            {!w.active && <span className="whs-badge">Inactive</span>}
                          </span>
                          <span className="whs-card__name">{w.name}</span>
                          {w.location && <span className="whs-card__meta"><MapPin size={12} /> {w.location}</span>}
                        </span>
                        <span className="whs-card__total">
                          <b>{w.storeItems ? kg(w.storeKg) : "Empty"}</b>
                          <small>{w.storeItems ? `${w.storeItems} code${w.storeItems === 1 ? "" : "s"} in stock` : w.used ? "Has history" : "Never used"}</small>
                        </span>
                      </div>

                      {w.storeItems > 0 && (
                        <>
                          <div className="whs-bar" aria-hidden>
                            {STORES.map((s) => {
                              const row = w.stores.find((r) => r.section === s.id);
                              return row && row.kg > 0 ? <span key={s.id} className={s.tone} style={{ flexGrow: row.kg }} /> : null;
                            })}
                          </div>
                          <div className="whs-stores">
                            {STORES.map((s) => {
                              const row = w.stores.find((r) => r.section === s.id);
                              return (
                                <span key={s.id} className={cn("whs-store", s.tone, !row && "is-empty")}>
                                  <s.icon size={12} /> {s.label} <b>{row ? kg(row.kg) : "—"}</b>
                                </span>
                              );
                            })}
                          </div>
                        </>
                      )}

                      <div className="whs-card__actions">
                        {!w.isDefault && w.active && (
                          <button type="button" className="whs-action is-star" disabled={busy || !!editing} onClick={() => void makeDefault(w)}><Star size={13} /> Make default</button>
                        )}
                        <span className="flex-1" />
                        <button type="button" className="whs-action" disabled={busy || !!editing} onClick={() => openForm(w)}><Pencil size={13} /> Edit</button>
                        {!w.isDefault && (
                          <button
                            type="button"
                            className={cn("whs-action", w.active && "is-danger")}
                            disabled={busy || !!editing || (w.active && w.storeItems > 0)}
                            title={w.active && w.storeItems > 0 ? "Deliver its stock before deactivating it" : undefined}
                            onClick={() => void toggle(w)}
                          >
                            <Power size={13} /> {w.active ? "Deactivate" : "Reactivate"}
                          </button>
                        )}
                        {!w.isDefault && !w.used && (
                          <button type="button" className="whs-action is-danger" aria-label={`Delete ${w.code}`} title="Delete" disabled={busy || !!editing} onClick={() => void remove(w)}><Trash2 size={13} /></button>
                        )}
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
