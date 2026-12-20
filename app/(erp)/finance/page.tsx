import { redirect } from "next/navigation";

const VIEWS = new Set(["expenses", "collections", "production"]);

/** Finance is now the Profit tab of Sales & Money; old links (and their section) still work. */
export default async function Finance({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tab = (await searchParams).tab;
  redirect(typeof tab === "string" && VIEWS.has(tab) ? `/money?tab=profit&view=${tab}` : "/money?tab=profit");
}
