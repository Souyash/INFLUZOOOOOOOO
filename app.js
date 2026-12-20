/**
 * Fluenzly — Kolkata Creator & Brand Matchmaking Platform
 * Shared state, realtime cross-tab sync, PWA install, and page controllers
 * for Landing, Auth, Admin, Brand, and Influencer portals.
 */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    CREATORS: 'influzo_cached_creators_v1',
    CAMPAIGNS: 'influzo_offline_campaigns_v1',
    USERS: 'influzo_users_v1',
    SESSION: 'influzo_session_v1',
    SHORTLIST: 'influzo_brand_shortlist_v1',
    APPLICATIONS: 'influzo_creator_applications_v1',
    CHAT: 'influzo_chat_messages_v1',
    PITCHES: 'influzo_pitches_v1',
    DRAFT_ONBOARD: 'influzo_draft_onboard_v1',
    DRAFT_CAMPAIGN: 'influzo_draft_campaign_v1',
  };

  const state = {
    isOnline: false,
    creators: [],
    campaigns: [],
    deferredInstallPrompt: null,
  };

  // =========================================================================
  // Core Storage & Formatting Utilities
  // =========================================================================

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatINR(amount) {
    return `₹${(Number(amount) || 0).toLocaleString('en-IN')}`;
  }

  function formatCompactNumber(num) {
    const n = Number(num) || 0;
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    return n.toLocaleString('en-IN');
  }

  function normalizeHandle(handle) {
    const trimmed = (handle || '').trim();
    if (!trimmed) return '';
    return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  }

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota issues
    }
  }

  function getCachedCreators() {
    const cached = readStorage(STORAGE_KEYS.CREATORS, null);
    return Array.isArray(cached) ? cached : [];
  }

  function getCachedCampaigns() {
    const cached = readStorage(STORAGE_KEYS.CAMPAIGNS, null);
    return Array.isArray(cached) ? cached : [];
  }

  function extractList(res, key) {
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res[key])) return res[key];
    if (res && Array.isArray(res.data)) return res.data;
    return null;
  }

  function showToast(message, type = 'gold') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, 3400);
  }

  function setButtonLoading(btn, loading) {
    if (!btn) return;
    const label = btn.querySelector('.btn-label');
    const spinner = btn.querySelector('.spinner');
    btn.disabled = loading;
    if (spinner) spinner.classList.toggle('hidden', !loading);
    if (label) label.style.opacity = loading ? '0.75' : '1';
  }

  function setFieldError(errorId, inputEl, message) {
    const errEl = document.getElementById(errorId);
    if (errEl) errEl.textContent = message || '';
    if (inputEl) inputEl.classList.toggle('invalid', Boolean(message));
  }

  function statusClass(status) {
    if (status === 'Vetted') return 'vetting-vetted';
    if (status === 'Rejected') return 'vetting-rejected';
    return 'vetting-pending';
  }

  async function renderOngoingDealsBanner() {
    const section = document.getElementById('active-deals-section');
    const grid = document.getElementById('active-deals-grid');
    const countEl = document.getElementById('active-deals-count');
    if (!section || !grid) return;

    try {
      const res = await window.InfluzoAPI.getMyDeals();
      const deals = res && res.has_ongoing_deal && Array.isArray(res.deals) ? res.deals : [];
      if (!deals.length) {
        section.classList.add('hidden');
        return;
      }

      section.classList.remove('hidden');
      if (countEl) countEl.textContent = `${deals.length} Ongoing`;
      grid.innerHTML = deals
        .map((d) => {
          const amount = d.deal_budget ?? d.creator_payout_inr ?? 0;
          const amountLabel = d.deal_budget ? 'Deal Budget' : 'Your Payout';
          return `
            <article class="card brief-card">
              <div class="brief-card-top">
                <div>
                  <h3>${escapeHtml(d.brand_name)} &harr; ${escapeHtml(d.creator_name)}</h3>
                  <p class="muted-text" style="margin: 2px 0 0;">${escapeHtml(d.creator_handle)} • ${escapeHtml(d.niche)}</p>
                </div>
                <span class="rating-pill">${escapeHtml(d.stage)}</span>
              </div>
              <p class="muted-text" style="margin: 0;">Deliverables: ${escapeHtml(d.deliverables)}</p>
              <div class="metrics-grid" style="grid-template-columns: 1fr; margin-bottom: 0;">
                <div class="metric-item"><span class="metric-label">${amountLabel}</span><span class="metric-value rate">${formatINR(amount)}</span></div>
              </div>
            </article>
          `;
        })
        .join('');
    } catch {
      section.classList.add('hidden');
    }
  }

  function initChatMount() {
    const mount = document.getElementById('chat-mount');
    if (!mount) return;

    const session = getSession();
    const rooms = [
      { id: 'kolkata-general', name: 'Kolkata General Hub', sub: 'Brands, Creators & Fluenzly Ops', tag: 'Live', initials: 'KH' },
      { id: 'food-cafes', name: 'Food & Cafes Room', sub: 'Park Street, Ballygunge & Salt Lake', tag: 'Niche', initials: 'FC' },
      { id: 'fashion-lifestyle', name: 'Fashion & Lifestyle', sub: 'Festive & Handloom Campaigns', tag: 'Niche', initials: 'FL' },
      ...state.campaigns.slice(0, 5).map((c) => ({
        id: `campaign-${c.id}`,
        name: c.brand_name,
        sub: `${c.target_niche || c.niche} • ${formatINR(c.creator_budget)}`,
        tag: 'Brief',
        initials: String(c.brand_name || 'BR').slice(0, 2).toUpperCase(),
      })),
    ];

    let currentRoom = rooms[0];
    let roomSearch = '';

    mount.innerHTML = `
      <div id="wa-shell" class="wa-shell">
        <!-- Left Navigation Rail (Desktop >= 1024px) -->
        <aside class="wa-rail" aria-label="Workspace Rail">
          <div class="wa-rail-nav">
            <a href="./index.html" class="wa-rail-item"><span>Home</span></a>
            <a href="./feed.html" class="wa-rail-item"><span>Feed</span></a>
            <a href="./publish.html" class="wa-rail-item"><span>Publish</span></a>
            <button type="button" class="wa-rail-item active"><span>Chats</span><span class="wa-rail-count">${rooms.length}</span></button>
            <a href="./brand.html" class="wa-rail-item"><span>Brands</span></a>
            <a href="./influencer.html" class="wa-rail-item"><span>Creators</span></a>
            <a href="./account.html" class="wa-rail-item"><span>Account</span></a>
          </div>
          <div class="wa-rail-footer">
            <div class="ig-avatar" style="width: 28px; height: 28px; font-size: 0.72rem;">${escapeHtml(String(session?.name || 'U').slice(0, 2).toUpperCase())}</div>
            <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(session?.name || 'You')}</span>
          </div>
        </aside>

        <!-- Middle Rooms & Campaigns List Pane -->
        <section class="wa-list-pane" aria-label="Chat Rooms">
          <div class="wa-list-header">
            <h2 class="wa-list-title">Chats</h2>
            <a href="./publish.html" class="wa-plus-btn" title="New Pitch or Post">+</a>
          </div>
          <div class="wa-search-wrap">
            <input id="wa-room-search" type="search" class="input" placeholder="Search rooms or brands…" />
          </div>
          <div id="wa-room-list" class="wa-room-list"></div>
          <div class="wa-list-footer">
            Agency-moderated • Phone numbers blocked
          </div>
        </section>

        <!-- Right Active Chat Canvas -->
        <section class="wa-chat-pane" aria-label="Active Conversation">
          <header class="wa-chat-header">
            <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
              <button type="button" id="wa-back-btn" class="btn btn-ghost btn-xs wa-back-btn">&larr; Back</button>
              <div id="wa-active-avatar" class="ig-avatar">KH</div>
              <div style="min-width: 0;">
                <h3 id="wa-active-title" style="margin: 0; font-size: 0.92rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Kolkata General Hub</h3>
                <p id="wa-active-sub" class="muted-text" style="margin: 0; font-size: 0.74rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Brands, Creators &amp; Fluenzly Ops</p>
              </div>
            </div>
            <span class="tag">No Phone Numbers</span>
          </header>

          <div id="chat-messages-list" class="chat-messages" aria-live="polite"></div>
          <div id="chat-error-bar" class="chat-error-bar hidden"></div>

          <form id="chat-form" class="chat-input-bar" novalidate>
            <input
              id="chat-input"
              type="text"
              class="input"
              style="border-radius: var(--radius-pill);"
              placeholder="Message ${escapeHtml(currentRoom.name)} (phone numbers blocked)…"
              autocomplete="off"
            />
            <button type="submit" class="btn btn-gold btn-sm">Send</button>
          </form>
        </section>
      </div>
    `;

    const shell = document.getElementById('wa-shell');
    const roomListEl = document.getElementById('wa-room-list');
    const roomSearchEl = document.getElementById('wa-room-search');
    const backBtn = document.getElementById('wa-back-btn');
    const activeAvatar = document.getElementById('wa-active-avatar');
    const activeTitle = document.getElementById('wa-active-title');
    const activeSub = document.getElementById('wa-active-sub');
    const listEl = document.getElementById('chat-messages-list');
    const form = document.getElementById('chat-form');
    const input = document.getElementById('chat-input');
    const errorBar = document.getElementById('chat-error-bar');

    function renderRooms() {
      const q = roomSearch.trim().toLowerCase();
      const filtered = rooms.filter((r) => !q || r.name.toLowerCase().includes(q) || r.sub.toLowerCase().includes(q));
      roomListEl.innerHTML = filtered
        .map(
          (r) => `
          <button type="button" class="wa-room-item ${r.id === currentRoom.id ? 'active' : ''}" data-wa-room="${escapeHtml(r.id)}">
            <div class="ig-avatar">${escapeHtml(r.initials)}</div>
            <div class="wa-room-info">
              <div class="wa-room-top">
                <span class="wa-room-name">${escapeHtml(r.name)}</span>
                <span class="wa-room-time">${escapeHtml(r.tag)}</span>
              </div>
              <p class="wa-room-preview">${escapeHtml(r.sub)}</p>
            </div>
          </button>
        `
        )
        .join('');
    }

    function renderMessages(messages) {
      const datePill = `<div class="wa-date-pill">Today • Agency Moderated</div>`;
      if (!messages.length) {
        listEl.innerHTML = `${datePill}<p class="muted-text" style="text-align: center; margin: auto;">No messages in ${escapeHtml(currentRoom.name)} yet. Say hello!</p>`;
        return;
      }
      listEl.innerHTML =
        datePill +
        messages
          .map((m) => {
            const isMine = session && (m.sender_name === session.name || m.sender_id === session.id);
            const time = m.created_at
              ? new Date(m.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
              : '';
            return `
              <div class="chat-bubble ${isMine ? 'mine' : ''}">
                <div class="chat-meta">
                  <span class="role-chip">${escapeHtml(m.sender_role || 'member')}</span>
                  <strong style="color: var(--text);">${escapeHtml(m.sender_name)}</strong>
                  <span>${escapeHtml(time)}</span>
                </div>
                <p class="chat-text">${escapeHtml(m.message)}</p>
              </div>
            `;
          })
          .join('');
      listEl.scrollTop = listEl.scrollHeight;
    }

    async function loadMessages() {
      let messages = [];
      try {
        if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
          const res = await window.InfluzoAPI.getChatMessages(currentRoom.id);
          messages = res.messages || [];
          const allLocal = readStorage(STORAGE_KEYS.CHAT, {});
          allLocal[currentRoom.id] = messages;
          writeStorage(STORAGE_KEYS.CHAT, allLocal);
        } else {
          throw new Error('offline');
        }
      } catch {
        const allLocal = readStorage(STORAGE_KEYS.CHAT, {});
        messages = allLocal[currentRoom.id] || [];
      }
      renderMessages(messages);
    }

    roomSearchEl.addEventListener('input', () => {
      roomSearch = roomSearchEl.value;
      renderRooms();
    });

    roomListEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wa-room]');
      if (!btn) return;
      const found = rooms.find((r) => r.id === btn.dataset.waRoom);
      if (!found) return;
      currentRoom = found;
      activeAvatar.textContent = found.initials;
      activeTitle.textContent = found.name;
      activeSub.textContent = found.sub;
      input.placeholder = `Message ${found.name} (phone numbers blocked)…`;
      shell.classList.add('mobile-chat-open');
      renderRooms();
      loadMessages();
    });

    backBtn.addEventListener('click', () => {
      shell.classList.remove('mobile-chat-open');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBar.classList.add('hidden');
      const text = input.value.trim();
      if (!text) return;

      try {
        if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
          await window.InfluzoAPI.sendChatMessage({ room_id: currentRoom.id, message: text });
        } else {
          throw new Error('offline');
        }
      } catch (err) {
        if (err.isHttpError) {
          errorBar.textContent = err.message;
          errorBar.classList.remove('hidden');
          showToast(err.message, 'error');
          return;
        }
        const allLocal = readStorage(STORAGE_KEYS.CHAT, {});
        const roomMsgs = allLocal[currentRoom.id] || [];
        roomMsgs.push({
          id: Date.now(),
          room_id: currentRoom.id,
          sender_name: session?.name || 'Member',
          sender_role: session?.role || 'member',
          message: text,
          created_at: new Date().toISOString(),
        });
        allLocal[currentRoom.id] = roomMsgs;
        writeStorage(STORAGE_KEYS.CHAT, allLocal);
      }

      input.value = '';
      await loadMessages();
    });

    renderRooms();
    loadMessages();
    setInterval(() => {
      if (document.getElementById('panel-chat') && !document.getElementById('panel-chat').classList.contains('hidden')) {
        loadMessages();
      }
    }, 4000);
  }

  function initPitchesMount(defaultTargetType = 'creator') {
    const mount = document.getElementById('pitches-mount');
    if (!mount) return;

    const session = getSession();
    mount.innerHTML = `
      <div class="section-header">
        <div>
          <p class="eyebrow">Two-Way Matchmaking</p>
          <h1 class="section-title">Send &amp; Manage Pitches</h1>
        </div>
        <span id="pitches-count" class="count-pill">0 Pitches</span>
      </div>

      <div class="campaign-layout">
        <form id="pitch-form" class="card form-card" novalidate>
          <h2 style="margin: 0 0 14px; font-family: var(--font-display); font-size: 1.15rem;">Send a Pitch</h2>
          <div class="form-grid">
            <div class="form-group">
              <label for="pitch-target-type" class="label">Pitching To <span class="req">*</span></label>
              <select id="pitch-target-type" name="target_type" class="select" required>
                <option value="creator" ${defaultTargetType === 'creator' ? 'selected' : ''}>Creator / Influencer</option>
                <option value="brand" ${defaultTargetType === 'brand' ? 'selected' : ''}>Brand / Business</option>
              </select>
            </div>

            <div class="form-group">
              <label for="pitch-target-name" class="label">Target Name / @Handle <span class="req">*</span></label>
              <input id="pitch-target-name" name="target_name" type="text" class="input" placeholder="e.g., @calcutta_plate or Sienna Cafe" required />
            </div>

            <div class="form-group">
              <label for="pitch-niche" class="label">Niche <span class="req">*</span></label>
              <select id="pitch-niche" name="niche" class="select" required>
                <option value="">Select niche</option>
                <option value="Food & Cafes">Food &amp; Cafes</option>
                <option value="Fashion & Jewellery">Fashion &amp; Jewellery</option>
                <option value="Tech & Gadgets">Tech &amp; Gadgets</option>
                <option value="Lifestyle">Lifestyle</option>
              </select>
            </div>

            <div class="form-group">
              <label for="pitch-budget" class="label">Proposed Budget / Rate (₹) <span class="req">*</span></label>
              <input id="pitch-budget" name="proposed_budget" type="number" min="500" step="500" class="input" placeholder="e.g., 12000" required />
            </div>

            <div class="form-group form-group-full">
              <label for="pitch-deliverables" class="label">Deliverables <span class="req">*</span></label>
              <input id="pitch-deliverables" name="deliverables" type="text" class="input" placeholder="e.g., 2 Instagram Reels + 3 Stories" required />
            </div>

            <div class="form-group form-group-full">
              <label for="pitch-message" class="label">Pitch Message <span class="req">*</span> <span class="muted">(No phone numbers allowed)</span></label>
              <textarea id="pitch-message" name="pitch_message" rows="3" class="textarea" placeholder="Share your concept, campaign angle, or timeline…" required></textarea>
            </div>
          </div>

          <div class="form-footer">
            <button type="submit" id="pitch-submit-btn" class="btn btn-gold btn-block">
              <span class="btn-label">Send Pitch</span>
              <span class="spinner hidden" aria-hidden="true"></span>
            </button>
          </div>
        </form>

        <div>
          <div id="pitches-list" style="display: flex; flex-direction: column; gap: 12px;"></div>
        </div>
      </div>
    `;

    const form = document.getElementById('pitch-form');
    const listEl = document.getElementById('pitches-list');
    const countEl = document.getElementById('pitches-count');
    const submitBtn = document.getElementById('pitch-submit-btn');

    window.prefillPitch = ({ target_type, target_name, niche, proposed_budget }) => {
      if (target_type) form.target_type.value = target_type;
      if (target_name) form.target_name.value = target_name;
      if (niche) form.niche.value = niche;
      if (proposed_budget) form.proposed_budget.value = proposed_budget;
      const tabBtn = document.querySelector('[data-tab="pitches"]');
      if (tabBtn) tabBtn.click();
      form.deliverables.focus();
    };

    function pitchBadgeClass(status) {
      if (status === 'Accepted') return 'vetting-vetted';
      if (status === 'Declined') return 'vetting-rejected';
      return 'vetting-pending';
    }

    function renderPitches(pitches) {
      countEl.textContent = `${pitches.length} ${pitches.length === 1 ? 'Pitch' : 'Pitches'}`;
      if (!pitches.length) {
        listEl.innerHTML = `
          <div class="card empty-state">
            <p class="empty-title">No pitches yet</p>
            <p class="empty-subtitle">Brands and creators can pitch each other directly from here.</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = pitches
        .map((p) => {
          const isMine = session && p.sender_name === session.name;
          const status = p.status || 'Pending';
          return `
            <article class="card brief-card">
              <div class="brief-card-top">
                <div>
                  <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
                    <span class="role-chip">${escapeHtml(p.sender_role)}</span>
                    <strong>${escapeHtml(p.sender_name)}</strong>
                    <span class="muted-text">&rarr; ${escapeHtml(p.target_name)}</span>
                  </div>
                  <p class="muted-text" style="margin: 0;">${escapeHtml(p.niche)} • ${escapeHtml(p.deliverables)}</p>
                </div>
                <span class="vetting-badge ${pitchBadgeClass(status)}">${escapeHtml(status)}</span>
              </div>
              <p style="margin: 0; font-size: 0.9rem;">${escapeHtml(p.pitch_message)}</p>
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 8px; border-top: 1px solid var(--border);">
                <strong class="gold-text">Proposed: ${formatINR(p.proposed_budget)}</strong>
                ${
                  !isMine && status === 'Pending'
                    ? `<div style="display: flex; gap: 6px;">
                        <button type="button" class="btn btn-gold btn-xs" data-pitch-id="${escapeHtml(p.id)}" data-pitch-status="Accepted">Accept</button>
                        <button type="button" class="btn btn-secondary btn-xs" data-pitch-id="${escapeHtml(p.id)}" data-pitch-status="Declined">Decline</button>
                      </div>`
                    : ''
                }
              </div>
            </article>
          `;
        })
        .join('');
    }

    async function loadPitches() {
      let pitches = [];
      try {
        if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
          const res = await window.InfluzoAPI.getPitches();
          pitches = res.pitches || [];
          writeStorage(STORAGE_KEYS.PITCHES, pitches);
        } else {
          throw new Error('offline');
        }
      } catch {
        pitches = readStorage(STORAGE_KEYS.PITCHES, []);
      }
      renderPitches(pitches);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        target_type: form.target_type.value,
        target_name: form.target_name.value.trim(),
        niche: form.niche.value,
        proposed_budget: Number(form.proposed_budget.value),
        deliverables: form.deliverables.value.trim(),
        pitch_message: form.pitch_message.value.trim(),
      };

      if (!payload.target_name || !payload.niche || !payload.proposed_budget || !payload.deliverables || !payload.pitch_message) {
        showToast('Please complete all pitch fields.', 'error');
        return;
      }

      setButtonLoading(submitBtn, true);
      try {
        if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
          await window.InfluzoAPI.sendPitch(payload);
          showToast('Pitch sent!', 'success');
        } else {
          throw new Error('offline');
        }
      } catch (err) {
        if (err.isHttpError) {
          showToast(err.message || 'Could not send pitch.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }
        const local = readStorage(STORAGE_KEYS.PITCHES, []);
        local.unshift({
          id: `pitch-${Date.now()}`,
          sender_name: session?.name || 'Member',
          sender_role: session?.role || 'member',
          status: 'Pending',
          created_at: new Date().toISOString(),
          ...payload,
        });
        writeStorage(STORAGE_KEYS.PITCHES, local);
        showToast('Pitch saved locally (Offline Mode).', 'gold');
      }

      form.reset();
      setButtonLoading(submitBtn, false);
      await loadPitches();
    });

    listEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-pitch-id]');
      if (!btn) return;
      const id = btn.dataset.pitchId;
      const status = btn.dataset.pitchStatus;

      try {
        if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
          await window.InfluzoAPI.updatePitchStatus(id, status);
          showToast(`Pitch ${status.toLowerCase()}!`, 'success');
        } else {
          throw new Error('offline');
        }
      } catch {
        const local = readStorage(STORAGE_KEYS.PITCHES, []).map((p) =>
          String(p.id) === String(id) ? { ...p, status } : p
        );
        writeStorage(STORAGE_KEYS.PITCHES, local);
        showToast(`Pitch marked ${status} locally.`, 'gold');
      }
      await loadPitches();
    });

    loadPitches();
  }

  // =========================================================================
  // Auth Session & Header Rendering
  // =========================================================================

  function getSession() {
    return readStorage(STORAGE_KEYS.SESSION, null);
  }

  function setSession(user) {
    writeStorage(STORAGE_KEYS.SESSION, user);
  }

  function clearSession() {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    if (window.InfluzoAPI && window.InfluzoAPI.setAuthToken) {
      window.InfluzoAPI.setAuthToken('');
    }
  }

  function renderAuthHeader() {
    const slot = document.getElementById('auth-header-slot');
    if (!slot) return;
    const user = getSession();
    const navLinks = document.querySelector('.nav-links');
    if (navLinks && user) {
      const role = user.role;
      const brandLink = navLinks.querySelector('a[href="./brand.html"]');
      const infLink = navLinks.querySelector('a[href="./influencer.html"]');
      const connectLink = navLinks.querySelector('a[href="./connect.html"]');

      if (role === 'brand') {
        if (infLink) infLink.classList.add('hidden');
      } else if (role === 'creator' || role === 'influencer') {
        if (brandLink) brandLink.classList.add('hidden');
        if (connectLink) connectLink.classList.add('hidden');
      }

      if (role === 'admin' && !navLinks.querySelector('a[href="./admin.html"]')) {
        const adminLink = document.createElement('a');
        adminLink.href = './admin.html';
        adminLink.className = 'nav-link';
        adminLink.textContent = 'Admin';
        navLinks.appendChild(adminLink);
      }
    }
    if (!user) {
      slot.innerHTML = `<a href="./auth.html" class="btn btn-gold btn-sm">Sign In</a>`;
      return;
    }

    const handleLogout = () => {
      clearSession();
      showToast('Signed out', 'gold');
      window.location.href = './auth.html';
    };

    slot.innerHTML = `
      <div class="user-pill header-auth-desktop-only">
        <span class="role-chip">${escapeHtml(user.role)}</span>
        <span class="user-pill-name">${escapeHtml(user.name)}</span>
        <button type="button" id="logout-btn" class="btn btn-ghost btn-xs" style="padding: 2px 8px;">Logout</button>
      </div>
    `;
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', handleLogout);
    }

    if (navLinks) {
      const existingMobileUser = navLinks.querySelector('.mobile-user-menu');
      if (existingMobileUser) existingMobileUser.remove();

      const mobileUserEl = document.createElement('div');
      mobileUserEl.className = 'mobile-user-menu';
      mobileUserEl.innerHTML = `
        <div class="mobile-user-info">
          <span class="role-chip">${escapeHtml(user.role)}</span>
          <span class="mobile-user-name">${escapeHtml(user.name)}</span>
        </div>
        <button type="button" id="mobile-logout-btn" class="btn btn-outline-gold btn-xs">Logout</button>
      `;
      navLinks.appendChild(mobileUserEl);

      const mobileLogoutBtn = document.getElementById('mobile-logout-btn');
      if (mobileLogoutBtn) {
        mobileLogoutBtn.addEventListener('click', handleLogout);
      }
    }
  }

  function redirectByRole(role) {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && ['admin.html', 'brand.html', 'influencer.html', 'feed.html', 'publish.html', 'account.html', 'index.html'].includes(next)) {
      window.location.href = `./${next}`;
      return;
    }
    if (role === 'admin') window.location.href = './admin.html';
    else if (role === 'influencer') window.location.href = './influencer.html';
    else window.location.href = './brand.html';
  }

  function enforcePortalAuthGate(pageName) {
    const session = getSession();
    if (session && session.email) {
      const role = session.role;
      const isCreatorRole = role === 'creator' || role === 'influencer';

      if (pageName === 'admin' && role !== 'admin') {
        const mainEl = document.querySelector('main');
        if (mainEl) {
          mainEl.innerHTML = `
            <section class="card" style="max-width: 480px; margin: 48px auto; padding: 28px; text-align: center;">
              <p class="eyebrow">Restricted Area</p>
              <h1 class="section-title" style="margin-bottom: 8px;">Access Denied</h1>
              <p class="muted-text" style="margin-bottom: 20px;">This portal is restricted to Fluenzly Agency Admins.</p>
              <a href="./index.html" class="btn btn-gold btn-block">Return Home</a>
            </section>
          `;
        }
        setTimeout(() => redirectByRole(role), 600);
        return false;
      }

      if (pageName === 'influencer' && role === 'brand') {
        const mainEl = document.querySelector('main');
        if (mainEl) {
          mainEl.innerHTML = `
            <section class="card" style="max-width: 480px; margin: 48px auto; padding: 28px; text-align: center;">
              <p class="eyebrow">Creator-Only Portal</p>
              <h1 class="section-title" style="margin-bottom: 8px;">Brand Account Detected</h1>
              <p class="muted-text" style="margin-bottom: 20px;">You are signed in as a Brand. Redirecting you to the Brand Portal.</p>
              <a href="./brand.html" class="btn btn-gold btn-block">Go to Brand Portal</a>
            </section>
          `;
        }
        setTimeout(() => { window.location.replace('./brand.html'); }, 600);
        return false;
      }

      if (pageName === 'brand' && isCreatorRole) {
        const mainEl = document.querySelector('main');
        if (mainEl) {
          mainEl.innerHTML = `
            <section class="card" style="max-width: 480px; margin: 48px auto; padding: 28px; text-align: center;">
              <p class="eyebrow">Brand-Only Portal</p>
              <h1 class="section-title" style="margin-bottom: 8px;">Creator Account Detected</h1>
              <p class="muted-text" style="margin-bottom: 20px;">You are signed in as a Creator. Redirecting you to the Influencer Portal.</p>
              <a href="./influencer.html" class="btn btn-gold btn-block">Go to Influencer Portal</a>
            </section>
          `;
        }
        setTimeout(() => { window.location.replace('./influencer.html'); }, 600);
        return false;
      }

      return true;
    }

    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.innerHTML = `
        <section class="card" style="max-width: 480px; margin: 48px auto; padding: 28px; text-align: center;">
          <p class="eyebrow">Protected Portal</p>
          <h1 class="section-title" style="margin-bottom: 8px;">Login Required</h1>
          <p class="muted-text" style="margin-bottom: 20px;">
            Creator rosters, brand briefs, and agency metrics are hidden until you sign in to Fluenzly.
          </p>
          <a href="./auth.html?next=${encodeURIComponent(`${pageName}.html`)}" class="btn btn-gold btn-block">
            Sign In to Continue
          </a>
        </section>
      `;
    }
    setTimeout(() => {
      window.location.replace(`./auth.html?next=${encodeURIComponent(`${pageName}.html`)}`);
    }, 350);
    return false;
  }

  // =========================================================================
  // API Connection & Data Sync
  // =========================================================================

  function setConnectionState(online) {
    state.isOnline = online;
    const badge = document.getElementById('api-status-badge');
    const text = document.getElementById('api-status-text');
    const banner = document.getElementById('offline-banner');

    if (badge && text) {
      badge.classList.remove('status-checking', 'status-online', 'status-offline');
      if (online) {
        badge.classList.add('status-online');
        text.textContent = 'API Connected';
      } else {
        badge.classList.add('status-offline');
        text.textContent = 'Offline Mode';
      }
    }
    if (banner) {
      const isLanding = document.body.dataset.page === 'landing';
      banner.classList.toggle('hidden', online || isLanding);
    }
  }

  async function syncData() {
    try {
      await window.InfluzoAPI.checkHealth();
      setConnectionState(true);

      const [creatorsRes, campaignsRes] = await Promise.allSettled([
        window.InfluzoAPI.getCreators(),
        window.InfluzoAPI.getCampaigns(),
      ]);

      if (creatorsRes.status === 'fulfilled') {
        const list = extractList(creatorsRes.value, 'creators');
        if (list) {
          state.creators = list;
          writeStorage(STORAGE_KEYS.CREATORS, list);
        }
      } else {
        state.creators = getCachedCreators();
      }

      if (campaignsRes.status === 'fulfilled') {
        const list = extractList(campaignsRes.value, 'campaigns');
        if (list) {
          state.campaigns = list;
          writeStorage(STORAGE_KEYS.CAMPAIGNS, list);
        }
      } else {
        state.campaigns = getCachedCampaigns();
      }
    } catch {
      setConnectionState(false);
      state.creators = getCachedCreators();
      state.campaigns = getCachedCampaigns();
    }
  }

  // =========================================================================
  // Shared Tab Switching & PWA Setup
  // =========================================================================

  function setupTabs(onSwitch) {
    const buttons = document.querySelectorAll('.tab-btn');
    const panels = document.querySelectorAll('.tab-panel');
    if (!buttons.length) return;

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.tab;
        buttons.forEach((b) => {
          const active = b.dataset.tab === key;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        panels.forEach((p) => {
          const target = p.id === `panel-${key}`;
          p.classList.toggle('hidden', !target);
          p.classList.toggle('active', target);
        });
        if (onSwitch) onSwitch(key);
      });
    });
  }

  function setupPWA() {
    const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#0a0a0a"/><rect x="20" y="20" width="472" height="472" rx="82" fill="none" stroke="#d4af37" stroke-width="14"/><text x="50%" y="56%" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="210" fill="#f5f5f5">I<tspan fill="#d4af37">Z</tspan></text></svg>`;
    const iconDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgIcon)}`;

    const manifest = {
      name: 'FLUENZLY — Kolkata Creator Hub',
      short_name: 'FLUENZLY',
      description: 'Agency-led influencer marketing & creator-brand matchmaking in Kolkata.',
      start_url: './index.html',
      display: 'standalone',
      background_color: '#0a0a0a',
      theme_color: '#0a0a0a',
      icons: [
        { src: iconDataUri, sizes: '192x192', type: 'image/svg+xml', purpose: 'any' },
        { src: iconDataUri, sizes: '512x512', type: 'image/svg+xml', purpose: 'any maskable' },
      ],
    };

    const linkEl = document.getElementById('pwa-manifest');
    if (linkEl) {
      linkEl.href = URL.createObjectURL(
        new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' })
      );
    }

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const modal = document.getElementById('install-modal');
    const openBtn = document.getElementById('open-install-modal-btn');
    const closeBtn = document.getElementById('close-install-modal-btn');
    const triggerBtn = document.getElementById('trigger-install-btn');

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
    });

    if (openBtn && modal) {
      openBtn.addEventListener('click', () => modal.classList.remove('hidden'));
    }
    if (closeBtn && modal) {
      closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
    }
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    }
    if (triggerBtn) {
      triggerBtn.addEventListener('click', async () => {
        if (!state.deferredInstallPrompt) {
          showToast('Use Chrome/Edge menu → "Install Fluenzly" or iOS Safari steps.', 'gold');
          return;
        }
        state.deferredInstallPrompt.prompt();
        const { outcome } = await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
        if (outcome === 'accepted' && modal) {
          modal.classList.add('hidden');
          showToast('Fluenzly installed!', 'success');
        }
      });
    }
  }

  // =========================================================================
  // Shared Creator Onboarding Form Handler (Admin & Influencer Pages)
  // =========================================================================

  function initQnaForms() {
    document.querySelectorAll('form[data-qna-form]').forEach((form) => {
      const steps = Array.from(form.querySelectorAll('.qna-step'));
      if (!steps.length) return;

      const prevBtn = form.querySelector('.qna-prev-btn');
      const nextBtn = form.querySelector('.qna-next-btn');
      const submitBtn = form.querySelector('.qna-submit-btn');
      const fillEl = form.querySelector('.qna-progress-fill');
      const labelEl = form.querySelector('.qna-step-label');
      const pctEl = form.querySelector('.qna-percent');
      const resetBtn = form.querySelector('#onboard-reset-btn, #campaign-reset-btn');
      let current = 0;

      function renderStep() {
        const total = steps.length;
        const pct = Math.round(((current + 1) / total) * 100);
        steps.forEach((s, idx) => s.classList.toggle('active', idx === current));
        if (fillEl) fillEl.style.width = `${pct}%`;
        if (labelEl) labelEl.textContent = `Question ${current + 1} of ${total}`;
        if (pctEl) pctEl.textContent = `${pct}% Complete`;
        if (prevBtn) prevBtn.classList.toggle('hidden', current === 0);
        if (nextBtn) nextBtn.classList.toggle('hidden', current === total - 1);
        if (submitBtn) submitBtn.classList.toggle('hidden', current !== total - 1);
      }

      function validateCurrentStep() {
        const activeStep = steps[current];
        const inputs = Array.from(activeStep.querySelectorAll('input, select, textarea'));
        let ok = true;
        inputs.forEach((el) => {
          const errSpan = el.parentElement ? el.parentElement.querySelector('.field-error') : null;
          let msg = '';
          if (el.hasAttribute('required') && !String(el.value || '').trim()) {
            msg = 'This field is required.';
          } else if (el.type === 'email' && el.value && !el.value.includes('@')) {
            msg = 'Enter a valid email address.';
          } else if (el.type === 'number' && el.min && Number(el.value) < Number(el.min)) {
            msg = `Minimum value is ${el.min}.`;
          }
          if (errSpan) errSpan.textContent = msg;
          el.classList.toggle('invalid', Boolean(msg));
          if (msg) ok = false;
        });
        return ok;
      }

      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          if (!validateCurrentStep()) {
            showToast('Please answer this question before continuing.', 'error');
            return;
          }
          if (current < steps.length - 1) {
            current += 1;
            renderStep();
          }
        });
      }

      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          if (current > 0) {
            current -= 1;
            renderStep();
          }
        });
      }

      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          current = 0;
          renderStep();
        });
      }

      form.addEventListener('reset', () => {
        setTimeout(() => {
          current = 0;
          renderStep();
        }, 0);
      });

      renderStep();
    });
  }

  function bindOnboardForm(onSuccess) {
    const form = document.getElementById('onboard-form');
    if (!form) return;

    const draftStatus = document.getElementById('onboard-draft-status');
    const submitBtn = document.getElementById('onboard-submit-btn');
    const resetBtn = document.getElementById('onboard-reset-btn');

    const saved = readStorage(STORAGE_KEYS.DRAFT_ONBOARD, null);
    if (saved) {
      Object.entries(saved).forEach(([k, v]) => {
        if (form.elements[k] && v !== undefined) form.elements[k].value = v;
      });
      if (draftStatus) draftStatus.textContent = 'Draft restored';
    }

    form.addEventListener('input', () => {
      const data = {};
      Array.from(form.elements).forEach((el) => {
        if (el.name) data[el.name] = el.value;
      });
      writeStorage(STORAGE_KEYS.DRAFT_ONBOARD, data);
      if (draftStatus) draftStatus.textContent = 'Draft saved locally';
    });

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        form.reset();
        form.city.value = 'Kolkata';
        localStorage.removeItem(STORAGE_KEYS.DRAFT_ONBOARD);
        if (draftStatus) draftStatus.textContent = '';
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      let valid = true;

      const name = form.name.value.trim();
      const handle = normalizeHandle(form.instagram_handle.value);
      const niche = form.niche.value;
      const language = form.language.value;
      const city = form.city.value.trim();
      const followers = Number(form.followers.value);
      const views = Number(form.avg_reel_views.value);
      const rate = Number(form.reel_rate.value);

      setFieldError('err-name', form.name, name.length < 2 ? 'Enter creator full name.' : '');
      if (name.length < 2) valid = false;
      setFieldError('err-handle', form.instagram_handle, handle.length < 3 ? 'Enter a valid @handle.' : '');
      if (handle.length < 3) valid = false;
      setFieldError('err-niche', form.niche, !niche ? 'Select a niche.' : '');
      if (!niche) valid = false;
      setFieldError('err-language', form.language, !language ? 'Select a language.' : '');
      if (!language) valid = false;
      setFieldError('err-city', form.city, !city ? 'City is required.' : '');
      if (!city) valid = false;
      setFieldError('err-followers', form.followers, !followers || followers < 500 ? 'Min 500 followers.' : '');
      if (!followers || followers < 500) valid = false;
      setFieldError('err-views', form.avg_reel_views, !views || views < 100 ? 'Min 100 avg views.' : '');
      if (!views || views < 100) valid = false;
      setFieldError('err-rate', form.reel_rate, !rate || rate < 500 ? 'Min ₹500 reel rate.' : '');
      if (!rate || rate < 500) valid = false;

      if (!valid) {
        showToast('Please fix the highlighted fields.', 'error');
        return;
      }

      const payload = {
        name,
        instagram_handle: handle,
        niche,
        language,
        city: city || 'Kolkata',
        followers,
        avg_reel_views: views,
        reel_rate: rate,
        upi_id: form.upi_id.value.trim() || undefined,
        status: 'Pending Review',
      };

      setButtonLoading(submitBtn, true);

      try {
        if (state.isOnline) {
          await window.InfluzoAPI.onboardCreator(payload);
          showToast(`${payload.name} onboarded to Founding 25!`, 'success');
        } else {
          throw new Error('offline');
        }
      } catch (err) {
        if (err.isHttpError) {
          showToast(err.message || 'Onboarding failed.', 'error');
          setButtonLoading(submitBtn, false);
          return;
        }
        setConnectionState(false);
        const localCreator = { id: `local-${Date.now()}`, ...payload };
        const cached = getCachedCreators();
        cached.unshift(localCreator);
        writeStorage(STORAGE_KEYS.CREATORS, cached);
        state.creators = cached;
        showToast(`${payload.name} saved locally (Offline Mode).`, 'gold');
      }

      form.reset();
      form.city.value = 'Kolkata';
      localStorage.removeItem(STORAGE_KEYS.DRAFT_ONBOARD);
      if (draftStatus) draftStatus.textContent = '';
      setButtonLoading(submitBtn, false);

      await syncData();
      if (onSuccess) onSuccess(payload);
    });
  }

  // =========================================================================
  // PAGE 1: REALTIME LANDING PAGE
  // =========================================================================

  function renderLandingView() {
    const total = state.creators.length;
    const vetted = state.creators.filter((c) => c.status === 'Vetted').length;
    const slotsLeft = Math.max(0, 25 - total);
    const campaignVolume = state.campaigns.reduce((sum, c) => sum + (Number(c.creator_budget) || 0), 0);

    const kpiTotal = document.getElementById('kpi-total-creators');
    const kpiVetted = document.getElementById('kpi-vetted-creators');
    const kpiSlots = document.getElementById('kpi-slots-left');
    const kpiVol = document.getElementById('kpi-campaign-volume');
    const syncTime = document.getElementById('pulse-sync-time');

    if (kpiTotal) kpiTotal.textContent = total;
    if (kpiVetted) kpiVetted.textContent = vetted;
    if (kpiSlots) kpiSlots.textContent = slotsLeft;
    if (kpiVol) kpiVol.textContent = formatINR(campaignVolume);
    if (syncTime) {
      syncTime.textContent = `Updated ${new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}`;
    }

    const feedEl = document.getElementById('landing-activity-feed');
    if (feedEl) {
      const items = [
        ...state.creators.slice(0, 2).map((c) => ({
          text: `Creator ${c.name} (${normalizeHandle(c.instagram_handle)}) — ${c.status}`,
          tag: c.niche,
        })),
        ...state.campaigns.slice(0, 2).map((b) => ({
          text: `${b.brand_name} brief (${formatINR(b.creator_budget)} pool)`,
          tag: b.target_niche,
        })),
      ];

      handoffContent(
        feedEl,
        items
          .map(
            (item) => `
          <div class="activity-item">
            <span>${escapeHtml(item.text)}</span>
            <span class="tag">${escapeHtml(item.tag)}</span>
          </div>
        `
          )
          .join('')
      );
    }

    const featuredGrid = document.getElementById('landing-featured-grid');
    if (featuredGrid) {
      const featured = state.creators.filter((c) => c.status === 'Vetted').slice(0, 3);
      handoffContent(
        featuredGrid,
        featured
          .map(
            (c) => `
          <article class="card creator-card">
            <div>
              <div class="creator-top">
                <div>
                  <h3 class="creator-name">${escapeHtml(c.name)}</h3>
                  <p class="creator-handle">${escapeHtml(normalizeHandle(c.instagram_handle))}</p>
                  <p class="creator-city">${escapeHtml(c.city || 'Kolkata')}</p>
                </div>
                <span class="vetting-badge vetting-vetted">Vetted</span>
              </div>
              <div class="tag-row">
                <span class="tag">${escapeHtml(c.niche)}</span>
                <span class="tag">${escapeHtml(c.language)}</span>
                <span class="rating-pill">★ ${Number(c.rating || 4.8).toFixed(1)} • ${Number(c.completed_deals || 0)} Deals</span>
              </div>
            </div>
            <div class="metrics-grid" style="margin-bottom: 0;">
              <div class="metric-item">
                <span class="metric-label">Followers</span>
                <span class="metric-value">${formatCompactNumber(c.followers)}</span>
              </div>
              <div class="metric-item">
                <span class="metric-label">Avg Views</span>
                <span class="metric-value">${formatCompactNumber(c.avg_reel_views)}</span>
              </div>
              <div class="metric-item">
                <span class="metric-label">Reel Rate</span>
                <span class="metric-value rate">${formatINR(c.reel_rate)}</span>
              </div>
            </div>
          </article>
        `
          )
          .join('')
      );
    }
  }

  function handoffContent(container, html) {
    if (!container) return;
    container.classList.remove('fz-handoff-in');
    container.innerHTML = html;
    void container.offsetWidth;
    container.classList.add('fz-handoff-in');
  }

  function renderLandingLocked() {
    const kpiIds = ['kpi-total-creators', 'kpi-vetted-creators', 'kpi-slots-left', 'kpi-campaign-volume'];
    kpiIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = 'Locked';
    });

    const syncTime = document.getElementById('pulse-sync-time');
    if (syncTime) syncTime.textContent = 'Auth Required';

    const feedEl = document.getElementById('landing-activity-feed');
    if (feedEl) {
      handoffContent(
        feedEl,
        `
        <div class="activity-item" style="flex-direction: column; align-items: flex-start; gap: 10px;">
          <span class="muted-text">Sign in to view live Kolkata creator onboarding and brand brief activity.</span>
          <a href="./auth.html" class="btn btn-gold btn-xs">Login / Sign Up to Unlock</a>
        </div>
      `
      );
    }

    const featuredGrid = document.getElementById('landing-featured-grid');
    if (featuredGrid) {
      handoffContent(
        featuredGrid,
        `
        <article class="card" style="grid-column: 1 / -1; padding: 28px; text-align: center;">
          <p class="eyebrow">Private Agency Roster</p>
          <h3 style="margin: 0 0 8px; font-family: var(--font-display);">Sign In to View Vetted Kolkata Creators</h3>
          <p class="muted-text" style="margin: 0 0 16px;">Creator handles, reel rates, and campaign metrics are protected until login.</p>
          <a href="./auth.html" class="btn btn-gold btn-sm">Sign In to Fluenzly</a>
        </article>
      `
      );
    }
  }

  async function initLandingPage() {
    const audienceBtns = document.querySelectorAll('.audience-pill');
    const heroSub = document.getElementById('hero-dynamic-sub');
    const primaryCta = document.getElementById('hero-primary-cta');
    const secondaryCta = document.getElementById('hero-secondary-cta');

    audienceBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const isCreator = btn.dataset.audience === 'creator';
        audienceBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.textContent = active
            ? `• ${b.dataset.audience === 'creator' ? 'For Creators' : 'For Brands'}`
            : b.dataset.audience === 'creator'
              ? 'For Creators'
              : 'For Brands';
        });

        if (heroSub && primaryCta && secondaryCta) {
          if (isCreator) {
            heroSub.textContent =
              "Kolkata's executive creator-brand matchmaking platform — vetted Founding 25 talent, transparent milestone cuts, and verified campaign ROI.";
            primaryCta.textContent = 'Sign up as a Creator';
            primaryCta.href = './auth.html';
            secondaryCta.textContent = 'Are you a Brand?';
            secondaryCta.href = './brand.html';
          } else {
            heroSub.textContent =
              'Partner with Kolkata’s most trusted Bengali, Hindi & English creators — live cost estimation, verified genuinity, and transparent delivery.';
            primaryCta.textContent = 'Launch a Brand Campaign';
            primaryCta.href = './brand.html';
            secondaryCta.textContent = 'Are you a Creator?';
            secondaryCta.href = './influencer.html';
          }
        }
      });
    });

    // Interactive 3D Glassmorphic Phone Match Showcase
    const phoneDeals = [
      {
        title: 'Sienna Cafe × @calcutta_plate',
        meta: '2 Reels • ₹45,000',
        progress: '58%',
        img: 'https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=400&q=80',
        alt: 'Kolkata food creator filming cafe reel'
      },
      {
        title: 'Ballygunge Looms × @ananya_styles',
        meta: '3 Reels • ₹62,000',
        progress: '82%',
        img: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=400&q=80',
        alt: 'Kolkata fashion creator shoot'
      },
      {
        title: 'GadgetBay × @banglatech_sayan',
        meta: '1 Review + 4 Stories • ₹38,000',
        progress: '36%',
        img: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80',
        alt: 'Kolkata tech creator portrait'
      }
    ];

    const phoneFrame = document.getElementById('fz-phone-media-frame');
    const phoneImg = document.getElementById('fz-phone-img');
    const phoneTitle = document.getElementById('fz-phone-title');
    const phoneMeta = document.getElementById('fz-phone-meta');
    const phoneFill = document.getElementById('fz-phone-scrubber-fill');
    const prevBtn = document.getElementById('fz-phone-prev');
    const toggleBtn = document.getElementById('fz-phone-toggle');
    const nextBtn = document.getElementById('fz-phone-next');
    const phoneWrap = document.getElementById('fz-phone-wrap');
    const glassPhone = document.getElementById('fz-glass-phone');

    if (phoneImg && phoneTitle && phoneMeta && phoneFill) {
      let dealIndex = 0;
      let isPlaying = true;
      let timerId = null;

      const renderPhoneDeal = (idx) => {
        const deal = phoneDeals[idx];
        if (!deal) return;
        if (phoneFrame) phoneFrame.classList.add('is-switching');
        window.setTimeout(() => {
          phoneTitle.textContent = deal.title;
          phoneMeta.textContent = deal.meta;
          phoneFill.style.width = deal.progress;
          phoneImg.src = deal.img;
          phoneImg.alt = deal.alt;
          if (phoneFrame) phoneFrame.classList.remove('is-switching');
        }, 160);
      };

      const startAutoPlay = () => {
        if (timerId) window.clearInterval(timerId);
        timerId = window.setInterval(() => {
          if (!isPlaying) return;
          dealIndex = (dealIndex + 1) % phoneDeals.length;
          renderPhoneDeal(dealIndex);
        }, 4200);
      };

      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          dealIndex = (dealIndex - 1 + phoneDeals.length) % phoneDeals.length;
          renderPhoneDeal(dealIndex);
        });
      }

      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          dealIndex = (dealIndex + 1) % phoneDeals.length;
          renderPhoneDeal(dealIndex);
        });
      }

      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          isPlaying = !isPlaying;
          toggleBtn.innerHTML = isPlaying ? '&#10074;&#10074;' : '&#9654;';
          toggleBtn.setAttribute(
            'aria-label',
            isPlaying ? 'Pause featured match showcase' : 'Play featured match showcase'
          );
        });
      }

      startAutoPlay();
    }

    // Subtle Mouse-Parallax 3D Tilt on Desktop
    if (phoneWrap && glassPhone && window.matchMedia('(pointer: fine)').matches) {
      phoneWrap.addEventListener('mousemove', (e) => {
        const rect = phoneWrap.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        glassPhone.style.transform = `perspective(900px) rotateY(${(-10 + x * 14).toFixed(2)}deg) rotateX(${(4 - y * 10).toFixed(2)}deg)`;
      });
      phoneWrap.addEventListener('mouseleave', () => {
        glassPhone.style.transform = '';
      });
    }

    // Scroll-Reveal Animations for Landing Sections & Cards
    const revealTargets = document.querySelectorAll(
      'main > section:not(.fz-hero), .portal-card, .fz-faq-item'
    );
    if ('IntersectionObserver' in window && revealTargets.length) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.1, rootMargin: '0px 0px -30px 0px' }
      );
      revealTargets.forEach((el) => {
        el.classList.add('fz-reveal');
        observer.observe(el);
      });
    }

    // FAQ Accordion Interaction
    document.querySelectorAll('.fz-faq-q').forEach((btn) => {
      btn.addEventListener('click', () => {
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      });
    });

    if (!getSession()) {
      try {
        await window.InfluzoAPI.checkHealth();
        setConnectionState(true);
      } catch {
        setConnectionState(false);
      }
      renderLandingLocked();
      return;
    }

    await syncData();
    renderLandingView();
    setInterval(async () => {
      if (!getSession()) return;
      await syncData();
      renderLandingView();
    }, 15000);
  }

  // =========================================================================
  // PAGE 2: LOGIN & SIGNUP FLOW
  // =========================================================================

  async function initAuthPage() {
    await syncData();

    const tabLogin = document.getElementById('auth-tab-login');
    const tabSignup = document.getElementById('auth-tab-signup');
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    const heading = document.getElementById('auth-heading');
    const handleGroup = document.getElementById('signup-handle-group');

    function setAuthMode(mode) {
      const isLogin = mode === 'login';
      tabLogin.classList.toggle('active', isLogin);
      tabSignup.classList.toggle('active', !isLogin);
      loginForm.classList.toggle('hidden', !isLogin);
      signupForm.classList.toggle('hidden', isLogin);
      heading.textContent = isLogin ? 'Welcome Back' : 'Create Fluenzly Account';
    }

    tabLogin.addEventListener('click', () => setAuthMode('login'));
    tabSignup.addEventListener('click', () => setAuthMode('signup'));

    signupForm.querySelectorAll('input[name="role"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        handleGroup.classList.toggle('hidden', radio.value !== 'influencer');
      });
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = loginForm.email.value.trim().toLowerCase();
      const password = loginForm.password.value;

      setFieldError('err-login-email', loginForm.email, !email ? 'Email is required.' : '');
      setFieldError('err-login-password', loginForm.password, !password ? 'Password is required.' : '');
      if (!email || !password) return;

      const btn = document.getElementById('login-submit-btn');
      setButtonLoading(btn, true);

      let user = null;
      try {
        if (state.isOnline) {
          const res = await window.InfluzoAPI.login({ email, password });
          if (res && res.token && window.InfluzoAPI.setAuthToken) {
            window.InfluzoAPI.setAuthToken(res.token);
          }
          user = res.user || res;
        } else {
          throw new Error('offline');
        }
      } catch (err) {
        if (err.isHttpError) {
          showToast(err.message || 'Invalid credentials', 'error');
          setButtonLoading(btn, false);
          return;
        }
        const users = readStorage(STORAGE_KEYS.USERS, []);
        user = users.find((u) => u.email === email && u.password === password);
        if (!user) {
          showToast('Account not found locally. Sign up or use Demo Access below.', 'error');
          setButtonLoading(btn, false);
          return;
        }
      }

      setSession({ name: user.name, email: user.email, role: user.role, handle: user.instagram_handle });
      showToast(`Signed in as ${user.name}`, 'success');
      redirectByRole(user.role);
    });

    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const role = signupForm.role.value;
      const name = signupForm.name.value.trim();
      const email = signupForm.email.value.trim().toLowerCase();
      const password = signupForm.password.value;
      const handle = normalizeHandle(signupForm.instagram_handle.value);

      setFieldError('err-signup-name', signupForm.name, name.length < 2 ? 'Enter your name.' : '');
      setFieldError('err-signup-email', signupForm.email, !email.includes('@') ? 'Valid email required.' : '');
      setFieldError('err-signup-password', signupForm.password, password.length < 6 ? 'Min 6 characters.' : '');
      if (name.length < 2 || !email.includes('@') || password.length < 6) return;

      const btn = document.getElementById('signup-submit-btn');
      setButtonLoading(btn, true);

      const newUser = { name, email, password, role, instagram_handle: handle || undefined };
      try {
        if (state.isOnline) {
          const res = await window.InfluzoAPI.signup(newUser);
          if (res && res.token && window.InfluzoAPI.setAuthToken) {
            window.InfluzoAPI.setAuthToken(res.token);
          }
        }
      } catch (err) {
        if (err.isHttpError) {
          showToast(err.message || 'Signup failed.', 'error');
          setButtonLoading(btn, false);
          return;
        }
      }

      const users = readStorage(STORAGE_KEYS.USERS, []);
      users.push(newUser);
      writeStorage(STORAGE_KEYS.USERS, users);
      setSession({ name, email, role, handle });
      showToast(`Welcome to Fluenzly, ${name}!`, 'success');
      redirectByRole(role);
    });

    document.querySelectorAll('[data-fill-demo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const role = btn.dataset.fillDemo;
        const emails = {
          brand: 'brand@fluenzly.in',
          creator: 'creator@fluenzly.in',
        };
        setAuthMode('login');
        loginForm.email.value = emails[role] || 'brand@fluenzly.in';
        loginForm.password.value = 'influzo123';
        showToast(`Filled ${role} demo credentials — click Sign In.`, 'gold');
      });
    });
  }

  // =========================================================================
  // PAGE 3: ADMIN ONBOARDING PANEL
  // =========================================================================

  function initAdminPage() {
    const filters = { search: '', niche: 'All', language: 'All' };
    const rosterGrid = document.getElementById('roster-grid');
    const rosterEmpty = document.getElementById('roster-empty');
    const rosterCount = document.getElementById('roster-count');

    function renderAdminKPIs() {
      const total = state.creators.length;
      const vetted = state.creators.filter((c) => c.status === 'Vetted').length;
      const pending = state.creators.filter((c) => (c.status || 'Pending Review') === 'Pending Review').length;

      document.getElementById('admin-kpi-total').textContent = total;
      document.getElementById('admin-kpi-vetted').textContent = vetted;
      document.getElementById('admin-kpi-pending').textContent = pending;
      document.getElementById('admin-kpi-briefs').textContent = state.campaigns.length;
    }

    function getFiltered() {
      const q = filters.search.trim().toLowerCase();
      return state.creators.filter((c) => {
        const matchQ = !q || (c.name || '').toLowerCase().includes(q) || (c.instagram_handle || '').toLowerCase().includes(q);
        const matchN = filters.niche === 'All' || c.niche === filters.niche;
        const matchL = filters.language === 'All' || c.language === filters.language;
        return matchQ && matchN && matchL;
      });
    }

    function renderAdminRoster() {
      renderAdminKPIs();
      const filtered = getFiltered();
      rosterCount.textContent = `${filtered.length} ${filtered.length === 1 ? 'Creator' : 'Creators'}`;

      if (!filtered.length) {
        rosterGrid.innerHTML = '';
        rosterEmpty.classList.remove('hidden');
        return;
      }

      rosterEmpty.classList.add('hidden');
      rosterGrid.innerHTML = filtered
        .map((c) => {
          const id = c.id ?? c._id ?? '';
          const status = c.status || 'Pending Review';
          return `
            <article class="card creator-card">
              <div>
                <div class="creator-top">
                  <div>
                    <h2 class="creator-name">${escapeHtml(c.name)}</h2>
                    <p class="creator-handle">${escapeHtml(normalizeHandle(c.instagram_handle))}</p>
                    <p class="creator-city">${escapeHtml(c.city || 'Kolkata')}</p>
                  </div>
                  <span class="vetting-badge ${statusClass(status)}">${escapeHtml(status)}</span>
                </div>
                <div class="tag-row">
                  <span class="tag">${escapeHtml(c.niche)}</span>
                  <span class="tag">${escapeHtml(c.language)}</span>
                  <span class="rating-pill">★ ${Number(c.rating || 4.8).toFixed(1)} • ${Number(c.completed_deals || 0)} Deals</span>
                </div>
                <div class="metrics-grid">
                  <div class="metric-item"><span class="metric-label">Followers</span><span class="metric-value">${formatCompactNumber(c.followers)}</span></div>
                  <div class="metric-item"><span class="metric-label">Avg Views</span><span class="metric-value">${formatCompactNumber(c.avg_reel_views)}</span></div>
                  <div class="metric-item"><span class="metric-label">Reel Rate</span><span class="metric-value rate">${formatINR(c.reel_rate)}</span></div>
                </div>
              </div>
              <div class="creator-footer">
                <label class="status-control-label" for="status-${escapeHtml(id)}">Vetting</label>
                <select id="status-${escapeHtml(id)}" class="select status-select" data-action="update-status" data-id="${escapeHtml(id)}">
                  <option value="Pending Review" ${status === 'Pending Review' ? 'selected' : ''}>Pending Review</option>
                  <option value="Vetted" ${status === 'Vetted' ? 'selected' : ''}>Vetted</option>
                  <option value="Rejected" ${status === 'Rejected' ? 'selected' : ''}>Rejected</option>
                </select>
              </div>
            </article>
          `;
        })
        .join('');
    }

    async function renderAdminBriefs() {
      const grid = document.getElementById('admin-briefs-grid');
      if (!grid) return;

      let directRequests = [];
      try {
        const res = await window.InfluzoAPI.getConnectRequests();
        directRequests = res.requests || [];
      } catch {
        directRequests = [];
      }

      const requestCards = directRequests.map(
        (r) => `
          <article class="card brief-card" style="border-color: var(--gold-border);">
            <div class="brief-card-top">
              <div>
                <span class="rating-pill" style="margin-bottom: 6px; display: inline-flex;">Direct Concierge Request</span>
                <h3>${escapeHtml(r.brand_name)}</h3>
                <p class="muted-text" style="margin: 2px 0 0;">${escapeHtml(r.contact_email)} • ${escapeHtml(r.collab_goal)}</p>
              </div>
              <span class="tag">${escapeHtml(r.niche)}</span>
            </div>
            <p class="muted-text">${escapeHtml(r.message)}</p>
            <div class="metrics-grid" style="grid-template-columns: 1fr 1fr; margin-bottom: 0;">
              <div class="metric-item"><span class="metric-label">Target Reach</span><span class="metric-value">${escapeHtml(r.target_reach)}</span></div>
              <div class="metric-item"><span class="metric-label">Collab Budget</span><span class="metric-value rate">${formatINR(r.budget_inr)}</span></div>
            </div>
          </article>
        `
      );

      const briefCards = state.campaigns.map(
        (b) => `
          <article class="card brief-card">
            <div class="brief-card-top">
              <div>
                <h3>${escapeHtml(b.brand_name)}</h3>
                <p class="muted-text" style="margin: 2px 0 0;">${escapeHtml(b.contact_email)}</p>
              </div>
              <span class="tag">${escapeHtml(b.target_niche)}</span>
            </div>
            <p class="muted-text">${escapeHtml(b.brief_notes)}</p>
            <div class="metrics-grid" style="grid-template-columns: 1fr 1fr; margin-bottom: 0;">
              <div class="metric-item"><span class="metric-label">Target Budget</span><span class="metric-value">${formatINR(b.creator_budget)}</span></div>
              <div class="metric-item"><span class="metric-label">Brokering</span><span class="metric-value rate">Genuine Match</span></div>
            </div>
          </article>
        `
      );

      grid.innerHTML = [...requestCards, ...briefCards].join('');
    }

    setupTabs();

    document.getElementById('roster-search').addEventListener('input', (e) => {
      filters.search = e.target.value;
      renderAdminRoster();
    });
    document.getElementById('filter-niche').addEventListener('change', (e) => {
      filters.niche = e.target.value;
      renderAdminRoster();
    });
    document.getElementById('filter-language').addEventListener('change', (e) => {
      filters.language = e.target.value;
      renderAdminRoster();
    });
    document.getElementById('reset-filters-btn').addEventListener('click', () => {
      filters.search = '';
      filters.niche = 'All';
      filters.language = 'All';
      document.getElementById('roster-search').value = '';
      document.getElementById('filter-niche').value = 'All';
      document.getElementById('filter-language').value = 'All';
      renderAdminRoster();
    });

    rosterGrid.addEventListener('change', async (e) => {
      const sel = e.target;
      if (!sel.matches('[data-action="update-status"]')) return;
      const id = sel.dataset.id;
      const newStatus = sel.value;
      sel.disabled = true;

      try {
        if (state.isOnline) {
          await window.InfluzoAPI.updateCreatorStatus(id, newStatus);
          showToast(`Status updated to ${newStatus}`, 'success');
        } else {
          throw new Error('offline');
        }
      } catch {
        setConnectionState(false);
        showToast(`Saved "${newStatus}" locally (Offline Mode)`, 'gold');
      }

      state.creators = state.creators.map((c) =>
        String(c.id ?? c._id) === String(id) ? { ...c, status: newStatus } : c
      );
      writeStorage(STORAGE_KEYS.CREATORS, state.creators);
      renderAdminRoster();
    });

    function exportCSV() {
      const headers = ['id', 'name', 'instagram_handle', 'city', 'niche', 'language', 'followers', 'avg_reel_views', 'reel_rate', 'status'];
      const lines = [headers.join(','), ...getFiltered().map((r) => headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(','))];
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'influzo-kolkata-roster.csv';
      a.click();
    }

    function exportJSON() {
      const blob = new Blob([JSON.stringify({ creators: getFiltered(), campaigns: state.campaigns }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'influzo-kolkata-records.json';
      a.click();
    }

    ['export-csv-btn', 'roster-export-csv'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', exportCSV);
    });
    ['export-json-btn', 'roster-export-json'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', exportJSON);
    });

    bindOnboardForm(() => {
      renderAdminRoster();
      document.querySelector('[data-tab="roster"]').click();
    });

    syncData().then(() => {
      renderAdminRoster();
      renderAdminBriefs();
      initAdminDealsDesk();
      initPitchesMount('creator');
      initChatMount();
    });

    function initAdminDealsDesk() {
      const form = document.getElementById('deal-broker-form');
      const brandSel = document.getElementById('deal-brand');
      const creatorSel = document.getElementById('deal-creator');
      const budgetEl = document.getElementById('deal-budget');
      const cutEl = document.getElementById('deal-cut');
      const feePreview = document.getElementById('deal-preview-fee');
      const payoutPreview = document.getElementById('deal-preview-payout');
      const listEl = document.getElementById('deals-pipeline-list');
      const gmvPill = document.getElementById('deals-gmv-pill');
      const commPill = document.getElementById('deals-commission-pill');
      const submitBtn = document.getElementById('deal-submit-btn');
      if (!form) return;

      function updatePreview() {
        const b = Math.max(0, Number(budgetEl.value) || 0);
        const c = Number(cutEl.value) || 20;
        const fee = Math.round((b * c) / 100);
        feePreview.textContent = formatINR(fee);
        payoutPreview.textContent = formatINR(b - fee);
      }

      budgetEl.addEventListener('input', updatePreview);
      cutEl.addEventListener('change', updatePreview);

      async function populateSelectors() {
        let brandNames = state.campaigns.map((c) => c.brand_name);
        try {
          const bRes = await window.InfluzoAPI.getBrands();
          if (bRes && Array.isArray(bRes.brands)) {
            brandNames = [...new Set([...bRes.brands.map((b) => b.name), ...brandNames])];
          }
        } catch {
          // Use campaign brand names
        }
        brandSel.innerHTML = brandNames
          .map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
          .join('');

        creatorSel.innerHTML = state.creators
          .map((c) => {
            const handle = normalizeHandle(c.instagram_handle || c.handle);
            const val = JSON.stringify({ name: c.name, handle, niche: c.niche });
            return `<option value="${escapeHtml(val)}">${escapeHtml(c.name)} (${escapeHtml(handle)}) • ${escapeHtml(c.status)}</option>`;
          })
          .join('');
      }

      function dealBadgeClass(stage) {
        if (stage === 'Completed') return 'vetting-vetted';
        if (stage === 'Active') return 'rating-pill';
        return 'vetting-pending';
      }

      function renderDeals(deals, summary = {}) {
        gmvPill.textContent = `GMV: ${formatINR(summary.total_gmv || 0)}`;
        commPill.textContent = `Your Cut: ${formatINR(summary.total_commission || 0)}`;

        if (!deals.length) {
          listEl.innerHTML = `<div class="card empty-state"><p class="empty-title">No brokered deals yet</p><p class="empty-subtitle">Pair a Kolkata brand and creator on the left to earn your agency cut.</p></div>`;
          return;
        }

        listEl.innerHTML = deals
          .map(
            (d) => `
            <article class="card brief-card">
              <div class="brief-card-top">
                <div>
                  <h3>${escapeHtml(d.brand_name)} &harr; ${escapeHtml(d.creator_name)}</h3>
                  <p class="muted-text" style="margin: 2px 0 0;">${escapeHtml(d.creator_handle)} • ${escapeHtml(d.niche)} • ${escapeHtml(d.deliverables)}</p>
                </div>
                <span class="vetting-badge ${dealBadgeClass(d.stage)}">${escapeHtml(d.stage)}</span>
              </div>
              <div class="metrics-grid" style="margin-bottom: 4px;">
                <div class="metric-item"><span class="metric-label">Deal Budget</span><span class="metric-value">${formatINR(d.deal_budget)}</span></div>
                <div class="metric-item"><span class="metric-label">Your Cut (${d.agency_cut_percent}%)</span><span class="metric-value rate">${formatINR(d.agency_fee_inr)}</span></div>
                <div class="metric-item"><span class="metric-label">Creator Payout</span><span class="metric-value">${formatINR(d.creator_payout_inr)}</span></div>
              </div>
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px;">
                <span class="muted-text" style="font-size: 0.76rem;">Deal Stage</span>
                <select class="select status-select" data-deal-stage-id="${escapeHtml(d.id)}">
                  ${['Proposed', 'Negotiating', 'Active', 'Completed']
                    .map((st) => `<option value="${st}" ${d.stage === st ? 'selected' : ''}>${st}</option>`)
                    .join('')}
                </select>
              </div>
            </article>
          `
          )
          .join('');
      }

      async function loadDeals() {
        try {
          const res = await window.InfluzoAPI.getDeals();
          renderDeals(res.deals || [], res.summary || {});
        } catch {
          renderDeals([], {});
        }
      }

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        let creatorObj = {};
        try {
          creatorObj = JSON.parse(creatorSel.value || '{}');
        } catch {
          creatorObj = {};
        }

        const payload = {
          brand_name: brandSel.value,
          creator_name: creatorObj.name,
          creator_handle: creatorObj.handle,
          niche: creatorObj.niche || 'Lifestyle',
          deal_budget: Number(budgetEl.value),
          agency_cut_percent: Number(cutEl.value) || 20,
          deliverables: form.deliverables.value.trim(),
        };

        if (!payload.brand_name || !payload.creator_name || !payload.deal_budget || !payload.deliverables) {
          showToast('Complete all deal fields.', 'error');
          return;
        }

        setButtonLoading(submitBtn, true);
        try {
          await window.InfluzoAPI.createDeal(payload);
          form.reset();
          updatePreview();
          showToast('Brokered deal created!', 'success');
          await loadDeals();
        } catch (err) {
          showToast(err.message || 'Could not create deal', 'error');
        } finally {
          setButtonLoading(submitBtn, false);
        }
      });

      listEl.addEventListener('change', async (e) => {
        const sel = e.target.closest('[data-deal-stage-id]');
        if (!sel) return;
        const id = sel.dataset.dealStageId;
        const stage = sel.value;
        try {
          await window.InfluzoAPI.updateDealStage(id, stage);
          showToast(
            stage === 'Completed'
              ? 'Deal completed! Stats & Kolkata Feed updated.'
              : `Deal moved to ${stage}`,
            'success'
          );
          await loadDeals();
        } catch (err) {
          showToast(err.message || 'Failed to update stage', 'error');
        }
      });

      populateSelectors();
      updatePreview();
      loadDeals();
    }
  }

  // =========================================================================
  // PAGE 4: BRAND PORTAL
  // =========================================================================

  function initBrandPage() {
    const filters = { search: '', niche: 'All', language: 'All' };
    let shortlist = readStorage(STORAGE_KEYS.SHORTLIST, []);

    function renderShortlist() {
      const bar = document.getElementById('brand-shortlist-bar');
      const chips = document.getElementById('shortlist-chips');
      if (!shortlist.length) {
        bar.classList.add('hidden');
        return;
      }
      bar.classList.remove('hidden');
      chips.innerHTML = shortlist
        .map(
          (h) => `
          <span class="shortlist-chip">
            ${escapeHtml(h)}
            <button type="button" data-remove-handle="${escapeHtml(h)}" aria-label="Remove ${escapeHtml(h)}">&times;</button>
          </span>
        `
        )
        .join('');
    }

    function renderBrandCreators() {
      const q = filters.search.trim().toLowerCase();
      const vetted = state.creators.filter((c) => {
        const isVetted = c.status === 'Vetted';
        const matchQ = !q || (c.name || '').toLowerCase().includes(q) || (c.instagram_handle || '').toLowerCase().includes(q);
        const matchN = filters.niche === 'All' || c.niche === filters.niche;
        const matchL = filters.language === 'All' || c.language === filters.language;
        return isVetted && matchQ && matchN && matchL;
      });

      document.getElementById('brand-creator-count').textContent = `${vetted.length} Vetted`;
      document.getElementById('brand-creators-grid').innerHTML = vetted
        .map((c) => {
          const handle = normalizeHandle(c.instagram_handle);
          const isShortlisted = shortlist.includes(handle);
          return `
            <article class="card creator-card">
              <div>
                <div class="creator-top">
                  <div>
                    <h2 class="creator-name">${escapeHtml(c.name)}</h2>
                    <p class="creator-handle">${escapeHtml(handle)}</p>
                    <p class="creator-city">${escapeHtml(c.city || 'Kolkata')}</p>
                  </div>
                  <span class="vetting-badge vetting-vetted">Vetted</span>
                </div>
                <div class="tag-row">
                  <span class="tag">${escapeHtml(c.niche)}</span>
                  <span class="tag">${escapeHtml(c.language)}</span>
                  <span class="rating-pill">★ ${Number(c.rating || 4.8).toFixed(1)} • ${Number(c.completed_deals || 0)} Deals</span>
                </div>
                <div class="metrics-grid">
                  <div class="metric-item"><span class="metric-label">Followers</span><span class="metric-value">${formatCompactNumber(c.followers)}</span></div>
                  <div class="metric-item"><span class="metric-label">Avg Views</span><span class="metric-value">${formatCompactNumber(c.avg_reel_views)}</span></div>
                  <div class="metric-item"><span class="metric-label">Reel Rate</span><span class="metric-value rate">${formatINR(c.reel_rate)}</span></div>
                </div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                <button
                  type="button"
                  class="btn ${isShortlisted ? 'btn-gold' : 'btn-outline-gold'} btn-sm"
                  data-toggle-shortlist="${escapeHtml(handle)}"
                  data-creator-id="${escapeHtml(c.id)}"
                >
                  ${isShortlisted ? 'Shortlisted ✓' : '+ Shortlist'}
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  data-pitch-creator="${escapeHtml(handle)}"
                  data-pitch-niche="${escapeHtml(c.niche)}"
                  data-pitch-rate="${escapeHtml(c.reel_rate)}"
                >
                  Send Pitch
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    }

    function renderBrandCampaigns() {
      const grid = document.getElementById('brand-campaigns-grid');
      grid.innerHTML = state.campaigns
        .map(
          (b) => `
          <article class="card brief-card">
            <div class="brief-card-top">
              <h3>${escapeHtml(b.brand_name)}</h3>
              <span class="tag">${escapeHtml(b.target_niche)}</span>
            </div>
            <p class="muted-text">${escapeHtml(b.brief_notes)}</p>
            <div class="metrics-grid" style="grid-template-columns: 1fr 1fr; margin-bottom: 0;">
              <div class="metric-item"><span class="metric-label">Creator Pool</span><span class="metric-value">${formatINR(b.creator_budget)}</span></div>
              <div class="metric-item"><span class="metric-label">Total Investment</span><span class="metric-value rate">${formatINR(b.total_investment || Math.round(b.creator_budget * 1.2))}</span></div>
            </div>
          </article>
        `
        )
        .join('');
    }

    function updateEstimator() {
      const budget = Math.max(0, Number(document.getElementById('brand-budget').value) || 0);
      const fee = Math.round(budget * 0.2);
      document.getElementById('est-payout').textContent = formatINR(budget);
      document.getElementById('est-fee').textContent = formatINR(fee);
      document.getElementById('est-total').textContent = formatINR(budget + fee);
    }

    setupTabs();

    document.getElementById('brand-search').addEventListener('input', (e) => {
      filters.search = e.target.value;
      renderBrandCreators();
    });
    document.getElementById('brand-filter-niche').addEventListener('change', (e) => {
      filters.niche = e.target.value;
      renderBrandCreators();
    });
    document.getElementById('brand-filter-language').addEventListener('change', (e) => {
      filters.language = e.target.value;
      renderBrandCreators();
    });

    document.getElementById('brand-creators-grid').addEventListener('click', async (e) => {
      const pitchBtn = e.target.closest('[data-pitch-creator]');
      if (pitchBtn && window.prefillPitch) {
        window.prefillPitch({
          target_type: 'creator',
          target_name: pitchBtn.dataset.pitchCreator,
          niche: pitchBtn.dataset.pitchNiche,
          proposed_budget: pitchBtn.dataset.pitchRate,
        });
        return;
      }
      const btn = e.target.closest('[data-toggle-shortlist]');
      if (!btn) return;
      const handle = btn.dataset.toggleShortlist;
      const creatorId = btn.dataset.creatorId;
      shortlist = shortlist.includes(handle)
        ? shortlist.filter((h) => h !== handle)
        : [...shortlist, handle];
      writeStorage(STORAGE_KEYS.SHORTLIST, shortlist);
      if (state.isOnline && window.InfluzoAPI.getAuthToken() && creatorId) {
        try {
          await window.InfluzoAPI.toggleShortlist(creatorId);
        } catch {
          // Keep local state if request fails
        }
      }
      renderShortlist();
      renderBrandCreators();
    });

    document.getElementById('shortlist-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-handle]');
      if (!btn) return;
      shortlist = shortlist.filter((h) => h !== btn.dataset.removeHandle);
      writeStorage(STORAGE_KEYS.SHORTLIST, shortlist);
      renderShortlist();
      renderBrandCreators();
    });

    document.getElementById('use-shortlist-btn').addEventListener('click', () => {
      const notesEl = document.getElementById('brand-notes');
      if (shortlist.length && !notesEl.value.includes(shortlist[0])) {
        notesEl.value = `Shortlisted Creators: ${shortlist.join(', ')}\n\n${notesEl.value}`.trim();
      }
      document.querySelector('[data-tab="brief"]').click();
    });

    const campaignForm = document.getElementById('campaign-form');
    const budgetInput = document.getElementById('brand-budget');
    budgetInput.addEventListener('input', updateEstimator);

    const session = getSession();
    if (session && session.role === 'brand') {
      if (!campaignForm.brand_name.value) campaignForm.brand_name.value = session.name;
      if (!campaignForm.contact_email.value) campaignForm.contact_email.value = session.email;
    }

    campaignForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const brand = campaignForm.brand_name.value.trim();
      const email = campaignForm.contact_email.value.trim();
      const niche = campaignForm.target_niche.value;
      const budget = Number(campaignForm.creator_budget.value);
      const notes = campaignForm.brief_notes.value.trim();

      let valid = true;
      setFieldError('err-brand-name', campaignForm.brand_name, brand.length < 2 ? 'Enter brand name.' : '');
      if (brand.length < 2) valid = false;
      setFieldError('err-brand-email', campaignForm.contact_email, !email.includes('@') ? 'Valid email required.' : '');
      if (!email.includes('@')) valid = false;
      setFieldError('err-brand-niche', campaignForm.target_niche, !niche ? 'Select target niche.' : '');
      if (!niche) valid = false;
      setFieldError('err-brand-budget', campaignForm.creator_budget, !budget || budget < 1000 ? 'Min ₹1,000.' : '');
      if (!budget || budget < 1000) valid = false;
      setFieldError('err-brand-notes', campaignForm.brief_notes, notes.length < 10 ? 'Min 10 characters.' : '');
      if (notes.length < 10) valid = false;

      if (!valid) return;

      const fee = Math.round(budget * 0.2);
      const total = budget + fee;
      const payload = {
        brand_name: brand,
        contact_email: email,
        target_niche: niche,
        creator_budget: budget,
        management_fee: fee,
        total_investment: total,
        brief_notes: notes,
        submitted_at: new Date().toISOString(),
      };

      const submitBtn = document.getElementById('campaign-submit-btn');
      setButtonLoading(submitBtn, true);

      try {
        if (state.isOnline) {
          await window.InfluzoAPI.submitCampaign(payload);
          showToast('Campaign brief submitted!', 'success');
        } else {
          throw new Error('offline');
        }
      } catch {
        setConnectionState(false);
        const list = getCachedCampaigns();
        list.unshift({ id: `cmp-${Date.now()}`, ...payload });
        writeStorage(STORAGE_KEYS.CAMPAIGNS, list);
        state.campaigns = list;
        showToast('Brief saved locally (Offline Mode).', 'gold');
      }

      document.getElementById('confirm-brand-title').textContent = payload.brand_name;
      document.getElementById('confirm-meta').textContent = `${payload.target_niche} • ${payload.contact_email}`;
      document.getElementById('confirm-total').textContent = formatINR(total);
      document.getElementById('campaign-confirmation').classList.remove('hidden');

      campaignForm.reset();
      updateEstimator();
      setButtonLoading(submitBtn, false);
      renderBrandCampaigns();
    });

    document.getElementById('new-campaign-btn').addEventListener('click', () => {
      document.getElementById('campaign-confirmation').classList.add('hidden');
    });

    syncData().then(async () => {
      if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
        try {
          const res = await window.InfluzoAPI.getShortlist();
          if (res && Array.isArray(res.shortlist)) {
            shortlist = res.shortlist.map((s) => normalizeHandle(s.handle));
            writeStorage(STORAGE_KEYS.SHORTLIST, shortlist);
          }
        } catch {
          // Fallback to localStorage
        }
      }
      renderShortlist();
      renderBrandCreators();
      renderBrandCampaigns();
      updateEstimator();
      renderOngoingDealsBanner();
      initPitchesMount('creator');
      initChatMount();
    });
  }

  // =========================================================================
  // PAGE 5: INFLUENCER PORTAL
  // =========================================================================

  function initInfluencerPage() {
    let applications = readStorage(STORAGE_KEYS.APPLICATIONS, []);

    function renderInfluencerStatus() {
      const session = getSession();
      const match = session
        ? state.creators.find(
            (c) =>
              (session.handle && normalizeHandle(c.instagram_handle).toLowerCase() === session.handle.toLowerCase()) ||
              c.name.toLowerCase() === session.name.toLowerCase()
          )
        : null;

      const nameEl = document.getElementById('inf-status-name');
      const metaEl = document.getElementById('inf-status-meta');
      const badgeEl = document.getElementById('inf-vetting-badge');

      if (match) {
        const status = match.status || 'Pending Review';
        nameEl.textContent = `${match.name} (${normalizeHandle(match.instagram_handle)})`;
        metaEl.textContent = `${match.niche} • ${match.language} • Reel Rate: ${formatINR(match.reel_rate)}`;
        badgeEl.className = `vetting-badge ${statusClass(status)}`;
        badgeEl.textContent = status;
      } else if (session) {
        nameEl.textContent = session.name;
        metaEl.textContent = 'Submit your Founding 25 profile tab to get vetted by the Kolkata team.';
      }
    }

    function renderOpportunities() {
      const grid = document.getElementById('influencer-briefs-grid');
      document.getElementById('opportunities-count').textContent = `${state.campaigns.length} Briefs`;

      grid.innerHTML = state.campaigns
        .map((b) => {
          const id = b.id || b.brand_name;
          const applied = applications.includes(id);
          return `
            <article class="card brief-card">
              <div class="brief-card-top">
                <h3>${escapeHtml(b.brand_name)}</h3>
                <span class="tag">${escapeHtml(b.target_niche)}</span>
              </div>
              <p class="muted-text">${escapeHtml(b.brief_notes)}</p>
              <div class="metrics-grid" style="grid-template-columns: 1fr 1fr;">
                <div class="metric-item"><span class="metric-label">Creator Pool</span><span class="metric-value rate">${formatINR(b.creator_budget)}</span></div>
                <div class="metric-item"><span class="metric-label">Hub</span><span class="metric-value">Kolkata</span></div>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                <button
                  type="button"
                  class="btn ${applied ? 'btn-secondary' : 'btn-gold'} btn-sm"
                  data-apply-brief="${escapeHtml(id)}"
                  ${applied ? 'disabled' : ''}
                >
                  ${applied ? 'Interest Sent ✓' : 'Apply'}
                </button>
                <button
                  type="button"
                  class="btn btn-outline-gold btn-sm"
                  data-pitch-brand="${escapeHtml(b.brand_name)}"
                  data-pitch-niche="${escapeHtml(b.target_niche)}"
                >
                  Send Pitch
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    }

    setupTabs();

    document.getElementById('influencer-briefs-grid').addEventListener('click', async (e) => {
      const pitchBtn = e.target.closest('[data-pitch-brand]');
      if (pitchBtn && window.prefillPitch) {
        window.prefillPitch({
          target_type: 'brand',
          target_name: pitchBtn.dataset.pitchBrand,
          niche: pitchBtn.dataset.pitchNiche,
        });
        return;
      }
      const btn = e.target.closest('[data-apply-brief]');
      if (!btn) return;
      const id = btn.dataset.applyBrief;
      if (!applications.includes(id)) {
        if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
          try {
            await window.InfluzoAPI.applyToCampaign(id);
          } catch {
            // Fallback to local storage
          }
        }
        applications.push(id);
        writeStorage(STORAGE_KEYS.APPLICATIONS, applications);
        showToast('Application sent to Fluenzly Kolkata Ops!', 'success');
        renderOpportunities();
      }
    });

    bindOnboardForm(() => {
      renderInfluencerStatus();
      document.querySelector('[data-tab="opportunities"]').click();
    });

    syncData().then(async () => {
      if (state.isOnline && window.InfluzoAPI.getAuthToken()) {
        try {
          const res = await window.InfluzoAPI.getApplications();
          if (res && Array.isArray(res.applications)) {
            applications = res.applications.map((a) => String(a.campaign_id));
            writeStorage(STORAGE_KEYS.APPLICATIONS, applications);
          }
        } catch {
          // Fallback to local storage
        }
      }
      renderInfluencerStatus();
      renderOpportunities();
      renderOngoingDealsBanner();
      initPitchesMount('brand');
      initChatMount();
    });
  }

  // =========================================================================
  // PAGE 6: INSTAGRAM-STYLE FEED
  // =========================================================================

  function initFeedPage() {
    const listEl = document.getElementById('ig-feed-list');
    const countEl = document.getElementById('feed-count');
    const form = document.getElementById('feed-post-form');
    const submitBtn = document.getElementById('feed-submit-btn');
    const successToggle = document.getElementById('post-is-success');
    const successFields = document.getElementById('success-meta-fields');
    const brandsListEl = document.getElementById('feed-brands-list');
    let allPosts = [];
    let activeFilter = 'all';

    if (successToggle && successFields) {
      successToggle.addEventListener('change', () => {
        successFields.classList.toggle('hidden', !successToggle.checked);
      });
    }

    document.querySelectorAll('[data-feed-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.feedFilter;
        document.querySelectorAll('[data-feed-filter]').forEach((b) => {
          b.className = b.dataset.feedFilter === activeFilter ? 'btn btn-gold btn-xs' : 'btn btn-secondary btn-xs';
        });
        renderFeed();
      });
    });

    function ratioClass(ratio) {
      if (ratio === '1:1') return 'ratio-1-1';
      if (ratio === '16:9') return 'ratio-16-9';
      return 'ratio-4-5';
    }

    function initials(name) {
      return String(name || 'IZ')
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0] || '')
        .join('')
        .toUpperCase();
    }

    function renderBrandsSidebar(brands) {
      if (!brandsListEl) return;
      if (!brands.length) {
        brandsListEl.innerHTML = `<p class="muted-text">No verified brands yet.</p>`;
        return;
      }
      brandsListEl.innerHTML = brands
        .map(
          (b) => `
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; background: #0d0d0d; border: 1px solid var(--border); border-radius: var(--radius-sm);">
            <div>
              <strong style="font-size: 0.84rem; display: block;">${escapeHtml(b.name)}</strong>
              <span class="muted-text" style="font-size: 0.74rem;">${escapeHtml(b.industry)} • ${Number(b.completed_campaigns || 0)} Campaigns</span>
            </div>
            <span class="genuinity-pill">${Number(b.genuinity_score || 95)}% Genuine</span>
          </div>
        `
        )
        .join('');
    }

    function renderFeed() {
      const posts = allPosts.filter((p) => {
        if (activeFilter === 'success') return Boolean(p.is_success_story);
        if (activeFilter === 'general') return !p.is_success_story;
        return true;
      });

      countEl.textContent = `${posts.length} ${posts.length === 1 ? 'Post' : 'Posts'}`;
      if (!posts.length) {
        listEl.innerHTML = `<div class="card empty-state"><p class="empty-title">No posts match this filter</p><p class="empty-subtitle">Publish a completed campaign win or creator showcase!</p></div>`;
        return;
      }

      listEl.innerHTML = posts
        .map((p) => {
          const liked = Boolean(p.liked_by_me);
          const timeStr = p.created_at
            ? new Date(p.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
            : 'Today';

          const dealStrip = p.is_success_story
            ? `<div class="deal-win-strip">
                <div>
                  <strong class="gold-text">✓ Completed Deal</strong>
                  ${p.brand_name ? `<span> • ${escapeHtml(p.brand_name)}</span>` : ''}
                  ${p.deal_value ? `<span> • ${formatINR(p.deal_value)}</span>` : ''}
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                  ${p.roi_metric ? `<span class="tag">${escapeHtml(p.roi_metric)}</span>` : ''}
                  ${p.creator_rating ? `<span class="rating-pill">★ ${Number(p.creator_rating).toFixed(1)}</span>` : ''}
                  ${p.brand_genuinity ? `<span class="genuinity-pill">${Number(p.brand_genuinity)}% Genuine</span>` : ''}
                </div>
              </div>`
            : '';

          const mediaHtml = p.media_url
            ? `<img src="${escapeHtml(p.media_url)}" alt="${escapeHtml(p.niche)} post by ${escapeHtml(p.author_name)}" loading="lazy" />`
            : `<div class="ig-media-fallback">
                <span class="tag" style="margin-bottom: 10px;">${escapeHtml(p.niche)}</span>
                <p style="margin: 0; font-family: var(--font-display); font-size: 1.1rem; font-weight: 700;">${escapeHtml(p.author_name)}</p>
                <p class="muted-text" style="margin: 6px 0 0;">${escapeHtml(p.caption)}</p>
              </div>`;

          return `
            <article class="card ig-post" data-post-id="${escapeHtml(p.id)}">
              <div class="ig-post-header">
                <div class="ig-author">
                  <div class="ig-avatar">${escapeHtml(initials(p.author_name))}</div>
                  <div>
                    <p class="ig-author-name">${escapeHtml(p.author_name)}</p>
                    <p class="ig-author-handle">${escapeHtml(normalizeHandle(p.author_handle || p.author_name))} • ${escapeHtml(p.niche)}</p>
                  </div>
                </div>
                <span class="role-chip">${escapeHtml(p.author_role)}</span>
              </div>

              ${dealStrip}

              <div class="ig-media-box ${ratioClass(p.aspect_ratio)}">
                ${mediaHtml}
              </div>

              <div class="ig-actions-bar">
                <div class="ig-action-group">
                  <button
                    type="button"
                    class="ig-action-btn ${liked ? 'liked' : ''}"
                    data-like-post="${escapeHtml(p.id)}"
                    aria-pressed="${String(liked)}"
                  >
                    <span>${liked ? '♥' : '♡'}</span>
                    <span class="like-count">${Number(p.likes_count) || 0}</span>
                  </button>

                  <button
                    type="button"
                    class="ig-action-btn"
                    data-share-post="${escapeHtml(p.id)}"
                  >
                    <span>↗ Share</span>
                    <span class="share-count">${Number(p.shares_count) || 0}</span>
                  </button>
                </div>
                <span class="tag">${escapeHtml(p.aspect_ratio || '4:5')}</span>
              </div>

              <div class="ig-caption-wrap">
                <strong>${escapeHtml(normalizeHandle(p.author_handle || p.author_name))}</strong>
                <span>${escapeHtml(p.caption)}</span>
                <span class="ig-timestamp">${escapeHtml(timeStr)}</span>
              </div>
            </article>
          `;
        })
        .join('');
    }

    async function loadFeed() {
      try {
        const [feedRes, brandsRes] = await Promise.allSettled([
          window.InfluzoAPI.getFeed(),
          window.InfluzoAPI.getBrands(),
        ]);
        allPosts = feedRes.status === 'fulfilled' ? feedRes.value.posts || [] : [];
        const brands = brandsRes.status === 'fulfilled' ? brandsRes.value.brands || [] : [];
        renderFeed();
        renderBrandsSidebar(brands);
      } catch {
        allPosts = [];
        renderFeed();
      }
    }

    listEl.addEventListener('click', async (e) => {
      const likeBtn = e.target.closest('[data-like-post]');
      if (likeBtn) {
        const id = likeBtn.dataset.likePost;
        try {
          const res = await window.InfluzoAPI.likeFeedPost(id);
          likeBtn.classList.toggle('liked', Boolean(res.liked));
          likeBtn.setAttribute('aria-pressed', String(Boolean(res.liked)));
          likeBtn.querySelector('span:first-child').textContent = res.liked ? '♥' : '♡';
          likeBtn.querySelector('.like-count').textContent = res.likes_count;
        } catch (err) {
          showToast(err.message || 'Could not update like', 'error');
        }
        return;
      }

      const shareBtn = e.target.closest('[data-share-post]');
      if (shareBtn) {
        const id = shareBtn.dataset.sharePost;
        try {
          const res = await window.InfluzoAPI.shareFeedPost(id);
          shareBtn.querySelector('.share-count').textContent = res.shares_count;
          if (navigator.share) {
            navigator.share({ title: 'Fluenzly Kolkata Post', url: window.location.href }).catch(() => {});
          } else if (navigator.clipboard) {
            navigator.clipboard.writeText(window.location.href).catch(() => {});
          }
          showToast('Post shared! Share count updated.', 'gold');
        } catch (err) {
          showToast(err.message || 'Could not share post', 'error');
        }
      }
    });

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const isSuccess = Boolean(successToggle && successToggle.checked);
        const payload = {
          niche: form.niche.value,
          aspect_ratio: form.aspect_ratio.value,
          media_url: form.media_url.value.trim(),
          caption: form.caption.value.trim(),
          is_success_story: isSuccess ? 1 : 0,
          brand_name: isSuccess ? form.brand_name.value.trim() : null,
          deal_value: isSuccess ? Number(form.deal_value.value) || 0 : 0,
          roi_metric: isSuccess ? form.roi_metric.value.trim() : null,
        };
        if (!payload.caption) {
          showToast('Please write a caption.', 'error');
          return;
        }

        setButtonLoading(submitBtn, true);
        try {
          await window.InfluzoAPI.createFeedPost(payload);
          form.reset();
          if (successFields) successFields.classList.add('hidden');
          showToast('Published to Kolkata Feed!', 'success');
          await loadFeed();
        } catch (err) {
          showToast(err.message || 'Failed to publish post', 'error');
        } finally {
          setButtonLoading(submitBtn, false);
        }
      });
    }

    syncData().then(loadFeed);
  }

  // =========================================================================
  // PAGE 7: MEMBER ACCOUNT PAGE
  // =========================================================================

  function initAccountPage() {
    const form = document.getElementById('account-profile-form');
    const saveBtn = document.getElementById('acc-save-btn');
    const gridEl = document.getElementById('acc-posts-grid');

    function renderAccount(data) {
      const user = data.user || getSession() || {};
      const stats = data.stats || { posts_count: 0, total_likes: 0, pitches_count: 0 };
      const posts = data.posts || [];

      const initials = String(user.name || 'IZ')
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0] || '')
        .join('')
        .toUpperCase();

      document.getElementById('acc-avatar').textContent = initials || 'IZ';
      document.getElementById('acc-role-chip').textContent = user.role || 'member';
      document.getElementById('acc-city').textContent = user.city || 'Kolkata';
      document.getElementById('acc-name').textContent = user.name || 'Member';
      document.getElementById('acc-handle').textContent = user.instagram_handle ? normalizeHandle(user.instagram_handle) : user.email || '';
      document.getElementById('acc-bio').textContent = user.bio || 'Kolkata creator & brand collaborator on Fluenzly.';

      document.getElementById('acc-stat-posts').textContent = stats.posts_count;
      document.getElementById('acc-stat-likes').textContent = stats.total_likes;
      document.getElementById('acc-stat-pitches').textContent = stats.pitches_count;

      form.name.value = user.name || '';
      form.instagram_handle.value = user.instagram_handle || '';
      form.city.value = user.city || 'Kolkata';
      form.bio.value = user.bio || '';

      if (!posts.length) {
        gridEl.innerHTML = `<div class="card empty-state" style="grid-column: 1 / -1;"><p class="empty-title">No feed posts yet</p><p class="empty-subtitle">Share your first post on the Kolkata Feed!</p></div>`;
        return;
      }

      gridEl.innerHTML = posts
        .map((p) => {
          const media = p.media_url
            ? `<img src="${escapeHtml(p.media_url)}" alt="${escapeHtml(p.niche)}" loading="lazy" />`
            : `<div class="ig-media-fallback" style="padding: 12px;"><span class="tag">${escapeHtml(p.niche)}</span><p class="muted-text" style="margin-top: 8px; font-size: 0.78rem;">${escapeHtml(p.caption.slice(0, 60))}</p></div>`;

          return `
            <article class="ig-grid-tile">
              ${media}
              <div class="ig-grid-overlay">
                <span>♥ ${Number(p.likes_count) || 0}</span>
                <span>↗ ${Number(p.shares_count) || 0}</span>
              </div>
            </article>
          `;
        })
        .join('');
    }

    async function loadAccount() {
      try {
        const data = await window.InfluzoAPI.getAccountProfile();
        renderAccount(data);
      } catch {
        renderAccount({ user: getSession(), stats: { posts_count: 0, total_likes: 0, pitches_count: 0 }, posts: [] });
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setButtonLoading(saveBtn, true);
      try {
        const res = await window.InfluzoAPI.updateAccountProfile({
          name: form.name.value.trim(),
          instagram_handle: form.instagram_handle.value.trim(),
          city: form.city.value.trim(),
          bio: form.bio.value.trim(),
        });
        if (res && res.user) {
          setSession({ ...getSession(), name: res.user.name, handle: res.user.instagram_handle });
          renderAuthHeader();
        }
        showToast('Account profile updated!', 'success');
        await loadAccount();
      } catch (err) {
        showToast(err.message || 'Could not update profile', 'error');
      } finally {
        setButtonLoading(saveBtn, false);
      }
    });

    syncData().then(loadAccount);
  }

  // =========================================================================
  // PAGE 8: PUBLISH ITEM & MILESTONE CUT STUDIO
  // =========================================================================

  function initPublishPage() {
    const pubForm = document.getElementById('publish-item-form');
    const pubBtn = document.getElementById('pub-submit-btn');
    const brandForm = document.getElementById('brand-onboard-form');
    const celebrateBtn = document.getElementById('ms-celebrate-btn');
    const tiersGrid = document.getElementById('ms-tiers-grid');

    let latestMilestone = null;

    async function loadMilestonesAndStatus() {
      try {
        const res = await window.InfluzoAPI.getMilestones();
        const prog = res.member_progress || {};
        const rt = res.realtime_onboarding || {};
        const tiers = res.tiers || [];

        const cur = prog.current_tier || { tier_name: 'Starter Tier', commission_cut_percent: 20 };
        const next = prog.next_tier;
        latestMilestone = { cur, next, prog };

        document.getElementById('ms-current-tier').textContent = cur.tier_name;
        document.getElementById('ms-cut-badge').textContent = `${cur.commission_cut_percent}% Agency Cut`;
        document.getElementById('ms-progress-bar').style.width = `${prog.progress_percent || 0}%`;
        document.getElementById('ms-progress-text').textContent = next
          ? `${prog.deals} Deals • ${formatINR(prog.volume_inr)} volume — Next: ${next.tier_name} (${next.commission_cut_percent}% cut at ${next.min_deals} deals or ${formatINR(next.min_volume_inr)})`
          : `${prog.deals} Deals • ${formatINR(prog.volume_inr)} volume — Maximum VIP Tier Unlocked!`;

        document.getElementById('rt-creators').textContent = rt.total_creators ?? 0;
        document.getElementById('rt-brands').textContent = rt.total_brands ?? 0;
        document.getElementById('rt-slots').textContent = `${rt.founding_25_remaining ?? 25} left`;

        tiersGrid.innerHTML = tiers
          .map((t) => {
            const isCurrent = t.tier_name === cur.tier_name;
            return `
              <article class="card kpi-card" style="${isCurrent ? 'border-color: var(--gold); background: var(--gold-muted);' : ''}">
                <span class="kpi-label">${escapeHtml(t.tier_name)}</span>
                <span class="kpi-value ${isCurrent ? 'gold-text' : ''}">${t.commission_cut_percent}% Cut</span>
                <span class="kpi-sub">${escapeHtml(t.perk_summary)}</span>
              </article>
            `;
          })
          .join('');
      } catch {
        // Silent fallback if offline
      }
    }

    if (celebrateBtn) {
      celebrateBtn.addEventListener('click', () => {
        if (!latestMilestone) return;
        const { cur, prog } = latestMilestone;
        pubForm.post_type.value = 'milestone';
        pubForm.brand_name.value = `${cur.tier_name} (${cur.commission_cut_percent}% Cut)`;
        pubForm.deal_value.value = prog.volume_inr || 0;
        pubForm.roi_metric.value = `${prog.deals} Deals • ${cur.commission_cut_percent}% Fee Unlocked`;
        pubForm.caption.value = `Reached ${cur.tier_name} on Fluenzly Kolkata! Unlocked our ${cur.commission_cut_percent}% agency cut after ${prog.deals} completed deals.`;
        pubForm.caption.focus();
        showToast('Milestone celebration pre-filled — click Publish Now!', 'gold');
      });
    }

    pubForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const postType = pubForm.post_type.value;
      const caption = pubForm.caption.value.trim();
      if (!caption) {
        showToast('Caption is required.', 'error');
        return;
      }

      setButtonLoading(pubBtn, true);
      try {
        await window.InfluzoAPI.createFeedPost({
          niche: pubForm.niche.value,
          aspect_ratio: pubForm.aspect_ratio.value,
          media_url: pubForm.media_url.value.trim(),
          caption,
          is_success_story: postType === 'success' || postType === 'milestone' ? 1 : 0,
          brand_name: pubForm.brand_name.value.trim() || null,
          deal_value: Number(pubForm.deal_value.value) || 0,
          roi_metric: pubForm.roi_metric.value.trim() || null,
        });
        pubForm.reset();
        showToast('Published! Live on Kolkata Feed.', 'success');
        await loadMilestonesAndStatus();
      } catch (err) {
        showToast(err.message || 'Failed to publish post', 'error');
      } finally {
        setButtonLoading(pubBtn, false);
      }
    });

    brandForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = brandForm.name.value.trim();
      const industry = brandForm.industry.value;
      if (name.length < 2) {
        showToast('Enter brand name.', 'error');
        return;
      }
      try {
        await window.InfluzoAPI.createBrand({ name, industry, city: 'Kolkata' });
        brandForm.reset();
        showToast(`${name} onboarded in real time!`, 'success');
        await loadMilestonesAndStatus();
      } catch (err) {
        showToast(err.message || 'Brand onboarding failed', 'error');
      }
    });

    syncData().then(loadMilestonesAndStatus);
    setInterval(loadMilestonesAndStatus, 10000);
  }

  // =========================================================================
  // PAGE 9: DIRECT CONCIERGE ("CONNECT WITH FLUENZLY")
  // =========================================================================

  function initConnectPage() {
    const form = document.getElementById('connect-form');
    if (!form) return;

    const goalInput = document.getElementById('connect-goal');
    const reachInput = document.getElementById('connect-reach');
    const budgetInput = document.getElementById('connect-budget');
    const sumGoal = document.getElementById('sum-goal');
    const sumReach = document.getElementById('sum-reach');
    const sumBudget = document.getElementById('sum-budget');
    const submitBtn = document.getElementById('connect-submit-btn');
    const confirmCard = document.getElementById('connect-confirmation');
    const confirmTitle = document.getElementById('connect-confirm-title');
    const confirmMeta = document.getElementById('connect-confirm-meta');
    const anotherBtn = document.getElementById('connect-another-btn');

    function updateSummary() {
      if (sumGoal) sumGoal.textContent = goalInput.value || 'Custom Collab';
      if (sumReach) sumReach.textContent = reachInput.value || 'Custom Reach';
      if (sumBudget) sumBudget.textContent = formatINR(Number(budgetInput.value) || 0);
    }

    document.querySelectorAll('#connect-goal-chips .genz-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#connect-goal-chips .genz-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        goalInput.value = btn.dataset.goal;
        updateSummary();
      });
    });

    document.querySelectorAll('#connect-reach-chips .genz-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#connect-reach-chips .genz-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        reachInput.value = btn.dataset.reach;
        updateSummary();
      });
    });

    document.querySelectorAll('#connect-budget-chips .genz-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#connect-budget-chips .genz-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        budgetInput.value = btn.dataset.budget;
        updateSummary();
      });
    });

    reachInput.addEventListener('input', updateSummary);
    budgetInput.addEventListener('input', updateSummary);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        brand_name: form.brand_name.value.trim(),
        contact_email: form.contact_email.value.trim(),
        collab_goal: goalInput.value.trim(),
        target_reach: reachInput.value.trim(),
        budget_inr: Number(budgetInput.value),
        niche: form.niche.value,
        message: form.message.value.trim(),
      };

      if (!payload.brand_name || !payload.contact_email.includes('@') || !payload.target_reach || !payload.budget_inr || !payload.message) {
        showToast('Please complete your brand name, email, reach, budget, and message.', 'error');
        return;
      }

      setButtonLoading(submitBtn, true);
      try {
        await window.InfluzoAPI.submitConnectRequest(payload);
        showToast('Request sent to Fluenzly Kolkata team!', 'success');
        confirmTitle.textContent = `${payload.brand_name} — Request Received`;
        confirmMeta.textContent = `${payload.collab_goal} • ${payload.target_reach} • ${formatINR(payload.budget_inr)}`;
        confirmCard.classList.remove('hidden');
        form.reset();
        goalInput.value = 'Viral Instagram Reels';
        reachInput.value = '100K+ Views';
        budgetInput.value = '30000';
        updateSummary();
      } catch (err) {
        showToast(err.message || 'Could not send request. Please try again.', 'error');
      } finally {
        setButtonLoading(submitBtn, false);
      }
    });

    if (anotherBtn) {
      anotherBtn.addEventListener('click', () => {
        confirmCard.classList.add('hidden');
        form.brand_name.focus();
      });
    }

    updateSummary();
  }

  // =========================================================================
  // Bootstrap
  // =========================================================================

  function renderFooter() {
    if (document.querySelector('.app-footer')) return;
    const footer = document.createElement('footer');
    footer.className = 'app-footer';
    footer.setAttribute('role', 'contentinfo');
    footer.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <a href="./index.html" class="brand-logo" style="display: inline-block; margin-bottom: 10px;">
              FLUENZ<span class="brand-accent">LY</span>
            </a>
            <p class="muted-text" style="margin: 0 0 12px; max-width: 34ch;">
              Kolkata's specialized creator-brand matchmaking middleman. Vetted Founding 25 talent, curated pitches, and transparent agency milestones.
            </p>
            <span class="tag">Kolkata Hub • Version Zero</span>
          </div>

          <div>
            <h3 class="footer-heading">Platform</h3>
            <ul class="footer-links">
              <li><a href="./index.html">Home</a></li>
              <li><a href="./feed.html">Kolkata Feed</a></li>
              <li><a href="./publish.html">Publish &amp; Milestones</a></li>
              <li><a href="./connect.html">Connect Concierge</a></li>
            </ul>
          </div>

          <div>
            <h3 class="footer-heading">Portals</h3>
            <ul class="footer-links">
              <li><a href="./brand.html">Brand Portal</a></li>
              <li><a href="./influencer.html">Influencer Portal</a></li>
              <li><a href="./account.html">My Account</a></li>
              <li><a href="./auth.html">Login / Sign Up</a></li>
            </ul>
          </div>

          <div>
            <h3 class="footer-heading">Direct Desk</h3>
            <p class="muted-text" style="margin: 0 0 10px; font-size: 0.84rem;">
              Need a custom campaign or creator match in Kolkata?
            </p>
            <div style="display: flex; flex-wrap: wrap; gap: 8px;">
              <a href="./connect.html" class="btn btn-gold btn-sm">Request a Collab &rarr;</a>
              <button type="button" id="footer-install-btn" class="btn btn-outline-gold btn-sm">Install App</button>
            </div>
          </div>
        </div>

        <div class="footer-bottom">
          <span>&copy; 2026 FLUENZLY Kolkata. All rights reserved.</span>
          <span>Agency-Moderated • Phone-Protected Chat &amp; Pitches</span>
        </div>
      </div>
    `;
    document.body.appendChild(footer);
    const footerInstallBtn = document.getElementById('footer-install-btn');
    const modal = document.getElementById('install-modal');
    if (footerInstallBtn) {
      footerInstallBtn.addEventListener('click', () => {
        if (modal) modal.classList.remove('hidden');
        else showToast('Open Home page to install Fluenzly as an app.', 'gold');
      });
    }
  }

  function initResponsiveNav() {
    const actions = document.querySelector('.header-actions');
    const navLinks = document.querySelector('.nav-links');
    if (!actions || !navLinks || document.getElementById('mobile-menu-toggle')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'mobile-menu-toggle';
    btn.className = 'icon-btn mobile-menu-btn';
    btn.setAttribute('aria-label', 'Toggle navigation menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = `
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" stroke-linecap="round" />
      </svg>
    `;
    actions.appendChild(btn);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = navLinks.classList.toggle('mobile-open');
      btn.setAttribute('aria-expanded', String(open));
    });

    document.addEventListener('click', (e) => {
      if (navLinks.classList.contains('mobile-open') && !navLinks.contains(e.target) && e.target !== btn) {
        navLinks.classList.remove('mobile-open');
        btn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupPWA();
    renderAuthHeader();
    initResponsiveNav();
    renderFooter();
    initQnaForms();

    const retryBtn = document.getElementById('retry-api-btn');
    if (retryBtn) retryBtn.addEventListener('click', () => window.location.reload());

    window.addEventListener('storage', () => {
      if (!getSession()) return;
      state.creators = getCachedCreators();
      state.campaigns = getCachedCampaigns();
      if (document.body.dataset.page === 'landing') renderLandingView();
    });

    const page = document.body.dataset.page;
    if (page === 'landing') initLandingPage();
    else if (page === 'auth') initAuthPage();
    else if (page === 'connect') initConnectPage();
    else if (page === 'feed') {
      if (enforcePortalAuthGate('feed')) initFeedPage();
    } else if (page === 'publish') {
      if (enforcePortalAuthGate('publish')) initPublishPage();
    } else if (page === 'account') {
      if (enforcePortalAuthGate('account')) initAccountPage();
    } else if (page === 'admin') {
      if (enforcePortalAuthGate('admin')) initAdminPage();
    } else if (page === 'brand') {
      if (enforcePortalAuthGate('brand')) initBrandPage();
    } else if (page === 'influencer') {
      if (enforcePortalAuthGate('influencer')) initInfluencerPage();
    }
  });
})();
