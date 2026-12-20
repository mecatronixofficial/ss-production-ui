import { redirectToParties } from "@/lib/party-links";

/** Distributors now live on the Parties page; this keeps old links and bookmarks working. */
export default function Distributors({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return redirectToParties("distributor", searchParams);
}
