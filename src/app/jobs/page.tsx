import { JobsClient } from "@/components/jobs-client";
import { dbConfigured, sql } from "@/server/db";
import { getViewer } from "@/server/session";
import { loadOpenJobs } from "@/server/social";

export const metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const viewer = await getViewer();
  let myArtisanId: string | null = null;
  if (viewer && dbConfigured) {
    try {
      const rows = (await sql()`select id from app.artisans where owner_id = ${viewer.id} limit 1`) as { id: string }[];
      myArtisanId = rows[0]?.id ?? null;
    } catch {
      myArtisanId = null;
    }
  }
  const jobs = await loadOpenJobs(viewer?.id ?? null, myArtisanId);
  return <JobsClient initialJobs={jobs} />;
}
