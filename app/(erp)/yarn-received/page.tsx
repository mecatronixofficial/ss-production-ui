import { redirect } from "next/navigation";

/** Yarn received is now a tab of Warehouses → Yarn. */
export default function YarnReceivedPage() {
  redirect("/warehouses?store=YARN&view=dc");
}
