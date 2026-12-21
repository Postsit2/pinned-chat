import { useEffect, useState } from 'react';
import type { Room, User } from '../api';
import { api, isUnauthorized } from '../api';

type Props = { user: User; onOpen: (room: Room) => void; onLogout: () => void };

export default function Rooms({ user, onOpen, onLogout }: Props) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const r = await api.rooms();
      setRooms(r.rooms);
    } catch (e) {
      if (isUnauthorized(e)) onLogout();
      else setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function run(action: () => Promise<Room>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const room = await action();
      onOpen(room);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => {});
    onLogout();
  }

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="brand-mark">💬</span>
          <div>
            <h1>แชทและงาน</h1>
            <p className="muted small">เลือกห้องของคุณ</p>
          </div>
        </div>
        <button className="chip" onClick={logout} title="ออกจากระบบ">
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="chip-name">{user.name}</span>
          <span className="logout">ออก</span>
        </button>
      </header>

      <main className="rooms-page">
        <div className="rooms-grid">
          <section className="card">
            <h2>ห้องที่คุณอยู่</h2>
            {error && <p className="warn small">{error}</p>}
            {loading ? (
              <p className="muted small">กำลังโหลด…</p>
            ) : rooms.length === 0 ? (
              <p className="muted small">ยังไม่มีห้อง สร้างห้องใหม่หรือเข้าร่วมด้วยรหัสเชิญ</p>
            ) : (
              <ul className="room-list">
                {rooms.map((room) => (
                  <li key={room.id}>
                    <button className="room-item" onClick={() => onOpen(room)}>
                      <span className="room-avatar">{room.name.slice(0, 1).toUpperCase()}</span>
                      <span className="room-info">
                        <span className="room-name">{room.name}</span>
                        <span className="muted small">
                          {room.memberCount ?? 0} สมาชิก · รหัส {room.inviteCode}
                        </span>
                      </span>
                      <span className="chev">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2>สร้างห้องใหม่</h2>
            <p className="muted small">คุณจะเป็นเจ้าของห้อง และได้รหัสเชิญให้เพื่อนเข้าร่วม</p>
            <div className="stack">
              <input
                className="input"
                placeholder="ชื่อห้อง เช่น ทีมขาย"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') run(() => api.createRoom(name.trim()).then((r) => r.room));
                }}
              />
              <button
                className="send wide"
                disabled={!name.trim() || busy}
                onClick={() => run(() => api.createRoom(name.trim()).then((r) => r.room))}
              >
                สร้างห้อง
              </button>
            </div>

            <hr className="rule" />

            <h2>เข้าร่วมด้วยรหัส</h2>
            <p className="muted small">ใส่รหัสเชิญ 6 ตัวที่ได้รับจากสมาชิกในห้อง</p>
            <div className="stack">
              <input
                className="input code"
                placeholder="เช่น K7M2QX"
                value={code}
                maxLength={6}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') run(() => api.joinRoom(code.trim()).then((r) => r.room));
                }}
              />
              <button
                className="send wide ghost"
                disabled={code.trim().length < 4 || busy}
                onClick={() => run(() => api.joinRoom(code.trim()).then((r) => r.room))}
              >
                เข้าร่วมห้อง
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
