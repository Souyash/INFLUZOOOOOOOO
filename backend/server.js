require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');

const { initDb, run, get, all } = require('./db');
const { requireAuth, requireAdmin } = require('./authGuard');

const PORT = Number(process.env.PORT) || 5001;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://127.0.0.1:5500';

const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);
const ALLOWED_STATUSES = ['Pending Review', 'Vetted', 'Rejected'];
const ALLOWED_ROLES = ['brand', 'creator', 'influencer'];

const app = express();

// ============================================================================
// Global Middleware
// ============================================================================

app.use(
  cors({
    origin: FRONTEND_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// ============================================================================
// Helpers
// ============================================================================

function normalizeHandle(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function signUserToken(user) {
  if (!JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

/**
 * Detects phone numbers in chat messages (including spaced/dashed/obfuscated digits
 * and spelled-out digit words), while permitting currency amounts like ₹50,000.
 */
function containsPhoneNumber(text) {
  const raw = String(text || '');
  // Strip explicit currency expressions (e.g., ₹50,000, Rs. 1,25,000, INR 100000)
  const withoutCurrency = raw.replace(/(?:₹|rs\.?|inr)\s*[\d,]+(?:\.\d+)?/gi, ' ');

  // 1. Direct Indian mobile or international phone pattern
  if (/(?:\+?\d{1,3}[\s.-]*)?(?:\(?\d{3,5}\)?[\s.-]*)\d{3,5}[\s.-]*\d{3,5}/.test(withoutCurrency)) {
    const digitsOnly = withoutCurrency.replace(/\D/g, '');
    if (digitsOnly.length >= 7) return true;
  }

  // 2. Any 7+ digits hidden across spaces, dashes, dots, underscores, or brackets
  const collapsed = withoutCurrency.replace(/[\s\-._()[\]{}|/\\+]/g, '');
  if (/\d{7,}/.test(collapsed)) return true;

  // 3. Spelled-out phone numbers (7 or more digit words in one message)
  const digitWords = withoutCurrency
    .toLowerCase()
    .match(/\b(zero|one|two|three|four|five|six|seven|eight|nine|oh)\b/g);
  if (digitWords && digitWords.length >= 7) return true;

  return false;
}

// ============================================================================
// 1. Health Check
// ============================================================================

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Fluenzly API',
    auth: 'Google OAuth 2.0 + JWT',
  });
});

// ============================================================================
// 2. Authentication (Google OAuth 2.0 + Email/Password)
// ============================================================================

app.post('/api/auth/signup', async (req, res, next) => {
  try {
    const { name, email, password, role = 'creator', instagram_handle = null } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanRole = ALLOWED_ROLES.includes(role) ? role : 'creator';

    if (cleanName.length < 2 || !cleanEmail.includes('@') || !password || String(password).length < 6) {
      return res.status(400).json({
        error: 'Valid name, email, and password (min 6 characters) are required.',
      });
    }

    const existing = await get('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = hashPassword(password);
    const cleanHandle = instagram_handle ? normalizeHandle(instagram_handle) : null;
    const localSub = `local:${crypto.randomUUID()}`;

    const result = await run(
      `INSERT INTO users (google_sub, email, password_hash, name, instagram_handle, role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [localSub, cleanEmail, passwordHash, cleanName, cleanHandle, cleanRole]
    );

    const user = await get(
      'SELECT id, email, name, picture, instagram_handle, role, created_at FROM users WHERE id = ?',
      [result.lastID]
    );

    const token = signUserToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanEmail || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userRow = await get(
      'SELECT id, email, password_hash, name, picture, instagram_handle, role, created_at FROM users WHERE email = ?',
      [cleanEmail]
    );

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const { password_hash: _pw, ...user } = userRow;
    const token = signUserToken(user);
    return res.json({ token, user });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/auth/google', async (req, res, next) => {
  try {
    const { credential } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ error: 'Google ID token (credential) is required.' });
    }

    if (!GOOGLE_CLIENT_ID) {
      return res.status(500).json({ error: 'Server GOOGLE_CLIENT_ID is not configured.' });
    }

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired Google credential.' });
    }

    if (!payload || payload.email_verified !== true || !payload.email || !payload.sub) {
      return res.status(403).json({ error: 'Google account email must be verified.' });
    }

    const email = payload.email.toLowerCase();
    const googleSub = payload.sub;
    const name = payload.name || email.split('@')[0];
    const picture = payload.picture || null;

    let user = await get(
      'SELECT id, google_sub, email, name, picture, instagram_handle, role, created_at FROM users WHERE google_sub = ? OR email = ?',
      [googleSub, email]
    );

    if (!user) {
      const insert = await run(
        `INSERT INTO users (google_sub, email, name, picture, role)
         VALUES (?, ?, ?, ?, 'creator')`,
        [googleSub, email, name, picture]
      );
      user = await get(
        'SELECT id, google_sub, email, name, picture, instagram_handle, role, created_at FROM users WHERE id = ?',
        [insert.lastID]
      );
    } else {
      await run(
        'UPDATE users SET google_sub = ?, name = ?, picture = ? WHERE id = ?',
        [googleSub, name, picture, user.id]
      );
      user = await get(
        'SELECT id, google_sub, email, name, picture, instagram_handle, role, created_at FROM users WHERE id = ?',
        [user.id]
      );
    }

    const token = signUserToken(user);
    return res.json({ token, user });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    const user = await get(
      'SELECT id, google_sub, email, name, picture, instagram_handle, role, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (!user) {
      return res.status(404).json({ error: 'Authenticated user not found.' });
    }
    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 3. Creator Roster Endpoints
// ============================================================================

app.get('/api/creators', requireAuth, async (req, res, next) => {
  try {
    const { search = '', niche = 'All', language = 'All' } = req.query;
    const conditions = [];
    const params = [];

    if (String(search).trim()) {
      const term = `%${String(search).trim().toLowerCase()}%`;
      conditions.push('(LOWER(name) LIKE ? OR LOWER(handle) LIKE ?)');
      params.push(term, term);
    }

    if (niche && niche !== 'All') {
      conditions.push('niche = ?');
      params.push(String(niche));
    }

    if (language && language !== 'All') {
      conditions.push('language = ?');
      params.push(String(language));
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const creators = await all(
      `SELECT id, user_id, name, handle, handle AS instagram_handle, niche, language, city,
              followers, avg_views, avg_views AS avg_reel_views, rate_reel, rate_reel AS reel_rate,
              completed_deals, rating, status, created_at
       FROM creators
       ${whereClause}
       ORDER BY datetime(created_at) DESC, id DESC`,
      params
    );

    return res.json({ creators });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/creators', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = body.name;
    const handle = body.handle || body.instagram_handle;
    const niche = body.niche;
    const language = body.language;
    const city = body.city || 'Kolkata';
    const followers = body.followers ?? 0;
    const avg_views = body.avg_views ?? body.avg_reel_views ?? 0;
    const rate_reel = body.rate_reel ?? body.reel_rate;
    const upi_id = body.upi_id ?? null;

    const cleanName = String(name || '').trim();
    const cleanHandle = normalizeHandle(handle);
    const cleanNiche = String(niche || '').trim();
    const cleanLanguage = String(language || '').trim();
    const numericRate = Number(rate_reel);

    if (!cleanName || !cleanHandle || !cleanNiche || !cleanLanguage || !Number.isFinite(numericRate) || numericRate <= 0) {
      return res.status(400).json({
        error: 'Missing or invalid required fields: name, handle, niche, language, rate_reel.',
      });
    }

    const existing = await get(
      'SELECT id FROM creators WHERE LOWER(handle) = LOWER(?)',
      [cleanHandle]
    );
    if (existing) {
      return res.status(409).json({
        error: `Creator handle ${cleanHandle} already exists.`,
      });
    }

    const result = await run(
      `INSERT INTO creators (user_id, name, handle, niche, language, city, followers, avg_views, rate_reel, upi_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Review')`,
      [
        req.user.id,
        cleanName,
        cleanHandle,
        cleanNiche,
        cleanLanguage,
        String(city || 'Kolkata').trim(),
        Math.max(0, Math.round(Number(followers) || 0)),
        Math.max(0, Math.round(Number(avg_views) || 0)),
        Math.round(numericRate),
        upi_id ? String(upi_id).trim() : null,
      ]
    );

    const creator = await get(
      `SELECT id, user_id, name, handle, handle AS instagram_handle, niche, language, city,
              followers, avg_views, avg_views AS avg_reel_views, rate_reel, rate_reel AS reel_rate,
              status, created_at
       FROM creators WHERE id = ?`,
      [result.lastID]
    );

    return res.status(201).json({ creator });
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ error: 'Creator handle already exists.' });
    }
    return next(err);
  }
});

app.patch('/api/creators/:id/status', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid creator ID.' });
    }

    if (!ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Status must be one of: ${ALLOWED_STATUSES.join(', ')}.`,
      });
    }

    const result = await run('UPDATE creators SET status = ? WHERE id = ?', [status, id]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Creator not found.' });
    }

    const creator = await get(
      `SELECT id, user_id, name, handle, handle AS instagram_handle, niche, language, city,
              followers, avg_views, avg_views AS avg_reel_views, rate_reel, rate_reel AS reel_rate,
              completed_deals, rating, status, created_at
       FROM creators WHERE id = ?`,
      [id]
    );

    return res.json({ creator });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 4. Campaign Brief, Shortlist & Applications Endpoints
// ============================================================================

app.post('/api/campaigns', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const brand_name = body.brand_name;
    const contact_email = body.contact_email;
    const niche = body.niche || body.target_niche;
    const creator_budget = body.creator_budget;
    const brief = body.brief || body.brief_notes;

    const cleanBrand = String(brand_name || '').trim();
    const cleanEmail = String(contact_email || '').trim().toLowerCase();
    const cleanNiche = String(niche || '').trim();
    const cleanBrief = String(brief || '').trim();
    const budget = Math.round(Number(creator_budget));

    if (!cleanBrand || !cleanEmail.includes('@') || !cleanNiche || !cleanBrief || !Number.isFinite(budget) || budget <= 0) {
      return res.status(400).json({
        error: 'Missing or invalid required fields: brand_name, contact_email, niche, creator_budget, brief.',
      });
    }

    const management_fee = Math.round(budget * 0.2);
    const total_estimate = budget + management_fee;

    const result = await run(
      `INSERT INTO campaigns (user_id, brand_name, contact_email, niche, creator_budget, management_fee, total_estimate, brief, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New Brief')`,
      [
        req.user.id,
        cleanBrand,
        cleanEmail,
        cleanNiche,
        budget,
        management_fee,
        total_estimate,
        cleanBrief,
      ]
    );

    const campaign = await get(
      `SELECT id, user_id, brand_name, contact_email, niche, niche AS target_niche,
              creator_budget, management_fee, total_estimate, total_estimate AS total_investment,
              brief, brief AS brief_notes, status, created_at
       FROM campaigns WHERE id = ?`,
      [result.lastID]
    );
    return res.status(201).json({ campaign });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/campaigns', requireAuth, async (req, res, next) => {
  try {
    const isBrand = req.user.role === 'brand';
    const sql = isBrand
      ? `SELECT id, user_id, brand_name, contact_email, niche, niche AS target_niche,
                creator_budget, management_fee, total_estimate, total_estimate AS total_investment,
                brief, brief AS brief_notes, status, created_at
         FROM campaigns WHERE user_id = ? ORDER BY datetime(created_at) DESC, id DESC`
      : `SELECT id, user_id, brand_name, contact_email, niche, niche AS target_niche,
                creator_budget, management_fee, total_estimate, total_estimate AS total_investment,
                brief, brief AS brief_notes, status, created_at
         FROM campaigns ORDER BY datetime(created_at) DESC, id DESC`;

    const campaigns = await all(sql, isBrand ? [req.user.id] : []);
    return res.json({ campaigns });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/campaigns/:id/apply', requireAuth, async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      return res.status(400).json({ error: 'Invalid campaign ID.' });
    }

    const campaign = await get('SELECT id FROM campaigns WHERE id = ?', [campaignId]);
    if (!campaign) {
      return res.status(404).json({ error: 'Campaign not found.' });
    }

    const user = await get('SELECT id, name, instagram_handle FROM users WHERE id = ?', [req.user.id]);
    await run(
      `INSERT OR IGNORE INTO campaign_applications (campaign_id, creator_user_id, creator_name, creator_handle)
       VALUES (?, ?, ?, ?)`,
      [campaignId, req.user.id, user?.name || req.user.email, user?.instagram_handle || null]
    );

    return res.status(201).json({ applied: true, campaign_id: campaignId });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/applications', requireAuth, async (req, res, next) => {
  try {
    const applications = await all(
      'SELECT id, campaign_id, creator_user_id, creator_name, creator_handle, status, created_at FROM campaign_applications WHERE creator_user_id = ?',
      [req.user.id]
    );
    return res.json({ applications });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/shortlist', requireAuth, async (req, res, next) => {
  try {
    const rows = await all(
      `SELECT c.id, c.name, c.handle
       FROM shortlists s
       JOIN creators c ON c.id = s.creator_id
       WHERE s.brand_user_id = ?`,
      [req.user.id]
    );
    return res.json({ shortlist: rows });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/shortlist/toggle', requireAuth, async (req, res, next) => {
  try {
    const creatorId = Number(req.body?.creator_id);
    if (!Number.isInteger(creatorId) || creatorId <= 0) {
      return res.status(400).json({ error: 'Valid creator_id is required.' });
    }

    const existing = await get(
      'SELECT id FROM shortlists WHERE brand_user_id = ? AND creator_id = ?',
      [req.user.id, creatorId]
    );

    if (existing) {
      await run('DELETE FROM shortlists WHERE id = ?', [existing.id]);
      return res.json({ shortlisted: false, creator_id: creatorId });
    }

    await run(
      'INSERT INTO shortlists (brand_user_id, creator_id) VALUES (?, ?)',
      [req.user.id, creatorId]
    );
    return res.status(201).json({ shortlisted: true, creator_id: creatorId });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 5. Agency Chat Endpoints (Phone Numbers Strictly Blocked)
// ============================================================================

app.get('/api/chat/messages', requireAuth, async (req, res, next) => {
  try {
    const roomId = String(req.query.room_id || 'kolkata-general').trim() || 'kolkata-general';
    const messages = await all(
      `SELECT id, room_id, sender_id, sender_name, sender_role, message, created_at
       FROM chat_messages
       WHERE room_id = ?
       ORDER BY id ASC
       LIMIT 100`,
      [roomId]
    );
    return res.json({ messages });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/chat/messages', requireAuth, async (req, res, next) => {
  try {
    const roomId = String(req.body?.room_id || 'kolkata-general').trim() || 'kolkata-general';
    const rawMessage = String(req.body?.message || '').trim();

    if (!rawMessage) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    if (rawMessage.length > 1000) {
      return res.status(400).json({ error: 'Message cannot exceed 1000 characters.' });
    }

    if (containsPhoneNumber(rawMessage)) {
      return res.status(400).json({
        error: 'Sharing phone numbers or contact digits in chat is not allowed. Please keep all communication inside Fluenzly.',
      });
    }

    const user = await get('SELECT id, name, role FROM users WHERE id = ?', [req.user.id]);
    const senderName = user?.name || req.user.email;
    const senderRole = user?.role || req.user.role;

    const result = await run(
      `INSERT INTO chat_messages (room_id, sender_id, sender_name, sender_role, message)
       VALUES (?, ?, ?, ?, ?)`,
      [roomId, req.user.id, senderName, senderRole, rawMessage]
    );

    const saved = await get(
      'SELECT id, room_id, sender_id, sender_name, sender_role, message, created_at FROM chat_messages WHERE id = ?',
      [result.lastID]
    );

    return res.status(201).json({ message: saved });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 6. Two-Way Pitching Endpoints (Brand <-> Influencer)
// ============================================================================

app.get('/api/pitches', requireAuth, async (req, res, next) => {
  try {
    const pitches = await all(
      `SELECT id, sender_user_id, sender_name, sender_role, target_type, target_name,
              niche, proposed_budget, deliverables, pitch_message, status, created_at
       FROM pitches
       ORDER BY datetime(created_at) DESC, id DESC`
    );
    return res.json({ pitches });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/pitches', requireAuth, async (req, res, next) => {
  try {
    const {
      target_type = 'creator',
      target_name,
      niche,
      proposed_budget,
      deliverables,
      pitch_message,
    } = req.body || {};

    const cleanTargetType = ['brand', 'creator'].includes(target_type) ? target_type : 'creator';
    const cleanTargetName = String(target_name || '').trim();
    const cleanNiche = String(niche || '').trim();
    const cleanDeliverables = String(deliverables || '').trim();
    const cleanMessage = String(pitch_message || '').trim();
    const budget = Math.round(Number(proposed_budget));

    if (!cleanTargetName || !cleanNiche || !cleanDeliverables || !cleanMessage || !Number.isFinite(budget) || budget <= 0) {
      return res.status(400).json({
        error: 'All pitch fields (target, niche, proposed budget, deliverables, message) are required.',
      });
    }

    if (containsPhoneNumber(cleanMessage) || containsPhoneNumber(cleanDeliverables)) {
      return res.status(400).json({
        error: 'Sharing phone numbers or contact digits in a pitch is not allowed. Please keep all communication inside Fluenzly.',
      });
    }

    const user = await get('SELECT id, name, role FROM users WHERE id = ?', [req.user.id]);
    const senderName = user?.name || req.user.email;
    const senderRole = user?.role || req.user.role;

    const result = await run(
      `INSERT INTO pitches (sender_user_id, sender_name, sender_role, target_type, target_name, niche, proposed_budget, deliverables, pitch_message, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        req.user.id,
        senderName,
        senderRole,
        cleanTargetType,
        cleanTargetName,
        cleanNiche,
        budget,
        cleanDeliverables,
        cleanMessage,
      ]
    );

    const pitch = await get('SELECT * FROM pitches WHERE id = ?', [result.lastID]);
    return res.status(201).json({ pitch });
  } catch (err) {
    return next(err);
  }
});

app.patch('/api/pitches/:id/status', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid pitch ID.' });
    }
    if (!['Pending', 'Accepted', 'Declined'].includes(status)) {
      return res.status(400).json({ error: 'Status must be Pending, Accepted, or Declined.' });
    }

    const result = await run('UPDATE pitches SET status = ? WHERE id = ?', [status, id]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Pitch not found.' });
    }

    const pitch = await get('SELECT * FROM pitches WHERE id = ?', [id]);
    return res.json({ pitch });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 7. Verified Brands (Genuinity Scores) & Instagram-Style Feed Endpoints
// ============================================================================

app.get('/api/brands', requireAuth, async (req, res, next) => {
  try {
    const brands = await all(
      `SELECT id, name, industry, city, genuinity_score, verified, completed_campaigns, total_paid_inr, created_at
       FROM brands
       ORDER BY genuinity_score DESC, id ASC`
    );
    return res.json({ brands });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/brands', requireAuth, async (req, res, next) => {
  try {
    const { name, industry, city = 'Kolkata' } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanIndustry = String(industry || '').trim();
    const cleanCity = String(city || 'Kolkata').trim();

    if (cleanName.length < 2 || !cleanIndustry) {
      return res.status(400).json({ error: 'Brand name and industry are required.' });
    }

    const existing = await get('SELECT id FROM brands WHERE LOWER(name) = LOWER(?)', [cleanName]);
    if (existing) {
      return res.status(409).json({ error: `Brand "${cleanName}" is already onboarded.` });
    }

    const result = await run(
      `INSERT INTO brands (name, industry, city, genuinity_score, verified, completed_campaigns, total_paid_inr)
       VALUES (?, ?, ?, 95, 1, 0, 0)`,
      [cleanName, cleanIndustry, cleanCity]
    );
    const brand = await get('SELECT * FROM brands WHERE id = ?', [result.lastID]);
    return res.status(201).json({ brand });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/milestones', requireAuth, async (req, res, next) => {
  try {
    const tiers = await all('SELECT * FROM milestones ORDER BY min_deals ASC');
    const user = await get('SELECT id, name, role, instagram_handle FROM users WHERE id = ?', [req.user.id]);

    let deals = 0;
    let volume = 0;

    if (user?.role === 'brand') {
      const b = await get('SELECT completed_campaigns, total_paid_inr FROM brands WHERE LOWER(name) = LOWER(?)', [user.name]);
      const cmp = await get('SELECT COUNT(*) AS cnt, COALESCE(SUM(creator_budget), 0) AS vol FROM campaigns WHERE user_id = ?', [req.user.id]);
      deals = (b?.completed_campaigns || 0) + (cmp?.cnt || 0);
      volume = (b?.total_paid_inr || 0) + (cmp?.vol || 0);
    } else {
      const c = await get(
        'SELECT completed_deals, rate_reel FROM creators WHERE user_id = ? OR LOWER(handle) = LOWER(?)',
        [req.user.id, user?.instagram_handle || '']
      );
      deals = c?.completed_deals || 0;
      volume = deals * (c?.rate_reel || 10000);
    }

    let currentTier = tiers[0] || { tier_name: 'Starter Tier', commission_cut_percent: 20, min_deals: 0, min_volume_inr: 0 };
    let nextTier = null;

    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      if (deals >= t.min_deals || volume >= t.min_volume_inr) {
        currentTier = t;
        nextTier = tiers[i + 1] || null;
      }
    }

    const progressPercent = nextTier
      ? Math.min(100, Math.round(Math.max(deals / Math.max(1, nextTier.min_deals), volume / Math.max(1, nextTier.min_volume_inr)) * 100))
      : 100;

    const totalCreators = (await get('SELECT COUNT(*) AS c FROM creators')).c;
    const vettedCreators = (await get("SELECT COUNT(*) AS c FROM creators WHERE status = 'Vetted'")).c;
    const totalBrands = (await get('SELECT COUNT(*) AS c FROM brands')).c;

    return res.json({
      tiers,
      member_progress: {
        deals,
        volume_inr: volume,
        current_tier: currentTier,
        next_tier: nextTier,
        progress_percent: progressPercent,
      },
      realtime_onboarding: {
        total_creators: totalCreators,
        vetted_creators: vettedCreators,
        total_brands: totalBrands,
        founding_25_remaining: Math.max(0, 25 - totalCreators),
      },
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/feed', requireAuth, async (req, res, next) => {
  try {
    const posts = await all(
      `SELECT p.id, p.author_user_id, p.author_name, p.author_handle, p.author_role,
              p.caption, p.media_url, p.niche, p.aspect_ratio,
              p.is_success_story, p.brand_name, p.deal_value, p.roi_metric, p.creator_rating, p.brand_genuinity,
              p.likes_count, p.shares_count, p.created_at,
              CASE WHEN pl.id IS NOT NULL THEN 1 ELSE 0 END AS liked_by_me
       FROM feed_posts p
       LEFT JOIN post_likes pl ON pl.post_id = p.id AND pl.user_id = ?
       ORDER BY datetime(p.created_at) DESC, p.id DESC`,
      [req.user.id]
    );
    return res.json({ posts });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/feed', requireAuth, async (req, res, next) => {
  try {
    const {
      caption,
      media_url = '',
      niche = 'Lifestyle',
      aspect_ratio = '4:5',
      is_success_story = 0,
      brand_name = null,
      deal_value = 0,
      roi_metric = null,
      creator_rating = null,
      brand_genuinity = null,
    } = req.body || {};
    const cleanCaption = String(caption || '').trim();
    const cleanNiche = String(niche || 'Lifestyle').trim();
    const cleanRatio = ['4:5', '1:1', '16:9'].includes(aspect_ratio) ? aspect_ratio : '4:5';
    const cleanMedia = String(media_url || '').trim() || null;

    if (!cleanCaption) {
      return res.status(400).json({ error: 'Post caption is required.' });
    }
    if (containsPhoneNumber(cleanCaption)) {
      return res.status(400).json({
        error: 'Sharing phone numbers in feed captions is not allowed.',
      });
    }

    const user = await get('SELECT id, name, role, instagram_handle FROM users WHERE id = ?', [req.user.id]);
    const result = await run(
      `INSERT INTO feed_posts (
         author_user_id, author_name, author_handle, author_role, caption, media_url, niche, aspect_ratio,
         is_success_story, brand_name, deal_value, roi_metric, creator_rating, brand_genuinity
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        user?.name || req.user.email,
        user?.instagram_handle || `@${(user?.name || 'member').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        user?.role || req.user.role,
        cleanCaption,
        cleanMedia,
        cleanNiche,
        cleanRatio,
        is_success_story ? 1 : 0,
        brand_name ? String(brand_name).trim() : null,
        Math.max(0, Math.round(Number(deal_value) || 0)),
        roi_metric ? String(roi_metric).trim() : null,
        creator_rating ? Number(creator_rating) : null,
        brand_genuinity ? Math.round(Number(brand_genuinity)) : null,
      ]
    );

    const post = await get('SELECT *, 0 AS liked_by_me FROM feed_posts WHERE id = ?', [result.lastID]);
    return res.status(201).json({ post });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/feed/:id/like', requireAuth, async (req, res, next) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID.' });
    }

    const post = await get('SELECT id, likes_count FROM feed_posts WHERE id = ?', [postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const existing = await get(
      'SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?',
      [postId, req.user.id]
    );

    let liked = false;
    if (existing) {
      await run('DELETE FROM post_likes WHERE id = ?', [existing.id]);
      await run('UPDATE feed_posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?', [postId]);
      liked = false;
    } else {
      await run('INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)', [postId, req.user.id]);
      await run('UPDATE feed_posts SET likes_count = likes_count + 1 WHERE id = ?', [postId]);
      liked = true;
    }

    const updated = await get('SELECT likes_count FROM feed_posts WHERE id = ?', [postId]);
    return res.json({ liked, likes_count: updated.likes_count });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/feed/:id/share', requireAuth, async (req, res, next) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID.' });
    }

    const result = await run('UPDATE feed_posts SET shares_count = shares_count + 1 WHERE id = ?', [postId]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const updated = await get('SELECT shares_count FROM feed_posts WHERE id = ?', [postId]);
    return res.json({ shares_count: updated.shares_count });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 8. Member Account Profile Endpoints
// ============================================================================

app.get('/api/account/profile', requireAuth, async (req, res, next) => {
  try {
    const user = await get(
      'SELECT id, email, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const posts = await all(
      `SELECT id, author_user_id, author_name, author_handle, author_role, caption, media_url, niche, aspect_ratio, likes_count, shares_count, created_at
       FROM feed_posts WHERE author_user_id = ? ORDER BY id DESC`,
      [req.user.id]
    );

    const pitchStats = await get(
      'SELECT COUNT(*) AS cnt FROM pitches WHERE sender_user_id = ?',
      [req.user.id]
    );

    const totalLikes = posts.reduce((sum, p) => sum + (Number(p.likes_count) || 0), 0);

    return res.json({
      user,
      stats: {
        posts_count: posts.length,
        total_likes: totalLikes,
        pitches_count: pitchStats ? pitchStats.cnt : 0,
      },
      posts,
    });
  } catch (err) {
    return next(err);
  }
});

app.patch('/api/account/profile', requireAuth, async (req, res, next) => {
  try {
    const { name, instagram_handle, bio = '', city = 'Kolkata' } = req.body || {};
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }

    const cleanHandle = instagram_handle ? normalizeHandle(instagram_handle) : null;
    await run(
      'UPDATE users SET name = ?, instagram_handle = ?, bio = ?, city = ? WHERE id = ?',
      [cleanName, cleanHandle, String(bio || '').trim(), String(city || 'Kolkata').trim(), req.user.id]
    );

    const user = await get(
      'SELECT id, email, name, picture, instagram_handle, bio, city, role, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 9. Middleman Matchmaking Deals Pipeline (Admin Only)
// ============================================================================

const ALLOWED_DEAL_STAGES = ['Proposed', 'Negotiating', 'Active', 'Completed'];

app.get('/api/my-deals', requireAuth, async (req, res, next) => {
  try {
    const user = await get('SELECT id, name, role, instagram_handle FROM users WHERE id = ?', [req.user.id]);
    if (!user) {
      return res.json({ has_ongoing_deal: false, deals: [] });
    }

    const ongoingStages = "('Proposed', 'Negotiating', 'Active')";
    let deals = [];

    if (user.role === 'brand') {
      deals = await all(
        `SELECT id, brand_name, creator_name, creator_handle, niche, deal_budget, deliverables, stage, created_at
         FROM deals
         WHERE LOWER(brand_name) = LOWER(?) AND stage IN ${ongoingStages}
         ORDER BY id DESC`,
        [user.name]
      );
    } else if (user.role === 'admin') {
      deals = await all(
        `SELECT id, brand_name, creator_name, creator_handle, niche, deal_budget, agency_cut_percent, agency_fee_inr, creator_payout_inr, deliverables, stage, created_at
         FROM deals
         WHERE stage IN ${ongoingStages}
         ORDER BY id DESC`
      );
    } else {
      deals = await all(
        `SELECT id, brand_name, creator_name, creator_handle, niche, creator_payout_inr, deliverables, stage, created_at
         FROM deals
         WHERE (LOWER(creator_name) = LOWER(?) OR LOWER(creator_handle) = LOWER(?))
           AND stage IN ${ongoingStages}
         ORDER BY id DESC`,
        [user.name, user.instagram_handle || '']
      );
    }

    return res.json({
      has_ongoing_deal: deals.length > 0,
      deals,
    });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/deals', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const deals = await all(
      `SELECT id, brand_name, creator_name, creator_handle, niche, deal_budget,
              agency_cut_percent, agency_fee_inr, creator_payout_inr, deliverables, stage, created_at
       FROM deals
       ORDER BY datetime(created_at) DESC, id DESC`
    );
    const totalGmv = deals.reduce((s, d) => s + (Number(d.deal_budget) || 0), 0);
    const totalCommission = deals.reduce((s, d) => s + (Number(d.agency_fee_inr) || 0), 0);
    const completedCount = deals.filter((d) => d.stage === 'Completed').length;

    return res.json({
      deals,
      summary: { total_gmv: totalGmv, total_commission: totalCommission, completed_count: completedCount },
    });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/deals', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const {
      brand_name,
      creator_name,
      creator_handle,
      niche = 'Lifestyle',
      deal_budget,
      agency_cut_percent = 20,
      deliverables,
    } = req.body || {};

    const cleanBrand = String(brand_name || '').trim();
    const cleanCreator = String(creator_name || '').trim();
    const cleanHandle = normalizeHandle(creator_handle);
    const cleanDeliverables = String(deliverables || '').trim();
    const budget = Math.round(Number(deal_budget));
    const cut = Math.min(50, Math.max(5, Math.round(Number(agency_cut_percent) || 20)));

    if (!cleanBrand || !cleanCreator || !cleanHandle || !cleanDeliverables || !Number.isFinite(budget) || budget <= 0) {
      return res.status(400).json({
        error: 'Brand, creator, handle, deliverables, and positive deal budget are required.',
      });
    }

    const agency_fee_inr = Math.round((budget * cut) / 100);
    const creator_payout_inr = budget - agency_fee_inr;

    const result = await run(
      `INSERT INTO deals (brand_name, creator_name, creator_handle, niche, deal_budget, agency_cut_percent, agency_fee_inr, creator_payout_inr, deliverables, stage)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Proposed')`,
      [cleanBrand, cleanCreator, cleanHandle, String(niche).trim(), budget, cut, agency_fee_inr, creator_payout_inr, cleanDeliverables]
    );

    const deal = await get('SELECT * FROM deals WHERE id = ?', [result.lastID]);
    return res.status(201).json({ deal });
  } catch (err) {
    return next(err);
  }
});

app.patch('/api/deals/:id/stage', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { stage } = req.body || {};
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid deal ID.' });
    }
    if (!ALLOWED_DEAL_STAGES.includes(stage)) {
      return res.status(400).json({ error: `Stage must be one of: ${ALLOWED_DEAL_STAGES.join(', ')}.` });
    }

    const existing = await get('SELECT * FROM deals WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Deal not found.' });
    }

    await run('UPDATE deals SET stage = ? WHERE id = ?', [stage, id]);

    if (stage === 'Completed' && existing.stage !== 'Completed') {
      await run('UPDATE creators SET completed_deals = completed_deals + 1 WHERE LOWER(handle) = LOWER(?)', [existing.creator_handle]);
      await run(
        'UPDATE brands SET completed_campaigns = completed_campaigns + 1, total_paid_inr = total_paid_inr + ? WHERE LOWER(name) = LOWER(?)',
        [existing.deal_budget, existing.brand_name]
      );
      await run(
        `INSERT INTO feed_posts (author_user_id, author_name, author_handle, author_role, caption, niche, aspect_ratio, is_success_story, brand_name, deal_value, roi_metric, creator_rating, brand_genuinity)
         VALUES (?, ?, ?, 'creator', ?, ?, '4:5', 1, ?, ?, ?, 4.9, 96)`,
        [
          req.user.id,
          existing.creator_name,
          existing.creator_handle,
          `Successfully completed ${existing.deliverables} for ${existing.brand_name} via Fluenzly Kolkata!`,
          existing.niche,
          existing.brand_name,
          existing.deal_budget,
          `${existing.deliverables} • Verified`,
        ]
      );
    }

    const deal = await get('SELECT * FROM deals WHERE id = ?', [id]);
    return res.json({ deal });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 10. Direct Brand Concierge Requests ("Connect with Fluenzly")
// ============================================================================

app.post('/api/connect', async (req, res, next) => {
  try {
    const {
      brand_name,
      contact_email,
      collab_goal,
      target_reach,
      budget_inr,
      niche = 'Lifestyle',
      message,
    } = req.body || {};

    const cleanBrand = String(brand_name || '').trim();
    const cleanEmail = String(contact_email || '').trim().toLowerCase();
    const cleanGoal = String(collab_goal || '').trim();
    const cleanReach = String(target_reach || '').trim();
    const cleanMessage = String(message || '').trim();
    const budget = Math.round(Number(budget_inr));

    if (!cleanBrand || !cleanEmail.includes('@') || !cleanGoal || !cleanReach || !cleanMessage || !Number.isFinite(budget) || budget <= 0) {
      return res.status(400).json({
        error: 'Please fill in brand name, email, collab goal, targeted reach, budget, and message.',
      });
    }

    const result = await run(
      `INSERT INTO brand_requests (brand_name, contact_email, collab_goal, target_reach, budget_inr, niche, message, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'New Inquiry')`,
      [cleanBrand, cleanEmail, cleanGoal, cleanReach, budget, String(niche).trim(), cleanMessage]
    );

    const request = await get('SELECT * FROM brand_requests WHERE id = ?', [result.lastID]);
    return res.status(201).json({ request });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/connect', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const requests = await all(
      `SELECT id, brand_name, contact_email, collab_goal, target_reach, budget_inr, niche, message, status, created_at
       FROM brand_requests
       ORDER BY datetime(created_at) DESC, id DESC`
    );
    return res.json({ requests });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// 404 & Central Error Handler
// ============================================================================

app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, _next) => {
  console.error('Unhandled API Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error.',
  });
});

// ============================================================================
// Server Startup
// ============================================================================

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Fluenzly API listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Database initialization failed:', err);
    process.exit(1);
  });
