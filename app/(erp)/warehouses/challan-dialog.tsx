"use client";

import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { Printer, X } from "lucide-react";
import { useApiQuery } from "@/lib/use-api-query";
import { formatDate, kg, money } from "@/lib/utils";
import { companyName } from "@/components/challan-parts";
import { appLink, challanSummary, ShareMenu } from "@/components/share-menu";
import { ReceivedNote } from "@/components/yarn-received-note";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { KIND_LABEL, countText, storeOf, trackHref, type LineFabric, type StoreChallan } from "./store";

/**
 * A warehouse received (RC) or delivery (DC) challan as saved, in the same printed-book layout as the Challans page:
 * letterhead, number and date, "To M/s", the reference box, each item by code with its rolls / bags and weight in
 * kilo and grams, the total and signatures. Print it, or share it as a PDF.
 */
export function ChallanDialog({ challanId, onClose }: { challanId: string; onClose: () => void }) {
  const { data: c, error, reload } = useApiQuery<StoreChallan>(`/store/challans/${challanId}`);
  const received = c?.kind === "RECEIVED";
  const prices = !!c && c.totalAmount !== undefined && c.lines.some((l) => l.rate !== null && l.rate !== undefined);
  const title = c ? `${KIND_LABEL[c.kind]} ${c.challanNo}` : "Challan";
  const store = c ? `${storeOf(c.section).label} store` : "";
  const warehouse = c?.warehouse ? `${c.warehouse.code} · ${c.warehouse.name}` : "Warehouse";
  // Fabric going to (or back from) dyeing and compacting: each line by its yarn party, with count, fabric names, the
  // yarn's DC no and colours under it, and GG, GSM and dia beside it.
  const fabric = !!c && c.lines.some((l) => l.fabric);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay print:hidden" />
        <Dialog.Content data-receipt-bill className="users-dialog sale-bill-dialog" aria-describedby={undefined}>
          <div className="users-dialog__head print:hidden">
            <Dialog.Title className="text-base font-bold text-[#1b3c55]">{title}</Dialog.Title>
            <Dialog.Close className="users-dialog__close" aria-label="Close"><X size={16} /></Dialog.Close>
          </div>
          <div className="users-dialog__body">
            {!c ? (
              error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />
            ) : (
              <ReceivedNote
                title={received ? "Received Note" : "Delivery Note"}
                number={c.challanNo}
                date={c.date}
                company={c.company ?? {}}
                to={c.party}
                toLines={[...(c.partyDetails?.lines ?? []), c.partyRef && `Their DC / bill no: ${c.partyRef}`, !c.partyDetails && (received ? "Received from" : "Delivered to")]}
                facts={[
                  { label: received ? "Received into" : "Delivered from", value: warehouse },
                  { label: "Store", value: storeOf(c.section).label },
                  { label: received ? "RC no." : "DC no.", value: c.challanNo },
                  { label: "Vehicle", value: c.vehicleNo || "—" },
                ]}
                jobWork={!!c.source}
                // The mills go by the party, count and fabric: no GF / FF code on a fabric challan.
                codeColumn={!fabric}
                lead={fabric ? [
                  { key: "gg", label: "GG" },
                  { key: "gsm", label: "GSM" },
                  { key: "dia", label: "Dia" },
                ] : []}
                after={prices ? [
                  { key: "rate", label: "Rate" },
                  { key: "amount", label: "Amount", total: money(c.totalAmount ?? 0) },
                ] : []}
                rows={c.lines.map((l) => ({
                  id: l.id,
                  particulars: (l.fabric && l.fabric.yarns.find((y) => y.party)?.party) || l.name,
                  sub: l.fabric ? <FabricLines f={l.fabric} /> : undefined,
                  code: <Link href={trackHref(l.code)} className="hover:underline">{l.code}</Link>,
                  bags: l.count || null,
                  quantity: l.weightKg,
                  unit: "KG",
                  cells: {
                    gg: l.fabric?.gauge || "—",
                    gsm: l.fabric?.gsm || "—",
                    dia: l.fabric?.dia || "—",
                    rate: l.rate !== null && l.rate !== undefined ? `${money(l.rate)} / ${l.rateOn === "UNIT" ? l.unit : "KG"}` : "—",
                    amount: l.amount !== null && l.amount !== undefined ? money(l.amount) : "—",
                  },
                }))}
                notes={c.notes}
                footnotes={[`${received ? "Taken into" : "Out of"} the ${store.toLowerCase()} of ${warehouse}. ${c.lines.length} item${c.lines.length === 1 ? "" : "s"} · ${c.totalCount} rolls / bags · ${kg(c.totalKg)}.`]}
                signs={received ? ["Delivered by (driver)", "Received by (godown)"] : ["Driver", "Received by"]}
              />
            )}
            <div className="users-dialog__foot flex-wrap items-center print:hidden">
              <p className="mr-auto text-xs text-gray-500">{received ? "Received challan (RC)" : "Delivery challan (DC): goes with the vehicle; the receiver signs it."}</p>
              <Button variant="outline" onClick={onClose}>Close</Button>
              {c && (
                <ShareMenu
                  size="md"
                  onPrint={() => window.print()}
                  target={{
                    title,
                    pdfPath: `/store/challans/${c.id}/pdf`,
                    fileName: `${c.challanNo}.pdf`,
                    link: appLink(`/warehouses?challan=${c.id}`),
                    text: challanSummary({
                      title,
                      date: formatDate(c.date),
                      party: [received ? "Received from" : "Deliver to", c.party],
                      place: [received ? "Into" : "From", `${warehouse} · ${store}`],
                      vehicle: c.vehicleNo,
                      lines: c.lines.map((l) => `${l.code} ${l.name} — ${countText(l.count, l.unit)} · ${kg(l.weightKg)}`),
                      total: kg(c.totalKg),
                      value: prices ? money(c.totalAmount ?? 0) : null,
                      company: companyName(c.company ?? {}),
                    }),
                  }}
                />
              )}
              <Button disabled={!c} onClick={() => window.print()}><Printer size={16} /> Print</Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Under a fabric line's party: the count, the fabric names (1, 2, 3…), the yarn's DC no, the colours and the loop. */
export function FabricLines({ f }: { f: LineFabric }) {
  const counts = [...new Set(f.yarns.map((y) => y.count).filter(Boolean))];
  const dcs = [...new Set(f.yarns.map((y) => y.dcNo).filter(Boolean))];
  return (
    <span className="yrn__fabric">
      {counts.length > 0 && <span><i>Count</i> {counts.join(", ")}</span>}
      {f.fabricNames.length > 0 && (
        <span><i>Fabric</i> {f.fabricNames.length > 1 ? f.fabricNames.map((n, i) => <em key={n}>{i + 1}. {n}</em>) : f.fabricNames[0]}</span>
      )}
      {dcs.length > 0 && <span><i>DC No</i> {dcs.join(", ")}</span>}
      {f.colours.length > 0 && <span><i>Colour</i> {f.colours.join(", ")}</span>}
      {f.loopLength && <span><i>Loop</i> {f.loopLength}</span>}
    </span>
  );
}
