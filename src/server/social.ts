import { SEED_ARTISANS, SEED_FEED_POSTS } from "@/lib/community-seed";
import type { FeedComment, FeedPost, JobQuote, OpenJob } from "@/lib/types";
import { dbConfigured, sql } from "./db";

let v2Ready: Promise<void> | null = null;

/**
 * Idempotently provisions Sabihand v2/v3 social feed & open-job tables on the connected Postgres database
 * and seeds the 24 starter community profiles + 100 feed posts whenever any seed posts are missing.
 */
export async function ensureV2Tables(): Promise<void> {
  if (!dbConfigured) return;
  if (!v2Ready) {
    v2Ready = (async () => {
      const db = sql();
      await db.transaction([
        db`create schema if not exists app`,
        db`create table if not exists app.feed_posts (
          id text primary key,
          author_id text not null,
          author_name text not null,
          author_role text not null check (author_role in ('artisan', 'customer')),
          artisan_id text references app.artisans (id) on delete set null,
          trade text,
          area_id text,
          body text not null,
          image_id text,
          seed_likes integer not null default 0,
          created_at timestamptz not null default now()
        )`,
        db`alter table app.feed_posts add column if not exists seed_likes integer not null default 0`,
        db`create index if not exists feed_posts_created_idx on app.feed_posts (created_at desc)`,
        db`create index if not exists feed_posts_trade_idx on app.feed_posts (trade)`,
        db`create index if not exists feed_posts_author_idx on app.feed_posts (author_id)`,
        db`create table if not exists app.feed_likes (
          post_id text not null references app.feed_posts (id) on delete cascade,
          user_id text not null,
          created_at timestamptz not null default now(),
          primary key (post_id, user_id)
        )`,
        db`create table if not exists app.feed_comments (
          id text primary key,
          post_id text not null references app.feed_posts (id) on delete cascade,
          author_id text not null,
          author_name text not null,
          artisan_id text references app.artisans (id) on delete set null,
          body text not null,
          created_at timestamptz not null default now()
        )`,
        db`create index if not exists feed_comments_post_idx on app.feed_comments (post_id, created_at asc)`,
        db`create table if not exists app.open_jobs (
          id text primary key,
          customer_id text not null,
          customer_name text not null,
          trade text not null,
          area_id text not null,
          title text not null,
          description text not null,
          budget_kobo bigint check (budget_kobo is null or budget_kobo > 0),
          preferred_date text not null default 'Flexible',
          status text not null default 'open' check (status in ('open', 'assigned', 'closed')),
          assigned_booking_id text references app.bookings (id) on delete set null,
          created_at timestamptz not null default now()
        )`,
        db`create index if not exists open_jobs_status_created_idx on app.open_jobs (status, created_at desc)`,
        db`create index if not exists open_jobs_trade_area_idx on app.open_jobs (trade, area_id)`,
        db`create index if not exists open_jobs_customer_idx on app.open_jobs (customer_id)`,
        db`create table if not exists app.job_quotes (
          id text primary key,
          job_id text not null references app.open_jobs (id) on delete cascade,
          artisan_id text not null references app.artisans (id) on delete cascade,
          artisan_name text not null,
          business_name text not null,
          amount_kobo bigint not null check (amount_kobo > 0),
          description text not null,
          proposed_date text not null default 'To be agreed',
          status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
          created_at timestamptz not null default now(),
          unique (job_id, artisan_id)
        )`,
        db`create index if not exists job_quotes_job_idx on app.job_quotes (job_id, created_at asc)`,
        db`create index if not exists job_quotes_artisan_idx on app.job_quotes (artisan_id)`,
      ]);

      // Seed starter Nigerian artisan profiles and 100 community feed posts idempotently.
      // Check both total seed count and whether Pinterest image paths are already synced.
      const [{ n, pin_count }] = (await db`
        select
          count(*) filter (where id like 'fp-seed-%')::int as n,
          count(*) filter (where id like 'fp-seed-%' and image_id like '/artisans/feed/pin-%')::int as pin_count
        from app.feed_posts
      `) as { n: number; pin_count: number }[];

      if (n < SEED_FEED_POSTS.length || pin_count === 0) {
        const seedArtisanOps = SEED_ARTISANS.map((a) =>
          db`insert into app.artisans (id, owner_id, trade, status, area_ids, doc, created_at)
             values (${a.id}, ${a.ownerId}, ${a.trade}, ${a.verification.status}, ${a.areaIds}, ${JSON.stringify(a)}::jsonb, ${a.joinedAt}::timestamptz)
             on conflict do nothing`,
        );
        await db.transaction(seedArtisanOps);

        const artisanRows = (await db`select id from app.artisans where id like 'a_sample_seed_%'`) as { id: string }[];
        const validArtisanIds = new Set(artisanRows.map((r) => r.id));

        const postOps = SEED_FEED_POSTS.map((p) => {
          const linkedArtisanId = p.artisanId && validArtisanIds.has(p.artisanId) ? p.artisanId : null;
          return db`insert into app.feed_posts (id, author_id, author_name, author_role, artisan_id, trade, area_id, body, image_id, seed_likes, created_at)
             values (${p.id}, ${p.authorId}, ${p.authorName}, ${p.authorRole}, ${linkedArtisanId}, ${p.trade ?? null}, ${p.areaId ?? null}, ${p.body}, ${p.imageId ?? null}, ${p.likeCount}, ${p.createdAt}::timestamptz)
             on conflict (id) do update set
               image_id = excluded.image_id,
               seed_likes = excluded.seed_likes,
               artisan_id = coalesce(app.feed_posts.artisan_id, excluded.artisan_id)`;
        });
        for (let i = 0; i < postOps.length; i += 50) {
          await db.transaction(postOps.slice(i, i + 50));
        }

        const commentOps = SEED_FEED_POSTS.flatMap((p) =>
          p.comments.map((c) => {
            const linkedArtisanId = c.artisanId && validArtisanIds.has(c.artisanId) ? c.artisanId : null;
            return db`insert into app.feed_comments (id, post_id, author_id, author_name, artisan_id, body, created_at)
               values (${c.id}, ${c.postId}, ${c.authorId}, ${c.authorName}, ${linkedArtisanId}, ${c.body}, ${c.createdAt}::timestamptz)
               on conflict (id) do nothing`;
          }),
        );
        if (commentOps.length > 0) {
          await db.transaction(commentOps);
        }
      }
    })().catch((e) => {
      v2Ready = null;
      throw e;
    });
  }
  await v2Ready;
}

/**
 * Loads social feed posts, like counts, viewer's likes, and comments from Postgres.
 * Falls back to SEED_FEED_POSTS when the database is not configured in preview environments.
 */
export async function loadFeedPosts(viewerId: string | null): Promise<FeedPost[]> {
  if (!dbConfigured) return SEED_FEED_POSTS;
  const db = sql();
  try {
    await ensureV2Tables();
    const [rawPosts, rawLikes, rawComments] = await Promise.all([
      db`
        select
          p.id,
          p.author_id,
          p.author_name,
          p.author_role,
          p.artisan_id,
          p.trade,
          p.area_id,
          p.body,
          p.image_id,
          p.seed_likes,
          p.created_at,
          a.doc->>'businessName' as artisan_business_name,
          (a.doc->'verification'->>'status' = 'verified') as artisan_verified,
          a.doc->>'photoId' as artisan_photo_id
        from app.feed_posts p
        left join app.artisans a on a.id = p.artisan_id
        order by p.created_at desc
        limit 150
      `,
      db`
        select post_id, count(*)::int as n, bool_or(user_id = ${viewerId ?? ""}) as liked
        from app.feed_likes
        group by post_id
      `,
      db`
        select id, post_id, author_id, author_name, artisan_id, body, created_at
        from app.feed_comments
        order by created_at asc
      `,
    ]);

    const posts = rawPosts as {
      id: string;
      author_id: string;
      author_name: string;
      author_role: "artisan" | "customer";
      artisan_id: string | null;
      trade: FeedPost["trade"] | null;
      area_id: string | null;
      body: string;
      image_id: string | null;
      seed_likes: number | null;
      created_at: string | Date;
      artisan_business_name: string | null;
      artisan_verified: boolean | null;
      artisan_photo_id: string | null;
    }[];
    const likes = rawLikes as { post_id: string; n: number; liked: boolean }[];
    const comments = rawComments as {
      id: string;
      post_id: string;
      author_id: string;
      author_name: string;
      artisan_id: string | null;
      body: string;
      created_at: string | Date;
    }[];

    const likeMap = new Map(likes.map((l) => [l.post_id, { count: l.n, liked: Boolean(l.liked) }]));
    const commentMap = new Map<string, FeedComment[]>();
    for (const c of comments) {
      const list = commentMap.get(c.post_id) ?? [];
      list.push({
        id: c.id,
        postId: c.post_id,
        authorId: c.author_id,
        authorName: c.author_name,
        artisanId: c.artisan_id ?? undefined,
        body: c.body,
        createdAt: new Date(c.created_at).toISOString(),
      });
      commentMap.set(c.post_id, list);
    }

    return posts.map((p) => {
      const like = likeMap.get(p.id);
      return {
        id: p.id,
        authorId: p.author_id,
        authorName: p.author_name,
        authorRole: p.author_role,
        artisanId: p.artisan_id ?? undefined,
        artisanBusinessName: p.artisan_business_name ?? undefined,
        artisanVerified: p.artisan_verified ?? undefined,
        artisanPhotoId: p.artisan_photo_id ?? undefined,
        trade: p.trade ?? undefined,
        areaId: p.area_id ?? undefined,
        body: p.body,
        imageId: p.image_id ?? undefined,
        createdAt: new Date(p.created_at).toISOString(),
        likeCount: (p.seed_likes ?? 0) + (like?.count ?? 0),
        likedByMe: like?.liked ?? false,
        comments: commentMap.get(p.id) ?? [],
      };
    });
  } catch (e) {
    console.warn("feed_posts read skipped", e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * Loads open jobs and quotes visible to the current viewer.
 * Customers see all quotes on their own jobs; artisans see their own submitted quotes; quote counts remain visible.
 */
export async function loadOpenJobs(viewerId: string | null, myArtisanId: string | null): Promise<OpenJob[]> {
  if (!dbConfigured) return [];
  const db = sql();
  try {
    await ensureV2Tables();
    const [rawJobs, rawQuotes] = await Promise.all([
      db`
        select id, customer_id, customer_name, trade, area_id, title, description, budget_kobo, preferred_date, status, assigned_booking_id, created_at
        from app.open_jobs
        order by created_at desc
        limit 80
      `,
      db`
        select
          q.id,
          q.job_id,
          q.artisan_id,
          q.artisan_name,
          q.business_name,
          q.amount_kobo,
          q.description,
          q.proposed_date,
          q.status,
          q.created_at,
          (a.doc->'verification'->>'status' = 'verified') as artisan_verified,
          a.doc->>'photoId' as artisan_photo_id
        from app.job_quotes q
        left join app.artisans a on a.id = q.artisan_id
        order by q.created_at asc
      `,
    ]);

    const jobs = rawJobs as {
      id: string;
      customer_id: string;
      customer_name: string;
      trade: OpenJob["trade"];
      area_id: string;
      title: string;
      description: string;
      budget_kobo: string | number | null;
      preferred_date: string;
      status: OpenJob["status"];
      assigned_booking_id: string | null;
      created_at: string | Date;
    }[];
    const quotes = rawQuotes as {
      id: string;
      job_id: string;
      artisan_id: string;
      artisan_name: string;
      business_name: string;
      amount_kobo: string | number;
      description: string;
      proposed_date: string;
      status: JobQuote["status"];
      created_at: string | Date;
      artisan_verified: boolean | null;
      artisan_photo_id: string | null;
    }[];

    const quoteMap = new Map<string, JobQuote[]>();
    for (const q of quotes) {
      const list = quoteMap.get(q.job_id) ?? [];
      list.push({
        id: q.id,
        jobId: q.job_id,
        artisanId: q.artisan_id,
        artisanName: q.artisan_name,
        businessName: q.business_name,
        artisanVerified: q.artisan_verified ?? undefined,
        artisanPhotoId: q.artisan_photo_id ?? undefined,
        amountKobo: Number(q.amount_kobo),
        description: q.description,
        proposedDate: q.proposed_date,
        status: q.status,
        createdAt: new Date(q.created_at).toISOString(),
      });
      quoteMap.set(q.job_id, list);
    }

    return jobs.map((j) => {
      const isOwner = Boolean(viewerId && j.customer_id === viewerId);
      const allQuotes = quoteMap.get(j.id) ?? [];
      // Only reveal quote details to the job's owner or the quoting artisan
      const visibleQuotes = isOwner
        ? allQuotes
        : myArtisanId
          ? allQuotes.filter((q) => q.artisanId === myArtisanId)
          : [];
      return {
        id: j.id,
        customerId: j.customer_id,
        customerName: j.customer_name,
        trade: j.trade,
        areaId: j.area_id,
        title: j.title,
        description: j.description,
        budgetKobo: j.budget_kobo !== null ? Number(j.budget_kobo) : null,
        preferredDate: j.preferred_date,
        status: j.status,
        assignedBookingId: j.assigned_booking_id ?? undefined,
        createdAt: new Date(j.created_at).toISOString(),
        quotes: visibleQuotes,
      };
    });
  } catch (e) {
    console.warn("open_jobs read skipped", e instanceof Error ? e.message : e);
    return [];
  }
}
