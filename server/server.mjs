import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { bd09mcToWgs84, gcj02ToWgs84, wgs84ToBd09mc, wgs84ToGcj02, inChina } from './geo.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = process.env.DIST_DIR || path.join(ROOT, 'dist');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 3010);
const HOST = process.env.HOST || '127.0.0.1';
const BASE_PATH = '/eatmap';
const SESSION_DAYS = 30;
const MAX_BODY = 64 * 1024;
const AMAP_KEY = String(process.env.AMAP_KEY || '').trim();
let amapCooldownUntil = 0;
let amapLastError = '';

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'eatmap.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS places (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    place_key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'other',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS markers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('want', 'visited')),
    memo TEXT NOT NULL DEFAULT '',
    is_public INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, place_id)
  );
  CREATE INDEX IF NOT EXISTS idx_markers_place ON markers(place_id);
  CREATE INDEX IF NOT EXISTS idx_markers_user ON markers(user_id);
  CREATE INDEX IF NOT EXISTS idx_public_markers ON markers(status, is_public);

  CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    joined_at TEXT NOT NULL,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);

  CREATE TABLE IF NOT EXISTS marker_groups (
    marker_id INTEGER NOT NULL REFERENCES markers(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    shared_at TEXT NOT NULL,
    PRIMARY KEY (marker_id, group_id)
  );
  CREATE INDEX IF NOT EXISTS idx_marker_groups_group ON marker_groups(group_id);
`);

const nowIso = () => new Date().toISOString();
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function addDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求内容过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('请求格式不正确'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

const rateBuckets = new Map();
function rateLimit(req, bucket, max, windowMs) {
  const now = Date.now();
  const key = `${bucket}:${clientIp(req)}`;
  let entry = rateBuckets.get(key);
  if (!entry || entry.reset < now) {
    entry = { count: 0, reset: now + windowMs };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) if (v.reset < now) rateBuckets.delete(k);
  }
  return entry.count <= max;
}

function isSecureRequest(req) {
  const setting = process.env.COOKIE_SECURE || 'auto';
  if (setting === '1' || setting === 'true') return true;
  if (setting === '0' || setting === 'false') return false;
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function sessionCookie(req, token, maxAge = SESSION_DAYS * 24 * 60 * 60) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `eatmap_sid=${token}; Path=${BASE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function normaliseUsername(raw) {
  return String(raw || '').trim().normalize('NFC');
}

function validUsername(username) {
  return username.length >= 2 && username.length <= 20 && /^[\p{L}\p{N}_-]+$/u.test(username);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const createdAt = nowIso();
  const expiresAt = addDays(SESSION_DAYS);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(sha256(token), userId, createdAt, expiresAt);
  res.setHeader('Set-Cookie', sessionCookie(req, token));
}

function currentUser(req) {
  const token = parseCookies(req).eatmap_sid;
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(sha256(token), nowIso());
  return row || null;
}

function clearSession(req, res) {
  const token = parseCookies(req).eatmap_sid;
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
}

// ---------------------------------------------------------------------------
// Place helpers
// ---------------------------------------------------------------------------

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLength);
}

function validLatLng(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function normaliseName(name) {
  return String(name || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function placeKeyFor(place, lat, lng) {
  const raw = String(place?.key || '').trim();
  if (/^osm:[NWR]\d+$/.test(raw)) return raw;
  if (/^baidu:[A-Za-z0-9_]+$/.test(raw)) return raw;
  if (/^amap:[A-Za-z0-9_]+$/.test(raw)) return raw;
  if (/^geo:-?\d{1,2}\.\d{1,6},-?\d{1,3}\.\d{1,6}$/.test(raw)) return raw;
  return `geo:${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function nearByName(name, lat, lng) {
  const target = normaliseName(name);
  if (!target) return null;
  const dLat = 0.0018;
  const dLng = 0.0022 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const rows = db
    .prepare(
      `SELECT * FROM places
       WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? LIMIT 80`
    )
    .all(lat - dLat, lat + dLat, lng - dLng, lng + dLng);
  for (const row of rows) {
    if (normaliseName(row.name) === target && distanceMeters(lat, lng, row.lat, row.lng) <= 130) {
      return row;
    }
  }
  return null;
}

function serialisePlace(row) {
  return {
    key: row.place_key,
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    address: row.address || '',
    country: row.country || '',
    category: row.category || 'other',
  };
}

function serialiseMine(row) {
  return {
    id: row.id,
    placeKey: row.place_key,
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    address: row.address || '',
    country: row.country || '',
    category: row.category || 'other',
    status: row.status,
    memo: row.memo || '',
    isPublic: Boolean(row.is_public),
    groupIds: row.group_ids ? String(row.group_ids).split(',').filter(Boolean) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const GROUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeGroupCode() {
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += GROUP_ALPHABET[crypto.randomInt(0, GROUP_ALPHABET.length)];
  }
  return out;
}

function normaliseGroupCode(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function serialiseGroup(row) {
  return {
    id: row.id,
    code: row.id,
    name: row.name,
    ownerId: row.owner_id,
    ownerName: row.owner_name || '',
    role: row.role || 'member',
    memberCount: Number(row.member_count || 0),
    joinedAt: row.joined_at || null,
    createdAt: row.created_at,
  };
}

function groupsForUser(userId) {
  return db
    .prepare(
      `SELECT g.id, g.name, g.owner_id, g.created_at, gm.role, gm.joined_at,
              u.username AS owner_name,
              (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id) AS member_count
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
       JOIN users u ON u.id = g.owner_id
       ORDER BY gm.joined_at DESC`
    )
    .all(userId)
    .map(serialiseGroup);
}

function groupById(groupId, userId) {
  return db
    .prepare(
      `SELECT g.id, g.name, g.owner_id, g.created_at, gm.role, gm.joined_at,
              u.username AS owner_name,
              (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id) AS member_count
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
       JOIN users u ON u.id = g.owner_id
       WHERE g.id = ?`
    )
    .get(userId, groupId);
}

function allowedGroupIds(userId, input) {
  if (!Array.isArray(input)) return null;
  const requested = [...new Set(input.map(normaliseGroupCode).filter(Boolean))].slice(0, 50);
  if (!requested.length) return [];
  const placeholders = requested.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT group_id FROM group_members WHERE user_id = ? AND group_id IN (${placeholders})`
    )
    .all(userId, ...requested);
  return rows.map((row) => row.group_id);
}

function markerGroupRows(markerId) {
  return db
    .prepare(
      `SELECT mg.group_id AS id, g.name
       FROM marker_groups mg JOIN groups g ON g.id = mg.group_id
       WHERE mg.marker_id = ?
       ORDER BY g.name`
    )
    .all(markerId);
}

function replaceMarkerGroups(markerId, groupIds) {
  db.prepare('DELETE FROM marker_groups WHERE marker_id = ?').run(markerId);
  if (!groupIds?.length) return;
  const timestamp = nowIso();
  const insert = db.prepare(
    'INSERT OR IGNORE INTO marker_groups (marker_id, group_id, shared_at) VALUES (?, ?, ?)'
  );
  for (const groupId of groupIds) insert.run(markerId, groupId, timestamp);
}

function groupSharesForPlace(placeId, userId, excludeMarkerId = 0) {
  return db
    .prepare(
      `SELECT m.id, m.status, m.memo, m.updated_at, u.username,
              (SELECT GROUP_CONCAT(g.name, '、')
                 FROM marker_groups mg2
                 JOIN groups g ON g.id = mg2.group_id
                 JOIN group_members gm2 ON gm2.group_id = g.id AND gm2.user_id = ?
                WHERE mg2.marker_id = m.id) AS group_names
       FROM markers m
       JOIN users u ON u.id = m.user_id
       WHERE m.place_id = ?
         AND m.id != ?
         AND m.is_public = 0
         AND EXISTS (
           SELECT 1
           FROM marker_groups mg
           JOIN group_members gm ON gm.group_id = mg.group_id AND gm.user_id = ?
           WHERE mg.marker_id = m.id
         )
       ORDER BY m.updated_at DESC`
    )
    .all(userId, placeId, excludeMarkerId, userId)
    .map((row) => ({
      id: row.id,
      username: row.username,
      status: row.status,
      memo: row.memo || '',
      updatedAt: row.updated_at,
      groupNames: row.group_names ? String(row.group_names).split('、').filter(Boolean) : [],
    }));
}

function publicSummary() {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS reviews, COUNT(DISTINCT place_id) AS places
       FROM markers WHERE status = 'visited' AND is_public = 1`
    )
    .get();
  return { publicReviews: Number(row.reviews), places: Number(row.places) };
}

// ---------------------------------------------------------------------------
// Geocoding (Photon / OpenStreetMap)
// ---------------------------------------------------------------------------

const searchCache = new Map();
const photonCache = new Map();
const SEARCH_TTL = 10 * 60 * 1000;
let photonNextAt = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function photonSlot() {
  const now = Date.now();
  const wait = Math.max(0, photonNextAt - now);
  photonNextAt = Math.max(now, photonNextAt) + 700;
  if (wait > 0) await sleep(wait);
}

function kindFor(osmKey, osmValue, type) {
  const food = new Set([
    'restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'food_court', 'ice_cream',
    'bakery', 'biergarten', 'canteen',
  ]);
  const sight = new Set([
    'attraction', 'museum', 'viewpoint', 'theme_park', 'zoo', 'artwork',
    'gallery', 'monument', 'memorial', 'castle', 'ruins',
  ]);
  const place = new Set([
    'city', 'town', 'village', 'hamlet', 'state', 'country', 'county',
    'district', 'suburb', 'neighbourhood', 'locality', 'region',
  ]);
  const stay = new Set(['hotel', 'hostel', 'guest_house', 'apartment', 'motel']);
  const value = String(osmValue || type || '').toLowerCase();
  if (osmKey === 'amenity' && food.has(value)) return 'food';
  if (osmKey === 'tourism' && sight.has(value)) return 'sight';
  if (osmKey === 'historic' && sight.has(value)) return 'sight';
  if (osmKey === 'place' && place.has(value)) return 'place';
  if (osmKey === 'tourism' && stay.has(value)) return 'stay';
  if (osmKey === 'shop') return 'shop';
  return 'other';
}

function addressFrom(props) {
  const street = [props.housenumber, props.street].filter(Boolean).join(' ');
  const parts = [
    street,
    props.district,
    props.city || props.town || props.village,
    props.county,
    props.state,
    props.country,
  ];
  return [...new Set(parts.filter(Boolean).map((p) => String(p).trim()).filter(Boolean))]
    .join(' · ')
    .slice(0, 300);
}

function photonFeature(feature) {
  const props = feature?.properties || {};
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!validLatLng(lat, lng)) return null;
  const name = cleanText(
    props.name || props.street || props.city || props.district || props.county || props.state,
    120
  );
  if (!name) return null;
  const osmType = String(props.osm_type || '').toUpperCase();
  const osmId = props.osm_id;
  const key = /^[NWR]$/.test(osmType) && osmId ? `osm:${osmType}${osmId}` : null;
  const category = kindFor(props.osm_key, props.osm_value, props.type);
  const osmValue = String(props.osm_value || props.type || '').toLowerCase();
  let zoom = 18;
  if (osmValue === 'country') zoom = 4;
  else if (['state', 'province', 'region'].includes(osmValue)) zoom = 7;
  else if (['city', 'town', 'village'].includes(osmValue)) zoom = 12;
  else if (['district', 'suburb', 'county', 'neighbourhood'].includes(osmValue)) zoom = 13;
  else if (category === 'sight') zoom = 17.5;
  return {
    key,
    name,
    lat,
    lng,
    address: addressFrom(props),
    country: cleanText(props.country, 80),
    category,
    source: 'photon',
    provider: 'photon',
    zoom,
    osmType,
    osmValue,
  };
}

async function photonFetch(url, attempt = 0) {
  await photonSlot();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'EatMap/1.0 (personal travel map; contact: local)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      if ([429, 500, 502, 503, 504].includes(response.status) && attempt < 2) {
        clearTimeout(timer);
        await sleep(900 * (attempt + 1));
        return photonFetch(url, attempt + 1);
      }
      throw new Error(`Photon HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function localSearch(userId, query) {
  const like = `%${query.replace(/[%_\\]/g, '\\$&')}%`;
  return db
    .prepare(
      `SELECT p.*, MAX(CASE WHEN m.user_id = ? THEN 1 ELSE 0 END) AS is_mine
       FROM places p
       JOIN markers m ON m.place_id = p.id
       WHERE p.name LIKE ? ESCAPE '\\'
         AND (m.user_id = ? OR (m.status = 'visited' AND m.is_public = 1))
       GROUP BY p.id
       ORDER BY p.updated_at DESC
       LIMIT 5`
    )
    .all(userId, like, userId)
    .map((row) => ({
      ...serialisePlace(row),
      source: Number(row.is_mine) ? 'saved' : 'public',
    }));
}

function hasCJK(value) {
  return /[\u3400-\u9FFF\uF900-\uFAFF]/.test(String(value || ''));
}

const FOREIGN_PLACES = {
  '美国': 'United States', '英国': 'United Kingdom', '法国': 'France', '德国': 'Germany',
  '意大利': 'Italy', '西班牙': 'Spain', '葡萄牙': 'Portugal', '荷兰': 'Netherlands',
  '比利时': 'Belgium', '瑞士': 'Switzerland', '奥地利': 'Austria', '希腊': 'Greece',
  '瑞典': 'Sweden', '挪威': 'Norway', '丹麦': 'Denmark', '芬兰': 'Finland',
  '冰岛': 'Iceland', '爱尔兰': 'Ireland', '波兰': 'Poland', '捷克': 'Czechia',
  '匈牙利': 'Hungary', '土耳其': 'Turkey', '俄罗斯': 'Russia', '乌克兰': 'Ukraine',
  '埃及': 'Egypt', '摩洛哥': 'Morocco', '南非': 'South Africa', '阿联酋': 'United Arab Emirates',
  '沙特阿拉伯': 'Saudi Arabia', '以色列': 'Israel', '印度': 'India', '泰国': 'Thailand',
  '越南': 'Vietnam', '柬埔寨': 'Cambodia', '老挝': 'Laos', '缅甸': 'Myanmar',
  '马来西亚': 'Malaysia', '新加坡': 'Singapore', '印度尼西亚': 'Indonesia', '菲律宾': 'Philippines',
  '日本': 'Japan', '韩国': 'South Korea', '朝鲜': 'North Korea', '澳大利亚': 'Australia',
  '新西兰': 'New Zealand', '加拿大': 'Canada', '墨西哥': 'Mexico', '巴西': 'Brazil',
  '阿根廷': 'Argentina', '智利': 'Chile', '秘鲁': 'Peru', '古巴': 'Cuba',
  '夏威夷': 'Hawaii', '欧洲': 'Europe', '亚洲': 'Asia', '非洲': 'Africa',
  '北美洲': 'North America', '南美洲': 'South America', '大洋洲': 'Oceania',
  '巴黎': 'Paris', '伦敦': 'London', '纽约': 'New York', '东京': 'Tokyo',
  '大阪': 'Osaka', '京都': 'Kyoto', '奈良': 'Nara', '札幌': 'Sapporo',
  '福冈': 'Fukuoka', '冲绳': 'Okinawa', '首尔': 'Seoul', '釜山': 'Busan',
  '济州岛': 'Jeju', '曼谷': 'Bangkok', '清迈': 'Chiang Mai', '普吉': 'Phuket',
  '巴厘岛': 'Bali', '雅加达': 'Jakarta', '吉隆坡': 'Kuala Lumpur', '马尼拉': 'Manila',
  '河内': 'Hanoi', '胡志明市': 'Ho Chi Minh City', '悉尼': 'Sydney', '墨尔本': 'Melbourne',
  '布里斯班': 'Brisbane', '珀斯': 'Perth', '奥克兰': 'Auckland', '洛杉矶': 'Los Angeles',
  '旧金山': 'San Francisco', '芝加哥': 'Chicago', '波士顿': 'Boston', '西雅图': 'Seattle',
  '华盛顿': 'Washington', '拉斯维加斯': 'Las Vegas', '迈阿密': 'Miami', '温哥华': 'Vancouver',
  '多伦多': 'Toronto', '蒙特利尔': 'Montreal', '墨西哥城': 'Mexico City', '里约热内卢': 'Rio de Janeiro',
  '圣保罗': 'Sao Paulo', '布宜诺斯艾利斯': 'Buenos Aires', '柏林': 'Berlin', '慕尼黑': 'Munich',
  '法兰克福': 'Frankfurt', '罗马': 'Rome', '米兰': 'Milan', '威尼斯': 'Venice',
  '佛罗伦萨': 'Florence', '巴塞罗那': 'Barcelona', '马德里': 'Madrid', '里斯本': 'Lisbon',
  '阿姆斯特丹': 'Amsterdam', '布鲁塞尔': 'Brussels', '苏黎世': 'Zurich', '维也纳': 'Vienna',
  '雅典': 'Athens', '伊斯坦布尔': 'Istanbul', '莫斯科': 'Moscow', '圣彼得堡': 'St. Petersburg',
  '迪拜': 'Dubai', '阿布扎比': 'Abu Dhabi', '开罗': 'Cairo', '开普敦': 'Cape Town',
  '孟买': 'Mumbai', '新德里': 'New Delhi', '加德满都': 'Kathmandu',
};

const FOREIGN_LANDMARKS = {
  '埃菲尔铁塔': 'Eiffel Tower Paris', '巴黎铁塔': 'Eiffel Tower Paris', '凯旋门': 'Arc de Triomphe Paris',
  '卢浮宫': 'Louvre Paris', '巴黎圣母院': 'Notre-Dame Paris', '凡尔赛宫': 'Versailles Paris',
  '大本钟': 'Big Ben London', '伦敦眼': 'London Eye London', '伦敦塔桥': 'Tower Bridge London',
  '大英博物馆': 'British Museum London', '白金汉宫': 'Buckingham Palace London',
  '自由女神像': 'Statue of Liberty New York', '时代广场': 'Times Square New York', '纽约时代广场': 'Times Square New York',
  '中央公园': 'Central Park New York', '帝国大厦': 'Empire State Building New York', '布鲁克林大桥': 'Brooklyn Bridge New York',
  '东京塔': 'Tokyo Tower Tokyo', '东京晴空塔': 'Tokyo Skytree Tokyo', '浅草寺': 'Senso-ji Tokyo',
  '明治神宫': 'Meiji Shrine Tokyo', '涩谷': 'Shibuya Tokyo', '新宿': 'Shinjuku Tokyo', '银座': 'Ginza Tokyo',
  '富士山': 'Mount Fuji Japan', '大阪城': 'Osaka Castle Osaka', '首尔塔': 'N Seoul Tower Seoul',
  '景福宫': 'Gyeongbokgung Seoul', '悉尼歌剧院': 'Sydney Opera House Sydney',
  '悉尼海港大桥': 'Sydney Harbour Bridge Sydney', '大堡礁': 'Great Barrier Reef Australia',
  '十二门徒': 'Twelve Apostles Australia', '圣家堂': 'Sagrada Familia Barcelona', '斗兽场': 'Colosseum Rome',
  '比萨斜塔': 'Leaning Tower of Pisa', '圣马可广场': 'St. Mark\'s Square Venice',
  '金字塔': 'Pyramids Giza', '泰姬陵': 'Taj Mahal Agra', '吴哥窟': 'Angkor Wat Siem Reap',
  '鱼尾狮': 'Merlion Singapore', '滨海湾金沙': 'Marina Bay Sands Singapore', '双子塔': 'Petronas Towers Kuala Lumpur',
  '大皇宫': 'Grand Palace Bangkok',
};

const FOREIGN_LATIN_TERMS = new Set([
  ...Object.values(FOREIGN_PLACES).map((value) => value.toLowerCase()),
  ...Object.values(FOREIGN_LANDMARKS).map((value) => value.toLowerCase()),
  'eiffel', 'louvre', 'versailles', 'arc de triomphe', 'notre dame',
  'times square', 'central park', 'statue of liberty', 'brooklyn bridge',
  'big ben', 'tower bridge', 'london eye', 'british museum',
  'tokyo tower', 'tokyo skytree', 'shibuya', 'shinjuku', 'ginza', 'mount fuji',
  'sydney opera house', 'great barrier reef', 'sagrada familia', 'colosseum',
  'taj mahal', 'angkor wat', 'marina bay sands', 'petronas towers',
  'usa', 'u.s.a', 'uk', 'nyc', 'sf', 'la',
]);

const FOREIGN_QUERY_ENRICH = {
  'uk': 'United Kingdom',
  'us': 'United States',
  'usa': 'United States',
  'uae': 'United Arab Emirates',
  'nyc': 'New York',
  'sf': 'San Francisco',
  'la': 'Los Angeles',
  'eiffel tower': 'Eiffel Tower Paris',
  'tokyo tower': 'Tokyo Tower Tokyo',
  'shibuya': 'Shibuya Tokyo',
  'shinjuku': 'Shinjuku Tokyo',
  'times square': 'Times Square New York',
  'london eye': 'London Eye London',
  'sydney opera house': 'Sydney Opera House Sydney',
  'statue of liberty': 'Statue of Liberty New York',
  'central park': 'Central Park New York',
  'new york': 'New York',
  'paris': 'Paris',
  'london': 'London',
  'tokyo': 'Tokyo',
  'kyoto': 'Kyoto',
  'osaka': 'Osaka',
  'seoul': 'Seoul',
  'singapore': 'Singapore',
  'bangkok': 'Bangkok',
  'sydney': 'Sydney',
  'melbourne': 'Melbourne',
};

function foreignIntent(query) {
  const raw = cleanText(query, 120);
  if (!raw) return { foreign: false, translated: raw };
  const q = raw.replace(/^(去|到|在|想去|想去看)\s*/, '').trim();
  if (FOREIGN_PLACES[q]) return { foreign: true, translated: FOREIGN_PLACES[q] };
  const landmarkKeys = Object.keys(FOREIGN_LANDMARKS).sort((a, b) => b.length - a.length);
  for (const key of landmarkKeys) {
    if (q.includes(key)) return { foreign: true, translated: FOREIGN_LANDMARKS[key] };
  }
  const lower = q.toLowerCase();
  if (FOREIGN_QUERY_ENRICH[lower]) {
    return { foreign: true, translated: FOREIGN_QUERY_ENRICH[lower] };
  }
  for (const term of FOREIGN_LATIN_TERMS) {
    if (term.length >= 3 && lower.includes(term)) {
      return { foreign: true, translated: raw };
    }
  }
  return { foreign: false, translated: raw };
}

function stripTags(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function baiduCategory(tag) {
  const text = String(tag || '');
  if (/美食|餐厅|小吃|咖啡|快餐|火锅|烧烤|面馆|甜品|茶饮|酒吧|料理|饭店|酒楼/.test(text)) return 'food';
  if (/景点|公园|博物馆|美术馆|寺院|寺庙|景区|观光|古镇|乐园|地标|广场|塔/.test(text)) return 'sight';
  if (/酒店|宾馆|民宿|旅馆|客栈/.test(text)) return 'stay';
  if (/购物|商场|超市|便利店|市场|商业街/.test(text)) return 'shop';
  if (/国家/.test(text)) return 'country';
  if (/城市|地名|区县|乡镇|街道|省|州/.test(text)) return 'place';
  return 'other';
}

function baiduZoom(item, category) {
  const tag = `${item.std_tag || ''} ${item.di_tag || ''}`;
  if (/国家/.test(tag)) return 4;
  if (/省|州/.test(tag)) return 7;
  if (/城市|地名/.test(tag)) return 12;
  if (/区县|乡镇|街道/.test(tag)) return 13;
  if (category === 'place') return 12;
  if (category === 'sight') return 17.5;
  return 18;
}

function baiduFeature(item) {
  if (!item) return null;
  const geo = String(item.geo || '');
  const match = geo.match(/\|(-?[\d.]+),(-?[\d.]+)/);
  let x = match ? Number(match[1]) : NaN;
  let y = match ? Number(match[2]) : NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    x = Number(item.x);
    y = Number(item.y);
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const { lat, lng } = bd09mcToWgs84(x, y);
  if (!validLatLng(lat, lng)) return null;
  const rawName = item.name ?? item.cname ?? item.multi_name ?? item.std_tag;
  const name = cleanText(stripTags(rawName), 120);
  if (!name) return null;
  const addr = cleanText(stripTags(item.addr ?? item.area_name ?? ''), 300);
  const address = addr && addr !== 'None'
    ? addr
    : cleanText([item.city_name, item.area_name].filter(Boolean).join(' '), 300);
  let category = baiduCategory(
    `${item.std_tag || ''} ${item.di_tag || ''} ${item.cname || ''} ${item.multi_name || ''}`
  );
  if (
    category === 'other' &&
    !address &&
    /(?:市|县|区|镇|州|旗)$/.test(name)
  ) {
    category = 'place';
  }
  const uid = String(item.uid || item.primary_uid || '').replace(/[^A-Za-z0-9_]/g, '');
  return {
    key: uid ? `baidu:${uid}` : null,
    name,
    lat,
    lng,
    address,
    country: inChina(lat, lng) ? '中国' : '',
    category,
    source: 'baidu',
    provider: 'baidu',
    zoom: baiduZoom(item, category),
  };
}

function baiduBbox(near, zoom, force = false) {
  if (!near) return null;
  const z = Number.isFinite(zoom) ? zoom : 8;
  if (!force && z < 8) return null;
  const { x, y } = wgs84ToBd09mc(near.lat, near.lng);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let half = 45000;
  if (z >= 16) half = 2500;
  else if (z >= 14) half = 5000;
  else if (z >= 12) half = 12000;
  else if (z >= 10) half = 25000;
  else if (z >= 8) half = 45000;
  else if (z >= 6) half = 120000;
  else if (z >= 3) half = 220000;
  else if (force) half = 500000;
  if (!force && z < 8) return null;
  return `(${Math.round(x - half)},${Math.round(y - half)};${Math.round(x + half)},${Math.round(y + half)})`;
}

async function baiduSearch(query, near, zoom, { forceBbox = false, noBbox = false } = {}) {
  const params = new URLSearchParams({
    qt: 's',
    wd: query,
    src: '0',
    pn: '0',
    sug: '0',
    l: String(Math.max(3, Math.min(18, Math.round(zoom || 15)))),
    from: 'webmap',
    tn: 'B_NORMAL_MAP',
    ie: 'utf-8',
    oue: '1',
    res: 'api',
  });
  const bbox = noBbox ? null : baiduBbox(near, zoom, forceBbox);
  if (bbox) params.set('b', bbox);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(`https://map.baidu.com/?${params.toString()}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Referer: 'https://map.baidu.com/',
        Accept: '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7',
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Baidu HTTP ${response.status}`);
    const data = await response.json();
    const seen = new Set();
    const raw = Array.isArray(data.content)
      ? data.content
      : data.content
        ? [data.content]
        : [];
    return raw
      .map(baiduFeature)
      .filter((item) => {
        if (!item) return false;
        const dedupe = item.key || `${item.name}:${item.lat.toFixed(4)}:${item.lng.toFixed(4)}`;
        if (seen.has(dedupe)) return false;
        seen.add(dedupe);
        return true;
      })
      .slice(0, 10);
  } finally {
    clearTimeout(timer);
  }
}

function amapCategory(item) {
  const code = String(item.typecode || '');
  const type = String(item.type || '');
  if (code.startsWith('05') || /餐饮|美食|咖啡|茶|冷饮|甜品|酒吧|快餐/.test(type)) return 'food';
  if (code.startsWith('10') || /住宿|酒店|宾馆|民宿/.test(type)) return 'stay';
  if (code.startsWith('11') || /风景|景点|公园|博物馆|寺|庙|塔|古镇|乐园/.test(type)) return 'sight';
  if (code.startsWith('06') || /购物|商场|超市|市场/.test(type)) return 'shop';
  if (code.startsWith('19') || /地名|城市|区县|乡镇|街道/.test(type)) return 'place';
  return 'other';
}

function amapZoom(category) {
  if (category === 'place') return 12;
  if (category === 'country') return 4;
  if (category === 'sight') return 17.5;
  return 18;
}

function amapAddress(item) {
  const parts = [item.pname, item.cityname, item.adname, item.address]
    .map((value) => cleanText(value, 120))
    .filter(Boolean);
  const unique = [];
  for (const part of parts) {
    if (!unique.includes(part)) unique.push(part);
  }
  return unique.join(' · ').slice(0, 300);
}

function amapFeature(item) {
  if (!item || !item.name || !item.location) return null;
  const [gcjLng, gcjLat] = String(item.location)
    .split(',')
    .map((value) => Number(value));
  if (!Number.isFinite(gcjLng) || !Number.isFinite(gcjLat)) return null;
  const { lat, lng } = gcj02ToWgs84(gcjLng, gcjLat);
  if (!validLatLng(lat, lng)) return null;
  const name = cleanText(item.name, 120);
  if (!name) return null;
  const category = amapCategory(item);
  const id = String(item.id || '').replace(/[^A-Za-z0-9_]/g, '');
  return {
    key: id ? `amap:${id}` : null,
    name,
    lat,
    lng,
    address: amapAddress(item),
    country: inChina(lat, lng) ? '中国' : '',
    category,
    source: 'amap',
    provider: 'amap',
    zoom: amapZoom(category),
    distance: Number(item.distance) || null,
  };
}

function amapRadius(zoom) {
  const z = Number(zoom) || 0;
  if (z >= 18) return 500;
  if (z >= 16) return 1000;
  if (z >= 14) return 3000;
  if (z >= 12) return 8000;
  if (z >= 10) return 20000;
  return 50000;
}

function amapCooldown(infocode) {
  const code = String(infocode || '');
  if (['10001', '10008', '10009', '10013', '10014', '10015', '10017', '10026'].includes(code)) {
    return 24 * 60 * 60 * 1000;
  }
  if (['10004', '10019', '10020', '10021', '10022'].includes(code)) {
    return 60 * 1000;
  }
  if (['10003', '10029', '10044', '10045', '10041'].includes(code)) {
    return 30 * 60 * 1000;
  }
  return 10 * 60 * 1000;
}

async function amapRequest(endpoint, params) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(
      `https://restapi.amap.com/v3/place/${endpoint}?${params.toString()}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    if (!response.ok) throw new Error(`Amap HTTP ${response.status}`);
    const data = await response.json();
    if (String(data.status) !== '1') {
      const code = String(data.infocode || '');
      amapLastError = code;
      amapCooldownUntil = Date.now() + amapCooldown(code);
      console.error('[amap]', code, data.info || '');
      return { results: [], error: true, infocode: code };
    }
    const seen = new Set();
    const results = (data.pois || [])
      .map(amapFeature)
      .filter((item) => {
        if (!item) return false;
        const dedupe = item.key || `${item.name}:${item.lat.toFixed(4)}:${item.lng.toFixed(4)}`;
        if (seen.has(dedupe)) return false;
        seen.add(dedupe);
        return true;
      })
      .slice(0, 10);
    return { results, error: false, infocode: data.infocode || '10000' };
  } finally {
    clearTimeout(timer);
  }
}

async function amapSearch(query, near, zoom) {
  if (!AMAP_KEY) return { results: [], skipped: true };
  if (Date.now() < amapCooldownUntil) {
    return { results: [], skipped: true, cooldown: true };
  }
  if (near && Number(zoom) >= 10) {
    const { lng, lat } = wgs84ToGcj02(near.lat, near.lng);
    const aroundParams = new URLSearchParams({
      key: AMAP_KEY,
      keywords: query,
      location: `${lng.toFixed(6)},${lat.toFixed(6)}`,
      radius: String(amapRadius(zoom)),
      offset: '10',
      page: '1',
      sortrule: 'distance',
      extensions: 'base',
    });
    const around = await amapRequest('around', aroundParams);
    if (around.results.length > 0 || around.error) return around;
  }
  const textParams = new URLSearchParams({
    key: AMAP_KEY,
    keywords: query,
    offset: '10',
    page: '1',
    extensions: 'base',
    citylimit: 'false',
  });
  return amapRequest('text', textParams);
}

async function photonSearch(query) {
  const cacheKey = String(query || '').trim().toLowerCase();
  const cached = photonCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '8');
  const data = await photonFetch(url);
  const seen = new Set();
  const results = (data.features || [])
    .map(photonFeature)
    .filter((item) => {
      if (!item) return false;
      const dedupe = item.key || `${item.name}:${item.lat.toFixed(4)}:${item.lng.toFixed(4)}`;
      if (seen.has(dedupe)) return false;
      seen.add(dedupe);
      return true;
    });
  photonCache.set(cacheKey, { value: results, expires: Date.now() + SEARCH_TTL });
  if (photonCache.size > 200) {
    const oldest = photonCache.keys().next().value;
    photonCache.delete(oldest);
  }
  return results;
}

async function searchPlaces(userId, query, near = null, zoom = null) {
  const q = cleanText(query, 120);
  if (!q) return { results: [] };
  const local = localSearch(userId, q);
  const useBaidu = hasCJK(q) || Boolean(near && inChina(near.lat, near.lng));
  const cacheKey = `${q.toLowerCase()}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ''}|${
    Number.isFinite(zoom) ? Math.round(zoom) : ''
  }`;
  let remote = null;
  const intent = foreignIntent(q);
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    remote = cached.value;
  } else {
    const photonQuery = intent.foreign ? intent.translated : q;
    const photonPromise = photonSearch(photonQuery)
      .then((results) => ({ ok: true, results }))
      .catch((error) => {
        console.error('[search:photon]', error.message || error);
        return { ok: false, results: [] };
      });

    if (intent.foreign) {
      let baiduResults = [];
      let baiduFailed = false;
      if (useBaidu) {
        try {
          baiduResults = await baiduSearch(q, near, zoom, { noBbox: true });
        } catch (error) {
          baiduFailed = true;
          console.error('[search:baidu-foreign]', error.message || error);
        }
      }
      const photon = await photonPromise;
      const isForeign = (item) => !inChina(item.lat, item.lng);
      const baiduForeign = baiduResults.filter(isForeign);
      const photonForeign = photon.results.filter(isForeign);
      const primary = photonForeign.length ? 'photon' : 'baidu';
      remote = {
        amap: [],
        baidu: baiduForeign,
        photon: photonForeign,
        primary,
        foreign: true,
        failed:
          baiduForeign.length === 0 &&
          photonForeign.length === 0 &&
          (baiduFailed || !photon.ok),
      };
    } else {
      let amapResult = { results: [], error: false, skipped: false };
      let amapFailed = false;
      if (AMAP_KEY) {
        try {
          amapResult = await amapSearch(q, near, zoom);
        } catch (error) {
          amapFailed = true;
          console.error('[search:amap]', error.message || error);
        }
      }

      let baiduResults = [];
      let baiduFailed = false;
      if (amapResult.results.length === 0 && useBaidu) {
        try {
          baiduResults = await baiduSearch(q, near, zoom);
        } catch (error) {
          baiduFailed = true;
          console.error('[search:baidu]', error.message || error);
        }
        if (baiduResults.length === 0 && near && Number(zoom) >= 8) {
          try {
            baiduResults = await baiduSearch(q, near, zoom, { noBbox: true });
          } catch (error) {
            console.error('[search:baidu-global]', error.message || error);
          }
        }
      }

      const photon = await photonPromise;
      const primary = amapResult.results.length
        ? 'amap'
        : baiduResults.length
          ? 'baidu'
          : 'photon';
      remote = {
        amap: amapResult.results,
        baidu: baiduResults,
        photon: photon.results,
        primary,
        foreign: false,
        failed:
          amapResult.results.length === 0 &&
          baiduResults.length === 0 &&
          photon.results.length === 0 &&
          (amapResult.error || amapFailed || baiduFailed || !photon.ok),
      };
    }
    searchCache.set(cacheKey, { value: remote, expires: Date.now() + SEARCH_TTL });
    if (searchCache.size > 200) {
      const oldest = searchCache.keys().next().value;
      searchCache.delete(oldest);
    }
  }

  const remoteOrder =
    remote.primary === 'amap'
      ? [...(remote.amap || []), ...(remote.photon || [])]
      : remote.primary === 'baidu'
        ? [...(remote.baidu || []), ...(remote.photon || [])]
        : remote.foreign && (remote.baidu || []).length
          ? [...(remote.photon || []), ...(remote.baidu || [])]
          : [...(remote.photon || [])];
  const results = [];
  const seenKeys = new Set();
  const seenPlaces = [];
  const broad = new Set(['place', 'country']);
  const specificity = (item) =>
    (item.address ? 1000 : 0) +
    (item.category === 'country' ? 0 : 400) +
    (Number(item.zoom) || 0) +
    String(item.address || '').length;
  for (const item of [...local, ...remoteOrder]) {
    if (!item) continue;
    if (item.key && seenKeys.has(item.key)) continue;
    const norm = normaliseName(item.name);
    let duplicate = null;
    if (norm) {
      duplicate = seenPlaces.find((other) => {
        if (other.norm !== norm) return false;
        const distance = distanceMeters(item.lat, item.lng, other.lat, other.lng);
        if (distance < 500) return true;
        return distance < 50000 && broad.has(item.category) && broad.has(other.category);
      });
    }
    if (duplicate) {
      if (
        broad.has(item.category) &&
        broad.has(duplicate.category) &&
        specificity(item) > specificity(duplicate.item)
      ) {
        results[duplicate.index] = item;
        if (item.key) seenKeys.add(item.key);
        duplicate.item = item;
        duplicate.category = item.category;
        duplicate.lat = item.lat;
        duplicate.lng = item.lng;
      }
      continue;
    }
    if (item.key) seenKeys.add(item.key);
    const index = results.length;
    seenPlaces.push({
      norm,
      lat: item.lat,
      lng: item.lng,
      category: item.category,
      item,
      index,
    });
    results.push(item);
    if (results.length >= 10) break;
  }
  const warning =
    remote.foreign && results.length === 0
      ? '没有找到这个国外地点，试试英文名或更完整的名称。'
      : remote.failed && local.length === 0
        ? '在线地点搜索暂时不可用，只能显示已经收藏过的地点。'
        : null;
  const provider =
    remote.primary === 'amap'
      ? 'amap+photon'
      : remote.primary === 'baidu'
        ? 'baidu+photon'
        : remote.foreign && (remote.baidu || []).length
          ? 'photon+baidu'
          : 'photon';
  return { results, warning, provider };
}

const reverseCache = new Map();

async function reversePlace(lat, lng) {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = reverseCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;
  const url = new URL('https://photon.komoot.io/reverse');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  url.searchParams.set('limit', '1');
  try {
    const data = await photonFetch(url);
    const item = (data.features || []).map(photonFeature).find(Boolean);
    const value = item
      ? { name: item.name, address: item.address, category: item.category, country: item.country }
      : { name: '', address: '', category: 'other', country: '' };
    reverseCache.set(cacheKey, { value, expires: Date.now() + SEARCH_TTL });
    if (reverseCache.size > 500) {
      const oldest = reverseCache.keys().next().value;
      reverseCache.delete(oldest);
    }
    return value;
  } catch (error) {
    console.error('[reverse]', error.message);
    return { name: '', address: '', category: 'other', country: '', unavailable: true };
  }
}

// ---------------------------------------------------------------------------
// API handlers
// ---------------------------------------------------------------------------

async function handleRegister(req, res) {
  if (!rateLimit(req, 'auth', 25, 10 * 60 * 1000)) {
    return sendError(res, 429, '尝试次数过多，请稍后再试。');
  }
  const body = await readJson(req);
  const username = normaliseUsername(body.username);
  const password = String(body.password || '');
  if (!validUsername(username)) {
    return sendError(res, 400, '用户名需为 2–20 个字符，可使用文字、数字、下划线或短横线。');
  }
  if (password.length < 6 || password.length > 128) {
    return sendError(res, 400, '密码长度需在 6–128 个字符之间。');
  }
  const lower = username.toLocaleLowerCase('zh-CN');
  const existing = db.prepare('SELECT id FROM users WHERE username_lower = ?').get(lower);
  if (existing) return sendError(res, 409, '这个名字已经有人用了，换一个吧。');
  const { salt, hash } = hashPassword(password);
  let info;
  try {
    info = db
      .prepare(
        'INSERT INTO users (username, username_lower, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(username, lower, hash, salt, nowIso());
  } catch (error) {
    if (String(error).includes('UNIQUE')) return sendError(res, 409, '这个名字已经有人用了，换一个吧。');
    throw error;
  }
  const userId = Number(info.lastInsertRowid);
  createSession(req, res, userId);
  sendJson(res, 201, { user: { id: userId, username, createdAt: nowIso() } });
}

async function handleLogin(req, res) {
  if (!rateLimit(req, 'auth', 25, 10 * 60 * 1000)) {
    return sendError(res, 429, '尝试次数过多，请稍后再试。');
  }
  const body = await readJson(req);
  const username = normaliseUsername(body.username);
  const password = String(body.password || '');
  const row = db
    .prepare('SELECT * FROM users WHERE username_lower = ?')
    .get(username.toLocaleLowerCase('zh-CN'));
  let ok = false;
  if (row) {
    const { hash } = hashPassword(password, row.password_salt);
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(row.password_hash, 'hex');
    ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else {
    // Keep invalid usernames roughly as expensive as valid ones.
    hashPassword(password, '00000000000000000000000000000000');
  }
  if (!ok) return sendError(res, 401, '用户名或密码不正确。');
  createSession(req, res, row.id);
  sendJson(res, 200, {
    user: { id: row.id, username: row.username, createdAt: row.created_at },
  });
}

async function handleMe(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  sendJson(res, 200, {
    user: { id: user.id, username: user.username, createdAt: user.created_at },
  });
}

async function handleMarkers(req, res, url) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  const scopeParam = url.searchParams.get('scope');
  const scope = scopeParam === 'public' ? 'public' : scopeParam === 'group' ? 'group' : 'mine';

  if (scope === 'mine') {
    const rows = db
      .prepare(
        `SELECT m.id, m.status, m.memo, m.is_public, m.created_at, m.updated_at,
                p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
                (SELECT GROUP_CONCAT(group_id) FROM marker_groups WHERE marker_id = m.id) AS group_ids
         FROM markers m JOIN places p ON p.id = m.place_id
         WHERE m.user_id = ?
         ORDER BY m.updated_at DESC`
      )
      .all(user.id);
    const items = rows.map((row) => {
      const item = serialiseMine(row);
      return {
        ...item,
        peopleCount: 1,
        markedAt: item.createdAt,
        lastUpdated: item.updatedAt,
      };
    });
    const summary = {
      want: items.filter((m) => m.status === 'want').length,
      visited: items.filter((m) => m.status === 'visited').length,
      publicReviews: items.filter((m) => m.status === 'visited' && m.isPublic).length,
      groupShares: items.filter((m) => m.groupIds.length > 0).length,
      places: items.length,
    };
    return sendJson(res, 200, { scope, items, summary });
  }

  if (scope === 'group') {
    const rows = db
      .prepare(
        `SELECT p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
                COUNT(DISTINCT m.user_id) AS group_count,
                COUNT(DISTINCT m.id) AS share_count,
                GROUP_CONCAT(DISTINCT g.name) AS group_names,
                MIN(m.created_at) AS first_marked,
                MAX(m.updated_at) AS last_updated,
                MAX(CASE WHEN m.status = 'visited' THEN 1 ELSE 0 END) AS has_visited
         FROM places p
         JOIN markers m ON m.place_id = p.id
         JOIN marker_groups mg ON mg.marker_id = m.id
         JOIN group_members me ON me.group_id = mg.group_id AND me.user_id = ?
         JOIN groups g ON g.id = mg.group_id
         GROUP BY p.id
         ORDER BY last_updated DESC
         LIMIT 500`
      )
      .all(user.id);
    const mineByKey = new Map(
      db
        .prepare(
          `SELECT p.place_key, m.status, m.is_public
           FROM markers m JOIN places p ON p.id = m.place_id
           WHERE m.user_id = ?`
        )
        .all(user.id)
        .map((row) => [row.place_key, row])
    );
    const items = rows.map((row) => {
      const mine = mineByKey.get(row.place_key);
      return {
        id: row.place_key,
        placeKey: row.place_key,
        name: row.name,
        lat: row.lat,
        lng: row.lng,
        address: row.address || '',
        country: row.country || '',
        category: row.category || 'other',
        groupCount: Number(row.group_count),
        shareCount: Number(row.share_count),
        peopleCount: Number(row.group_count),
        groupNames: row.group_names ? String(row.group_names).split(',').filter(Boolean) : [],
        status: Number(row.has_visited) ? 'visited' : 'want',
        markedAt: row.first_marked,
        lastUpdated: row.last_updated,
        myStatus: mine?.status || null,
        myIsPublic: mine ? Boolean(mine.is_public) : false,
      };
    });
    const summary = {
      want: 0,
      visited: items.length,
      publicReviews: 0,
      groupShares: items.reduce((sum, item) => sum + item.shareCount, 0),
      places: items.length,
    };
    return sendJson(res, 200, { scope, items, summary });
  }

  const rows = db
    .prepare(
      `SELECT p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
              COUNT(m.id) AS public_count,
              MIN(m.created_at) AS first_marked,
              MAX(m.updated_at) AS last_updated
       FROM places p
       JOIN markers m ON m.place_id = p.id
       WHERE m.status = 'visited' AND m.is_public = 1
       GROUP BY p.id
       ORDER BY last_updated DESC
       LIMIT 500`
    )
    .all();
  const mineByPlace = new Map(
    db
      .prepare(
        `SELECT m.place_id, m.status, m.is_public FROM markers m WHERE m.user_id = ?`
      )
      .all(user.id)
      .map((r) => [r.place_id, r])
  );
  const placeIdRows = db
    .prepare(
      `SELECT p.id, p.place_key FROM places p
       JOIN markers m ON m.place_id = p.id
       WHERE m.status = 'visited' AND m.is_public = 1
       GROUP BY p.id`
    )
    .all();
  const idByKey = new Map(placeIdRows.map((r) => [r.place_key, r.id]));
  const items = rows.map((row) => {
    const mine = mineByPlace.get(idByKey.get(row.place_key));
    return {
      id: row.place_key,
      placeKey: row.place_key,
      name: row.name,
      lat: row.lat,
      lng: row.lng,
      address: row.address || '',
      country: row.country || '',
      category: row.category || 'other',
      status: 'visited',
      publicCount: Number(row.public_count),
      peopleCount: Number(row.public_count),
      markedAt: row.first_marked,
      lastUpdated: row.last_updated,
      myStatus: mine?.status || null,
      myIsPublic: mine ? Boolean(mine.is_public) : false,
    };
  });
  const summary = {
    want: 0,
    visited: items.length,
    publicReviews: items.reduce((sum, item) => sum + item.publicCount, 0),
    places: items.length,
    ...publicSummary(),
  };
  sendJson(res, 200, { scope, items, summary });
}

async function handlePlaceDetail(req, res, key) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  const place = db.prepare('SELECT * FROM places WHERE place_key = ?').get(key);
  if (!place) return sendError(res, 404, '这个地点不存在。');
  const mineRow = db
    .prepare(
      `SELECT m.*, p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
              (SELECT GROUP_CONCAT(group_id) FROM marker_groups WHERE marker_id = m.id) AS group_ids
       FROM markers m JOIN places p ON p.id = m.place_id
       WHERE m.user_id = ? AND m.place_id = ?`
    )
    .get(user.id, place.id);
  const reviews = db
    .prepare(
      `SELECT m.id, m.memo, m.updated_at, u.username
       FROM markers m JOIN users u ON u.id = m.user_id
       WHERE m.place_id = ? AND m.status = 'visited' AND m.is_public = 1
       ORDER BY m.updated_at DESC`
    )
    .all(place.id)
    .map((row) => ({
      id: row.id,
      username: row.username,
      memo: row.memo || '',
      updatedAt: row.updated_at,
    }));
  const mine = mineRow ? serialiseMine(mineRow) : null;
  if (mine) mine.groups = markerGroupRows(mine.id);
  const groupShares = groupSharesForPlace(place.id, user.id, mine?.id || 0);
  if (!mine && reviews.length === 0 && groupShares.length === 0) {
    return sendError(res, 404, '这个地点不存在，或没有公开信息。');
  }
  sendJson(res, 200, {
    place: serialisePlace(place),
    mine,
    reviews,
    reviewCount: reviews.length,
    groupShares,
    groupShareCount: groupShares.length,
  });
}

async function handleSaveMarker(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  const body = await readJson(req);
  const input = body.place || {};
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!validLatLng(lat, lng)) return sendError(res, 400, '地点坐标无效。');
  const name = cleanText(input.name, 120);
  if (!name) return sendError(res, 400, '给这个地点起个名字吧。');
  const status = body.status === 'visited' ? 'visited' : 'want';
  const memo = cleanText(body.memo, 2000);
  const isPublic = status === 'visited' && Boolean(body.isPublic);
  const shareGroupIds = allowedGroupIds(user.id, body.groupIds);
  const key = placeKeyFor(input, lat, lng);
  let place = db.prepare('SELECT * FROM places WHERE place_key = ?').get(key);
  if (!place) place = nearByName(name, lat, lng);
  if (!place) {
    const address = cleanText(input.address, 300);
    const country = cleanText(input.country, 80);
    const category = cleanText(input.category, 32) || 'other';
    const timestamp = nowIso();
    const info = db
      .prepare(
        `INSERT INTO places (place_key, name, lat, lng, address, country, category, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(key, name, lat, lng, address, country, category, timestamp, timestamp);
    place = db.prepare('SELECT * FROM places WHERE id = ?').get(Number(info.lastInsertRowid));
  } else if (place.name === '未命名地点' || !place.address) {
    db.prepare('UPDATE places SET name = ?, address = ?, updated_at = ? WHERE id = ?').run(
      name,
      cleanText(input.address, 300) || place.address,
      nowIso(),
      place.id
    );
    place = db.prepare('SELECT * FROM places WHERE id = ?').get(place.id);
  }

  const existing = db
    .prepare('SELECT * FROM markers WHERE user_id = ? AND place_id = ?')
    .get(user.id, place.id);
  const timestamp = nowIso();
  if (existing) {
    db.prepare(
      `UPDATE markers SET status = ?, memo = ?, is_public = ?, updated_at = ? WHERE id = ?`
    ).run(status, memo, isPublic ? 1 : 0, timestamp, existing.id);
  } else {
    db.prepare(
      `INSERT INTO markers (user_id, place_id, status, memo, is_public, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(user.id, place.id, status, memo, isPublic ? 1 : 0, timestamp, timestamp);
  }
  const saved = db
    .prepare(
      `SELECT m.id, m.status, m.memo, m.is_public, m.created_at, m.updated_at,
              p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
              (SELECT GROUP_CONCAT(group_id) FROM marker_groups WHERE marker_id = m.id) AS group_ids
       FROM markers m JOIN places p ON p.id = m.place_id
       WHERE m.user_id = ? AND m.place_id = ?`
    )
    .get(user.id, place.id);
  if (shareGroupIds !== null) replaceMarkerGroups(saved.id, shareGroupIds);
  const savedFresh = db
    .prepare(
      `SELECT m.id, m.status, m.memo, m.is_public, m.created_at, m.updated_at,
              p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
              (SELECT GROUP_CONCAT(group_id) FROM marker_groups WHERE marker_id = m.id) AS group_ids
       FROM markers m JOIN places p ON p.id = m.place_id
       WHERE m.id = ?`
    )
    .get(saved.id);
  const marker = serialiseMine(savedFresh);
  marker.groups = markerGroupRows(marker.id);
  sendJson(res, existing ? 200 : 201, {
    marker,
    updated: Boolean(existing),
  });
}

async function handleUpdateMarker(req, res, id) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  const marker = db.prepare('SELECT * FROM markers WHERE id = ? AND user_id = ?').get(id, user.id);
  if (!marker) return sendError(res, 404, '没有找到这条标记。');
  const body = await readJson(req);
  const status = body.status === undefined ? marker.status : body.status === 'visited' ? 'visited' : 'want';
  const memo = body.memo === undefined ? marker.memo : cleanText(body.memo, 2000);
  const shareGroupIds = allowedGroupIds(user.id, body.groupIds);
  let isPublic = body.isPublic === undefined ? Boolean(marker.is_public) : Boolean(body.isPublic);
  if (status !== 'visited') isPublic = false;
  let rename = null;
  if (body.name !== undefined) {
    rename = cleanText(body.name, 120);
    if (!rename) return sendError(res, 400, '给这个地点起个名字吧。');
  }
  const timestamp = nowIso();
  db.prepare(
    'UPDATE markers SET status = ?, memo = ?, is_public = ?, updated_at = ? WHERE id = ?'
  ).run(status, memo, isPublic ? 1 : 0, timestamp, marker.id);
  if (rename) {
    db.prepare('UPDATE places SET name = ?, updated_at = ? WHERE id = ?').run(
      rename,
      timestamp,
      marker.place_id
    );
  }
  if (shareGroupIds !== null) replaceMarkerGroups(marker.id, shareGroupIds);
  const saved = db
    .prepare(
      `SELECT m.id, m.status, m.memo, m.is_public, m.created_at, m.updated_at,
              p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
              (SELECT GROUP_CONCAT(group_id) FROM marker_groups WHERE marker_id = m.id) AS group_ids
       FROM markers m JOIN places p ON p.id = m.place_id
       WHERE m.id = ?`
    )
    .get(marker.id);
  const updated = serialiseMine(saved);
  updated.groups = markerGroupRows(updated.id);
  sendJson(res, 200, { marker: updated });
}

async function handleDeleteMarker(req, res, id) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  const marker = db.prepare('SELECT * FROM markers WHERE id = ? AND user_id = ?').get(id, user.id);
  if (!marker) return sendError(res, 404, '没有找到这条标记。');
  db.prepare('DELETE FROM markers WHERE id = ?').run(marker.id);
  db.prepare(
    'DELETE FROM places WHERE id = ? AND NOT EXISTS (SELECT 1 FROM markers WHERE place_id = ?)'
  ).run(marker.place_id, marker.place_id);
  sendJson(res, 200, { ok: true });
}

async function handleGroups(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  sendJson(res, 200, { groups: groupsForUser(user.id) });
}

async function handleCreateGroup(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  if (!rateLimit(req, 'group', 30, 60 * 1000)) {
    return sendError(res, 429, '操作有点频繁，歇一秒再试。');
  }
  const body = await readJson(req);
  const name = cleanText(body.name, 30);
  if (!name) return sendError(res, 400, '给小团体起个名字吧。');
  let code = '';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    code = makeGroupCode();
    const info = db
      .prepare('INSERT OR IGNORE INTO groups (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)')
      .run(code, name, user.id, nowIso());
    if (info.changes > 0) break;
    code = '';
  }
  if (!code) return sendError(res, 500, '团体 ID 生成失败，请重试。');
  db.prepare(
    'INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
  ).run(code, user.id, 'owner', nowIso());
  const row = groupById(code, user.id);
  sendJson(res, 201, { group: serialiseGroup(row) });
}

async function handleJoinGroup(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  if (!rateLimit(req, 'group', 30, 60 * 1000)) {
    return sendError(res, 429, '操作有点频繁，歇一秒再试。');
  }
  const body = await readJson(req);
  const code = normaliseGroupCode(body.id || body.code);
  if (code.length < 4) return sendError(res, 400, '请输入有效的团体 ID。');
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(code);
  if (!group) return sendError(res, 404, '没有找到这个团体，检查一下 ID。');
  const existing = db
    .prepare('SELECT 1 AS ok FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(code, user.id);
  db.prepare(
    'INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
  ).run(code, user.id, 'member', nowIso());
  const row = groupById(code, user.id);
  sendJson(res, 200, { group: serialiseGroup(row), joined: !existing });
}

async function handleLeaveGroup(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  if (!rateLimit(req, 'group', 30, 60 * 1000)) {
    return sendError(res, 429, '操作有点频繁，歇一秒再试。');
  }
  const body = await readJson(req);
  const code = normaliseGroupCode(body.id || body.code);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(code);
  if (!group) return sendError(res, 404, '没有找到这个团体。');
  const member = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(code, user.id);
  if (!member) return sendError(res, 404, '你不在这个团体里。');

  let dissolved = false;
  let newOwner = null;
  db.exec('BEGIN IMMEDIATE');
  try {
    // 离开团体时，自己共享给这个团体的标记也一并撤回。
    db.prepare(
      `DELETE FROM marker_groups
       WHERE group_id = ?
         AND marker_id IN (SELECT id FROM markers WHERE user_id = ?)`
    ).run(code, user.id);
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(code, user.id);

    if (group.owner_id === user.id) {
      const next = db
        .prepare(
          `SELECT gm.user_id, u.username
           FROM group_members gm JOIN users u ON u.id = gm.user_id
           WHERE gm.group_id = ?
           ORDER BY gm.joined_at ASC, gm.user_id ASC
           LIMIT 1`
        )
        .get(code);
      if (next) {
        db.prepare('UPDATE groups SET owner_id = ? WHERE id = ?').run(next.user_id, code);
        db.prepare(
          'UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?'
        ).run('owner', code, next.user_id);
        newOwner = next.username;
      } else {
        db.prepare('DELETE FROM groups WHERE id = ?').run(code);
        dissolved = true;
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  sendJson(res, 200, {
    left: true,
    dissolved,
    newOwner,
    group: group.name,
  });
}

async function handleCopyMarker(req, res) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  if (!rateLimit(req, 'copy', 40, 60 * 1000)) {
    return sendError(res, 429, '操作有点频繁，歇一秒再试。');
  }
  const body = await readJson(req);
  const sourceId = Number(body.sourceId || body.id);
  if (!Number.isInteger(sourceId) || sourceId <= 0) {
    return sendError(res, 400, '标记 ID 无效。');
  }
  const source = db
    .prepare(
      `SELECT m.*, p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category
       FROM markers m JOIN places p ON p.id = m.place_id
       WHERE m.id = ?`
    )
    .get(sourceId);
  if (!source) return sendError(res, 404, '这条共享标记已经不存在。');
  if (source.user_id === user.id) return sendError(res, 409, '这已经是你自己的标记。');
  const visible = db
    .prepare(
      `SELECT 1 AS ok
       FROM marker_groups mg
       JOIN group_members gm ON gm.group_id = mg.group_id
       WHERE mg.marker_id = ? AND gm.user_id = ?
       LIMIT 1`
    )
    .get(sourceId, user.id);
  if (!visible) return sendError(res, 404, '这条标记没有共享给你所在的小团体。');
  const existing = db
    .prepare('SELECT id FROM markers WHERE user_id = ? AND place_id = ?')
    .get(user.id, source.place_id);
  if (existing) return sendError(res, 409, '你已经标记过这个地点了。');

  const timestamp = nowIso();
  const info = db
    .prepare(
      `INSERT INTO markers (user_id, place_id, status, memo, is_public, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    )
    .run(user.id, source.place_id, source.status, source.memo || '', timestamp, timestamp);
  const saved = db
    .prepare(
      `SELECT m.id, m.status, m.memo, m.is_public, m.created_at, m.updated_at,
              p.place_key, p.name, p.lat, p.lng, p.address, p.country, p.category,
              (SELECT GROUP_CONCAT(group_id) FROM marker_groups WHERE marker_id = m.id) AS group_ids
       FROM markers m JOIN places p ON p.id = m.place_id
       WHERE m.id = ?`
    )
    .get(Number(info.lastInsertRowid));
  const marker = serialiseMine(saved);
  marker.groups = [];
  sendJson(res, 201, { marker });
}

async function handleSearch(req, res, url) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  if (!rateLimit(req, 'search', 90, 60 * 1000)) {
    return sendError(res, 429, '搜索有点频繁，歇一秒再试。');
  }
  const q = url.searchParams.get('q') || '';
  if (!q.trim()) return sendJson(res, 200, { results: [] });
  const latParam = url.searchParams.get('lat');
  const lngParam = url.searchParams.get('lng');
  const zoomParam = url.searchParams.get('zoom');
  const parsedLat = latParam === null ? NaN : Number(latParam);
  const parsedLng = lngParam === null ? NaN : Number(lngParam);
  const parsedZoom = zoomParam === null ? NaN : Number(zoomParam);
  const near = validLatLng(parsedLat, parsedLng) ? { lat: parsedLat, lng: parsedLng } : null;
  const zoom = Number.isFinite(parsedZoom) ? parsedZoom : null;
  const data = await searchPlaces(user.id, q, near, zoom);
  sendJson(res, 200, data);
}

async function handleReverse(req, res, url) {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, '请先登录。');
  if (!rateLimit(req, 'reverse', 60, 60 * 1000)) {
    return sendError(res, 429, '操作有点频繁，歇一秒再试。');
  }
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  if (!validLatLng(lat, lng)) return sendError(res, 400, '坐标无效。');
  const data = await reversePlace(lat, lng);
  sendJson(res, 200, data);
}

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('前端尚未构建，请先运行 npm run build。');
  }
  let relative = pathname.startsWith(`${BASE_PATH}/`)
    ? pathname.slice(BASE_PATH.length + 1)
    : pathname.replace(/^\/+/, '');
  try {
    relative = decodeURIComponent(relative);
  } catch {
    return sendError(res, 400, '路径无效。');
  }
  let filePath = path.resolve(DIST_DIR, relative);
  if (!filePath.startsWith(DIST_DIR + path.sep) && filePath !== DIST_DIR) {
    return sendError(res, 403, '禁止访问。');
  }
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    stat = null;
  }
  if (stat && stat.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    try {
      stat = await fsp.stat(filePath);
    } catch {
      stat = null;
    }
  }
  if (!stat || !stat.isFile()) {
    if (path.extname(relative)) return sendError(res, 404, '资源不存在。');
    filePath = path.join(DIST_DIR, 'index.html');
    try {
      stat = await fsp.stat(filePath);
    } catch {
      return sendError(res, 404, '页面不存在。');
    }
  }
  const ext = path.extname(filePath).toLowerCase();
  const isHashedAsset = /\/assets\//.test(filePath) || /\/icons\//.test(filePath);
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isHashedAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (ext === '.html') {
    headers['Cache-Control'] = 'no-cache, must-revalidate';
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';
  res.setHeader('X-Content-Type-Options', 'nosniff');

  try {
    if (pathname === '/') {
      res.writeHead(302, { Location: `${BASE_PATH}/` });
      return res.end();
    }
    if (pathname === BASE_PATH) {
      res.writeHead(301, { Location: `${BASE_PATH}/${url.search}` });
      return res.end();
    }
    if (pathname.startsWith(`${BASE_PATH}/api/`) || pathname === `${BASE_PATH}/api`) {
      const apiPath = pathname.slice(`${BASE_PATH}/api`.length) || '/';
      if (apiPath === '/health' && method === 'GET') {
        db.prepare('SELECT 1').get();
        return sendJson(res, 200, { ok: true, time: nowIso() });
      }
      if (apiPath === '/register' && method === 'POST') return await handleRegister(req, res);
      if (apiPath === '/login' && method === 'POST') return await handleLogin(req, res);
      if (apiPath === '/logout' && method === 'POST') {
        clearSession(req, res);
        return sendJson(res, 200, { ok: true });
      }
      if (apiPath === '/me' && method === 'GET') return await handleMe(req, res);
      if (apiPath === '/groups' && method === 'GET') return await handleGroups(req, res);
      if (apiPath === '/groups' && method === 'POST') return await handleCreateGroup(req, res);
      if (apiPath === '/groups/join' && method === 'POST') return await handleJoinGroup(req, res);
      if (apiPath === '/groups/leave' && method === 'POST') return await handleLeaveGroup(req, res);
      if (apiPath === '/markers' && method === 'GET') return await handleMarkers(req, res, url);
      if (apiPath === '/markers' && method === 'POST') return await handleSaveMarker(req, res);
      if (apiPath === '/markers/copy' && method === 'POST') return await handleCopyMarker(req, res);
      const markerMatch = apiPath.match(/^\/markers\/(\d+)$/);
      if (markerMatch && method === 'PATCH') {
        return await handleUpdateMarker(req, res, Number(markerMatch[1]));
      }
      if (markerMatch && method === 'DELETE') {
        return await handleDeleteMarker(req, res, Number(markerMatch[1]));
      }
      if (apiPath === '/search' && method === 'GET') return await handleSearch(req, res, url);
      if (apiPath === '/reverse' && method === 'GET') return await handleReverse(req, res, url);
      const placeMatch = apiPath.match(/^\/places\/(.+)$/);
      if (placeMatch && method === 'GET') {
        return await handlePlaceDetail(req, res, decodeURIComponent(placeMatch[1]));
      }
      return sendError(res, 404, '接口不存在。');
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return sendError(res, 405, '只支持 GET 请求。');
    }
    return await serveStatic(req, res, pathname);
  } catch (error) {
    if (!error.status) console.error('[request]', method, pathname, error);
    if (!res.headersSent) {
      sendError(res, error.status || 500, error.status ? error.message : '服务器开小差了，请稍后再试。');
    } else {
      res.end();
    }
  } finally {
    const elapsed = Date.now() - started;
    if (elapsed > 1500) console.log(`[slow] ${method} ${pathname} ${elapsed}ms`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`EatMap listening on http://${HOST}:${PORT}${BASE_PATH}/`);
  console.log(`Data: ${path.join(DATA_DIR, 'eatmap.db')}`);
  console.log(`Static: ${DIST_DIR}`);
});

function shutdown() {
  console.log('Shutting down...');
  server.close(() => {
    try {
      db.close();
    } catch {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
