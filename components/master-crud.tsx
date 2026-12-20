"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Power, Search, Trash2, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm-store";
import { useApiAction } from "@/lib/use-api-action";
import { useApiQuery } from "@/lib/use-api-query";
import { EDIT_PARAM, useNewParam } from "@/lib/use-new-param";
import { cn } from "@/lib/utils";
import { DataTable, serialColumn } from "./data-table";
import { MasterFormDialog, type MasterField, type MasterProblem } from "./master-form-dialog";
import { Loading } from "./loading";
import { ErrorState } from "./page-state";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { InlineMessage } from "./ui/inline-message";

export type { MasterField, MasterProblem } from "./master-form-dialog";

type FormValues = Record<string, string>;

/**
 * Generic list + add/edit/delete screen for master data.
 * `prefix` selects the existing page styles in globals.css (e.g. `mills` → `.mills-list-page`).
 */
export function MasterCrud<T extends { id: string }, F extends FormValues>({
  prefix,
  title,
  description,
  entity,
  endpoint,
  listEndpoint = endpoint,
  fields,
  blank,
  toForm,
  columns,
  searchPlaceholder,
  canEdit = true,
  canDelete = true,
  describe,
  summary,
  onChanged,
  loadDefaults,
  activeField,
  activeHint = "",
  dialog,
  validate,
  headerActions,
}: {
  prefix: string;
  title: string;
  description: string;
  entity: string;
  endpoint: string;
  /** Where the list is loaded from when it differs from `endpoint` (which create / update / delete use). */
  listEndpoint?: string;
  fields: MasterField<F>[];
  blank: F;
  toForm: (row: T) => F;
  columns: ColumnDef<T>[];
  searchPlaceholder: string;
  canEdit?: boolean;
  canDelete?: boolean;
  describe: (row: T) => string;
  /** Rendered between the header and the form (e.g. stat tiles); a function receives the loaded rows. */
  summary?: React.ReactNode | ((rows: T[]) => React.ReactNode);
  /** Called after a successful create / update / delete. */
  onChanged?: () => void;
  /** Values fetched when the Add form opens (e.g. a preview of the next generated code). */
  loadDefaults?: () => Promise<Partial<F>>;
  /**
   * Boolean field for records that are never deleted: each row gets an Active / Inactive switch instead,
   * and the list can be filtered by it. Pass `canDelete={false}` alongside.
   */
  activeField?: keyof T & string;
  /** Added to the "mark inactive" confirmation, e.g. what an inactive record can no longer be used for. */
  activeHint?: string;
  /** Icon and caption for the Add / Edit window. */
  dialog?: { icon: LucideIcon; caption?: string };
  /** Page-specific checks run before saving (after required and email), mirroring the API's rules. */
  validate?: (form: F, context: { rows: T[]; editingId: string | null }) => MasterProblem<F>;
  /** Extra buttons in the header beside "Add" (e.g. an export), given the rows shown. */
  headerActions?: (rows: T[]) => React.ReactNode;
}) {
  const { data: rows, error, reload } = useApiQuery<T[]>(listEndpoint);
  // The Add / Edit window: null when closed, `{ row: null }` to add, `{ row }` to edit.
  const [open, setOpen] = useState<{ row: T | null } | null>(null);
  const [filter, setFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const { message, run } = useApiAction();

  const startAdd = () => setOpen({ row: null });

  // Quick-create menu links here with `?new=1`.
  useNewParam(startAdd);

  // `?edit=<id>` (e.g. from a record's own page) opens that record's Edit form once the list has loaded.
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const editParam = params.get(EDIT_PARAM);
  useEffect(() => {
    if (!editParam || !rows) return;
    const row = rows.find((r) => r.id === editParam);
    if (row && canEdit) handlersRef.current.startEdit(row);
    router.replace(pathname, { scroll: false });
  }, [editParam, rows, canEdit, router, pathname]);

  // The action column is memoised, so it calls the latest handlers through a ref.
  const handlersRef = useRef({
    startEdit: (_row: T) => {},
    remove: async (_row: T) => {},
    toggleActive: async (_row: T) => {},
  });
  handlersRef.current = {
    startEdit: (row) => setOpen({ row }),
    remove: async (row) => {
      const ok = await confirmDialog({
        title: `Delete ${entity.toLowerCase()} “${describe(row)}”?`,
        description: "This cannot be undone. Records that reference it may block deletion.",
        confirmLabel: "Delete",
        tone: "danger",
      });
      if (!ok) return;
      if (await run(() => api(`${endpoint}/${row.id}`, { method: "DELETE" }), `${describe(row)} deleted.`)) {
        void reload();
        onChanged?.();
      }
    },
    toggleActive: async (row) => {
      if (!activeField) return;
      const activate = !row[activeField];
      const name = describe(row);
      const ok = await confirmDialog({
        title: activate ? `Mark “${name}” active?` : `Mark “${name}” inactive?`,
        description: activate
          ? "It can be used again for new records."
          : `It stays in the list with its code and history, and can be made active again at any time.${activeHint ? ` ${activeHint}` : ""}`,
        confirmLabel: activate ? "Mark active" : "Mark inactive",
        tone: activate ? undefined : "danger",
      });
      if (!ok) return;
      const done = await run(
        () => api(`${endpoint}/${row.id}`, { method: "PATCH", body: JSON.stringify({ [activeField]: activate }) }),
        `${name} marked ${activate ? "active" : "inactive"}.`,
      );
      if (done) {
        void reload();
        onChanged?.();
      }
    },
  };

  const cols = useMemo<ColumnDef<T>[]>(() => {
    const base: ColumnDef<T>[] = [serialColumn<T>(), ...columns];
    if (!canEdit && !canDelete && !activeField) return base;
    return [
      ...base,
      {
        header: "Actions",
        id: "actions",
        enableSorting: false,
        enableGlobalFilter: false,
        cell: ({ row }) => (
          <div className={`${prefix}-row-actions flex items-center justify-end gap-1.5`}>
            {canEdit && (
              <button
                type="button"
                className={`${prefix}-row-action ${prefix}-row-action--edit`}
                onClick={() => handlersRef.current.startEdit(row.original)}
                aria-label={`Edit ${describe(row.original)}`}
              >
                <Pencil size={14} />
              </button>
            )}
            {activeField && (
              <button
                type="button"
                className={cn(`${prefix}-row-action ${prefix}-row-action--toggle`, !row.original[activeField] && "is-inactive")}
                onClick={() => void handlersRef.current.toggleActive(row.original)}
                aria-label={`Mark ${describe(row.original)} ${row.original[activeField] ? "inactive" : "active"}`}
                title={row.original[activeField] ? "Mark inactive" : "Mark active"}
              >
                <Power size={14} />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className={`${prefix}-row-action ${prefix}-row-action--delete`}
                onClick={() => void handlersRef.current.remove(row.original)}
                aria-label={`Delete ${describe(row.original)}`}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ),
      },
    ];
  }, [columns, canEdit, canDelete, activeField, prefix, describe]);

  if (!rows && error) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!rows) return <Loading />;

  return (
    <div className={`${prefix}-list-page`}>
      <div className={`${prefix}-list-header flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <h2 className="text-xl font-bold">{title}</h2>
          <p className="text-sm text-gray-500">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className={`${prefix}-search flex items-center gap-2`}>
            <Search className="text-gray-400" size={17} aria-hidden />
            <Input
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          {activeField && (
            <select
              className="erp-input w-auto"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              aria-label="Filter by status"
            >
              <option value="all">All ({rows.length})</option>
              <option value="active">Active ({rows.filter((r) => r[activeField]).length})</option>
              <option value="inactive">Inactive ({rows.filter((r) => !r[activeField]).length})</option>
            </select>
          )}
          {headerActions?.(activeField && statusFilter !== "all" ? rows.filter((r) => Boolean(r[activeField]) === (statusFilter === "active")) : rows)}
          <Button className={`${prefix}-add-btn`} onClick={startAdd}>
            <Plus size={16} />
            Add {entity}
          </Button>
        </div>
      </div>
      <InlineMessage message={open ? null : message} />
      {typeof summary === "function" ? summary(rows) : summary}
      {open && (
        <MasterFormDialog<T, F>
          prefix={prefix}
          entity={entity}
          endpoint={endpoint}
          fields={fields}
          blank={blank}
          toForm={toForm}
          describe={describe}
          editing={open.row}
          rows={rows}
          loadDefaults={loadDefaults}
          validate={validate}
          icon={dialog?.icon ?? Plus}
          caption={dialog?.caption}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            void reload();
            onChanged?.();
          }}
        />
      )}
      <DataTable
        data={activeField && statusFilter !== "all" ? rows.filter((r) => Boolean(r[activeField]) === (statusFilter === "active")) : rows}
        columns={cols}
        filter={filter}
        onFilterChange={setFilter}
        hideSearch
        getRowId={(row) => row.id}
        emptyTitle={`No ${title.toLowerCase()} yet`}
        emptyDescription={`Use “Add ${entity}” to create the first record.`}
      />
    </div>
  );
}
