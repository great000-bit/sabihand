"use server";

import { revalidatePath } from "next/cache";
import { areaById, TRADES } from "@/lib/catalog";
import { assertNoContactInfo, containsContactInfoWithHistory } from "@/lib/contact-guard";
import { nairaToKobo } from "@/lib/money";
import type { Booking, Trade } from "@/lib/types";
import { dbConfigured, sql } from "./db";
import { newId } from "./ids";
import { ownsImage, pruneImages } from "./images";
import { loadAll, persist } from "./repo";
import { getViewer } from "./session";
import { ensureV2Tables } from "./social";

export type ActionResult<T = object> = { error: string | null } & T;

const SIGN_IN = "Sign in to continue.";
const DB_OFF = "Database is not connected yet.";

function cleanStr(v: unknown, max: number): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length > max) throw new Error("That text is too long.");
  return s;
}

async function viewerArtisan(userId: string): Promise<{ id: string; name: string; businessName: string } | null> {
  const rows = (await sql()`select id, doc->>'name' as name, doc->>'businessName' as business_name from app.artisans where owner_id = ${userId} limit 1`) as {
    id: string;
    name: string;
    business_name: string;
  }[];
  if (!rows[0]) return null;
  return { id: rows[0].id, name: rows[0].name, businessName: rows[0].business_name };
}

/* ------------------------------------------------------------------ Feeds */

export async function createFeedPost(input: {
  body: string;
  trade?: Trade | "";
  areaId?: string;
  imageId?: string | null;
}): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };

  let body: string;
  try {
    body = cleanStr(input.body, 1500);
    if (body.length < 3) throw new Error("Write a few words to share with Sabihand.");
    assertNoContactInfo(body, "Post");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Check your post and try again." };
  }

  const trade = input.trade && TRADES.some((t) => t.id === input.trade) ? input.trade : null;
  const areaId = input.areaId && areaById(input.areaId) ? input.areaId : null;
  const imageId = typeof input.imageId === "string" && input.imageId.trim() ? input.imageId.trim() : null;

  if (imageId) {
    try {
      if (!(await ownsImage(viewer.id, imageId))) {
        return { error: "That photo was not uploaded by you. Upload it again." };
      }
    } catch {
      return { error: "Could not verify uploaded photo." };
    }
  }

  try {
    await ensureV2Tables();
    const artisan = await viewerArtisan(viewer.id);
    const id = newId("fp");
    await sql()`
      insert into app.feed_posts (id, author_id, author_name, author_role, artisan_id, trade, area_id, body, image_id)
      values (
        ${id},
        ${viewer.id},
        ${artisan ? artisan.businessName : viewer.name},
        ${artisan ? "artisan" : "customer"},
        ${artisan?.id ?? null},
        ${trade},
        ${areaId},
        ${body},
        ${imageId}
      )
    `;
    revalidatePath("/feeds");
    return { error: null };
  } catch (e) {
    console.error("createFeedPost failed", e);
    return { error: "Could not publish your post right now." };
  }
}

export async function deleteFeedPost(postId: string): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const id = typeof postId === "string" ? postId.trim() : "";
  if (!id) return { error: "Post not found." };
  try {
    await ensureV2Tables();
    const rows = (await sql()`select author_id from app.feed_posts where id = ${id} limit 1`) as { author_id: string }[];
    if (!rows[0]) return { error: "Post not found." };
    if (rows[0].author_id !== viewer.id && !viewer.isAdmin) return { error: "You can only delete your own posts." };
    await sql()`delete from app.feed_posts where id = ${id}`;
    await pruneImages(viewer.id).catch(() => undefined);
    revalidatePath("/feeds");
    return { error: null };
  } catch (e) {
    console.error("deleteFeedPost failed", e);
    return { error: "Could not delete post." };
  }
}

export async function toggleFeedLike(postId: string): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const id = typeof postId === "string" ? postId.trim() : "";
  if (!id) return { error: "Post not found." };
  try {
    await ensureV2Tables();
    const db = sql();
    const existing = (await db`select 1 from app.feed_likes where post_id = ${id} and user_id = ${viewer.id} limit 1`) as unknown[];
    if (existing.length > 0) {
      await db`delete from app.feed_likes where post_id = ${id} and user_id = ${viewer.id}`;
    } else {
      await db`insert into app.feed_likes (post_id, user_id) values (${id}, ${viewer.id}) on conflict do nothing`;
    }
    revalidatePath("/feeds");
    return { error: null };
  } catch (e) {
    console.error("toggleFeedLike failed", e);
    return { error: "Could not update like." };
  }
}

export async function addFeedComment(postId: string, bodyRaw: string): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const id = typeof postId === "string" ? postId.trim() : "";
  if (!id) return { error: "Post not found." };

  let body: string;
  try {
    body = cleanStr(bodyRaw, 600);
    if (!body) throw new Error("Write a comment first.");
    assertNoContactInfo(body, "Comment");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not add comment." };
  }

  try {
    await ensureV2Tables();
    const prevComments = (await sql()`
      select body from (
        select body, created_at from app.feed_comments
        where post_id = ${id} and author_id = ${viewer.id}
        order by created_at desc limit 4
      ) t order by created_at asc
    `) as { body: string }[];
    const historyCheck = containsContactInfoWithHistory(body, prevComments.map((c) => c.body));
    if (historyCheck.blocked) return { error: historyCheck.reason };
    const artisan = await viewerArtisan(viewer.id);
    await sql()`
      insert into app.feed_comments (id, post_id, author_id, author_name, artisan_id, body)
      values (${newId("fc")}, ${id}, ${viewer.id}, ${artisan ? artisan.businessName : viewer.name}, ${artisan?.id ?? null}, ${body})
    `;
    revalidatePath("/feeds");
    return { error: null };
  } catch (e) {
    console.error("addFeedComment failed", e);
    return { error: "Could not add comment." };
  }
}

/* ------------------------------------------------------------------ Open Jobs & Quotes */

export async function createOpenJob(input: {
  title: string;
  description: string;
  trade: Trade;
  areaId: string;
  budgetNaira?: number | null;
  preferredDate?: string;
}): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };

  let title: string;
  let description: string;
  try {
    const artisan = await viewerArtisan(viewer.id);
    if (artisan) return { error: "Artisan accounts take jobs; use a customer account to post a job." };
    title = cleanStr(input.title, 120);
    description = cleanStr(input.description, 2000);
    if (title.length < 3) throw new Error("Add a short title for the job.");
    if (description.length < 10) throw new Error("Describe the job in at least a few words so artisans can quote.");
    assertNoContactInfo(title, "Job title");
    assertNoContactInfo(description, "Job description");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Check the job details." };
  }

  if (!TRADES.some((t) => t.id === input.trade)) return { error: "Choose a trade." };
  if (!areaById(input.areaId)) return { error: "Choose a valid area." };
  const budgetKobo = input.budgetNaira && Number(input.budgetNaira) > 0 ? nairaToKobo(Number(input.budgetNaira)) : null;
  const preferredDate = cleanStr(input.preferredDate ?? "Flexible", 40) || "Flexible";

  try {
    await ensureV2Tables();
    await sql()`
      insert into app.open_jobs (id, customer_id, customer_name, trade, area_id, title, description, budget_kobo, preferred_date)
      values (${newId("oj")}, ${viewer.id}, ${viewer.name}, ${input.trade}, ${input.areaId}, ${title}, ${description}, ${budgetKobo}, ${preferredDate})
    `;
    revalidatePath("/jobs");
    return { error: null };
  } catch (e) {
    console.error("createOpenJob failed", e);
    return { error: "Could not post the job right now." };
  }
}

export async function closeOpenJob(jobId: string): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };
  const id = typeof jobId === "string" ? jobId.trim() : "";
  try {
    await ensureV2Tables();
    const rows = (await sql()`select customer_id, status from app.open_jobs where id = ${id} limit 1`) as {
      customer_id: string;
      status: string;
    }[];
    if (!rows[0]) return { error: "Job not found." };
    if (rows[0].customer_id !== viewer.id) return { error: "You can only close your own jobs." };
    if (rows[0].status !== "open") return { error: "This job is already closed." };
    await sql()`update app.open_jobs set status = 'closed' where id = ${id}`;
    revalidatePath("/jobs");
    return { error: null };
  } catch (e) {
    console.error("closeOpenJob failed", e);
    return { error: "Could not close this job." };
  }
}

export async function submitJobQuote(input: {
  jobId: string;
  naira: number;
  description: string;
  proposedDate?: string;
}): Promise<ActionResult> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };

  const jobId = typeof input.jobId === "string" ? input.jobId.trim() : "";
  const amountKobo = nairaToKobo(Number(input.naira));
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) return { error: "Enter a price greater than zero." };

  let description: string;
  try {
    description = cleanStr(input.description, 1000);
    if (description.length < 5) throw new Error("Say what your quote covers.");
    assertNoContactInfo(description, "Quote description");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Check your quote." };
  }

  const proposedDate = cleanStr(input.proposedDate ?? "To be agreed", 40) || "To be agreed";

  try {
    await ensureV2Tables();
    const artisan = await viewerArtisan(viewer.id);
    if (!artisan) return { error: "Create an artisan profile to quote on open jobs." };
    const jobs = (await sql()`select customer_id, status from app.open_jobs where id = ${jobId} limit 1`) as {
      customer_id: string;
      status: string;
    }[];
    if (!jobs[0]) return { error: "Open job not found." };
    if (jobs[0].status !== "open") return { error: "This job is no longer accepting quotes." };
    if (jobs[0].customer_id === viewer.id) return { error: "You cannot quote on your own job." };

    await sql()`
      insert into app.job_quotes (id, job_id, artisan_id, artisan_name, business_name, amount_kobo, description, proposed_date)
      values (${newId("jq")}, ${jobId}, ${artisan.id}, ${artisan.name}, ${artisan.businessName}, ${amountKobo}, ${description}, ${proposedDate})
      on conflict (job_id, artisan_id) do update set
        amount_kobo = excluded.amount_kobo,
        description = excluded.description,
        proposed_date = excluded.proposed_date,
        status = 'pending'
    `;
    revalidatePath("/jobs");
    return { error: null };
  } catch (e) {
    console.error("submitJobQuote failed", e);
    return { error: "Could not send your quote." };
  }
}

/**
 * Customer accepts an artisan quote on an open job:
 * atomically creates a standard protected Booking (`awaiting_payment`) and closes the open job.
 */
export async function acceptJobQuote(quoteId: string): Promise<ActionResult<{ bookingId?: string }>> {
  if (!dbConfigured) return { error: DB_OFF };
  const viewer = await getViewer();
  if (!viewer) return { error: SIGN_IN };

  const id = typeof quoteId === "string" ? quoteId.trim() : "";
  if (!id) return { error: "Quote not found." };

  try {
    await ensureV2Tables();
    const db = sql();
    const rows = (await db`
      select
        q.id as quote_id,
        q.job_id,
        q.artisan_id,
        q.amount_kobo,
        q.description as quote_description,
        q.proposed_date,
        j.customer_id,
        j.customer_name,
        j.trade,
        j.area_id,
        j.title,
        j.description as job_description,
        j.preferred_date,
        j.status as job_status
      from app.job_quotes q
      join app.open_jobs j on j.id = q.job_id
      where q.id = ${id}
      limit 1
    `) as {
      quote_id: string;
      job_id: string;
      artisan_id: string;
      amount_kobo: string | number;
      quote_description: string;
      proposed_date: string;
      customer_id: string;
      customer_name: string;
      trade: Trade;
      area_id: string;
      title: string;
      job_description: string;
      preferred_date: string;
      job_status: string;
    }[];

    const row = rows[0];
    if (!row) return { error: "Quote not found." };
    if (row.customer_id !== viewer.id) return { error: "Only the customer who posted this job can accept a quote." };
    if (row.job_status !== "open") return { error: "This job already has an accepted quote or is closed." };

    const now = new Date().toISOString();
    const bookingId = newId("b");
    const booking: Booking = {
      id: bookingId,
      artisanId: row.artisan_id,
      customerId: row.customer_id,
      customerName: row.customer_name,
      customerPhone: "",
      trade: row.trade,
      areaId: row.area_id,
      title: row.title,
      description: row.job_description,
      preferredDate: row.preferred_date,
      status: "awaiting_payment",
      quote: {
        amountKobo: Number(row.amount_kobo),
        description: row.quote_description,
        proposedDate: row.proposed_date,
        sentAt: now,
      },
      createdAt: now,
      events: [
        { at: now, actor: "customer", from: null, to: "pending_response", note: "Posted on Open Job Board" },
        { at: now, actor: "artisan", from: "pending_response", to: "accepted", note: "Quote submitted" },
        { at: now, actor: "customer", from: "accepted", to: "awaiting_payment", note: "Quote accepted" },
      ],
    };

    const snap = await loadAll();
    await persist(snap, { ...snap.state, bookings: [booking, ...snap.state.bookings] });

    await db.transaction([
      db`update app.open_jobs set status = 'assigned', assigned_booking_id = ${bookingId} where id = ${row.job_id}`,
      db`update app.job_quotes set status = case when id = ${row.quote_id} then 'accepted' else 'declined' end where job_id = ${row.job_id}`,
    ]);

    revalidatePath("/", "layout");
    return { error: null, bookingId };
  } catch (e) {
    console.error("acceptJobQuote failed", e);
    return { error: "Could not accept this quote. Please try again." };
  }
}
