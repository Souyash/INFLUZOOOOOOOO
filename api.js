/**
 * Influzo REST API Connection Layer
 * Isolated HTTP client for the Kolkata Hub backend.
 */

const HOSTNAME = typeof window !== 'undefined' ? window.location.hostname : '';
const IS_LOCAL_HOST = ['localhost', '127.0.0.1'].includes(HOSTNAME);
const IS_VERCEL = HOSTNAME.endsWith('.vercel.app');

const RENDER_API_BASE_URL = 'https://influzooooooooo-1.onrender.com/api';
const API_BASE_URL = IS_LOCAL_HOST
  ? 'http://localhost:5001/api'
  : IS_VERCEL
    ? RENDER_API_BASE_URL
    : `${window.location.origin}/api`;
const REQUEST_TIMEOUT_MS = 45000;
const TOKEN_STORAGE_KEY = 'influzo_token_v1';

function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function setAuthToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function apiRequest(path, options = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const token = getAuthToken();
  const config = {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    signal: controller.signal,
    ...options,
  };

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, config);
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const message =
        (data && typeof data === 'object' && (data.error || data.message)) ||
        `Request failed (${response.status})`;
      const err = new Error(message);
      err.status = response.status;
      err.isHttpError = true;
      throw err;
    }

    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * GET /api/health
 */
async function checkHealth() {
  return apiRequest('/health', { method: 'GET' });
}

/**
 * GET /api/creators
 */
async function getCreators({ search = '', niche = 'All', language = 'All' } = {}) {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (niche && niche !== 'All') params.set('niche', niche);
  if (language && language !== 'All') params.set('language', language);

  const query = params.toString();
  const path = query ? `/creators?${query}` : '/creators';
  return apiRequest(path, { method: 'GET' });
}

/**
 * POST /api/creators
 */
async function onboardCreator(payload) {
  return apiRequest('/creators', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * PATCH /api/creators/:id/status
 */
async function updateCreatorStatus(id, status) {
  return apiRequest(`/creators/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

/**
 * GET /api/campaigns
 */
async function getCampaigns() {
  return apiRequest('/campaigns', { method: 'GET' });
}

/**
 * POST /api/campaigns
 */
async function submitCampaign(payload) {
  return apiRequest('/campaigns', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * POST /api/auth/login
 */
async function login(payload) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * POST /api/auth/signup
 */
async function signup(payload) {
  return apiRequest('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * POST /api/campaigns/:id/apply
 */
async function applyToCampaign(campaignId) {
  return apiRequest(`/campaigns/${encodeURIComponent(campaignId)}/apply`, {
    method: 'POST',
  });
}

/**
 * GET /api/applications
 */
async function getApplications() {
  return apiRequest('/applications', { method: 'GET' });
}

/**
 * GET /api/shortlist
 */
async function getShortlist() {
  return apiRequest('/shortlist', { method: 'GET' });
}

/**
 * POST /api/shortlist/toggle
 */
async function toggleShortlist(creatorId) {
  return apiRequest('/shortlist/toggle', {
    method: 'POST',
    body: JSON.stringify({ creator_id: creatorId }),
  });
}

/**
 * GET /api/chat/messages
 */
async function getChatMessages(roomId = 'kolkata-general') {
  const params = new URLSearchParams({ room_id: roomId });
  return apiRequest(`/chat/messages?${params.toString()}`, { method: 'GET' });
}

/**
 * POST /api/chat/messages
 */
async function sendChatMessage({ room_id = 'kolkata-general', message }) {
  return apiRequest('/chat/messages', {
    method: 'POST',
    body: JSON.stringify({ room_id, message }),
  });
}

/**
 * GET /api/pitches
 */
async function getPitches() {
  return apiRequest('/pitches', { method: 'GET' });
}

/**
 * POST /api/pitches
 */
async function sendPitch(payload) {
  return apiRequest('/pitches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * PATCH /api/pitches/:id/status
 */
async function updatePitchStatus(id, status) {
  return apiRequest(`/pitches/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

/**
 * GET /api/brands
 */
async function getBrands() {
  return apiRequest('/brands', { method: 'GET' });
}

/**
 * POST /api/brands
 */
async function createBrand(payload) {
  return apiRequest('/brands', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * GET /api/milestones
 */
async function getMilestones() {
  return apiRequest('/milestones', { method: 'GET' });
}

/**
 * GET /api/feed
 */
async function getFeed() {
  return apiRequest('/feed', { method: 'GET' });
}

/**
 * POST /api/feed
 */
async function createFeedPost(payload) {
  return apiRequest('/feed', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * POST /api/feed/:id/like
 */
async function likeFeedPost(id) {
  return apiRequest(`/feed/${encodeURIComponent(id)}/like`, { method: 'POST' });
}

/**
 * POST /api/feed/:id/share
 */
async function shareFeedPost(id) {
  return apiRequest(`/feed/${encodeURIComponent(id)}/share`, { method: 'POST' });
}

/**
 * GET /api/account/profile
 */
async function getAccountProfile() {
  return apiRequest('/account/profile', { method: 'GET' });
}

/**
 * PATCH /api/account/profile
 */
async function updateAccountProfile(payload) {
  return apiRequest('/account/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

/**
 * GET /api/my-deals (Only returns ongoing deals for the signed-in user)
 */
async function getMyDeals() {
  return apiRequest('/my-deals', { method: 'GET' });
}

/**
 * GET /api/deals (Admin Matchmaking Pipeline)
 */
async function getDeals() {
  return apiRequest('/deals', { method: 'GET' });
}

/**
 * POST /api/deals
 */
async function createDeal(payload) {
  return apiRequest('/deals', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * POST /api/connect (Direct Brand-to-Influzo request)
 */
async function submitConnectRequest(payload) {
  return apiRequest('/connect', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * GET /api/connect (Admin only)
 */
async function getConnectRequests() {
  return apiRequest('/connect', { method: 'GET' });
}

/**
 * PATCH /api/deals/:id/stage
 */
async function updateDealStage(id, stage) {
  return apiRequest(`/deals/${encodeURIComponent(id)}/stage`, {
    method: 'PATCH',
    body: JSON.stringify({ stage }),
  });
}

window.InfluzoAPI = {
  API_BASE_URL,
  getAuthToken,
  setAuthToken,
  checkHealth,
  getCreators,
  onboardCreator,
  updateCreatorStatus,
  getCampaigns,
  submitCampaign,
  applyToCampaign,
  getApplications,
  getShortlist,
  toggleShortlist,
  getChatMessages,
  sendChatMessage,
  getPitches,
  sendPitch,
  updatePitchStatus,
  getBrands,
  createBrand,
  getMilestones,
  getFeed,
  createFeedPost,
  likeFeedPost,
  shareFeedPost,
  getAccountProfile,
  updateAccountProfile,
  getMyDeals,
  getDeals,
  createDeal,
  updateDealStage,
  submitConnectRequest,
  getConnectRequests,
  login,
  signup,
};
