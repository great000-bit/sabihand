import { AccountClient } from "@/components/account-client";

export const metadata = { title: "Account" };
export const dynamic = "force-dynamic";

export default function AccountPage() {
  return <AccountClient />;
}
