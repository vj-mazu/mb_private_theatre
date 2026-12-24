/**
 * Movie Bash — database setup / migration.
 *
 *   node scripts/db-setup.js            create tables (idempotent) and seed an empty DB
 *   node scripts/db-setup.js --reset    DROP everything, recreate, import data/store.json
 *
 * Reads DATABASE_URL from .env.local.
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const { ensureContent } = require('./db-content');

const root = path.join(__dirname, '..');
for (const file of ['.env.local', '.env']) {
  const p = path.join(root, file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
  }
}

let url = (process.env.DATABASE_URL || '').trim().replace(/^["']|["']$/g, '');
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
// Same rules as lib/server/db.ts: hosted databases (Supabase) use SSL; an sslmode= in the URL is handled here instead.
const useSsl = /^(true|1|yes)$/i.test((process.env.DATABASE_SSL || '').trim()) || /supabase\.(co|com)/i.test(url);
if (useSsl) url = url.replace(/([?&])sslmode=[^&]*&?/i, '$1').replace(/[?&]$/, '');
const ssl = useSsl ? { rejectUnauthorized: false } : false;
const pool = new Pool({ connectionString: url, ssl });

/** Creates the database named in DATABASE_URL if it does not exist yet (needs a user with CREATEDB, e.g. postgres). */
async function ensureDatabase() {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.replace(/^\//, ''));
  if (!/^[A-Za-z0-9_]+$/.test(name)) return;
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const { Client } = require('pg');
  const c = new Client({ connectionString: admin.toString(), ssl });
  try {
    await c.connect();
    const { rowCount } = await c.query('SELECT 1 FROM pg_database WHERE datname=$1', [name]);
    if (!rowCount) { await c.query(`CREATE DATABASE "${name}"`); console.log(`Created database "${name}".`); }
  } catch (err) {
    console.log(`(Could not check/create database automatically: ${err.message})`);
  } finally {
    await c.end().catch(() => {});
  }
}

const LEGACY_TABLES = [
  'booking_custom_items', 'booking_edit_history', 'booking_closure_records', 'booking_cancellation_records',
  'payment_transactions', 'staff_users', 'site_settings', 'audit_logs', 'customers', 'time_slots',
  'booking_addons', 'enquiries', 'newsletter_subscribers', 'faqs', 'testimonials',
];
const TABLES = [
  'showcase_videos', 'expenses', 'audit_log', 'whatsapp_messages', 'booking_events', 'payments', 'bookings', 'users', 'coupons', 'gallery',
  'occasions', 'addons', 'cakes', 'package_prices', 'packages', 'slots', 'theatres', 'branches', 'settings', 'files',
];

const to24 = (t) => {
  const m = String(t).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return String(t);
  let h = Number(m[1]);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h !== 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};

const CAKES = [
  ['Alphonso Mango', 'alphonso-mango'], ['Mango Forest', 'mango-forest'], ['Pineapple Forest', 'pineapple-forest'],
  ['Blueberry', 'blueberry'], ['Black Currant', 'black-currant'], ['Strawberry Bliss', 'strawberry-bliss'],
  ['Choco Truffle', 'choco-truffle'], ['Black Forest', 'black-forest'], ['White Forest', 'white-forest'],
  ['Butterscotch Crunch', 'butterscotch-crunch'], ['Irish Coffee', 'irish-coffee'],
];

const ADDONS = [
  ['Entry', 'Fog Entry (2 pots)', '2 pots of dense fog for a cinematic walk-in.', 499, '/images/addons/fog-entry.webp'],
  ['Entry', 'Cold Pyro Sparklers', '2 indoor-safe cold pyro fountains.', 399, '/images/addons/cold-pyro.webp'],
  ['Entry', 'Bubble Entry', 'Bubble machine for a dreamy entry.', 399, '/images/addons/bubble-entry-party.webp'],
  ['Decor', 'LED Name / Number Board', 'Custom glowing name or number.', 299, '/images/addons/led-name-board.webp'],
  ['Gifts', 'Red Rose Bouquet', 'Fresh hand-tied red roses.', 499, '/images/addons/rose-bouquet.webp'],
  ['Gifts', 'Teddy Mascot Surprise', 'Giant teddy mascot appearance.', 699, '/images/addons/teddy-mascot.webp'],
  ['Photography', 'DSLR Photography', 'Dedicated photographer, edited photos.', 999, '/images/addons/dslr-photography.webp'],
  ['Photography', 'iPhone Reel', 'Short edited reel shot on iPhone.', 499, '/images/addons/iphone-reel.webp'],
];

const PACKAGES = [
  {
    name: 'Standard', tagline: 'Everything you need for a perfect celebration', highlight: true,
    includes: ['500g cake (choose flavour)', 'Fog entry (1 pot)', 'Celebration decoration', 'LED name & number board', 'Neon light (Happy Birthday / Love)', 'Big screen with projector & quality sound system'],
    price: (t) => t.standard_price || (t.capacity <= 2 ? 1499 : 2200),
  },
  {
    name: 'Premium', tagline: 'The grand celebration with every effect', highlight: false,
    includes: ['500g cake (choose flavour)', 'Fog entry (2 pots)', 'Grand themed decoration', 'Cold pyro entry', 'Rose petals & candle heart', 'Personalised LED name', 'Bubble machine', 'Big screen with projector & quality sound system'],
    price: (t) => t.premium_price || (t.capacity <= 2 ? 2800 : 3500),
  },
];

const OCCASION_IMAGES = {
  'Birthday Party': '/images/couple_3.webp', Anniversary: '/images/couple_6.webp',
  'Date & Proposal': '', 'Bachelorette Party': '',
  Farewell: '/images/occasion-farewell.webp', 'Baby Shower': '/images/ambience_3.webp', 'Corporate Event': '/images/ambience_1.webp',
};

const legacyCouponRows = [];

/** First admin account. Uses ADMIN_USERNAME / ADMIN_PASSWORD, or prints a one-time random password to the log. */
/** Inserts the rows of a Movie Bash backup-format file into an empty database (one transaction). */
async function seedFromFile(client, file) {
  const ORDER = ['files', 'settings', 'branches', 'theatres', 'slots', 'packages', 'package_prices', 'cakes', 'addons', 'occasions',
    'gallery', 'coupons', 'promos', 'testimonials', 'faqs'];
  const seed = JSON.parse(require('zlib').gunzipSync(fs.readFileSync(file)).toString('utf8'));
  const { rows: colRows } = await client.query("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public'");
  const columns = {};
  for (const r of colRows) (columns[r.table_name] ||= {})[r.column_name] = r.data_type;
  await client.query('BEGIN');
  try {
    for (const table of ORDER) {
      const rows = seed.tables[table] || [];
      const types = columns[table] || {};
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => c in types);
        const values = cols.map((c) => {
          const v = row[c];
          if (v === null || v === undefined) return null;
          if (types[c] === 'bytea') return Buffer.from(v, 'base64');
          if ((types[c] === 'jsonb' || types[c] === 'json') && typeof v !== 'string') return JSON.stringify(v);
          return v;
        });
        await client.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT DO NOTHING`, values);
      }
      if (types.id && types.id !== 'uuid') {
        await client.query(`SELECT setval(pg_get_serial_sequence('${table}','id'), GREATEST(COALESCE((SELECT MAX(id) FROM ${table}), 1), 1))`);
      }
      if (rows.length) console.log(`  ${table.padEnd(16)} ${rows.length}`);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

/**
 * ADMIN_USERNAME + ADMIN_PASSWORD (10+ characters) create the main admin login the first time (every deploy / container start
 * checks it). Once that login exists its password is NOT reset on later starts, so a password changed in Admin -> Staff stays
 * changed. To force the .env password back (e.g. it was forgotten), set ADMIN_PASSWORD_RESET=1 for one start, then remove it.
 * The login is always kept an active admin. Other users are untouched. Returns true when the login is ready.
 */
async function syncEnvAdmin(client) {
  const username = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const reset = /^(1|true|yes)$/i.test(String(process.env.ADMIN_PASSWORD_RESET || '').trim());
  if (!username || !password) {
    console.log('! ADMIN_USERNAME / ADMIN_PASSWORD are not set (names must be exactly these, in capitals) - admin login left unchanged.');
    return false;
  }
  if (password.length < 10) {
    console.log(`! ADMIN_PASSWORD is shorter than 10 characters, so it was NOT applied to "${username}". Use 10+ characters.`);
    return false;
  }
  const { rows } = await client.query(
    `INSERT INTO users (name, username, password_hash, role, is_active) VALUES ('Administrator', $1, $2, 'admin', true)
     ON CONFLICT (username) DO UPDATE SET role='admin', is_active=true${reset ? ', password_hash=EXCLUDED.password_hash, sessions_valid_after=now()' : ''}
     RETURNING (xmax = 0) AS created`,
    [username, bcrypt.hashSync(password, 10)]);
  if (rows[0]?.created) console.log(`Admin login "${username}" created (password from ADMIN_PASSWORD).`);
  else if (reset) console.log(`Admin login "${username}": password reset to ADMIN_PASSWORD (ADMIN_PASSWORD_RESET is on - remove it now).`);
  else console.log(`Admin login "${username}" is ready (password kept; set ADMIN_PASSWORD_RESET=1 to put the .env password back).`);
  return true;
}

async function createFirstAdmin(client) {
  if (await syncEnvAdmin(client)) return;
  const username = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
  let password = process.env.ADMIN_PASSWORD || '';
  if (password.length < 10) {
    password = require('crypto').randomBytes(9).toString('base64url');
    console.log('============================================================');
    console.log(`  First admin created:  username "${username}"  password "${password}"`);
    console.log('  Sign in at /admin/login and change it under Staff.');
    console.log('============================================================');
  }
  await client.query("INSERT INTO users (name, username, password_hash, role) VALUES ('Administrator', $1, $2, 'admin') ON CONFLICT (username) DO NOTHING",
    [username, bcrypt.hashSync(password, 10)]);
}

async function main() {
  await ensureDatabase();
  const reset = process.argv.includes('--reset');
  const client = await pool.connect();
  try {
    if (reset) {
      const bookingCount = await client.query("SELECT to_regclass('public.bookings') AS t");
      if (bookingCount.rows[0].t) {
        const cols = await client.query("SELECT column_name FROM information_schema.columns WHERE table_name='bookings' AND column_name='ref'");
        if (cols.rowCount) {
          const n = await client.query('SELECT count(*)::int AS n FROM bookings');
          if (n.rows[0].n > 0 && !process.argv.includes('--force')) {
            throw new Error(`New-schema bookings table already has ${n.rows[0].n} rows. Re-run with --force to wipe.`);
          }
        }
      }
      const legacyCoupons = await client.query("SELECT 1 FROM information_schema.columns WHERE table_name='coupons' AND column_name='discount_value'");
      if (legacyCoupons.rowCount) {
        const { rows } = await client.query('SELECT code, discount_type, discount_value, min_booking_amount, is_active FROM coupons');
        legacyCouponRows.push(...rows);
      }
      console.log('Dropping legacy + current tables…');
      await client.query(`DROP TABLE IF EXISTS ${[...LEGACY_TABLES, ...TABLES].join(', ')} CASCADE`);
    }

    await client.query(fs.readFileSync(path.join(root, 'db', 'schema.sql'), 'utf8'));
    console.log('Schema ready.');

    const { rows: [{ n: branchCount }] } = await client.query('SELECT count(*)::int AS n FROM branches');
    if (branchCount > 0) {
      await ensureContent(client);
      const { rows: [{ n: userCount }] } = await client.query('SELECT count(*)::int AS n FROM users');
      if (!userCount) await createFirstAdmin(client);
      else await syncEnvAdmin(client);
      console.log('Data already present — content checked.');
      return;
    }

    const storePath = path.join(root, 'data', 'store.json');
    const seedPath = path.join(root, 'db', 'seed.json.gz');
    // Empty database (e.g. a new cloud deployment): load the starter content once - theatres, slots, prices,
    // packages, cakes, add-ons, photos and settings. Never runs again once branches exist.
    if (!fs.existsSync(storePath) && fs.existsSync(seedPath)) {
      await seedFromFile(client, seedPath);
      await ensureContent(client);
      await createFirstAdmin(client);
      console.log('Empty database - starter content loaded (no bookings).');
      return;
    }
    const store = fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, 'utf8')) : {};
    await client.query('BEGIN');

    // Branches
    for (const [i, b] of (store.branches || []).entries()) {
      await client.query(
        'INSERT INTO branches (id, name, slug, address, phone, map_url, image_url, sort_order, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [b.id, String(b.name).replace(/^Movie Bash\s*[–-]\s*/i, ''), b.slug, b.address, b.phone, b.map_url || '', b.image_url || '', i, b.is_active !== 0]
      );
    }

    // Theatres
    for (const [i, t] of (store.theatres || []).entries()) {
      const isCouple = t.capacity <= 2;
      await client.query(
        `INSERT INTO theatres (id, branch_id, name, base_capacity, max_capacity, base_price, extra_person_price, image_url, images, video_url, sort_order, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [t.id, t.branch_id, t.name, t.capacity, isCouple ? 4 : 12, t.custom_price || t.base_price, t.extra_person_price || (isCouple ? 99 : 149),
          t.image_url || '', JSON.stringify(t.images || (t.image_url ? [t.image_url] : [])), /\.mp4$/.test(t.video_url || '') ? t.video_url : '', i, t.is_active !== 0]
      );
    }

    // Slots
    for (const s of store.timeSlots || []) {
      await client.query('INSERT INTO slots (id, theatre_id, start_time, end_time, sort_order, is_active) VALUES ($1,$2,$3,$4,$5,$6)',
        [s.id, s.theatre_id, to24(s.start_time), to24(s.end_time), s.sort_order || 0, s.is_active !== 0]);
    }

    // Packages + per-theatre prices
    for (const [i, p] of PACKAGES.entries()) {
      const { rows: [pkg] } = await client.query(
        'INSERT INTO packages (name, tagline, includes, highlight, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [p.name, p.tagline, JSON.stringify(p.includes), p.highlight, i]
      );
      for (const t of store.theatres || []) {
        await client.query('INSERT INTO package_prices (package_id, theatre_id, price) VALUES ($1,$2,$3)', [pkg.id, t.id, p.price(t)]);
      }
    }

    for (const [i, [name, file]] of CAKES.entries()) {
      await client.query('INSERT INTO cakes (name, image_url, price, sort_order) VALUES ($1,$2,$3,$4)', [name, `/images/cakes/${file}.webp`, 499, i]);
    }
    for (const [i, a] of ADDONS.entries()) {
      await client.query('INSERT INTO addons (category, name, description, price, image_url, sort_order) VALUES ($1,$2,$3,$4,$5,$6)', [...a, i]);
    }
    for (const [i, o] of (store.occasions || []).entries()) {
      await client.query('INSERT INTO occasions (name, image_url, sort_order, is_active) VALUES ($1,$2,$3,$4)',
        [o.name, OCCASION_IMAGES[o.name] || o.image_url || '', i, o.is_active !== 0]);
    }

    // Gallery from existing photos
    const imgDir = path.join(root, 'public', 'images');
    const photos = fs.readdirSync(imgDir).filter((f) => /^(couple|celebration|ambience)_\d+\.webp$/.test(f)).sort();
    for (const [i, f] of photos.entries()) {
      const category = f.startsWith('couple') ? 'Couples' : f.startsWith('celebration') ? 'Celebrations' : 'Ambience';
      await client.query('INSERT INTO gallery (image_url, category, sort_order) VALUES ($1,$2,$3)', [`/images/${f}`, category, i]);
    }

    // Coupons (store.json + whatever the old Postgres table had)
    for (const c of [...(store.coupons || []), ...legacyCouponRows]) {
      await client.query(
        'INSERT INTO coupons (code, discount_type, value, min_amount, is_active) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (code) DO NOTHING',
        [String(c.code).toUpperCase(), c.discount_type === 'percentage' ? 'percent' : 'flat', Math.round(c.discount_value), Math.round(c.min_booking_amount || 0), c.is_active !== 0]
      );
    }

    // Users
    const users = store.adminUsers || [];
    for (const u of users) {
      await client.query('INSERT INTO users (name, username, phone, password_hash, role, branch_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [u.name, u.username || u.email, u.phone || '', u.password_hash, u.role === 'super_admin' ? 'admin' : 'staff', u.branch_id || null, u.is_active !== 0]);
    }
    if (!users.length) await createFirstAdmin(client);

    // Settings
    const s = store.siteSettings || {};
    const settings = {
      business: {
        name: 'Movie Bash', phone: s.business_phone || s.primary_phone || '+91 99029 23656',
        whatsapp: s.whatsapp_number || '919902923656', email: s.business_email || 'bookmoviebash@gmail.com',
        instagram: s.instagram_url || '', facebook: s.facebook_url || '', youtube: s.youtube_url || '',
      },
      payment: { upi_id: '9949824897@ybl', payee_name: 'MADHAVARAPU RATHAMMA', advance_amount: Number(s.advance_amount_flat) || 500 },
      booking: { slot_cutoff_minutes: 0, hold_minutes: 20, max_extra_hours: 0 },
      hero: {
        title: 'Your private theatre for every celebration',
        subtitle: 'Birthdays, anniversaries, proposals and movie nights — in Electronic City and BTM 1st Stage, Bengaluru.',
        images: ['/images/hero_8388.webp', '/images/btm/gold-luxe-birthday-1.webp', '/images/couple_2.webp', '/images/celebration_5.webp'],
      },
      announcement: { enabled: !!s.announcement_enabled, text: s.announcement_text || '' },
      stats: { rating: 5, reviews: Number(s.google_reviews_count) || 0, celebrations: Number(s.bookings_completed_count) || 0 },
    };
    for (const [key, value] of Object.entries(settings)) {
      await client.query('INSERT INTO settings (key, value) VALUES ($1,$2)', [key, JSON.stringify(value)]);
    }

    // Bookings
    const slotById = new Map((store.timeSlots || []).map((x) => [x.id, x]));
    const theatreById = new Map((store.theatres || []).map((x) => [x.id, x]));
    const statusMap = { confirmed: 'confirmed', completed: 'completed', closed: 'completed', cancelled: 'cancelled', pending: 'payment_review' };
    for (const b of store.bookings || []) {
      const slot = slotById.get(b.slot_id);
      const theatre = theatreById.get(b.theatre_id);
      if (!slot || !theatre) { console.warn('Skipping booking with unknown slot/theatre:', b.booking_ref); continue; }
      const items = [
        ...(b.addons || []).map((a) => ({ kind: 'addon', addon_id: null, name: a.addon_name || a.name, price: Number(a.price) || 0, qty: Number(a.quantity) || 1 })),
        ...(b.custom_item_name ? [{ kind: 'custom', name: b.custom_item_name, price: Number(b.custom_item_amount) || 0, qty: 1 }] : []),
      ];
      const itemsAmount = items.reduce((sum, it) => sum + it.price * it.qty, 0);
      const extraPersons = Number(b.extra_guests || b.extra_persons || 0);
      const { rows: [row] } = await client.query(
        `INSERT INTO bookings (ref, branch_id, theatre_id, slot_id, booking_date, slot_label, customer_name, phone, whatsapp, email,
           special_person_name, occasion, package_name, base_amount, guests, extra_persons, extra_person_amount, cake_name, items, items_amount,
           discount, total, amount_paid, status, source, payment_screenshot, notes, cancel_reason, is_deleted, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30) RETURNING id`,
        [b.booking_ref, b.branch_id, b.theatre_id, b.slot_id, b.booking_date, `${slot.start_time} – ${slot.end_time}`,
          b.customer_name, String(b.customer_phone || '').replace(/\D/g, '').slice(-10), b.whatsapp_number || '', b.customer_email || '',
          b.special_person_name || b.screen_name || '', (store.occasions || []).find((o) => o.id === b.occasion_id)?.name || b.occasion || '',
          b.package_type ? b.package_type[0].toUpperCase() + b.package_type.slice(1) : 'Custom', Math.round(b.subtotal || 0) - extraPersons * (theatre.extra_person_price || 150),
          b.guests || theatre.capacity, extraPersons, extraPersons * (theatre.extra_person_price || 150), b.cake_flavor || '', JSON.stringify(items), itemsAmount,
          Math.round(b.discount || 0), Math.round(b.total || 0), Math.round(b.advance_paid || 0),
          b.is_deleted ? 'cancelled' : (statusMap[b.status] || 'confirmed'), b.source === 'web' ? 'website' : (b.source || 'website'),
          b.payment_screenshot || '', b.notes || '', b.cancelled_reason || '', !!b.is_deleted, b.created_at || new Date().toISOString()]
      );
      if (b.advance_paid > 0) {
        await client.query("INSERT INTO payments (booking_id, amount, method, note, recorded_by, kind) VALUES ($1,$2,$3,$4,$5,'advance')",
          [row.id, Math.round(b.advance_paid), b.payment_type || 'upi', 'Advance (imported)', 'migration']);
      }
    }

    await client.query('UPDATE bookings b SET package_id=p.id FROM packages p WHERE lower(b.package_name)=lower(p.name)');
    await client.query('UPDATE bookings b SET cake_id=c.id FROM cakes c WHERE lower(b.cake_name)=lower(c.name)');

    // Keep sequences in step with explicitly inserted ids
    for (const t of ['branches', 'theatres', 'slots']) {
      await client.query(`SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}), 1))`);
    }
    await client.query('COMMIT');
    await ensureContent(client);
    console.log(fs.existsSync(storePath) ? 'Imported data from data/store.json.' : 'Fresh database ready (restore a backup to load your data).');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => { console.error('Setup failed:', err.message); process.exit(1); });
