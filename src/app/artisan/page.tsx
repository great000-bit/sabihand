import { redirect } from "next/navigation";

export const metadata = { title: "Account" };

/** Legacy artisan dashboard route now lives under /account. */
export default function Page() {
  redirect("/account");
}
