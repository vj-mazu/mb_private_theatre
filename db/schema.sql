-- Movie Bash — PostgreSQL schema (single source of truth)
-- Idempotent: safe to run on every boot.

CREATE TABLE IF NOT EXISTS files (
  id          UUID PRIMARY KEY,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  name        TEXT,
  data        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branches (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  address     TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  map_url     TEXT NOT NULL DEFAULT '',
  image_url   TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS theatres (
  id                  SERIAL PRIMARY KEY,
  branch_id           INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  base_capacity       INTEGER NOT NULL DEFAULT 2,
  max_capacity        INTEGER NOT NULL DEFAULT 6,
  base_price          INTEGER NOT NULL DEFAULT 899,   -- "Custom" (room only) price
  extra_person_price  INTEGER NOT NULL DEFAULT 149,
  image_url           TEXT NOT NULL DEFAULT '',
  images              JSONB NOT NULL DEFAULT '[]',
  video_url           TEXT NOT NULL DEFAULT '',
  sort_order          INTEGER NOT NULL DEFAULT 0,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slots (
  id          SERIAL PRIMARY KEY,
  theatre_id  INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
  start_time  TEXT NOT NULL,   -- HH:MM (24h)
  end_time    TEXT NOT NULL,   -- HH:MM (24h), may be past midnight
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS packages (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  tagline     TEXT NOT NULL DEFAULT '',
  includes    JSONB NOT NULL DEFAULT '[]',
  includes_cake BOOLEAN NOT NULL DEFAULT true,
  image_url   TEXT NOT NULL DEFAULT '',
  highlight   BOOLEAN NOT NULL DEFAULT false,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS package_prices (
  package_id     INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  theatre_id     INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
  price          INTEGER NOT NULL,
  original_price INTEGER,
  PRIMARY KEY (package_id, theatre_id)
);

CREATE TABLE IF NOT EXISTS cakes (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  image_url   TEXT NOT NULL DEFAULT '',
  price       INTEGER NOT NULL DEFAULT 0,   -- charged only when not included in package
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS addons (
  id          SERIAL PRIMARY KEY,
  category    TEXT NOT NULL DEFAULT 'Extras',
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price       INTEGER NOT NULL DEFAULT 0,
  image_url   TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS occasions (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  image_url   TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS gallery (
  id          SERIAL PRIMARY KEY,
  image_url   TEXT NOT NULL,
  caption     TEXT NOT NULL DEFAULT '',
  category    TEXT NOT NULL DEFAULT 'General',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coupons (
  id            SERIAL PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL DEFAULT 'flat',      -- flat | percent
  value         INTEGER NOT NULL DEFAULT 0,
  min_amount    INTEGER NOT NULL DEFAULT 0,
  usage_limit   INTEGER,                           -- null = unlimited
  used_count    INTEGER NOT NULL DEFAULT 0,
  show_on_site  BOOLEAN NOT NULL DEFAULT true,
  expires_on    DATE,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  phone         TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'staff',     -- admin | staff
  branch_id     INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
  id                   SERIAL PRIMARY KEY,
  ref                  TEXT NOT NULL UNIQUE,
  branch_id            INTEGER NOT NULL REFERENCES branches(id),
  theatre_id           INTEGER NOT NULL REFERENCES theatres(id),
  slot_id              INTEGER NOT NULL REFERENCES slots(id),
  booking_date         DATE NOT NULL,
  slot_label           TEXT NOT NULL DEFAULT '',

  customer_name        TEXT NOT NULL,
  phone                TEXT NOT NULL,
  whatsapp             TEXT NOT NULL DEFAULT '',
  email                TEXT NOT NULL DEFAULT '',
  special_person_name  TEXT NOT NULL DEFAULT '',
  occasion             TEXT NOT NULL DEFAULT '',

  package_id           INTEGER REFERENCES packages(id) ON DELETE SET NULL,
  package_name         TEXT NOT NULL DEFAULT 'Custom',
  base_amount          INTEGER NOT NULL DEFAULT 0,
  guests               INTEGER NOT NULL DEFAULT 2,
  extra_persons        INTEGER NOT NULL DEFAULT 0,
  extra_person_amount  INTEGER NOT NULL DEFAULT 0,
  cake_id              INTEGER REFERENCES cakes(id) ON DELETE SET NULL,
  cake_name            TEXT NOT NULL DEFAULT '',
  cake_amount          INTEGER NOT NULL DEFAULT 0,
  items                JSONB NOT NULL DEFAULT '[]',  -- [{kind:'addon'|'custom', addon_id?, name, price, qty}]
  items_amount         INTEGER NOT NULL DEFAULT 0,
  coupon_code          TEXT NOT NULL DEFAULT '',
  discount             INTEGER NOT NULL DEFAULT 0,
  total                INTEGER NOT NULL DEFAULT 0,
  amount_paid          INTEGER NOT NULL DEFAULT 0,

  status               TEXT NOT NULL DEFAULT 'awaiting_payment',
                       -- awaiting_payment | payment_review | confirmed | completed | cancelled
  source               TEXT NOT NULL DEFAULT 'website',
                       -- website | whatsapp | walkin | phone | instagram | other
  payment_screenshot   TEXT NOT NULL DEFAULT '',
  hold_expires_at      TIMESTAMPTZ,
  notes                TEXT NOT NULL DEFAULT '',
  cancel_reason        TEXT NOT NULL DEFAULT '',
  created_by           TEXT NOT NULL DEFAULT 'customer',
  closed_at            TIMESTAMPTZ,
  closed_by            TEXT NOT NULL DEFAULT '',
  is_deleted           BOOLEAN NOT NULL DEFAULT false,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS bookings_slot_unique
  ON bookings (theatre_id, booking_date, slot_id)
  WHERE is_deleted = false AND status <> 'cancelled';
CREATE INDEX IF NOT EXISTS bookings_date_idx   ON bookings (booking_date);
CREATE INDEX IF NOT EXISTS bookings_phone_idx  ON bookings (phone);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);

CREATE TABLE IF NOT EXISTS payments (
  id          SERIAL PRIMARY KEY,
  booking_id  INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  amount      INTEGER NOT NULL,
  method      TEXT NOT NULL DEFAULT 'upi',   -- upi | cash | card | bank
  note        TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS booking_events (
  id          SERIAL PRIMARY KEY,
  booking_id  INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  details     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id          SERIAL PRIMARY KEY,
  booking_id  INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  to_phone    TEXT NOT NULL,
  kind        TEXT NOT NULL,                -- confirmation | reminder | reschedule | cancellation | custom
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'queued', -- queued | sent | failed | not_configured
  provider_id TEXT NOT NULL DEFAULT '',
  error       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          SERIAL PRIMARY KEY,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL DEFAULT '',
  details     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Shop expenses (Dec 2026): date, branch, name and amount. Staff add their own and may fix them on the day they were added.
CREATE TABLE IF NOT EXISTS expenses (
  id            SERIAL PRIMARY KEY,
  spent_on      DATE NOT NULL,
  branch_id     INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  name          TEXT NOT NULL,
  amount        INTEGER NOT NULL CHECK (amount > 0),
  created_by    TEXT NOT NULL DEFAULT '',
  created_by_id INTEGER,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_date_idx ON expenses (spent_on, branch_id);
-- How a refund was paid back (upi | cash | card | bank) and when, so the Revenue page's Cash / UPI cards can subtract it.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_method TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

-- Forward-compatible column additions for existing databases
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cake_id INTEGER REFERENCES cakes(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS testimonials (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  occasion    TEXT NOT NULL DEFAULT '',
  rating      INTEGER NOT NULL DEFAULT 5,
  text        TEXT NOT NULL,
  image_url   TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS faqs (
  id          SERIAL PRIMARY KEY,
  question    TEXT NOT NULL,
  answer      TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS enquiries (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL,
  email          TEXT NOT NULL DEFAULT '',
  branch         TEXT NOT NULL DEFAULT '',
  occasion       TEXT NOT NULL DEFAULT '',
  preferred_date DATE,
  message        TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'new',   -- new | contacted | converted | closed
  notes          TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE gallery ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS promos (
  id           SERIAL PRIMARY KEY,
  title        TEXT NOT NULL,
  text         TEXT NOT NULL DEFAULT '',
  image_url    TEXT NOT NULL DEFAULT '',
  coupon_code  TEXT NOT NULL DEFAULT '',
  link_url     TEXT NOT NULL DEFAULT '/book',
  button_label TEXT NOT NULL DEFAULT 'Book now',
  placement    TEXT NOT NULL DEFAULT 'popup',   -- popup | banner
  starts_on    DATE,
  ends_on      DATE,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  is_active    BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── Upgrades (idempotent) ─────────────────────────────────────────────────
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cake_kg NUMERIC(3,1) NOT NULL DEFAULT 0.5;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS included_addons JSONB NOT NULL DEFAULT '[]';  -- shown to guests: what the package already covers
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS package_includes JSONB NOT NULL DEFAULT '[]'; -- snapshot of the package inclusions at booking time
ALTER TABLE cakes ALTER COLUMN price SET DEFAULT 499;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='bookings' AND column_name='cake_size') THEN
    UPDATE bookings SET cake_kg = 1 WHERE cake_size = '1kg';
    ALTER TABLE bookings DROP COLUMN cake_size;
  END IF;
END $$;
ALTER TABLE cakes DROP COLUMN IF EXISTS price_1kg;

-- ─── Indexes for filters, search, pagination and joins ─────────────────────
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS bookings_live_date_idx   ON bookings (booking_date DESC, id DESC) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS bookings_branch_date_idx ON bookings (branch_id, booking_date);
CREATE INDEX IF NOT EXISTS bookings_theatre_date_idx ON bookings (theatre_id, booking_date);
CREATE INDEX IF NOT EXISTS bookings_source_idx      ON bookings (source);
CREATE INDEX IF NOT EXISTS bookings_created_idx     ON bookings (created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_hold_idx        ON bookings (hold_expires_at) WHERE status = 'awaiting_payment';
CREATE INDEX IF NOT EXISTS bookings_name_trgm_idx   ON bookings USING gin (customer_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS bookings_special_trgm_idx ON bookings USING gin (special_person_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS bookings_ref_trgm_idx    ON bookings USING gin (ref gin_trgm_ops);
CREATE INDEX IF NOT EXISTS payments_booking_idx     ON payments (booking_id);
CREATE INDEX IF NOT EXISTS events_booking_idx       ON booking_events (booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wa_booking_idx           ON whatsapp_messages (booking_id);
CREATE INDEX IF NOT EXISTS wa_created_idx           ON whatsapp_messages (created_at DESC);
CREATE INDEX IF NOT EXISTS wa_status_idx            ON whatsapp_messages (status);
CREATE INDEX IF NOT EXISTS enquiries_status_idx     ON enquiries (status, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_created_idx        ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS theatres_branch_idx      ON theatres (branch_id);
CREATE INDEX IF NOT EXISTS slots_theatre_idx        ON slots (theatre_id);
CREATE INDEX IF NOT EXISTS package_prices_theatre_idx ON package_prices (theatre_id);
CREATE INDEX IF NOT EXISTS gallery_live_idx         ON gallery (featured DESC, sort_order) WHERE is_active;

-- ─── Extra hours & slot blocks ─────────────────────────────────────────────
ALTER TABLE theatres ADD COLUMN IF NOT EXISTS extra_hour_price INTEGER NOT NULL DEFAULT 400;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS extra_hours INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS extra_hour_amount INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS slot_blocks (
  id          SERIAL PRIMARY KEY,
  theatre_id  INTEGER NOT NULL REFERENCES theatres(id) ON DELETE CASCADE,
  block_date  DATE NOT NULL,
  slot_id     INTEGER REFERENCES slots(id) ON DELETE CASCADE,  -- NULL = whole day
  reason      TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS slot_blocks_lookup_idx ON slot_blocks (theatre_id, block_date);
-- Actual start/end of the booked slot (slots can shift later when an earlier booking takes extra hours).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS slot_start TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS slot_end TEXT NOT NULL DEFAULT '';
-- Pack-priced add-ons, e.g. fog entry: [{"qty":1,"price":399,"label":"1 pot"},{"qty":2,"price":699,"label":"2 pots"}]. Empty = per piece at price.
ALTER TABLE addons ADD COLUMN IF NOT EXISTS price_tiers JSONB NOT NULL DEFAULT '[]';

-- Short slots: when an earlier booking's extra hours squeeze a slot, the free time left is sold as a 1 h or 1.5 h slot,
-- with packages at this much less. The room-only (Custom) price stays the same.
ALTER TABLE theatres ADD COLUMN IF NOT EXISTS short_slot_discount INTEGER NOT NULL DEFAULT 400;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS short_slot BOOLEAN NOT NULL DEFAULT false;

-- Sessions signed before this time are rejected (set when a password changes).
ALTER TABLE users ADD COLUMN IF NOT EXISTS sessions_valid_after TIMESTAMPTZ;

-- Home page "Our story" branch cards: own text and photo (empty = address + branch photo).
ALTER TABLE branches ADD COLUMN IF NOT EXISTS story_text  TEXT NOT NULL DEFAULT '';
ALTER TABLE branches ADD COLUMN IF NOT EXISTS story_image TEXT NOT NULL DEFAULT '';

-- Home page "Our celebrations, in motion" videos (Admin → Website → Videos).
CREATE TABLE IF NOT EXISTS showcase_videos (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  room        TEXT NOT NULL DEFAULT '',
  video_url   TEXT NOT NULL,
  poster_url  TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS showcase_videos_live_idx ON showcase_videos (sort_order, id) WHERE is_active;

-- Foreign keys without an index make deletes of the parent row scan the whole child table.
CREATE INDEX IF NOT EXISTS bookings_slot_idx        ON bookings (slot_id);
CREATE INDEX IF NOT EXISTS bookings_package_idx     ON bookings (package_id) WHERE package_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bookings_cake_idx        ON bookings (cake_id) WHERE cake_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS slot_blocks_slot_idx     ON slot_blocks (slot_id) WHERE slot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_branch_idx         ON users (branch_id) WHERE branch_id IS NOT NULL;
-- WhatsApp delivery receipts look messages up by Meta's message id.
CREATE INDEX IF NOT EXISTS wa_provider_idx          ON whatsapp_messages (provider_id) WHERE provider_id <> '';
-- Live content lists (home page, booking page).
CREATE INDEX IF NOT EXISTS promos_live_idx          ON promos (sort_order, id DESC) WHERE is_active;
CREATE INDEX IF NOT EXISTS occasions_live_idx       ON occasions (sort_order, id) WHERE is_active;
-- Short slots (Dec 2026): short_slot_discount is the ₹ off packages for a slot of up to 1 hour; this is for up to 1½ hours.
-- No discount for slots starting at 9 PM or later. The amount given is kept on the booking so later edits keep it.
ALTER TABLE theatres ADD COLUMN IF NOT EXISTS short_slot_discount_90 INTEGER NOT NULL DEFAULT 300;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS short_discount INTEGER;
-- Add-on price per branch: {"<branch id>": {"price": 349, "tiers": {"2": 649}}}. Missing = the normal price.
ALTER TABLE addons ADD COLUMN IF NOT EXISTS branch_prices JSONB NOT NULL DEFAULT '{}';
-- Store file bytes uncompressed so a video can be streamed in byte ranges without reading the whole file.
ALTER TABLE files ALTER COLUMN data SET STORAGE EXTERNAL;

-- Per-branch menus (BTM, Dec 2026)
ALTER TABLE packages ADD COLUMN IF NOT EXISTS included_guests INTEGER;                     -- people the price covers; NULL = the room's own number
ALTER TABLE packages ADD COLUMN IF NOT EXISTS couple_discount INTEGER NOT NULL DEFAULT 0;  -- ₹ off when exactly 2 guests
ALTER TABLE package_prices ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false; -- no longer sold; kept so old bookings can still be edited
ALTER TABLE cakes ADD COLUMN IF NOT EXISTS branch_id INTEGER;                              -- NULL / 0 = every branch
ALTER TABLE addons ADD COLUMN IF NOT EXISTS branch_id INTEGER;  -- NULL/0 = every branch

-- People the room-only (Custom) price covers; NULL = the room's own "Guests included".
ALTER TABLE theatres ADD COLUMN IF NOT EXISTS custom_guests INTEGER;
-- This branch's own "Good to know" lines (ticket + WhatsApp); empty = the website-wide list.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS visit_notes JSONB NOT NULL DEFAULT '[]';
-- Optional age or anniversary number of the special person, e.g. "25".
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS age_number TEXT NOT NULL DEFAULT '';
-- Money returned to the guest when a booking is cancelled (entered by staff; sent in the WhatsApp message).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_amount INTEGER NOT NULL DEFAULT 0;
-- Custom times (Dec 2026): the team can book any start/end. The booking is filed under the usual slot it overlaps most
-- closely (slot_id) but keeps its own slot_start / slot_end; free time around it is re-split by the day schedule.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS custom_time BOOLEAN NOT NULL DEFAULT false;
-- Two short custom times can share one long usual slot, so custom bookings are left out of the one-booking-per-slot rule
-- (the day schedule, under the theatre-day lock, keeps them from overlapping).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'bookings_slot_unique' AND indexdef NOT LIKE '%custom_time%') THEN
    DROP INDEX bookings_slot_unique;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_slot_unique
  ON bookings (theatre_id, booking_date, slot_id)
  WHERE is_deleted = false AND status <> 'cancelled' AND NOT custom_time;

-- How a branch is written in WhatsApp messages ("Hosa Road, Electronic City"); empty = the branch name. Edit in Admin → Branches.
ALTER TABLE branches ADD COLUMN IF NOT EXISTS message_name TEXT NOT NULL DEFAULT '';
UPDATE branches SET message_name = 'Hosa Road, Electronic City' WHERE message_name = '' AND name = 'Electronic City';
UPDATE branches SET message_name = '9th Main Road, BTM 1st Stage' WHERE message_name = '' AND name = 'BTM 1st Stage';

-- What each payment was for (Dec 2026): 'final' = the balance, taken when the booking was completed, after it, or on/after
-- the booking date (staff often collect it with "Add payment" on the day, then complete). 'advance' = the booking's first
-- payment, and anything paid before the booking date. The Revenue tab splits money received by it. Older payments are
-- labelled once here; a payment saved without a label is labelled on the next start (same rule as lib/server/bookings.ts).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT '';
UPDATE payments p SET kind = CASE
    WHEN p.note = 'Final payment on completion'
      OR (bk.closed_at IS NOT NULL AND p.created_at >= bk.closed_at)
      OR ((p.created_at AT TIME ZONE 'Asia/Kolkata')::date >= bk.booking_date
          AND EXISTS (SELECT 1 FROM payments e WHERE e.booking_id = p.booking_id AND (e.created_at, e.id) < (p.created_at, p.id)))
    THEN 'final' ELSE 'advance' END
  FROM bookings bk WHERE bk.id = p.booking_id AND p.kind = '';
