import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as store from './db.mjs';
import * as storage from './storage.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const uploadsDir = process.env.UPLOADS_DIR || path.join(root, 'data', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

// ขนาดไฟล์สูงสุดต่อไฟล์ (เมกะไบต์)
const MAX_FILE_MB = 120;

// พื้นที่รวมของไฟล์ในแต่ละห้อง ค่าเริ่มต้น 2000 MB ตั้ง ROOM_QUOTA_MB=0 เพื่อไม่จำกัด
function quotaBytes() {
  const mb = Number(process.env.ROOM_QUOTA_MB);
  if (Number.isFinite(mb) && mb >= 0) return Math.round(mb * 1024 * 1024);
  return 2000 * 1024 * 1024;
}

// เติมขนาดไฟล์ให้ข้อมูลเดิมที่ยังไม่มีตัวเลข (ฐานข้อมูลจากเวอร์ชันก่อน)
for (const row of store.uploadsWithoutSize()) {
  try {
    store.updateUploadSize(row.name, fs.statSync(path.join(uploadsDir, row.name)).size);
  } catch {
    // ไฟล์หายจากเครื่องแล้ว ปล่อยขนาดเป็น 0
  }
}

// ห้องกลาง: มีห้องเดียว ใช้ร่วมกันทุกคน สร้างให้อัตโนมัติถ้ายังไม่มี
const mainRoom = store.ensureDefaultRoom();
console.log(`[ห้องกลาง] ${mainRoom.name} (${mainRoom.id})`);

const app = express();

// เว็บรันหลัง Caddy 1 ชั้น: ทำให้ req.ip และ req.secure อ่านค่าจริงจาก X-Forwarded-For / X-Forwarded-Proto
app.set('trust proxy', 1);

app.use(express.json({ limit: '1mb' }));

const fail = (res, code, message) => res.status(code).json({ error: message });
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/* ---------- เซสชัน ---------- */

const COOKIE = 'sid';
const MAX_AGE = 30 * 24 * 60 * 60;

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// คุกกี้ login จะมีธง Secure เมื่อเว็บเปิดผ่าน HTTPS (req.secure เป็นจริงเมื่ออยู่หลัง Caddy)
// ตั้ง COOKIE_SECURE=1 เพื่อบังคับให้มี Secure เสมอ หรือ =0 เพื่อปิด
function secureCookie(req) {
  const setting = process.env.COOKIE_SECURE;
  if (setting === '1') return true;
  if (setting === '0') return false;
  return Boolean(req?.secure);
}

function setSession(req, res, token) {
  const secure = secureCookie(req) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}${secure}`,
  );
}

function clearSession(req, res) {
  const secure = secureCookie(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

function attachUser(req, _res, next) {
  req.user = store.findSession(cookies(req)[COOKIE]);
  req.token = cookies(req)[COOKIE] || null;
  next();
}
app.use(attachUser);

function needUser(req, res, next) {
  if (!req.user) return fail(res, 401, 'กรุณาเข้าสู่ระบบ');
  next();
}

/* ---------- สมัครและเข้าสู่ระบบ ---------- */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

app.post('/api/auth/register', (req, res) => {
  const email = text(req.body?.email, 200).toLowerCase();
  const name = text(req.body?.name, 40);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!EMAIL.test(email)) return fail(res, 400, 'อีเมลไม่ถูกต้อง');
  if (!name) return fail(res, 400, 'กรุณาใส่ชื่อที่แสดง');
  if (password.length < 6) return fail(res, 400, 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
  if (store.findUserByEmail(email)) return fail(res, 409, 'อีเมลนี้ถูกใช้แล้ว');

  const user = store.createUser({ email, name, password });
  // ผู้สมัครใหม่ได้เข้าห้องกลางทันที
  store.joinDefaultRoom(user.id);
  const session = store.createSession(user.id);
  setSession(req, res, session.token);
  res.status(201).json({ user: store.publicUser(user) });
});

const minutes = (ms) => Math.max(1, Math.ceil(ms / 60000));

app.post('/api/auth/login', (req, res) => {
  const email = text(req.body?.email, 200).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const key = `login|${email}|${req.ip}`;

  const wait = store.blockedFor(key);
  if (wait > 0) {
    return fail(res, 429, `ใส่รหัสผ่านผิดหลายครั้งเกินไป กรุณารอ ${minutes(wait)} นาที`);
  }

  const row = store.findUserByEmail(email);
  if (!row || !store.checkPassword(password, row.passwordHash, row.passwordSalt)) {
    const result = store.recordFailure(key);
    if (result.blockedMs > 0) {
      return fail(res, 429, `ใส่รหัสผ่านผิดหลายครั้งเกินไป กรุณารอ ${minutes(result.blockedMs)} นาที`);
    }
    return fail(res, 401, `อีเมลหรือรหัสผ่านไม่ถูกต้อง (เหลืออีก ${result.remaining} ครั้ง)`);
  }

  store.clearFailures(key);
  const session = store.createSession(row.id);
  setSession(req, res, session.token);
  res.json({ user: store.publicUser(row) });
});

/* ---------- ลืมรหัสผ่าน ---------- */

function appBase(req) {
  const origin = String(req.headers.origin || '');
  if (/^https?:\/\/[^/]+$/.test(origin)) return origin;
  return process.env.APP_URL || `${req.protocol}://${req.headers.host}`;
}

async function sendResetMail(to, link) {
  const key = process.env.RESEND_API_KEY;
  const body = `ตั้งรหัสผ่านใหม่: ${link}\nลิงก์นี้ใช้ได้ 30 นาที`;

  if (!key) {
    console.log(`[รีเซ็ตรหัสผ่าน] ${to} -> ${link}`);
    return false;
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'onboarding@resend.dev',
        to,
        subject: 'ตั้งรหัสผ่านใหม่',
        text: body,
      }),
    });
    if (!res.ok) {
      console.error('[ส่งอีเมลไม่สำเร็จ]', await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('[ส่งอีเมลไม่สำเร็จ]', err.message);
    return false;
  }
}

app.post('/api/auth/forgot', async (req, res) => {
  const email = text(req.body?.email, 200).toLowerCase();
  if (!EMAIL.test(email)) return fail(res, 400, 'อีเมลไม่ถูกต้อง');

  const key = `forgot|${email}|${req.ip}`;
  const wait = store.blockedFor(key);
  if (wait > 0) return fail(res, 429, `ขอลิงก์บ่อยเกินไป กรุณารอ ${minutes(wait)} นาที`);

  const row = store.findUserByEmail(email);

  // ตอบเหมือนกันทุกกรณี เพื่อไม่ให้รู้ว่าอีเมลนี้มีบัญชีหรือไม่
  if (!row) {
    store.recordFailure(key, { max: 3, blockMs: 15 * 60 * 1000 });
    return res.json({ ok: true, mailSent: false });
  }

  store.recordFailure(key, { max: 3, blockMs: 15 * 60 * 1000 });
  const token = store.createPasswordReset(row.id);
  const link = `${appBase(req)}/?reset=${token}`;
  const mailSent = await sendResetMail(row.email, link);

  res.json({ ok: true, mailSent });
});

app.post('/api/auth/reset', (req, res) => {
  const token = text(req.body?.token, 200);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (password.length < 6) return fail(res, 400, 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');

  const reset = store.findPasswordReset(token);
  if (!reset) return fail(res, 400, 'ลิงก์ไม่ถูกต้องหรือหมดอายุแล้ว');

  store.setUserPassword(reset.userId, password);
  store.usePasswordReset(token);
  store.deleteUserSessions(reset.userId);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.token) store.deleteSession(req.token);
  clearSession(req, res);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  if (!req.user) return fail(res, 401, 'ยังไม่ได้เข้าสู่ระบบ');
  res.json({ user: req.user });
});

/* ---------- ห้อง ---------- */

const roomView = (room) => ({
  id: room.id,
  name: room.name,
  inviteCode: room.inviteCode,
  ownerId: room.ownerId,
  createdAt: room.createdAt,
  memberCount: room.memberCount,
  isDefault: room.isDefault === 1,
});

// บทบาท owner มาจาก rooms.ownerId ที่เดียว ส่วนสมาชิกคนอื่นเก็บเฉพาะ admin/member
const membersView = (room) =>
  store.listMembers(room.id).map((m) => ({
    id: m.id,
    name: m.name,
    role: m.id === room.ownerId ? 'owner' : m.role === 'admin' ? 'admin' : 'member',
  }));

function needMember(req, res, next) {
  const room = store.findRoom(req.params.roomId);
  if (!room) return fail(res, 404, 'ไม่พบห้อง');
  if (!store.isMember(room.id, req.user.id)) return fail(res, 403, 'คุณไม่ได้อยู่ในห้องนี้');
  req.room = room;
  next();
}

app.get('/api/rooms', needUser, (req, res) => {
  res.json({ rooms: store.listRoomsForUser(req.user.id).map(roomView) });
});

// ห้องทั้งหมดในระบบ ใช้ในหน้าแรกสำหรับกดเข้าร่วมเองโดยไม่ต้องใช้รหัสเชิญ
app.get('/api/rooms/all', needUser, (req, res) => {
  res.json({
    rooms: store.listAllRooms(req.user.id).map((room) => ({
      ...roomView(room),
      joined: room.joined === 1,
    })),
  });
});

app.post('/api/rooms/:roomId/join', needUser, (req, res) => {
  const room = store.findRoom(req.params.roomId);
  if (!room) return fail(res, 404, 'ไม่พบห้อง');

  store.addMember(room.id, req.user.id);
  const rooms = store.listRoomsForUser(req.user.id);
  res.json({ room: roomView(rooms.find((r) => r.id === room.id) ?? room) });
});

app.post('/api/rooms', needUser, (req, res) => {
  const name = text(req.body?.name, 60);
  if (!name) return fail(res, 400, 'กรุณาใส่ชื่อห้อง');

  const room = store.createRoom({ name, ownerId: req.user.id });
  res.status(201).json({ room: { ...roomView(room), memberCount: 1 } });
});

app.post('/api/rooms/join', needUser, (req, res) => {
  const room = store.findRoomByCode(text(req.body?.code, 12));
  if (!room) return fail(res, 404, 'ไม่พบห้องจากรหัสนี้');

  store.addMember(room.id, req.user.id);
  const rooms = store.listRoomsForUser(req.user.id);
  res.json({ room: roomView(rooms.find((r) => r.id === room.id) ?? room) });
});

app.get('/api/rooms/:roomId', needUser, needMember, (req, res) => {
  res.json({ room: roomView(req.room), members: membersView(req.room) });
});

// เปลี่ยนชื่อห้อง ทำได้เฉพาะเจ้าของห้อง
app.patch('/api/rooms/:roomId', needUser, needMember, (req, res) => {
  if (req.room.ownerId !== req.user.id) return fail(res, 403, 'เฉพาะเจ้าของห้องเท่านั้น');
  const name = text(req.body?.name, 60);
  if (!name) return fail(res, 400, 'กรุณาใส่ชื่อห้อง');
  const room = store.renameRoom(req.room.id, name);
  res.json({ room: roomView(room) });
});

/* ---------- พื้นที่ใช้งาน (เฉพาะเจ้าของห้องและผู้ดูแล) ---------- */

function dbFileBytes() {
  try {
    return fs.statSync(path.join(store.dataDir, 'chat.db')).size;
  } catch {
    return 0;
  }
}

app.get('/api/rooms/:roomId/storage', needUser, needMember, (req, res) => {
  const isOwner = req.room.ownerId === req.user.id;
  const role = store.findMember(req.room.id, req.user.id)?.role;
  if (!isOwner && role !== 'admin') return fail(res, 403, 'เฉพาะเจ้าของห้องและผู้ดูแลเท่านั้น');

  const used = store.roomUsage(req.room.id);
  const total = store.totalUsage();
  const quota = quotaBytes();

  res.json({
    room: { name: req.room.name, bytes: used.bytes, files: used.files },
    quotaBytes: quota,
    percent: quota > 0 ? Math.min(100, Math.round((used.bytes / quota) * 1000) / 10) : 0,
    uploads: { bytes: total.bytes, files: total.files },
    databaseBytes: dbFileBytes(),
    maxFileBytes: MAX_FILE_MB * 1024 * 1024,
    freeDiskBytes: storage.freeDiskBytes(),
    backups: storage.listBackups().slice(0, 5),
    backupKeep: storage.backupKeep(),
  });
});

app.patch('/api/rooms/:roomId/members/:userId', needUser, needMember, (req, res) => {
  if (req.room.ownerId !== req.user.id) return fail(res, 403, 'เฉพาะเจ้าของห้องเท่านั้น');

  const role = String(req.body?.role || '');
  if (!['admin', 'member'].includes(role)) return fail(res, 400, 'บทบาทไม่ถูกต้อง');

  const target = req.params.userId;
  if (target === req.room.ownerId) return fail(res, 400, 'เปลี่ยนบทบาทของเจ้าของห้องไม่ได้');
  if (!store.isMember(req.room.id, target)) return fail(res, 404, 'ไม่พบสมาชิกคนนี้');

  store.setMemberRole(req.room.id, target, role);
  res.json({ members: membersView(req.room) });
});

app.post('/api/rooms/:roomId/leave', needUser, needMember, (req, res) => {
  if (req.room.ownerId === req.user.id) return fail(res, 409, 'เจ้าของห้องออกจากห้องไม่ได้');
  store.removeMember(req.room.id, req.user.id);
  res.json({ ok: true });
});

/* ---------- รูปและวิดีโอ ---------- */

const EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

app.post(
  '/api/rooms/:roomId/upload',
  needUser,
  needMember,
  express.raw({ type: () => true, limit: `${MAX_FILE_MB}mb` }),
  (req, res) => {
    const type = String(req.headers['content-type'] || '').split(';')[0];
    const ext = EXT[type];
    if (!ext) return fail(res, 415, 'รับได้เฉพาะไฟล์รูปภาพหรือวิดีโอ');
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return fail(res, 400, 'ไม่พบไฟล์');

    // ตรวจพื้นที่ของห้องก่อนเขียนไฟล์ลงเครื่อง
    const size = req.body.length;
    const quota = quotaBytes();
    const used = store.roomUsage(req.room.id).bytes;
    if (quota > 0 && used + size > quota) {
      return fail(
        res,
        413,
        `พื้นที่ของห้องนี้เต็มแล้ว ใช้ไป ${storage.megabytes(used)} จาก ${storage.megabytes(quota)} MB ` +
          'กรุณาลบข้อความเก่าที่มีรูปหรือวิดีโอก่อน',
      );
    }

    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(uploadsDir, name), req.body);
    store.recordUpload({ name, roomId: req.room.id, userId: req.user.id, mime: type, size });
    res.json({ url: `/uploads/${name}`, kind: type.startsWith('video/') ? 'video' : 'image' });
  },
);

// ไฟล์เปิดได้เฉพาะผู้ใช้ที่เข้าสู่ระบบและเป็นสมาชิกของห้องที่อัปโหลดไฟล์นั้น
app.get('/uploads/:name', needUser, (req, res) => {
  const name = req.params.name;
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) return fail(res, 400, 'ชื่อไฟล์ไม่ถูกต้อง');

  const file = store.findUpload(name);
  if (!file) return fail(res, 404, 'ไม่พบไฟล์');
  if (!store.isMember(file.roomId, req.user.id)) return fail(res, 403, 'คุณไม่ได้อยู่ในห้องนี้');

  // ให้เบราว์เซอร์ถามเซิร์ฟเวอร์ทุกครั้ง เพื่อให้ไฟล์ที่ถูกลบเปิดไม่ได้ทันที
  res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type(file.mime);
  res.sendFile(path.join(uploadsDir, name), (err) => {
    if (err && !res.headersSent) fail(res, 404, 'ไม่พบไฟล์');
  });
});

/* ---------- ข้อความ ---------- */

// ดึงข้อความทีละช่วง:
//   ไม่ใส่ค่า      -> 50 ข้อความล่าสุด
//   before + beforeId -> ข้อความที่เก่ากว่า (เลื่อนขึ้นดูย้อนหลัง)
//   after + afterId   -> ข้อความที่ใหม่กว่า พร้อมรหัสข้อความที่ถูกลบ
app.get('/api/rooms/:roomId/messages', needUser, needMember, (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const before = Number(req.query.before);
  const after = Number(req.query.after);

  if (Number.isFinite(after) && req.query.afterId) {
    const cursor = { createdAt: after, id: String(req.query.afterId) };
    const result = store.listMessagesAfter(req.room.id, cursor);
    return res.json({ ...result, deletedIds: store.listDeletions(req.room.id, after) });
  }

  if (Number.isFinite(before) && req.query.beforeId) {
    const cursor = { createdAt: before, id: String(req.query.beforeId) };
    return res.json(store.listMessagesBefore(req.room.id, cursor, limit));
  }

  res.json(store.listLatestMessages(req.room.id, limit));
});

// ตำแหน่งที่ถูกแชร์ในห้อง ใช้ในหน้าแผนที่
app.get('/api/rooms/:roomId/locations', needUser, needMember, (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 300, 1), 500);
  res.json({ locations: store.listLocations(req.room.id, limit) });
});

app.post('/api/rooms/:roomId/messages', needUser, needMember, (req, res) => {
  const kind = String(req.body?.kind || 'text');
  const body = text(req.body?.body, 4000);

  if (!['text', 'image', 'video', 'location'].includes(kind)) return fail(res, 400, 'ชนิดข้อความไม่ถูกต้อง');
  if (kind === 'text' && !body) return fail(res, 400, 'ข้อความว่าง');

  let mediaUrl = null;
  let lat = null;
  let lng = null;

  if (kind === 'image' || kind === 'video') {
    const url = text(req.body?.mediaUrl, 300);
    if (!/^\/uploads\/[A-Za-z0-9._-]+$/.test(url)) return fail(res, 400, 'ลิงก์ไฟล์ไม่ถูกต้อง');
    const file = store.findUpload(url.slice('/uploads/'.length));
    if (!file || file.roomId !== req.room.id) return fail(res, 400, 'ไฟล์นี้ไม่ได้อยู่ในห้องนี้');
    mediaUrl = url;
  }

  if (kind === 'location') {
    lat = Number(req.body?.lat);
    lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return fail(res, 400, 'พิกัดไม่ถูกต้อง');
    }
  }

  const message = store.insertMessage({
    roomId: req.room.id,
    userId: req.user.id,
    author: req.user.name,
    kind,
    body,
    mediaUrl,
    lat,
    lng,
  });
  res.status(201).json(message);
});

// เจ้าของห้องลบข้อความได้ ถ้าเป็นรูปหรือวิดีโอ ไฟล์จะถูกลบออกจากเครื่องด้วย
app.delete('/api/rooms/:roomId/messages/:id', needUser, needMember, (req, res) => {
  if (req.room.ownerId !== req.user.id) return fail(res, 403, 'เฉพาะเจ้าของห้องเท่านั้น');

  const message = store.findMessage(req.params.id);
  if (!message || message.roomId !== req.room.id) return fail(res, 404, 'ไม่พบข้อความ');

  store.deleteMessage(message.id, req.room.id);

  let fileDeleted = false;
  const name = message.mediaUrl?.startsWith('/uploads/') ? message.mediaUrl.slice('/uploads/'.length) : '';
  if (name && /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name) && store.countMediaRefs(message.mediaUrl) === 0) {
    store.deleteUploadRow(name);
    fs.rmSync(path.join(uploadsDir, name), { force: true });
    fileDeleted = true;
  }

  res.json({ ok: true, fileDeleted });
});

/* ---------- งาน ---------- */

app.get('/api/rooms/:roomId/tasks', needUser, needMember, (req, res) => {
  res.json({ tasks: store.listTasks(req.room.id) });
});

app.post('/api/rooms/:roomId/tasks', needUser, needMember, (req, res) => {
  const title = text(req.body?.title, 200);
  if (!title) return fail(res, 400, 'ต้องใส่ชื่องาน');

  const task = store.insertTask({
    roomId: req.room.id,
    userId: req.user.id,
    title,
    author: req.user.name,
  });
  res.status(201).json(task);
});

app.patch('/api/rooms/:roomId/tasks/:id', needUser, needMember, (req, res) => {
  const task = store.findTask(req.params.id);
  if (!task || task.roomId !== req.room.id) return fail(res, 404, 'ไม่พบงาน');

  const done = req.body?.done === undefined ? task.done : req.body.done ? 1 : 0;
  const pinned = req.body?.pinned === undefined ? task.pinned : req.body.pinned ? 1 : 0;
  res.json(store.updateTask(task.id, { done, pinned }));
});

app.delete('/api/rooms/:roomId/tasks/:id', needUser, needMember, (req, res) => {
  const task = store.findTask(req.params.id);
  if (!task || task.roomId !== req.room.id) return fail(res, 404, 'ไม่พบงาน');
  store.deleteTask(task.id);
  res.json({ ok: true });
});

/* ---------- หน้าเว็บ ---------- */

const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
// ค่าเริ่มต้นฟังทุก network interface; ตั้ง HOST=127.0.0.1 เมื่อเข้าทาง tailscale serve เท่านั้น
const host = process.env.HOST || '0.0.0.0';
app.listen(port, host, () => {
  console.log(`chat server on http://${host}:${port}`);
  // สำรองฐานข้อมูลอัตโนมัติ (ครั้งแรกทันทีที่เริ่มทำงาน แล้วตรวจซ้ำทุกชั่วโมง)
  storage.startBackupSchedule();
});
