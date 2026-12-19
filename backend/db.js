const crypto = require('crypto');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const DB_PATH = path.join(__dirname, 'influzo.db');

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Failed to connect to SQLite database:', err.message);
    process.exit(1);
  }
});

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

async function initDb() {
  await run('PRAGMA foreign_keys = ON;');

  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_sub TEXT UNIQUE,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      name TEXT NOT NULL,
      picture TEXT,
      instagram_handle TEXT,
      role TEXT NOT NULL DEFAULT 'creator',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const userCols = await all('PRAGMA table_info(users);');
  const colNames = new Set(userCols.map((c) => c.name));
  if (!colNames.has('password_hash')) {
    await run('ALTER TABLE users ADD COLUMN password_hash TEXT;');
  }
  if (!colNames.has('instagram_handle')) {
    await run('ALTER TABLE users ADD COLUMN instagram_handle TEXT;');
  }
  if (!colNames.has('bio')) {
    await run('ALTER TABLE users ADD COLUMN bio TEXT;');
  }
  if (!colNames.has('city')) {
    await run("ALTER TABLE users ADD COLUMN city TEXT DEFAULT 'Kolkata';");
  }

  await run(`
    CREATE TABLE IF NOT EXISTS creators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      handle TEXT UNIQUE NOT NULL,
      niche TEXT NOT NULL,
      language TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Kolkata',
      followers INTEGER NOT NULL DEFAULT 0,
      avg_views INTEGER NOT NULL DEFAULT 0,
      rate_reel INTEGER NOT NULL,
      completed_deals INTEGER NOT NULL DEFAULT 0,
      rating REAL NOT NULL DEFAULT 4.8,
      upi_id TEXT,
      status TEXT NOT NULL DEFAULT 'Pending Review',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  const creatorCols = await all('PRAGMA table_info(creators);');
  const creatorColNames = new Set(creatorCols.map((c) => c.name));
  if (!creatorColNames.has('completed_deals')) {
    await run('ALTER TABLE creators ADD COLUMN completed_deals INTEGER NOT NULL DEFAULT 0;');
  }
  if (!creatorColNames.has('rating')) {
    await run('ALTER TABLE creators ADD COLUMN rating REAL NOT NULL DEFAULT 4.8;');
  }

  await run(`
    CREATE TABLE IF NOT EXISTS brands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      industry TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Kolkata',
      genuinity_score INTEGER NOT NULL DEFAULT 95,
      verified INTEGER NOT NULL DEFAULT 1,
      completed_campaigns INTEGER NOT NULL DEFAULT 0,
      total_paid_inr INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      brand_name TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      niche TEXT NOT NULL,
      creator_budget INTEGER NOT NULL,
      management_fee INTEGER NOT NULL,
      total_estimate INTEGER NOT NULL,
      brief TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'New Brief',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS campaign_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL,
      creator_user_id INTEGER NOT NULL,
      creator_name TEXT NOT NULL,
      creator_handle TEXT,
      status TEXT NOT NULL DEFAULT 'Applied',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(campaign_id, creator_user_id),
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
      FOREIGN KEY (creator_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS shortlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_user_id INTEGER NOT NULL,
      creator_id INTEGER NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(brand_user_id, creator_id),
      FOREIGN KEY (brand_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL DEFAULT 'kolkata-general',
      sender_id INTEGER NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS pitches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_user_id INTEGER NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_name TEXT NOT NULL,
      niche TEXT NOT NULL,
      proposed_budget INTEGER NOT NULL,
      deliverables TEXT NOT NULL,
      pitch_message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (sender_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS feed_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_user_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_handle TEXT,
      author_role TEXT NOT NULL,
      caption TEXT NOT NULL,
      media_url TEXT,
      niche TEXT NOT NULL DEFAULT 'Lifestyle',
      aspect_ratio TEXT NOT NULL DEFAULT '4:5',
      is_success_story INTEGER NOT NULL DEFAULT 0,
      brand_name TEXT,
      deal_value INTEGER NOT NULL DEFAULT 0,
      roi_metric TEXT,
      creator_rating REAL,
      brand_genuinity INTEGER,
      likes_count INTEGER NOT NULL DEFAULT 0,
      shares_count INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  const feedCols = await all('PRAGMA table_info(feed_posts);');
  const feedColNames = new Set(feedCols.map((c) => c.name));
  if (!feedColNames.has('is_success_story')) {
    await run('ALTER TABLE feed_posts ADD COLUMN is_success_story INTEGER NOT NULL DEFAULT 0;');
  }
  if (!feedColNames.has('brand_name')) {
    await run('ALTER TABLE feed_posts ADD COLUMN brand_name TEXT;');
  }
  if (!feedColNames.has('deal_value')) {
    await run('ALTER TABLE feed_posts ADD COLUMN deal_value INTEGER NOT NULL DEFAULT 0;');
  }
  if (!feedColNames.has('roi_metric')) {
    await run('ALTER TABLE feed_posts ADD COLUMN roi_metric TEXT;');
  }
  if (!feedColNames.has('creator_rating')) {
    await run('ALTER TABLE feed_posts ADD COLUMN creator_rating REAL;');
  }
  if (!feedColNames.has('brand_genuinity')) {
    await run('ALTER TABLE feed_posts ADD COLUMN brand_genuinity INTEGER;');
  }

  await run(`
    CREATE TABLE IF NOT EXISTS post_likes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(post_id, user_id),
      FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS milestones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tier_name TEXT UNIQUE NOT NULL,
      min_deals INTEGER NOT NULL,
      min_volume_inr INTEGER NOT NULL,
      commission_cut_percent INTEGER NOT NULL,
      perk_summary TEXT NOT NULL
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS deals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_name TEXT NOT NULL,
      creator_name TEXT NOT NULL,
      creator_handle TEXT NOT NULL,
      niche TEXT NOT NULL,
      deal_budget INTEGER NOT NULL,
      agency_cut_percent INTEGER NOT NULL DEFAULT 20,
      agency_fee_inr INTEGER NOT NULL,
      creator_payout_inr INTEGER NOT NULL,
      deliverables TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'Proposed',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS brand_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand_name TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      collab_goal TEXT NOT NULL,
      target_reach TEXT NOT NULL,
      budget_inr INTEGER NOT NULL,
      niche TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'New Inquiry',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await seedIfEmpty();
}

function hashSeedPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

async function seedIfEmpty() {
  const defaultHash = hashSeedPassword('influzo123');
  const demoUsers = [
    ['demo:admin', 'admin@fluenzly.in', 'Fluenzly Kolkata Ops', null, 'admin'],
    ['demo:brand', 'brand@fluenzly.in', 'Sienna Cafe & Roastery', null, 'brand'],
    ['demo:creator', 'creator@fluenzly.in', 'Arjun Sengupta', '@calcutta_plate', 'creator'],
  ];

  for (const [sub, email, name, handle, role] of demoUsers) {
    await run(
      `INSERT OR IGNORE INTO users (google_sub, email, password_hash, name, instagram_handle, role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sub, email, defaultHash, name, handle, role]
    );
    await run(
      `UPDATE users SET password_hash = ? WHERE email = ? AND (password_hash IS NULL OR password_hash = '')`,
      [defaultHash, email]
    );
  }

  const creatorCount = await get('SELECT COUNT(*) AS cnt FROM creators;');
  const brandUser = await get("SELECT id FROM users WHERE email = 'brand@fluenzly.in'");
  const creatorUser = await get("SELECT id FROM users WHERE email = 'creator@fluenzly.in'");
  const brandId = brandUser ? brandUser.id : 1;
  const creatorId = creatorUser ? creatorUser.id : 1;

  if (!creatorCount || creatorCount.cnt === 0) {
    const creators = [
      ['Arjun Sengupta', '@calcutta_plate', 'Food & Cafes', 'Bilingual', 'Kolkata', 84500, 31200, 12000, 'Vetted'],
      ['Rhea Mukherjee', '@ballygunge_edit', 'Fashion & Jewellery', 'English', 'Kolkata', 62000, 24500, 10500, 'Vetted'],
      ['Sayan Chakraborty', '@banglatech_sayan', 'Tech & Gadgets', 'Bengali', 'Kolkata', 112000, 42800, 15000, 'Vetted'],
      ['Mehek Agarwal', '@parkstreet_diaries', 'Lifestyle', 'Hindi', 'Kolkata', 39400, 15900, 7500, 'Vetted'],
      ['Debolina Bose', '@addawithdebo', 'Food & Cafes', 'Bengali', 'Kolkata', 51800, 21400, 9000, 'Vetted'],
      ['Ritwik Banerjee', '@saltlake_frames', 'Tech & Gadgets', 'Bilingual', 'Kolkata', 47200, 19300, 8500, 'Pending Review'],
      ['Tania Dasgupta', '@jamdani_muse', 'Fashion & Jewellery', 'Bengali', 'Kolkata', 73000, 28600, 11500, 'Vetted'],
      ['Kabir Malhotra', '@newtown_vibes', 'Lifestyle', 'English', 'Kolkata', 28900, 11400, 6000, 'Pending Review'],
    ];

    for (const c of creators) {
      await run(
        `INSERT OR IGNORE INTO creators (user_id, name, handle, niche, language, city, followers, avg_views, rate_reel, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [creatorId, ...c]
      );
    }
  }

  const campaignCount = await get('SELECT COUNT(*) AS cnt FROM campaigns;');
  if (!campaignCount || campaignCount.cnt === 0) {
    const campaigns = [
      ['Sienna Cafe & Roastery', 'hello@siennacollective.in', 'Food & Cafes', 45000, 'Monsoon tasting menu launch at Hindustan Park. Looking for 3 Kolkata food & cafe reel creators.'],
      ['Kalyani Heritage Jewels', 'brand@kalyanijewels.in', 'Fashion & Jewellery', 80000, 'Festive gold & polki collection lookbook reels in Bengali & English.'],
      ['GadgetBay Park Street', 'marketing@gadgetbay.in', 'Tech & Gadgets', 60000, 'Store opening reel coverage & hands-on smartphone camera reviews in Bengali/Bilingual.'],
      ['Ballygunge Looms', 'studio@ballygungelooms.in', 'Fashion & Jewellery', 35000, 'Handloom Jamdani saree styling reels with heritage Kolkata backdrops.'],
      ['Salt Lake Roast & Brew', 'team@roastandbrew.in', 'Lifestyle', 25000, 'Weekend specialty coffee & coworking lifestyle reels for Sector V creators.'],
    ];

    for (const [brand, email, niche, budget, brief] of campaigns) {
      const fee = Math.round(budget * 0.2);
      await run(
        `INSERT INTO campaigns (user_id, brand_name, contact_email, niche, creator_budget, management_fee, total_estimate, brief, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New Brief')`,
        [brandId, brand, email, niche, budget, fee, budget + fee, brief]
      );
    }
  }

  const pitchCount = await get('SELECT COUNT(*) AS cnt FROM pitches;');
  if (!pitchCount || pitchCount.cnt === 0) {
    await run(
      `INSERT INTO pitches (sender_user_id, sender_name, sender_role, target_type, target_name, niche, proposed_budget, deliverables, pitch_message, status)
       VALUES
         (?, 'Sienna Cafe & Roastery', 'brand', 'creator', '@calcutta_plate', 'Food & Cafes', 12000, '1 Tasting Reel + 3 Stories', 'Would love to host you at our Hindustan Park cafe for our new seasonal menu shoot.', 'Pending'),
         (?, 'Arjun Sengupta', 'creator', 'brand', 'Kalyani Heritage Jewels', 'Fashion & Jewellery', 15000, '2 Heritage Reels + 4 Stories', 'Can co-create a festive Kolkata heritage dining & jewellery storytelling series.', 'Pending'),
         (?, 'Sayan Chakraborty', 'creator', 'brand', 'GadgetBay Park Street', 'Tech & Gadgets', 16000, '1 Unboxing Reel + YouTube Short', 'High-retention Bengali tech audience in Kolkata; ready for launch-week store visit.', 'Accepted')`,
      [brandId, creatorId, creatorId]
    );
  }

  const chatCount = await get('SELECT COUNT(*) AS cnt FROM chat_messages;');
  if (!chatCount || chatCount.cnt === 0) {
    await run(
      `INSERT INTO chat_messages (room_id, sender_id, sender_name, sender_role, message)
       VALUES
         ('kolkata-general', ?, 'Fluenzly Kolkata Ops', 'admin', 'Welcome to the Kolkata Founding 25 Hub! All briefs, pitches, and payouts are managed right here.'),
         ('kolkata-general', ?, 'Sienna Cafe & Roastery', 'brand', 'Hi creators! Our Hindustan Park tasting brief (₹45,000 pool) is live in Open Brand Briefs.'),
         ('kolkata-general', ?, 'Arjun Sengupta', 'creator', 'Excited to collaborate! Sent a pitch for the seasonal menu reel.')`,
      [creatorId, brandId, creatorId]
    );
  }

  // Populate creator ratings & completed deals if still at default 0
  const creatorDealUpdates = [
    ['@calcutta_plate', 14, 4.9],
    ['@ballygunge_edit', 11, 4.9],
    ['@banglatech_sayan', 18, 5.0],
    ['@parkstreet_diaries', 7, 4.7],
    ['@addawithdebo', 9, 4.8],
    ['@saltlake_frames', 4, 4.6],
    ['@jamdani_muse', 12, 4.9],
    ['@newtown_vibes', 3, 4.5],
  ];
  for (const [handle, deals, rating] of creatorDealUpdates) {
    await run(
      'UPDATE creators SET completed_deals = ?, rating = ? WHERE handle = ? AND completed_deals = 0',
      [deals, rating, handle]
    );
  }

  // Seed verified Kolkata brands with genuinity scores
  const brandCount = await get('SELECT COUNT(*) AS cnt FROM brands;');
  if (!brandCount || brandCount.cnt === 0) {
    const brands = [
      ['Sienna Cafe & Roastery', 'Food & Cafes', 'Kolkata', 98, 1, 6, 240000],
      ['Kalyani Heritage Jewels', 'Fashion & Jewellery', 'Kolkata', 96, 1, 4, 310000],
      ['GadgetBay Park Street', 'Tech & Gadgets', 'Kolkata', 94, 1, 5, 285000],
      ['Ballygunge Looms', 'Fashion & Jewellery', 'Kolkata', 95, 1, 3, 145000],
      ['Salt Lake Roast & Brew', 'Lifestyle', 'Kolkata', 92, 1, 2, 75000],
    ];
    for (const b of brands) {
      await run(
        `INSERT OR IGNORE INTO brands (name, industry, city, genuinity_score, verified, completed_campaigns, total_paid_inr)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        b
      );
    }
  }

  // Enrich seeded feed_posts with completed marketing deal metrics
  await run(
    `UPDATE feed_posts
     SET is_success_story = 1, brand_name = 'Sienna Cafe & Roastery', deal_value = 45000,
         roi_metric = '3.8x Reach • 94K Views', creator_rating = 4.9, brand_genuinity = 98
     WHERE author_handle = '@calcutta_plate' AND is_success_story = 0`
  );
  await run(
    `UPDATE feed_posts
     SET is_success_story = 1, brand_name = 'Sienna Cafe & Roastery', deal_value = 45000,
         roi_metric = '100% On-Time Delivery', creator_rating = 4.8, brand_genuinity = 98
     WHERE author_handle = '@siennakolkata' AND is_success_story = 0`
  );
  await run(
    `UPDATE feed_posts
     SET is_success_story = 1, brand_name = 'Kalyani Heritage Jewels', deal_value = 80000,
         roi_metric = '4.2x Engagement • 112K Views', creator_rating = 4.9, brand_genuinity = 96
     WHERE author_handle = '@ballygunge_edit' AND is_success_story = 0`
  );
  await run(
    `UPDATE feed_posts
     SET is_success_story = 1, brand_name = 'GadgetBay Park Street', deal_value = 60000,
         roi_metric = '5.1x Conversion • 138K Views', creator_rating = 5.0, brand_genuinity = 94
     WHERE author_handle = '@banglatech_sayan' AND is_success_story = 0`
  );

  const feedCount = await get('SELECT COUNT(*) AS cnt FROM feed_posts;');

  const milestoneCount = await get('SELECT COUNT(*) AS cnt FROM milestones;');
  if (!milestoneCount || milestoneCount.cnt === 0) {
    const tiers = [
      ['Starter Tier', 0, 0, 20, 'Standard 20% Fluenzly agency management fee'],
      ['Silver Milestone', 5, 100000, 15, '5+ Deals or ₹1L+ volume → Fee drops to 15%'],
      ['Gold Milestone', 10, 250000, 12, '10+ Deals or ₹2.5L+ volume → Fee drops to 12%'],
      ['Founding 25 Elite', 15, 500000, 10, '15+ Deals or ₹5L+ volume → Half-fee 10% VIP cut'],
    ];
    for (const t of tiers) {
      await run(
        `INSERT OR IGNORE INTO milestones (tier_name, min_deals, min_volume_inr, commission_cut_percent, perk_summary)
         VALUES (?, ?, ?, ?, ?)`,
        t
      );
    }
  }
  if (!feedCount || feedCount.cnt === 0) {
    await run(
      `INSERT INTO feed_posts (author_user_id, author_name, author_handle, author_role, caption, media_url, niche, aspect_ratio, likes_count, shares_count)
       VALUES
         (?, 'Arjun Sengupta', '@calcutta_plate', 'creator', 'Golden hour tasting at Hindustan Park — monsoon menu reel drops tonight for Kolkata foodies.', 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=80', 'Food & Cafes', '4:5', 142, 19),
         (?, 'Sienna Cafe & Roastery', '@siennakolkata', 'brand', 'Hosting 3 vetted Kolkata creators this weekend for our new artisanal pour-over & bakehouse launch.', 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=80', 'Food & Cafes', '4:5', 98, 14),
         (?, 'Rhea Mukherjee', '@ballygunge_edit', 'creator', 'Festive handloom Jamdani styling on Park Street — pairing heritage weaves with contemporary gold.', 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=900&q=80', 'Fashion & Jewellery', '4:5', 215, 31),
         (?, 'Sayan Chakraborty', '@banglatech_sayan', 'creator', 'Testing flagship low-light camera sensors around Victoria Memorial for our Bengali tech community.', 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=900&q=80', 'Tech & Gadgets', '1:1', 176, 24)`,
      [creatorId, brandId, creatorId, creatorId]
    );
  }

  const dealCount = await get('SELECT COUNT(*) AS cnt FROM deals;');
  if (!dealCount || dealCount.cnt === 0) {
    await run(
      `INSERT INTO deals (brand_name, creator_name, creator_handle, niche, deal_budget, agency_cut_percent, agency_fee_inr, creator_payout_inr, deliverables, stage)
       VALUES
         ('Sienna Cafe & Roastery', 'Arjun Sengupta', '@calcutta_plate', 'Food & Cafes', 45000, 20, 9000, 36000, '2 Tasting Reels + 4 Stories', 'Completed'),
         ('Kalyani Heritage Jewels', 'Rhea Mukherjee', '@ballygunge_edit', 'Fashion & Jewellery', 80000, 15, 12000, 68000, '3 Lookbook Reels + 5 Stories', 'Active'),
         ('GadgetBay Park Street', 'Sayan Chakraborty', '@banglatech_sayan', 'Tech & Gadgets', 60000, 15, 9000, 51000, '1 Unboxing Reel + 1 Short', 'Negotiating')`
    );
  }
}

module.exports = {
  db,
  run,
  get,
  all,
  initDb,
};
