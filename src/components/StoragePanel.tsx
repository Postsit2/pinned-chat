import { useEffect, useState } from 'react';
import type { StorageInfo } from '../api';
import { api } from '../api';

const fmt = (bytes: number) => {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

const when = (ms: number) =>
  new Date(ms).toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

type Props = { roomId: string; onClose: () => void };

export default function StoragePanel({ roomId, onClose }: Props) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api
      .storage(roomId)
      .then((data) => {
        if (alive) setInfo(data);
      })
      .catch((e: Error) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [roomId]);

  const near = info ? info.quotaBytes > 0 && info.percent >= 80 : false;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>พื้นที่ใช้งาน</h2>
          <button className="modal-close" onClick={onClose} aria-label="ปิด">
            ✕
          </button>
        </header>

        {error && <p className="warn small">{error}</p>}
        {!info && !error && <p className="muted small">กำลังโหลด…</p>}

        {info && (
          <div className="storage-body">
            <div className="storage-head">
              <strong>ไฟล์ในห้องนี้</strong>
              <span className="muted small">
                {fmt(info.room.bytes)}
                {info.quotaBytes > 0 ? ` จาก ${fmt(info.quotaBytes)}` : ' (ไม่จำกัด)'}
              </span>
            </div>

            {info.quotaBytes > 0 && (
              <div className="usage-bar" role="img" aria-label={`ใช้ไป ${info.percent}%`}>
                <span
                  className={near ? 'usage-fill warn' : 'usage-fill'}
                  style={{ width: `${Math.max(info.percent, 1)}%` }}
                />
              </div>
            )}

            <p className="muted small">
              {info.room.files} ไฟล์ ใช้ไป {info.quotaBytes > 0 ? `${info.percent}%` : 'ไม่จำกัดพื้นที่'}
            </p>

            {near && (
              <p className="warn small">
                พื้นที่ใกล้เต็มแล้ว ลบข้อความเก่าที่มีรูปหรือวิดีโอเพื่อคืนพื้นที่
              </p>
            )}

            <ul className="storage-list">
              <li>
                <span>ไฟล์ทุกห้องบนเซิร์ฟเวอร์</span>
                <span>{fmt(info.uploads.bytes)} ({info.uploads.files} ไฟล์)</span>
              </li>
              <li>
                <span>ฐานข้อมูล</span>
                <span>{fmt(info.databaseBytes)}</span>
              </li>
              <li>
                <span>พื้นที่ว่างบนดิสก์</span>
                <span>{info.freeDiskBytes === null ? 'อ่านไม่ได้' : fmt(info.freeDiskBytes)}</span>
              </li>
              <li>
                <span>ขนาดไฟล์สูงสุดต่อไฟล์</span>
                <span>{fmt(info.maxFileBytes)}</span>
              </li>
            </ul>

            <div className="storage-head">
              <strong>สำรองข้อมูลอัตโนมัติ</strong>
              <span className="muted small">เก็บไว้ {info.backupKeep} ชุดล่าสุด</span>
            </div>

            {info.backups.length === 0 ? (
              <p className="muted small">ยังไม่มีไฟล์สำรอง</p>
            ) : (
              <ul className="storage-list">
                {info.backups.map((b) => (
                  <li key={b.name}>
                    <span className="mono">{when(b.createdAt)}</span>
                    <span>{fmt(b.bytes)}</span>
                  </li>
                ))}
              </ul>
            )}

            <p className="muted small">
              ไฟล์สำรองอยู่ในโฟลเดอร์ data/backups ของเซิร์ฟเวอร์ สำรองให้เองวันละครั้ง
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
