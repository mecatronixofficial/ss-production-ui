"use client";

import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, Mail, MapPin, Phone, UserRound, X } from "lucide-react";
import { qs } from "@/lib/api";
import { cn, formatDate, kg, money } from "@/lib/utils";
import { Loading } from "@/components/loading";
import { ReceiveCheck } from "@/components/ui/receive-check";
import { itemHref } from "../item/item-details";
import { usePartyInfo } from "../item/party-card";
import type { YarnRow } from "./yarn-register";

const EMPTY = 0.0005;

/**
 * A yarn code from the register, opened in place: the yarn (count, DC, bags, weight, where it is now) and the party it
 * came from (their contact, GST and address from Parties, and everything received from them in the register).
 */
export function YarnCodeDialog({ row: r, rows, showPrices, onClose }: { row: YarnRow; rows: YarnRow[]; showPrices: boolean; onClose: () => void }) {
  const { data: party, loading } = usePartyInfo(r.mill);

  const stock = Math.max(0, r.inStockKg ?? 0);
  const knitted = r.knitting.filter((k) => k.done).reduce((t, k) => t + k.yarnKg, 0);
  const knitting = Math.max(0, (r.toKnittingKg ?? 0) - knitted);
  const fabric = r.knitting.reduce((t, k) => t + (k.fabricKg ?? 0), 0);

  // Everything from this party in the register.
  const theirs = rows.filter((x) => x.mill.toUpperCase() === r.mill.toUpperCase());
  const theirKg = theirs.reduce((t, x) => t + x.weightKg, 0);
  const theirStock = theirs.reduce((t, x) => t + Math.max(0, x.inStockKg ?? 0), 0);
  const theirDcs = new Set(theirs.map((x) => x.receiptId)).size;
  const theirCounts = [...new Set(theirs.map((x) => x.count.toUpperCase()))].sort();
  const lastDate = theirs.reduce((d, x) => (x.date > d ? x.date : d), "");
  const place = party ? [party.address, party.city, party.state].filter(Boolean).join(", ") : "";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay" />
        <Dialog.Content className="users-dialog" aria-describedby={undefined}>
          <div className="users-dialog__head">
            <Dialog.Title className="text-base font-bold text-[#1b3c55]">
              Yarn <span className="font-mono">{r.itemCode}</span> · {r.count.toUpperCase()}
            </Dialog.Title>
            <Dialog.Close className="users-dialog__close" aria-label="Close"><X size={16} /></Dialog.Close>
          </div>
          <div className="users-dialog__body space-y-4">
            <section>
              <p className="yarn-detail__label">Yarn</p>
              <dl className="yarn-detail__facts">
                <div><dt>Count</dt><dd>{r.count.toUpperCase()}</dd></div>
                <div><dt>Received</dt><dd>{formatDate(r.date)} into {r.warehouse.code}</dd></div>
                <div><dt>DC no</dt><dd>{r.dcNo || "—"}{r.vehicleNo ? ` · ${r.vehicleNo}` : ""}</dd></div>
                <div><dt>{r.poNo ? "Goods receipt" : "Yarn receipt"}</dt><dd>{r.receiptNo}{r.poNo ? ` · ${r.poNo}` : ""}</dd></div>
                <div><dt>Bags</dt><dd>{r.bags ?? (r.bagCount !== null ? String(r.bagCount) : "—")}</dd></div>
                <div><dt>Weight</dt><dd>{kg(r.weightKg)}{r.dcWeightKg !== null ? <> · DC {kg(r.dcWeightKg)} <ReceiveCheck sent={r.dcWeightKg} received={r.weightKg} unit="KG" /></> : null}</dd></div>
                {showPrices && <div><dt>Price</dt><dd>{r.amount === null ? "—" : `${money(r.amount)}${r.ratePerKg === null ? "" : ` (${money(r.ratePerKg)} / KG)`}`}</dd></div>}
                <div><dt>Agent</dt><dd>{r.agent ?? "Direct"}</dd></div>
                <div><dt>In stock</dt><dd className="font-semibold">{kg(stock)}</dd></div>
                <div><dt>At knitting · knitted</dt><dd>{kg(knitting)} · {kg(knitted)}</dd></div>
                {(r.returnedKg ?? 0) > EMPTY && <div><dt>Back from knitting</dt><dd>{kg(r.returnedKg ?? 0)}</dd></div>}
                {fabric > 0 && <div><dt>Fabric made</dt><dd>{kg(fabric)} in {r.knitting.length} batch{r.knitting.length === 1 ? "" : "es"}</dd></div>}
                {r.notes && <div className="sm:col-span-2"><dt>Notes</dt><dd>{r.notes}</dd></div>}
              </dl>
            </section>

            <section>
              <p className="yarn-detail__label">Party</p>
              <div className="rounded-xl border border-gray-200 p-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <b className="text-[#1b3c55]">{r.mill.toUpperCase()}</b>
                  {party && <span className="font-mono text-xs text-gray-500">{party.code}</span>}
                  {party && !party.active && <span className="text-xs font-semibold text-amber-700">inactive</span>}
                </div>
                {loading && party === undefined ? (
                  <Loading />
                ) : party ? (
                  <ul className="mt-2 space-y-1 text-sm text-gray-700">
                    {party.contactPerson && <li className="flex items-center gap-2"><UserRound size={14} className="text-gray-400" /> {party.contactPerson}</li>}
                    {(party.mobile || party.alternateMobile) && (
                      <li className="flex items-center gap-2">
                        <Phone size={14} className="text-gray-400" />
                        {[party.mobile, party.alternateMobile].filter(Boolean).map((m, i) => (
                          <a key={i} href={`tel:${m}`} className="text-[#1b3c55] hover:underline">{m}</a>
                        ))}
                      </li>
                    )}
                    {party.email && <li className="flex items-center gap-2"><Mail size={14} className="text-gray-400" /> <a href={`mailto:${party.email}`} className="text-[#1b3c55] hover:underline">{party.email}</a></li>}
                    {place && <li className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-gray-400" /> {place}</li>}
                    {party.gst && <li><span className="text-gray-500">GST</span> <span className="font-mono">{party.gst}</span></li>}
                    {party.paymentTerms && <li><span className="text-gray-500">Payment terms</span> {party.paymentTerms}</li>}
                    {!party.contactPerson && !party.mobile && !party.email && !place && !party.gst && <li className="text-xs text-gray-500">No contact details in Parties yet.</li>}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-gray-500">Not in the Parties list.</p>
                )}
                <dl className={cn("yarn-detail__facts mt-3 border-t border-gray-100 pt-3")}>
                  <div><dt>Yarn from them</dt><dd className="font-semibold">{kg(theirKg)} · {theirDcs} DC{theirDcs === 1 ? "" : "s"}</dd></div>
                  <div><dt>Still in stock</dt><dd>{kg(theirStock)}</dd></div>
                  <div><dt>Last received</dt><dd>{lastDate ? formatDate(lastDate) : "—"}</dd></div>
                  <div className="sm:col-span-2"><dt>Counts</dt><dd>{theirCounts.join(", ") || "—"}</dd></div>
                </dl>
              </div>
            </section>
          <div className="users-dialog__foot flex-wrap items-center">
            {party && showPrices && <Link href={`/masters/parties${qs({ party: party.id })}`} className="mr-auto text-sm font-semibold text-[#1b3c55] hover:underline">Open party</Link>}
            {r.itemCode && (
              <Link href={itemHref(r.itemCode)} className="yarn-detail__story">Full yarn story <ArrowRight size={14} /></Link>
            )}
          </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
