"use client";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, type LucideIcon } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast-store";
import { useApiAction } from "@/lib/use-api-action";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Field } from "./ui/field";
import { Input } from "./ui/input";

export type MasterField<F> = {
  key: keyof F & string;
  label: string;
  type?: "text" | "email" | "tel" | "number" | "date" | "select";
  options?: readonly string[];
  /** Display text for a select option; the stored value is sent unchanged. */
  optionLabel?: (value: string) => string;
  required?: boolean;
  placeholder?: string;
  /** Short note shown beside the label, e.g. "Optional". */
  hint?: string;
  /** Heading the field is grouped under in the dialog form; consecutive fields with the same section share it. */
  section?: string;
  wide?: boolean;
  /** Assigned by the server on create (e.g. an auto-numbered code): read-only and not sent when adding, editable when editing. */
  generated?: boolean;
  /** Longest value the API accepts. */
  maxLength?: number;
  /** Typed in capitals with spaces removed (codes, GSTIN, PAN). */
  uppercase?: boolean;
  /** Called with the new value when the field changes; returns other fields to fill (e.g. the state from a GSTIN). */
  fills?: (value: string, form: Record<string, string>) => Record<string, string> | undefined;
};

/** A problem with the form, shown on the field it belongs to. */
export type MasterProblem<F> = { key: keyof F & string; text: string } | null | undefined;

type FormValues = Record<string, string>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The Add / Edit window for one master record: sectioned fields, checks before saving, then POST or PATCH.
 * Mount it to open it; `onClose` unmounts it. `editing` is the saved record to edit, or null to add a new one.
 */
export function MasterFormDialog<T extends { id: string }, F extends FormValues>({
  prefix,
  entity,
  endpoint,
  fields,
  blank,
  toForm,
  describe,
  editing,
  rows,
  loadDefaults,
  validate,
  icon: Icon,
  caption,
  onClose,
  onSaved,
}: {
  /** Selects page styles in globals.css (e.g. `suppliers` → `.suppliers-dialog`, `.suppliers-save-btn`). */
  prefix: string;
  entity: string;
  endpoint: string;
  fields: MasterField<F>[];
  blank: F;
  toForm: (row: T) => F;
  describe: (row: T) => string;
  editing: T | null;
  /** The other records, for checks such as a unique code or name. */
  rows: T[];
  /** Values fetched when the Add form opens (e.g. a preview of the next generated code). */
  loadDefaults?: () => Promise<Partial<F>>;
  /** Page-specific checks run before saving (after required and email), mirroring the API's rules. */
  validate?: (form: F, context: { rows: T[]; editingId: string | null }) => MasterProblem<F>;
  icon: LucideIcon;
  caption?: string;
  onClose: () => void;
  /** After a successful save, with the record's id (the new one's, when adding). */
  onSaved: (id: string) => void;
}) {
  const editingId = editing?.id ?? null;
  const [form, setForm] = useState<F>(() => (editing ? toForm(editing) : blank));
  // The field a validation message belongs to; cleared as soon as it is edited.
  const [invalid, setInvalid] = useState<{ key: string; text: string } | null>(null);
  const { message, run, reject, busy } = useApiAction();
  const dialogRef = useRef<HTMLDivElement>(null);
  const locked = (field: MasterField<F>) => Boolean(field.generated && !editingId);

  const loadRef = useRef(loadDefaults);
  useEffect(() => {
    if (editingId || !loadRef.current) return;
    let live = true;
    loadRef.current()
      .then((defaults) => {
        if (!live) return;
        // Don't overwrite anything typed while the defaults were loading.
        setForm((current) => {
          const next = { ...current };
          for (const [key, value] of Object.entries(defaults)) {
            if (value !== undefined && current[key] === blank[key]) (next as FormValues)[key] = value;
          }
          return next;
        });
      })
      .catch(() => {}); // The placeholder already says the value is assigned on save.
    return () => {
      live = false;
    };
    // Once per opening; `blank` is a module constant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  const save = async () => {
    const missing = fields.find((f) => f.required && !locked(f) && !form[f.key]?.trim());
    if (missing) {
      setInvalid({ key: missing.key, text: `${missing.label} is required.` });
      return reject(`${missing.label} is required.`, `Check ${entity.toLowerCase()}`);
    }
    const badEmail = fields.find((f) => f.type === "email" && form[f.key]?.trim() && !EMAIL.test(form[f.key].trim()));
    if (badEmail) {
      setInvalid({ key: badEmail.key, text: `Enter a valid ${badEmail.label.toLowerCase()}.` });
      return reject(`Enter a valid ${badEmail.label.toLowerCase()}.`, `Check ${entity.toLowerCase()}`);
    }
    const badNumber = fields.find((f) => f.type === "number" && form[f.key]?.trim() && !Number.isFinite(Number(form[f.key].trim())));
    if (badNumber) {
      setInvalid({ key: badNumber.key, text: `${badNumber.label} must be a number.` });
      return reject(`${badNumber.label} must be a number.`, `Check ${entity.toLowerCase()}`);
    }
    const problem = validate?.(form, { rows, editingId });
    if (problem) {
      setInvalid(problem);
      return reject(problem.text, `Check ${entity.toLowerCase()}`);
    }
    setInvalid(null);

    // POST: omit empty optional fields. PATCH: send null so a cleared field is actually cleared.
    const body: Record<string, unknown> = {};
    for (const field of fields) {
      if (locked(field)) continue;
      const raw = form[field.key]?.trim() ?? "";
      if (!raw) {
        if (editingId && !field.required) body[field.key] = null;
        continue;
      }
      body[field.key] = field.type === "number" ? Number(raw) : raw;
    }
    let created: Record<string, unknown> | undefined;
    const ok = await run(
      async () => {
        if (editingId) await api(`${endpoint}/${editingId}`, { method: "PATCH", body: JSON.stringify(body) });
        else created = await api<Record<string, unknown>>(endpoint, { method: "POST", body: JSON.stringify(body) });
      },
      editingId ? `${entity} updated.` : undefined,
    );
    if (!ok) return;
    if (!editingId) {
      // Name the value the server actually assigned; it can differ from the preview if someone else saved first.
      const generated = fields.find((f) => f.generated && created?.[f.key]);
      toast.success(generated ? `${entity} created with ${generated.label.toLowerCase()} ${String(created![generated.key])}.` : `${entity} created.`);
    }
    onSaved(editingId ?? String(created?.id ?? ""));
  };

  const setField = (key: string, raw: string) => {
    const field = fields.find((f) => f.key === key);
    const value = field?.uppercase ? raw.toUpperCase().replace(/\s/g, "") : raw;
    setForm((current) => ({ ...current, [key]: value, ...field?.fills?.(value, current) }));
    setInvalid((current) => (current?.key === key ? null : current));
  };

  const renderField = (field: MasterField<F>) => {
    const fieldError = invalid?.key === field.key ? invalid.text : undefined;
    return (
      <Field
        key={field.key}
        label={field.required && !locked(field) ? `${field.label} *` : field.label}
        hint={locked(field) ? "Assigned on save" : field.hint}
        error={fieldError}
        className={cn(field.wide && "sm:col-span-2")}
      >
        {field.type === "select" ? (
          <select className="erp-input" value={form[field.key]} aria-invalid={Boolean(fieldError)} onChange={(e) => setField(field.key, e.target.value)}>
            {!field.required && <option value="">—</option>}
            {/* Keep legacy values that aren't in the option list selectable. */}
            {[...(field.options ?? []), ...(form[field.key] && !field.options?.includes(form[field.key]) ? [form[field.key]] : [])].map((option) => (
              <option key={option} value={option}>
                {field.optionLabel?.(option) ?? option}
              </option>
            ))}
          </select>
        ) : (
          <Input
            type={field.type ?? "text"}
            value={form[field.key]}
            placeholder={field.placeholder}
            maxLength={field.maxLength}
            className={cn(field.uppercase && "uppercase tracking-wide")}
            required={field.required && !locked(field)}
            disabled={locked(field)}
            aria-invalid={Boolean(fieldError)}
            onChange={(e) => setField(field.key, e.target.value)}
          />
        )}
      </Field>
    );
  };

  // Consecutive fields with the same `section` share one heading.
  const sections: Array<{ title?: string; fields: MasterField<F>[] }> = [];
  for (const field of fields) {
    const last = sections[sections.length - 1];
    if (last && last.title === field.section) last.fields.push(field);
    else sections.push({ title: field.section, fields: [field] });
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content
          ref={dialogRef}
          className={`users-dialog master-dialog ${prefix}-dialog`}
          aria-describedby={caption ? "master-dialog-caption" : undefined}
          onOpenAutoFocus={(event) => {
            // Start at the first empty field (the name, once a code is suggested) rather than the close button.
            event.preventDefault();
            const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input:not(:disabled), select:not(:disabled)") ?? []);
            (controls.find((control) => !control.value) ?? controls[0])?.focus();
          }}
        >
          <div className="users-dialog__head">
            <div className="flex min-w-0 items-center gap-3">
              <span className="master-dialog__icon">
                <Icon size={17} aria-hidden />
              </span>
              <div className="min-w-0">
                <Dialog.Title className="master-dialog__title truncate">
                  {editing ? `Edit ${entity.toLowerCase()} · ${describe(editing)}` : `Add ${entity.toLowerCase()}`}
                </Dialog.Title>
                {caption && (
                  <Dialog.Description id="master-dialog-caption" className="text-xs text-gray-500">
                    {caption}
                  </Dialog.Description>
                )}
              </div>
            </div>
            <Dialog.Close className="users-dialog__close" aria-label="Close" disabled={busy}>
              <X size={16} />
            </Dialog.Close>
          </div>
          <form
            noValidate
            className="users-dialog__body"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {message?.error && (
              <p className="master-dialog__alert" role="alert">
                {message.text}
              </p>
            )}
            {sections.map((group, index) => (
              <section key={group.title ?? index} className="master-dialog__section">
                {group.title && <h4 className="master-dialog__section-title">{group.title}</h4>}
                <div className="grid gap-3 sm:grid-cols-2">{group.fields.map(renderField)}</div>
              </section>
            ))}
            <div className="users-dialog__foot items-center">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" className={`${prefix}-save-btn`} disabled={busy}>
                {busy ? "Saving..." : editing ? "Save changes" : `Add ${entity.toLowerCase()}`}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
