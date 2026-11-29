-- Sabihand v2/v3: LinkedIn-style social Feeds + Open Job Board + Artisan Quotes.
-- All tables live under the `app` schema alongside existing marketplace tables.

create table if not exists app.feed_posts (
  id text primary key,
  author_id text not null,
  author_name text not null,
  author_role text not null check (author_role in ('artisan', 'customer')),
  artisan_id text references app.artisans (id) on delete set null,
  trade text,
  area_id text,
  body text not null,
  image_id text,
  created_at timestamptz not null default now()
);
create index if not exists feed_posts_created_idx on app.feed_posts (created_at desc);
create index if not exists feed_posts_trade_idx on app.feed_posts (trade);
create index if not exists feed_posts_author_idx on app.feed_posts (author_id);

create table if not exists app.feed_likes (
  post_id text not null references app.feed_posts (id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists app.feed_comments (
  id text primary key,
  post_id text not null references app.feed_posts (id) on delete cascade,
  author_id text not null,
  author_name text not null,
  artisan_id text references app.artisans (id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists feed_comments_post_idx on app.feed_comments (post_id, created_at asc);

create table if not exists app.open_jobs (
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
);
create index if not exists open_jobs_status_created_idx on app.open_jobs (status, created_at desc);
create index if not exists open_jobs_trade_area_idx on app.open_jobs (trade, area_id);
create index if not exists open_jobs_customer_idx on app.open_jobs (customer_id);

create table if not exists app.job_quotes (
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
);
create index if not exists job_quotes_job_idx on app.job_quotes (job_id, created_at asc);
create index if not exists job_quotes_artisan_idx on app.job_quotes (artisan_id);
