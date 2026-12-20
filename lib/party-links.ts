import { redirect } from "next/navigation";

type Kind = "distributor" | "mill" | "textile";
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Where one party opens: the Parties page with it picked. */
export const partyHref = (kind: Kind, id: string) => `/masters/parties?${kind}=${encodeURIComponent(id)}`;

/**
 * The old Distributors / Mills / Textiles lists (and their `?tab=`, `?edit=<id>`, `?new=1` links) now all open the
 * Parties page; this sends them to the matching place there.
 */
export async function redirectToParties(kind: Kind, searchParams: SearchParams): Promise<never> {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const tab = one("tab");
  const listKind: Kind = tab === "mills" ? "mill" : tab === "textiles" ? "textile" : kind;
  const edit = one("edit");
  if (edit) redirect(`${partyHref(listKind, edit)}&edit=1`);
  if (one("new")) redirect(`/masters/parties?new=${listKind}`);
  redirect("/masters/parties");
}

/** An old record page (`/masters/mills/<id>` etc.) now opens that party on the Parties page. */
export async function redirectToParty(kind: Kind, params: Promise<{ id: string }>): Promise<never> {
  redirect(partyHref(kind, (await params).id));
}
