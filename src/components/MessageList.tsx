import { useEffect, useRef } from 'react';
import type { Message, User } from '../api';

const time = (ms: number) =>
  new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

const day = (ms: number) =>
  new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' }).format(new Date(ms));

// ลิงก์รูปและวิดีโอต้องเป็นเส้นทางในเว็บนี้ที่ขึ้นต้นด้วย /uploads/ เท่านั้น
// ถ้าไม่ตรง (เช่น ลิงก์นอกเว็บหรือ javascript:) จะไม่ถูกใช้เป็นลิงก์
function safeMedia(url: string | null) {
  return url && /^\/uploads\/[A-Za-z0-9._-]+$/.test(url) ? url : null;
}

function LocationCard({ lat, lng }: { lat: number; lng: number }) {
  const d = 0.004;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d}%2C${lat - d}%2C${lng + d}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lng}`;
  return (
    <div className="location">
      <iframe src={src} title="แผนที่ตำแหน่งที่แชร์" loading="lazy" />
      <a
        className="map-link"
        href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`}
        target="_blank"
        rel="noreferrer"
      >
        เปิดในแผนที่ ↗
      </a>
    </div>
  );
}

export default function MessageList({
  messages,
  me,
  loading,
  canDelete = false,
  onDelete,
  hasMore = false,
  loadingOlder = false,
  onLoadOlder,
}: {
  messages: Message[];
  me: User;
  loading: boolean;
  canDelete?: boolean;
  onDelete?: (message: Message) => void;
  hasMore?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // ข้ามการเลื่อนแบบนุ่ม (CSS scroll-behavior) เพราะทำให้ระหว่างทาง scrollTop ผ่านค่าเล็ก ๆ แล้วไปเรียกโหลดข้อความเก่าซ้ำ
  const jump = (el: HTMLDivElement, top: number) => {
    el.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;

    // ถ้าไม่ได้อยู่ล่างสุด (เช่นกำลังดูข้อความเก่า) ไม่ต้องเลื่อนอะไร เบราว์เซอร์จะรักษาตำแหน่งเดิมไว้เอง
    if (!stick.current) return;
    jump(el, el.scrollHeight);
  }, [messages]);

  function askOlder() {
    if (!hasMore || loadingOlder || !onLoadOlder) return;
    // กำลังดูข้อความเก่า ไม่ต้องเลื่อนลงล่างสุดเมื่อโหลดเสร็จ
    stick.current = false;
    onLoadOlder();
  }

  const last = messages.at(-1);

  if (loading) {
    return (
      <div className="messages">
        <p className="empty">กำลังโหลดข้อความ…</p>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="messages">
        <div className="empty-card">
          <h2>ยังไม่มีข้อความ</h2>
          <p className="muted">พิมพ์ข้อความ ส่งรูป ส่งวิดีโอ หรือแชร์ตำแหน่งของคุณ</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="messages"
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        const top = el.scrollTop;
        stick.current = el.scrollHeight - top - el.clientHeight < 120;
        // ถึงด้านบนสุดแล้วขอข้อความเก่าเพิ่ม
        if (top < 80) askOlder();
      }}
    >
      {(hasMore || loadingOlder) && (
        <button className="load-older" onClick={() => askOlder()} disabled={loadingOlder}>
          {loadingOlder ? 'กำลังโหลดข้อความเก่า…' : 'โหลดข้อความเก่ากว่านี้'}
        </button>
      )}

      {messages.map((m, i) => {
        const mine = m.userId === me.id;
        const prev = messages[i - 1];
        const newDay = !prev || day(prev.createdAt) !== day(m.createdAt);
        const media = safeMedia(m.mediaUrl);
        return (
          <div key={m.id}>
            {newDay && <div className="day">{day(m.createdAt)}</div>}
            <div className={mine ? 'row mine' : 'row'}>
              {!mine && <span className="avatar small-avatar">{m.author.slice(0, 1).toUpperCase()}</span>}
              <div className="bubble-wrap">
                <div className="meta">
                  <span className="who">{mine ? 'คุณ' : m.author}</span>
                  <span className="time">{time(m.createdAt)}</span>
                  {canDelete && onDelete && (
                    <button className="msg-del" title="ลบข้อความนี้" onClick={() => onDelete(m)}>
                      ลบ
                    </button>
                  )}
                </div>
                <div className={m.kind === 'text' ? 'bubble' : 'bubble media'}>
                  {m.kind === 'text' && <p>{m.body}</p>}
                  {m.kind === 'image' &&
                    (media ? (
                      <a href={media} target="_blank" rel="noreferrer">
                        <img src={media} alt={m.body || 'รูปภาพ'} loading="lazy" />
                      </a>
                    ) : (
                      m.mediaUrl && <p className="muted small">ลิงก์ไฟล์ไม่ถูกต้อง: {m.mediaUrl}</p>
                    ))}
                  {m.kind === 'video' &&
                    (media ? (
                      <video src={media} controls playsInline preload="metadata" />
                    ) : (
                      m.mediaUrl && <p className="muted small">ลิงก์ไฟล์ไม่ถูกต้อง: {m.mediaUrl}</p>
                    ))}
                  {m.kind === 'location' && m.lat !== null && m.lng !== null && (
                    <LocationCard lat={m.lat} lng={m.lng} />
                  )}
                  {m.kind !== 'text' && m.body && <p className="caption">{m.body}</p>}
                </div>
              </div>
            </div>
          </div>
        );
      })}
      {last && <div className="end" />}
    </div>
  );
}
