import { redirectToParty } from "@/lib/party-links";

/** A distributor now opens on the Parties page; this keeps old links and bookmarks working. */
export default function DistributorPage({ params }: { params: Promise<{ id: string }> }) {
  return redirectToParty("distributor", params);
}
