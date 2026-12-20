import { redirectToParty } from "@/lib/party-links";

/** A mill now opens on the Parties page; this keeps old links and bookmarks working. */
export default function MillPage({ params }: { params: Promise<{ id: string }> }) {
  return redirectToParty("mill", params);
}
