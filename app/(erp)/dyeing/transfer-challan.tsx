"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, Lock, Printer, X } from "lucide-react";
import { useApiQuery } from "@/lib/use-api-query";
import { formatDate, kg } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/loading";
import { ErrorState } from "@/components/page-state";
import { ChallanLetterhead, companyName, type ChallanCompany } from "@/components/challan-parts";
import { FabricLines } from "../warehouses/challan-dialog";
import type { LineFabric } from "../warehouses/store";
import { lossText, lossWord, round3, type DyeLot } from "./types";
import "@/components/yarn-received-note.css";
import "./transfer-challan.css";

type Party = { name: string; details: { code?: string | null; lines: string[] } | null };

/** `/dyeing/lots/:id/transfer`: the lot's transfer challan, dyeing company → compacting company. */
export type TransferDoc = {
  lot: DyeLot;
  company: ChallanCompany;
  dyeing: Party;
  compacting: Party;
  yarnDcNos: string[];
  fabricDcNos: string[];
  dyeingDcNo: string | null;
  greys: Array<DyeLot["greys"][number] & { fabric: LineFabric | null }>;
};

/**
 * The transfer challan of dyed fabric sent straight from the dyeing company to the compacting company, for company
 * use only: the company on top, the dyeing company on the left and the compacting company on the right, the yarn,
 * fabric and dyeing DC nos, and the dyed fabric with each grey fabric's yarn and knitting details.
 */
export function TransferChallanDialog({ lotId, kind = "transfer", onClose }: { lotId: string; kind?: "transfer" | "finish"; onClose: () => void }) {
  const { data: t, error, reload } = useApiQuery<TransferDoc>(`/dyeing/lots/${lotId}/transfer`);
  const lot = t?.lot;
  // The compacting-completed challan: finished fabric from the compacting company into the company's store.
  const finish = kind === "finish";
  const us: Party | null = t ? { name: companyName(t.company), details: { lines: [[t.company.address, t.company.city, t.company.state].filter(Boolean).join(", "), t.company.gst ? `GSTIN ${t.company.gst}` : "", t.company.phone ? `Ph ${t.company.phone}` : ""].filter(Boolean) } } : null;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="users-dialog__overlay print:hidden" />
        <Dialog.Content data-receipt-bill className="users-dialog sale-bill-dialog" aria-describedby={undefined}>
          <div className="users-dialog__head print:hidden">
            <Dialog.Title className="text-base font-bold text-[#1b3c55]">{finish ? "Compacting completed challan · office use" : "Transfer challan · dyeing to compacting"}</Dialog.Title>
            <Dialog.Close className="users-dialog__close" aria-label="Close"><X size={16} /></Dialog.Close>
          </div>
          <div className="users-dialog__body">
            {!t || !lot ? (
              error ? <ErrorState message={error} onRetry={() => void reload()} /> : <Loading />
            ) : (
              <article className="sale-bill dtc">
                <ChallanLetterhead company={t.company} title={finish ? "Compacting Completed" : "Transfer Challan"} number={(finish ? lot.finishNo : lot.transferNo) ?? "—"} date={finish ? lot.finishedDate : lot.compactingSentDate ?? lot.dyedDate} copyLabel="Company use only" />

                <p className="dtc__private"><Lock size={12} /> For company use only · not to be given to any party{finish ? "" : " · no stock moves through the warehouse"}</p>

                <section className="dtc__parties">
                  {finish ? (
                    <>
                      <PartyBox label="From · compacting company" party={t.compacting} />
                      <span className="dtc__arrow" aria-hidden><ArrowRight size={20} /></span>
                      <PartyBox label="To · finished fabric store" party={us!} />
                    </>
                  ) : (
                    <>
                      <PartyBox label="From · dyeing company" party={t.dyeing} />
                      <span className="dtc__arrow" aria-hidden><ArrowRight size={20} /></span>
                      <PartyBox label="To · compacting company" party={t.compacting} />
                    </>
                  )}
                </section>

                <dl className="dtc__refs">
                  <div><dt>Yarn DC no</dt><dd>{t.yarnDcNos.join(", ") || "—"}</dd></div>
                  <div><dt>Fabric DC no</dt><dd>{t.fabricDcNos.join(", ") || "—"}</dd></div>
                  <div><dt>Dyeing DC no</dt><dd>{t.dyeingDcNo || "—"}</dd></div>
                  <div><dt>Lot no</dt><dd>{lot.lotNo}</dd></div>
                  <div><dt>Dyed on</dt><dd>{formatDate(lot.dyedDate)}</dd></div>
                  {lot.compactingMillRef && <div><dt>Compacting ref</dt><dd>{lot.compactingMillRef}</dd></div>}
                  {finish && lot.transferNo && <div><dt>Transfer no</dt><dd>{lot.transferNo}</dd></div>}
                  {finish && <div><dt>Inward no</dt><dd>{lot.compactingInwardNo || "—"}</dd></div>}
                  {finish && <div><dt>Outward no</dt><dd>{lot.compactingOutwardNo || "—"}</dd></div>}
                </dl>

                {finish && (
                  <>
                    <p className="dtc__section">Finished fabric received</p>
                    <div className="dtc__dyed">
                      <div><small>Fabric</small><b>{lot.fabricName}</b></div>
                      <div><small>Colour</small><b>{[lot.colour, lot.shade].filter(Boolean).join(" · ")}</b></div>
                      {lot.finishedCode && <div><small>FF code</small><b>{lot.finishedCode}</b></div>}
                      <div><small>Dyed sent</small><b>{kg(lot.dyedKg ?? 0)}{lot.dyedRolls != null ? ` · ${lot.dyedRolls} rolls` : ""}</b></div>
                      <div className="is-main"><small>Finished fabric</small><b>{kg(lot.finishedKg ?? 0)}{lot.finishedRolls != null ? ` · ${lot.finishedRolls} rolls` : ""}</b></div>
                      <div><small>Compacting {lossWord(lot.compactingLossKg)}</small><b>{lossText(lot.compactingLossKg ?? 0, lot.dyedKg ?? 0, lot.compactingLossPct, false)}</b></div>
                      <div><small>Total {lossWord(lot.totalLossKg)}</small><b>{lossText(lot.totalLossKg ?? 0, lot.greyKg, lot.totalLossPct, false)}</b></div>
                    </div>
                  </>
                )}

                <p className="dtc__section">Dyed fabric</p>
                <div className="dtc__dyed">
                  <div><small>Fabric</small><b>{lot.fabricName}</b></div>
                  <div><small>Colour</small><b>{lot.colour}</b></div>
                  {lot.shade && <div><small>Shade</small><b>{lot.shade}</b></div>}
                  {lot.process && <div><small>Process</small><b>{lot.process}</b></div>}
                  <div><small>Grey sent</small><b>{kg(lot.greyKg)} · {lot.greyRolls} rolls</b></div>
                  <div className="is-main"><small>Dyed fabric</small><b>{kg(lot.dyedKg ?? 0)}{lot.dyedRolls != null ? ` · ${lot.dyedRolls} rolls` : ""}</b></div>
                  <div><small>Dyeing {lossWord(round3(lot.greyKg - (lot.dyedKg ?? 0)))}</small><b>{lossText(round3(lot.greyKg - (lot.dyedKg ?? 0)), lot.greyKg, undefined, false)}</b></div>
                </div>

                <p className="dtc__section">Grey fabric in this lot</p>
                <table className="yrn__table dtc__table">
                  <thead>
                    <tr><th>#</th><th>Particulars</th><th>GG</th><th>GSM</th><th>Dia</th><th className="text-right">Rolls</th><th className="text-right">Grey KG</th></tr>
                  </thead>
                  <tbody>
                    {t.greys.map((g, i) => (
                      <tr key={g.itemId}>
                        <td>{i + 1}</td>
                        <td>
                          <b>{g.fabric?.yarns.find((y) => y.party)?.party || g.name}</b>
                          {g.fabric ? <FabricLines f={g.fabric} /> : <span className="yrn__fabric"><span>{g.code}</span></span>}
                        </td>
                        <td>{g.fabric?.gauge || "—"}</td>
                        <td>{g.fabric?.gsm || "—"}</td>
                        <td>{g.fabric?.dia || "—"}</td>
                        <td className="text-right tabular-nums">{g.rolls || "—"}</td>
                        <td className="text-right tabular-nums">{kg(g.weightKg)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td /><td colSpan={4}><b>Total grey</b></td><td className="text-right tabular-nums"><b>{lot.greyRolls}</b></td><td className="text-right tabular-nums"><b>{kg(lot.greyKg)}</b></td></tr>
                  </tfoot>
                </table>

                {(finish ? lot.compactingNotes : lot.dyeingNotes || lot.notes) && <p className="dtc__notes"><b>Notes:</b> {finish ? lot.compactingNotes : lot.dyeingNotes || lot.notes}</p>}

                <footer className="dtc__signs">
                  <span>{finish ? "Compacting company" : "Dyeing company"}</span>
                  <span>{finish ? "Received by (godown)" : "Compacting company"}</span>
                  <span>For {companyName(t.company)}</span>
                </footer>
              </article>
            )}
            <div className="users-dialog__foot flex-wrap items-center print:hidden">
              <p className="mr-auto text-xs text-gray-500">{finish ? `Office record of finished fabric from ${lot?.compactingMill ?? "the compacting company"} into the finished fabric store.` : `Office record of dyed fabric going from ${lot?.dyeingMill ?? "the dyeing company"} to ${lot?.compactingMill ?? "the compacting company"}.`}</p>
              <Button variant="outline" onClick={onClose}>Close</Button>
              <Button disabled={!t} onClick={() => window.print()}><Printer size={16} /> Print</Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PartyBox({ label, party }: { label: string; party: Party }) {
  return (
    <div className="dtc__party">
      <small>{label}</small>
      <b>{party.name || "—"}</b>
      {party.details?.lines.map((line) => <span key={line}>{line}</span>)}
      {!party.details?.lines.length && <span className="dtc__muted">{party.details ? "No address saved in the Parties master." : "Not in the Parties master: no address."}</span>}
    </div>
  );
}
