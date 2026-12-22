import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'chat.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    passwordHash TEXT NOT NULL,
    passwordSalt TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    expiresAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    inviteCode TEXT NOT NULL UNIQUE,
    ownerId TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS members (
    roomId TEXT NOT NULL,
    userId TEXT NOT NULL,
    joinedAt INTEGER NOT NULL,
    PRIMARY KEY (roomId, userId)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    author TEXT NOT NULL,
    kind TEXT NOT NULL,
    body TEXT,
    mediaUrl TEXT,
    lat REAL,
    lng REAL,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS auth_attempts (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    firstAt INTEGER NOT NULL,
    blockedUntil INTEGER
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL,
    usedAt INTEGER
  );
  CREATE TABLE IF NOT EXISTS message_deletions (
    id TEXT PRIMARY KEY,
    roomId TEXT NOT NULL,
    deletedAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS uploads (
    name TEXT PRIMARY KEY,
    roomId TEXT NOT NULL,
    userId TEXT NOT NULL,
    mime TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
`);

// ----- เพิ่มคอลัมน์ห้องและผู้ใช้ให้ฐานข้อมูลเดิม (ถ้ามี) -----
const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

for (const [table, column, type] of [
  ['messages', 'roomId', 'TEXT'],
  ['messages', 'userId', 'TEXT'],
  ['tasks', 'roomId', 'TEXT'],
  ['tasks', 'userId', 'TEXT'],
  ['members', 'role', "TEXT NOT NULL DEFAULT 'member'"],
  ['uploads', 'size', 'INTEGER NOT NULL DEFAULT 0'],
  ['rooms', 'isDefault', 'INTEGER NOT NULL DEFAULT 0'],
]) {
  const names = columns(table);
  if (!names.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

db.exec(`
  CREATE INDEX IF NOT EXISTS messages_room ON messages (roomId, createdAt);
  CREATE INDEX IF NOT EXISTS tasks_room ON tasks (roomId, createdAt);
  CREATE INDEX IF NOT EXISTS members_user ON members (userId);
  CREATE INDEX IF NOT EXISTS deletions_room ON message_deletions (roomId, deletedAt);
`);

// เก็บรายการข้อความที่ถูกลบไว้ 7 วัน เพื่อให้หน้าจอที่เปิดค้างอยู่ลบข้อความออกได้โดยไม่ต้องโหลดใหม่ทั้งหมด
db.prepare('DELETE FROM message_deletions WHERE deletedAt < ?').run(Date.now() - 7 * 24 * 60 * 60 * 1000);

/* ---------- รหัสผ่าน ---------- */

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function checkPassword(password, hash, salt) {
  const test = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

/* ---------- ผู้ใช้และเซสชัน ---------- */

const newId = () => crypto.randomUUID();

export function createUser({ email, name, password }) {
  const { hash, salt } = hashPassword(password);
  const user = { id: newId(), email: email.toLowerCase(), name, createdAt: Date.now() };
  db.prepare(
    'INSERT INTO users (id, email, name, passwordHash, passwordSalt, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(user.id, user.email, user.name, hash, salt, user.createdAt);
  return user;
}

export function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
}

export function publicUser(row) {
  return row ? { id: row.id, name: row.name, email: row.email } : null;
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (id, userId, expiresAt) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  return { token, expiresAt };
}

export function findSession(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.expiresAt AS expiresAt, u.id AS id, u.name AS name, u.email AS email
       FROM sessions s JOIN users u ON u.id = s.userId WHERE s.id = ?`,
    )
    .get(token);
  if (!row) return null;
  if (row.expiresAt < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(token);
    return null;
  }
  return { id: row.id, name: row.name, email: row.email };
}

export function deleteSession(token) {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(token);
}

export function deleteUserSessions(userId) {
  db.prepare('DELETE FROM sessions WHERE userId = ?').run(userId);
}

export function setUserPassword(userId, password) {
  const { hash, salt } = hashPassword(password);
  db.prepare('UPDATE users SET passwordHash = ?, passwordSalt = ? WHERE id = ?').run(hash, salt, userId);
}

/* ---------- จำกัดจำนวนครั้งที่ใส่รหัสผ่านผิด ---------- */

// คืนจำนวนมิลลิวินาทีที่ยังถูกบล็อกอยู่ (0 = ไม่ได้ถูกบล็อก)
export function blockedFor(key) {
  const row = db.prepare('SELECT blockedUntil FROM auth_attempts WHERE key = ?').get(key);
  if (!row?.blockedUntil) return 0;
  return Math.max(0, row.blockedUntil - Date.now());
}

export function recordFailure(key, { max = 5, windowMs = 15 * 60 * 1000, blockMs = 15 * 60 * 1000 } = {}) {
  const now = Date.now();
  const row = db.prepare('SELECT * FROM auth_attempts WHERE key = ?').get(key);

  if (!row || now - row.firstAt > windowMs) {
    db.prepare(
      `INSERT INTO auth_attempts (key, count, firstAt, blockedUntil) VALUES (?, 1, ?, NULL)
       ON CONFLICT(key) DO UPDATE SET count = 1, firstAt = excluded.firstAt, blockedUntil = NULL`,
    ).run(key, now);
    return { blockedMs: 0, remaining: max - 1 };
  }

  const count = row.count + 1;
  const blockedUntil = count >= max ? now + blockMs : null;
  db.prepare('UPDATE auth_attempts SET count = ?, blockedUntil = ? WHERE key = ?').run(count, blockedUntil, key);
  return { blockedMs: blockedUntil ? blockMs : 0, remaining: Math.max(0, max - count) };
}

export function clearFailures(key) {
  db.prepare('DELETE FROM auth_attempts WHERE key = ?').run(key);
}

/* ---------- ตั้งรหัสผ่านใหม่ ---------- */

export function createPasswordReset(userId, ttlMs = 30 * 60 * 1000) {
  db.prepare('DELETE FROM password_resets WHERE userId = ? AND usedAt IS NULL').run(userId);
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO password_resets (id, userId, createdAt, expiresAt) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    now + ttlMs,
  );
  return token;
}

export function findPasswordReset(token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM password_resets WHERE id = ?').get(String(token));
  if (!row || row.usedAt || row.expiresAt < Date.now()) return null;
  return row;
}

export function usePasswordReset(token) {
  db.prepare('UPDATE password_resets SET usedAt = ? WHERE id = ?').run(Date.now(), String(token));
}

/* ---------- ห้อง ---------- */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode() {
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (const byte of bytes) code += CODE_CHARS[byte % CODE_CHARS.length];
    if (!db.prepare('SELECT 1 FROM rooms WHERE inviteCode = ?').get(code)) return code;
  }
  throw new Error('สร้างรหัสเชิญไม่สำเร็จ');
}

export function createRoom({ name, ownerId, isDefault = 0 }) {
  const room = { id: newId(), name, inviteCode: makeCode(), ownerId, createdAt: Date.now() };
  db.prepare(
    'INSERT INTO rooms (id, name, inviteCode, ownerId, createdAt, isDefault) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(room.id, room.name, room.inviteCode, room.ownerId, room.createdAt, isDefault ? 1 : 0);
  // เจ้าของห้องคือ rooms.ownerId บทบาท owner ไม่ต้องเก็บซ้ำใน members
  addMember(room.id, ownerId);
  return room;
}

/* ---------- ห้องกลาง ---------- */

// ห้องกลางมีห้องเดียว ใช้ร่วมกันทุกคน เจ้าของคือ 'system' เพื่อไม่ให้ใครเป็นเจ้าของ
const DEFAULT_ROOM_NAME = 'ห้องกลาง';

export function defaultRoom() {
  return db.prepare('SELECT * FROM rooms WHERE isDefault = 1 ORDER BY createdAt ASC LIMIT 1').get();
}

// คืนห้องกลางที่มีอยู่ ถ้ายังไม่มีให้สร้างให้
// เรียกตอนเริ่มเซิร์ฟเวอร์ ฐานข้อมูลรุ่นเก่าจึงได้ห้องกลางด้วย
const FALLBACK_OWNER = { id: 'system' };

export function ensureDefaultRoom() {
  const room = defaultRoom();
  if (room) return room;

  // ต้องมีเจ้าของเสมอ จึงใช้ผู้ใช้คนแรกถ้ามี ไม่อย่างนั้นใช้ 'system'
  const firstUser = db.prepare('SELECT id FROM users ORDER BY createdAt ASC LIMIT 1').get();
  return createRoom({
    name: DEFAULT_ROOM_NAME,
    ownerId: firstUser?.id ?? FALLBACK_OWNER.id,
    isDefault: 1,
  });
}

// เพิ่มผู้ใช้ที่สมัครใหม่เข้าห้องกลางทันที
// ใช้วิธีอ่าน roomId จากฐานข้อมูลเอง เพื่อให้เรียกจากไฟล์อื่นได้
let cachedDefaultRoomId = '';

export function joinDefaultRoom(userId) {
  if (!cachedDefaultRoomId) cachedDefaultRoomId = ensureDefaultRoom().id;
  addMember(cachedDefaultRoomId, userId);
}

// ห้องทั้งหมดในระบบ พร้อมบอกว่าผู้ใช้คนนี้อยู่แล้วหรือยัง (joined = 1)
export function listAllRooms(userId) {
  return db
    .prepare(
      `SELECT r.*,
         (SELECT COUNT(*) FROM members m2 WHERE m2.roomId = r.id) AS memberCount,
         (SELECT COUNT(*) FROM members m3 WHERE m3.roomId = r.id AND m3.userId = ?) AS joined
       FROM rooms r ORDER BY r.isDefault DESC, r.createdAt ASC`,
    )
    .all(userId);
}

export function addMember(roomId, userId) {
  db.prepare('INSERT OR IGNORE INTO members (roomId, userId, joinedAt) VALUES (?, ?, ?)').run(
    roomId,
    userId,
    Date.now(),
  );
}

export function isMember(roomId, userId) {
  return !!db.prepare('SELECT 1 FROM members WHERE roomId = ? AND userId = ?').get(roomId, userId);
}

export function findRoomByCode(code) {
  return db.prepare('SELECT * FROM rooms WHERE inviteCode = ?').get(String(code).trim().toUpperCase());
}

export function findRoom(roomId) {
  return db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
}

// เปลี่ยนชื่อห้อง (เฉพาะเจ้าของห้องเรียกใช้ผ่าน route)
export function renameRoom(roomId, name) {
  db.prepare('UPDATE rooms SET name = ? WHERE id = ?').run(String(name).trim(), roomId);
  return findRoom(roomId);
}

export function listRoomsForUser(userId) {
  return db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM members m2 WHERE m2.roomId = r.id) AS memberCount
       FROM rooms r JOIN members m ON m.roomId = r.id
       WHERE m.userId = ? ORDER BY r.createdAt DESC`,
    )
    .all(userId);
}

export function listMembers(roomId) {
  return db
    .prepare(
      `SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.userId
       WHERE m.roomId = ? ORDER BY m.joinedAt ASC`,
    )
    .all(roomId);
}

export function setMemberRole(roomId, userId, role) {
  db.prepare('UPDATE members SET role = ? WHERE roomId = ? AND userId = ?').run(role, roomId, userId);
}

export function removeMember(roomId, userId) {
  db.prepare('DELETE FROM members WHERE roomId = ? AND userId = ?').run(roomId, userId);
}

/* ---------- ไฟล์ที่อัปโหลด ---------- */

export function recordUpload({ name, roomId, userId, mime, size = 0 }) {
  db.prepare('INSERT INTO uploads (name, roomId, userId, mime, size, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(
    name,
    roomId,
    userId,
    mime,
    size,
    Date.now(),
  );
}

// พื้นที่ที่ไฟล์ของห้องนี้ใช้ไป (ไบต์ และจำนวนไฟล์)
export function roomUsage(roomId) {
  return db
    .prepare('SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS files FROM uploads WHERE roomId = ?')
    .get(roomId);
}

// พื้นที่ที่ไฟล์ทุกห้องใช้ไปบนเซิร์ฟเวอร์นี้
export function totalUsage() {
  return db.prepare('SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS files FROM uploads').get();
}

// ใช้เติมขนาดไฟล์ให้ข้อมูลเดิมที่ยังไม่มีตัวเลขขนาด (อัปเดตจากฐานข้อมูลเวอร์ชันก่อน)
export function uploadsWithoutSize() {
  return db.prepare('SELECT name FROM uploads WHERE size = 0').all();
}

export function updateUploadSize(name, size) {
  db.prepare('UPDATE uploads SET size = ? WHERE name = ?').run(size, name);
}

export function findMember(roomId, userId) {
  return db.prepare('SELECT * FROM members WHERE roomId = ? AND userId = ?').get(roomId, userId);
}

export function findUpload(name) {
  return db.prepare('SELECT * FROM uploads WHERE name = ?').get(name);
}

export function deleteUploadRow(name) {
  db.prepare('DELETE FROM uploads WHERE name = ?').run(name);
}

/* ---------- ข้อความ ---------- */

export function insertMessage({ roomId, userId, author, kind, body, mediaUrl, lat, lng }) {
  const row = {
    id: newId(),
    roomId,
    userId,
    author,
    kind,
    body: body || null,
    mediaUrl: mediaUrl || null,
    lat: lat ?? null,
    lng: lng ?? null,
    createdAt: Date.now(),
  };
  db.prepare(
    `INSERT INTO messages (id, roomId, userId, author, kind, body, mediaUrl, lat, lng, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(row.id, row.roomId, row.userId, row.author, row.kind, row.body, row.mediaUrl, row.lat, row.lng, row.createdAt);
  return row;
}

export function findMessage(id) {
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
}

export function deleteMessage(id, roomId) {
  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  db.prepare('INSERT OR REPLACE INTO message_deletions (id, roomId, deletedAt) VALUES (?, ?, ?)').run(
    id,
    String(roomId),
    Date.now(),
  );
}

// รหัสข้อความที่ถูกลบไปแล้วตั้งแต่เวลาที่ระบุ
export function listDeletions(roomId, afterMs) {
  return db
    .prepare('SELECT id FROM message_deletions WHERE roomId = ? AND deletedAt > ?')
    .all(roomId, Number(afterMs))
    .map((row) => row.id);
}

// นับข้อความอื่นที่ยังใช้ไฟล์เดียวกัน ก่อนลบไฟล์จากเครื่อง
export function countMediaRefs(mediaUrl) {
  return db.prepare('SELECT COUNT(*) AS total FROM messages WHERE mediaUrl = ?').get(mediaUrl).total;
}

// ดึงข้อความทีละช่วง เรียงจากเก่าไปใหม่เสมอ
// ใช้ (createdAt, id) เป็นตัวชี้ตำแหน่ง เพื่อไม่ให้ข้อความหลุดหรือซ้ำเมื่อเวลาชนกัน
function page(rows, limit) {
  const hasMore = rows.length > limit;
  return { messages: hasMore ? rows.slice(0, limit) : rows, hasMore };
}

export function listLatestMessages(roomId, limit = 50) {
  const rows = db
    .prepare('SELECT * FROM messages WHERE roomId = ? ORDER BY createdAt DESC, id DESC LIMIT ?')
    .all(roomId, limit + 1);
  const result = page(rows, limit);
  return { messages: result.messages.reverse(), hasMore: result.hasMore };
}

// ข้อความที่เก่ากว่าตัวชี้ (ใช้ตอนเลื่อนขึ้นดูข้อความเก่า)
export function listMessagesBefore(roomId, cursor, limit = 50) {
  const rows = db
    .prepare(
      `SELECT * FROM messages WHERE roomId = ? AND (createdAt < ? OR (createdAt = ? AND id < ?))
       ORDER BY createdAt DESC, id DESC LIMIT ?`,
    )
    .all(roomId, cursor.createdAt, cursor.createdAt, cursor.id, limit + 1);
  const result = page(rows, limit);
  return { messages: result.messages.reverse(), hasMore: result.hasMore };
}

// ข้อความที่ใหม่กว่าตัวชี้ (ใช้ตอนถามซ้ำทุกไม่กี่วินาที)
export function listMessagesAfter(roomId, cursor, limit = 200) {
  const rows = db
    .prepare(
      `SELECT * FROM messages WHERE roomId = ? AND (createdAt > ? OR (createdAt = ? AND id > ?))
       ORDER BY createdAt ASC, id ASC LIMIT ?`,
    )
    .all(roomId, cursor.createdAt, cursor.createdAt, cursor.id, limit + 1);
  return page(rows, limit);
}

// ตำแหน่งที่ถูกแชร์ในห้อง เรียงจากใหม่ไปเก่า (ใช้ในหน้าแผนที่)
export function listLocations(roomId, limit = 300) {
  return db
    .prepare(
      `SELECT id, userId, author, lat, lng, createdAt FROM messages
       WHERE roomId = ? AND kind = 'location' AND lat IS NOT NULL AND lng IS NOT NULL
       ORDER BY createdAt DESC, id DESC LIMIT ?`,
    )
    .all(roomId, limit);
}

/* ---------- งาน ---------- */

export function insertTask({ roomId, userId, title, author }) {
  const row = { id: newId(), roomId, userId, title, author, done: 0, pinned: 0, createdAt: Date.now() };
  db.prepare(
    'INSERT INTO tasks (id, roomId, userId, title, author, done, pinned, createdAt) VALUES (?, ?, ?, ?, ?, 0, 0, ?)',
  ).run(row.id, row.roomId, row.userId, row.title, row.author, row.createdAt);
  return row;
}

export function listTasks(roomId) {
  return db
    .prepare('SELECT * FROM tasks WHERE roomId = ? ORDER BY pinned DESC, done ASC, createdAt DESC')
    .all(roomId);
}

export function findTask(id) {
  return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
}

export function updateTask(id, { done, pinned }) {
  db.prepare('UPDATE tasks SET done = ?, pinned = ? WHERE id = ?').run(done, pinned, id);
  return findTask(id);
}

export function deleteTask(id) {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
}
