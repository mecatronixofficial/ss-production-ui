import { redirect } from "next/navigation";

/** PI details is now a tab of the Production page. */
export default function PiDetailsPage() {
  redirect("/production?view=pi");
}
