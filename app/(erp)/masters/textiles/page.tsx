import { redirectToParties } from "@/lib/party-links";

/** Textiles now live on the Parties page; this keeps old links and bookmarks working. */
export default function Textiles({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return redirectToParties("textile", searchParams);
}
