"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check, Disc3, Eye, EyeOff, Layers, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { finishAddTrip, safeReturn } from "@/lib/add-new-trip";
import { confirmDialog } from "@/lib/confirm-store";
import { toast } from "@/lib/toast-store";
import { useApiQuery } from "@/lib/use-api-query";
import { cn, errorMessage, kg } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";

/** A name in one of the masters, with how much it has been used. */
type Entry = { id: string; name: string; active: boolean; lines?: number; receivedKg?: number; batches?: number };
type Kind = "fabric" | "count";

const KINDS: Record<Kind, { label: string; one: string; endpoint: string; icon: typeof Layers; placeholder: string; upper: boolean; caption: string; used: (e: Entry) => number; usage: (e: Entry) => string }> = {
  fabric: {
    label: "Fabric names",
    one: "fabric name",
    endpoint: "/inventory/fabric-names",
    icon: Layers,
    placeholder: "New fabric name, e.g. Single jersey",
    upper: false,
    caption: "Offered as the fabric type when knitting is started. A name typed there that is not here is added on save.",
    used: (e) => e.batches ?? 0,
    usage: (e) => (e.batches ? `used ${e.batches} time${e.batches === 1 ? "" : "s"} in knitting` : "Not used yet"),
  },
  count: {
    label: "Yarn counts",
    one: "count",
    endpoint: "/inventory/yarn-receipts/counts",
    icon: Disc3,
    placeholder: "New count, e.g. 30'S COMBED",
    upper: true,
    caption: "Offered when yarn is received. A count typed there that is not here is added on save.",
    used: (e) => e.lines ?? 0,
    usage: (e) => (e.lines ? `${kg(e.receivedKg ?? 0)} · ${e.lines} received` : "Not received yet"),
  },
};

/**
 * Settings → Fabric names & yarn counts: the two lists the forms offer. Add a name, correct its spelling, hide one no
 * longer used, or delete one never used. `?count=` / `?fabric=` (a form's "+ Add new") opens its tab with the name
 * filled in, and `&return=` goes back to that form once it is added.
 */
export function NamesCard() {
  const params = useSearchParams();
  const router = useRouter();
  const askedCount = params.get("count");
  const askedFabric = params.get("fabric");
  const [kind, setKind] = useState<Kind>(askedFabric !== null ? "fabric" : askedCount !== null ? "count" : "fabric");
  /** Where to go back to (a form's "+ Add new"): it reopens with the name just added picked. */
  const [returnTo] = useState(() => safeReturn(params.get("return")));
  const cardRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLInputElement>(null);

  const fabrics = useApiQuery<Entry[]>(KINDS.fabric.endpoint);
  const counts = useApiQuery<Entry[]>(KINDS.count.endpoint);
  const query = kind === "fabric" ? fabrics : counts;
  const k = KINDS[kind];

  const [name, setName] = useState("");
  const [find, setFind] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const asked = (askedFabric ?? askedCount ?? "").trim();
    if (!asked && !returnTo) return;
    setName(askedFabric !== null ? asked : asked.toUpperCase());
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    addRef.current?.focus();
  }, [askedFabric, askedCount, returnTo]);

  const pick = (next: Kind) => {
    if (next === kind) return;
    setKind(next);
    setName("");
    setFind("");
    setEditing(null);
    setProblem("");
    setShowHidden(false);
  };

  const all = useMemo(() => query.data ?? [], [query.data]);
  const clash = name.trim() && all.find((e) => e.active && e.name.replace(/\s/g, "").toLowerCase() === name.trim().replace(/\s/g, "").toLowerCase());
  const q = find.trim().toLowerCase();
  const shown = all.filter((e) => (showHidden || e.active) && (!q || e.name.toLowerCase().includes(q)));
  const hidden = all.filter((e) => !e.active).length;
  const total = (list?: Entry[]) => (list ? list.filter((e) => e.active).length : null);

  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
      toast.success(done, k.label);
      await query.reload();
      return true;
    } catch (e) {
      setProblem(errorMessage(e, `Could not save the ${k.one}`));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = k.upper ? name.trim().toUpperCase() : name.trim().replace(/\s+/g, " ");
    if (!value || clash || busy) return;
    let saved: Entry | null = null;
    const ok = await act(async () => {
      saved = await api<Entry>(k.endpoint, { method: "POST", body: JSON.stringify({ name: value }) });
    }, `${value} added.`);
    if (!ok) return;
    setName("");
    if (returnTo) finishAddTrip(router, returnTo, (saved as Entry | null)?.name ?? value);
  };
  const rename = async () => {
    if (!editing || busy) return;
    const value = k.upper ? editing.name.trim().toUpperCase() : editing.name.trim().replace(/\s+/g, " ");
    const current = all.find((e) => e.id === editing.id);
    if (!value || value === current?.name) return setEditing(null);
    if (await act(() => api(`${k.endpoint}/${editing.id}`, { method: "PATCH", body: JSON.stringify({ name: value }) }), `Renamed to ${value}.`)) setEditing(null);
  };
  const toggle = (e: Entry) =>
    void act(() => api(`${k.endpoint}/${e.id}`, { method: "PATCH", body: JSON.stringify({ active: !e.active }) }), e.active ? `${e.name} hidden from the forms.` : `${e.name} shown again.`);
  const remove = async (e: Entry) => {
    const ok = await confirmDialog({ title: `Delete ${e.name}?`, description: `It is taken off the ${k.label.toLowerCase()} list for good.`, confirmLabel: "Delete", tone: "danger" });
    if (ok) await act(() => api(`${k.endpoint}/${e.id}`, { method: "DELETE" }), `${e.name} deleted.`);
  };

  return (
    <div ref={cardRef} id="names" className="scroll-mt-4">
      <Card className="settings-card">
        <CardContent className="p-0">
          <section className="settings-section yc">
            <div className="settings-section__head">
              <span className="settings-section__icon"><k.icon size={15} /></span>
              <div className="min-w-0 flex-1">
                <h3 className="settings-section__title">Fabric names &amp; yarn counts</h3>
                <p className="settings-section__caption">{k.caption}</p>
              </div>
            </div>

            <div className="yc__tabs" role="tablist" aria-label="List">
              {(Object.keys(KINDS) as Kind[]).map((id) => {
                const n = total(id === "fabric" ? fabrics.data : counts.data);
                const Icon = KINDS[id].icon;
                return (
                  <button key={id} type="button" role="tab" aria-selected={kind === id} onClick={() => pick(id)}>
                    <Icon size={14} /> {KINDS[id].label}
                    {n !== null && <b>{n}</b>}
                  </button>
                );
              })}
            </div>

            {returnTo && (
              <p className="yc__return">
                Adding a {k.one} for the form you were filling in. Saving takes you back to it with the {k.one} picked.
                <button type="button" onClick={() => finishAddTrip(router, returnTo, null)}><ArrowLeft size={13} /> Back without adding</button>
              </p>
            )}

            <form className="yc__add" onSubmit={add}>
              <Input ref={addRef} value={name} maxLength={120} className={cn(k.upper && "uppercase")} placeholder={k.placeholder} onChange={(e) => setName(k.upper ? e.target.value.toUpperCase() : e.target.value)} aria-label={`New ${k.one}`} />
              <Button type="submit" disabled={!name.trim() || !!clash || busy}><Plus size={15} /> Add</Button>
            </form>
            {clash && <p className="yc__note">{clash.name} is already on the list.</p>}
            {problem && <p className="yc__note is-error">{problem}</p>}

            {!query.data ? (
              query.error ? <ErrorState message={query.error} onRetry={() => void query.reload()} /> : <Loading />
            ) : (
              <>
                {(all.length > 8 || hidden > 0) && (
                  <div className="yc__tools">
                    {all.length > 8 && <label className="yc__find"><Search size={14} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Find a ${k.one}`} aria-label={`Find a ${k.one}`} /></label>}
                    {hidden > 0 && (
                      <button type="button" className="yc__toggle" aria-pressed={showHidden} onClick={() => setShowHidden((v) => !v)}>
                        {showHidden ? <EyeOff size={13} /> : <Eye size={13} />} {showHidden ? "Hide hidden" : `Show hidden (${hidden})`}
                      </button>
                    )}
                  </div>
                )}
                {shown.length === 0 ? (
                  <p className="yc__empty">{all.length ? "Nothing matches." : `No ${k.label.toLowerCase()} yet. Add the first one above.`}</p>
                ) : (
                  <ul className={cn("yc__grid", kind === "fabric" && "is-fabric")}>
                    {shown.map((e) => (
                      <li key={e.id} className={cn("yc__item", !e.active && "is-hidden")}>
                        {editing?.id === e.id ? (
                          <form
                            className="yc__edit"
                            onSubmit={(ev) => {
                              ev.preventDefault();
                              void rename();
                            }}
                          >
                            <input
                              autoFocus
                              value={editing.name}
                              maxLength={120}
                              className={cn(k.upper && "uppercase")}
                              onChange={(ev) => setEditing({ ...editing, name: k.upper ? ev.target.value.toUpperCase() : ev.target.value })}
                              onKeyDown={(ev) => ev.key === "Escape" && setEditing(null)}
                              aria-label={`New spelling for ${e.name}`}
                            />
                            <button type="submit" className="yc__icon is-ok" aria-label="Save" disabled={busy}><Check size={14} /></button>
                            <button type="button" className="yc__icon" aria-label="Cancel" onClick={() => setEditing(null)}><X size={14} /></button>
                          </form>
                        ) : (
                          <>
                            <span className="min-w-0">
                              <b className="yc__name">{e.name}</b>
                              <small>{k.usage(e)}{e.active ? "" : " · hidden"}</small>
                            </span>
                            <span className="yc__actions">
                              <button type="button" className="yc__icon" aria-label={`Correct ${e.name}`} title="Correct the spelling" onClick={() => setEditing({ id: e.id, name: e.name })}><Pencil size={13} /></button>
                              <button type="button" className="yc__icon" aria-label={e.active ? `Hide ${e.name}` : `Show ${e.name}`} title={e.active ? "Hide from the forms" : "Show in the forms again"} disabled={busy} onClick={() => toggle(e)}>
                                {e.active ? <EyeOff size={13} /> : <Eye size={13} />}
                              </button>
                              {k.used(e) === 0 && (
                                <button type="button" className="yc__icon is-danger" aria-label={`Delete ${e.name}`} title="Delete (never used)" disabled={busy} onClick={() => void remove(e)}><Trash2 size={13} /></button>
                              )}
                            </span>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
