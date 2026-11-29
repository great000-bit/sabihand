import { redirect } from "next/navigation";

export const metadata = { title: "Jobs" };

/** Legacy requests list now lives under /jobs alongside the Open Job Board. */
export default function Page() {
  redirect("/jobs");
}
