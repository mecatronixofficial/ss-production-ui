"use client";

import Link from "next/link";
import { FileText, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { qs } from "@/lib/api";
import { useApiQuery } from "@/lib/use-api-query";
import { formatDate, kg } from "@/lib/utils";
import type { YarnStory } from "./yarn-story";

/** A party as the yarn register shows it: contact, GST and address from the Parties master. */
export type PartyInfo = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  email: string | null;
  gst: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  paymentTerms: string | null;
  notes: string | null;
  active: boolean;
};

/** The party with this name in Parties (null when it is not one). */
export const usePartyInfo = (name: string | null | undefined) => useApiQuery<PartyInfo | null>(name?.trim() ? `/inventory/yarn-receipts/party${qs({ name: name.trim() })}` : null);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/** Who a yarn came from and how: the party with its contact details, and the delivery (DC, date, agent, bags, weight). */
export function PartyCard({ received, canOpenParty }: { received: YarnStory["received"][number]; canOpenParty: boolean }) {
  const { data: party } = usePartyInfo(received.mill);
  const place = party ? [party.city, party.state].filter(Boolean).join(", ") : "";
  const phones = party ? [party.mobile, party.alternateMobile].filter((p): p is string => !!p) : [];
  return (
    <section className="ip-party" aria-label="Party">
      <div className="ip-party__who">
        <span className="ip-party__avatar" aria-hidden>{initials(received.mill)}</span>
        <div className="min-w-0">
          <p className="ip-eyebrow">Received from</p>
          <p className="ip-party__name">
            {canOpenParty && party ? <Link href={`/masters/parties${qs({ party: party.id })}`}>{received.mill.toUpperCase()}</Link> : received.mill.toUpperCase()}
            {party && <span className="ip-party__code">{party.code}</span>}
            {party && !party.active && <span className="ip-party__off">inactive</span>}
          </p>
          <ul className="ip-party__contact">
            {party?.contactPerson && <li><UserRound size={13} /> {party.contactPerson}</li>}
            {phones.map((p) => <li key={p}><Phone size={13} /> <a href={`tel:${p}`}>{p}</a></li>)}
            {party?.email && <li><Mail size={13} /> <a href={`mailto:${party.email}`}>{party.email}</a></li>}
            {place && <li title={party?.address ?? undefined}><MapPin size={13} /> {place}</li>}
            {party?.gst && <li><span className="ip-party__tag">GST</span> <span className="font-mono">{party.gst}</span></li>}
            {party === null && <li className="text-gray-400">Not in the Parties list</li>}
          </ul>
        </div>
      </div>
      <dl className="ip-party__dc">
        <div><dt>Date</dt><dd>{formatDate(received.date)}</dd></div>
        <div><dt>Their DC</dt><dd className="font-mono">{received.dcNo || "—"}</dd></div>
        <div><dt>Agent</dt><dd>{(received.agent ?? "Direct").toUpperCase()}</dd></div>
        <div><dt>Bags</dt><dd>{received.bags ?? received.bagCount ?? "—"}</dd></div>
        <div><dt>Weight</dt><dd>{kg(received.weightKg)}</dd></div>
        <div>
          <dt>{received.poNo ? "PO · receipt" : "Receipt"}</dt>
          <dd>
            <Link href="/warehouses?store=YARN&view=dc" className="ip-link"><FileText size={12} /> {received.poNo ? `${received.poNo} · ${received.receiptNo}` : received.receiptNo}</Link>
          </dd>
        </div>
      </dl>
    </section>
  );
}
