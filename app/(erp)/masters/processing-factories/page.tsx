import { redirectToParties } from "@/lib/party-links";

/** Mills now live on the Parties page; this keeps old links and bookmarks working. */
export default function ProcessingFactories({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return redirectToParties("mill", searchParams);
}
