import { redirect } from "next/navigation";

/** Sales is now the Sales tab of Sales & Money; old links (and `?new=1` for a new sale) still work. */
export default async function Sales({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await searchParams).new) redirect("/sales/new");
  redirect("/money?tab=sales");
}
