import { redirectToParty } from "@/lib/party-links";

/** A textile now opens on the Parties page; this keeps old links and bookmarks working. */
export default function TextilePage({ params }: { params: Promise<{ id: string }> }) {
  return redirectToParty("textile", params);
}
