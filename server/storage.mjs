import fs from 'node:fs';
import path from 'node:path';
import { db, dataDir } from './db.mjs';

// ไฟล์สำรองข้อมูลวางไว้ใน DATA_DIR/backups โฟลเดอร์เดียวกัน จึงติดไปกับการสำรองโฟลเดอร์ data ทั้งโฟลเดอร์
export const backupsDir = path.join(dataDir, 'backups');
fs.mkdirSync(backupsDir, { recursive: true });

const number = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

// จำนวนชุดสำรองที่เก็บไว้ (เก่าสุดถูกลบเมื่อเกิน)
export const backupKeep = () => Math.max(1, Math.floor(number(process.env.BACKUP_KEEP, 7)));

// ระยะห่างระหว่างการสำรอง หน่วยเป็นชั่วโมง ค่าเริ่มต้น 24 = วันละครั้ง
const backupEveryMs = () => Math.max(1, number(process.env.BACKUP_EVERY_HOURS, 24)) * 60 * 60 * 1000;

export const megabytes = (bytes) => Math.round((Number(bytes) / (1024 * 1024)) * 10) / 10;

function stamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function listBackups() {
  return fs
    .readdirSync(backupsDir)
    .filter((name) => /^chat-.*\.db$/.test(name))
    .map((name) => {
      const info = fs.statSync(path.join(backupsDir, name));
      return { name, bytes: info.size, createdAt: Math.round(info.mtimeMs) };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

// ลบชุดสำรองที่เก่าเกินกำหนด เก็บไว้ตามจำนวน BACKUP_KEEP
export function pruneBackups() {
  const keep = backupKeep();
  for (const old of listBackups().slice(keep)) {
    try {
      fs.rmSync(path.join(backupsDir, old.name), { force: true });
    } catch (err) {
      console.error('[ลบไฟล์สำรองเก่าไม่สำเร็จ]', err.message);
    }
  }
}

// สำรองฐานข้อมูล ขณะเซิร์ฟเวอร์ยังทำงานอยู่: SQLite เขียนสำเนาที่สมบูรณ์ให้ ไม่ต้องหยุดระบบ
// ใช้คำสั่ง VACUUM INTO ของ SQLite เอง
export function runBackup() {
  const name = `chat-${stamp()}.db`;
  const target = path.join(backupsDir, name);

  try {
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const bytes = fs.statSync(target).size;
    pruneBackups();
    console.log(`[สำรองข้อมูล] ${name} (${megabytes(bytes)} MB)`);
    return { name, bytes, createdAt: Date.now() };
  } catch (err) {
    console.error('[สำรองข้อมูลไม่สำเร็จ]', err.message);
    return null;
  }
}

export function lastBackup() {
  return listBackups()[0] ?? null;
}

// ตรวจทุกชั่วโมง ถ้าชุดล่าสุดเก่ากว่ากำหนดก็สำรองใหม่ ครั้งแรกทำทันทีตอนเซิร์ฟเวอร์เริ่มทำงาน
export function startBackupSchedule() {
  const tick = () => {
    // ตัดไฟล์เก่าทิ้งทุกครั้งที่ตรวจ เผื่อมีคนลดจำนวนชุดที่เก็บไว้ในภายหลัง
    pruneBackups();
    const last = lastBackup();
    if (!last || Date.now() - last.createdAt >= backupEveryMs()) runBackup();
  };

  tick();
  const timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref();
  return timer;
}

export function freeDiskBytes() {
  try {
    const info = fs.statfsSync(dataDir);
    return Number(info.bavail) * Number(info.bsize);
  } catch {
    return null;
  }
}
