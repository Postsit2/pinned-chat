import { useCallback, useEffect, useRef, useState } from 'react';
import type { Kind, Member, Message, Room, Task, User } from '../api';
import { api, isUnauthorized } from '../api';
import MessageList from './MessageList';
import Composer from './Composer';
import TaskPanel from './TaskPanel';
import MembersPanel from './MembersPanel';
import StoragePanel from './StoragePanel';
import MapPanel from './MapPanel';

type Props = { user: User; room: Room; onBack: () => void; onLogout: () => void };

// รวมรายการข้อความแบบไม่ซ้ำ เรียงจากเก่าไปใหม่
function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return current;
  const map = new Map(current.map((m) => [m.id, m]));
  for (const message of incoming) map.set(message.id, message);
  const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...map.values()].sort((a, b) => a.createdAt - b.createdAt || byId(a.id, b.id));
}

export default function RoomView({ user, room, onBack, onLogout }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [showMembers, setShowMembers] = useState(false);
  const [showStorage, setShowStorage] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [roomName, setRoomName] = useState(room.name);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(room.name);
  const [savingName, setSavingName] = useState(false);
  const [view, setView] = useState<'chat' | 'tasks' | 'map'>('chat');
  const [ready, setReady] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const alive = useRef(true);
  const loadingOlderRef = useRef(false);
  const messagesRef = useRef<Message[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // โหลดช่วงล่าสุด (50 ข้อความ) ใช้ตอนเปิดห้องครั้งแรก
  const load = useCallback(async () => {
    try {
      const [m, t] = await Promise.all([api.messages(room.id), api.tasks(room.id)]);
      if (!alive.current) return;
      setMessages(m.messages);
      setHasMore(m.hasMore);
      setTasks(t.tasks);
      setError('');
      setReady(true);
    } catch (e) {
      if (isUnauthorized(e)) return onLogout();
      if (alive.current) setError('การเชื่อมต่อขาดหาย กำลังลองใหม่…');
    }
  }, [room.id, onLogout]);

  // ถามเฉพาะข้อความที่ใหม่กว่าข้อความสุดท้ายที่มีอยู่
  const poll = useCallback(async () => {
    const last = messagesRef.current.at(-1);
    if (!last) {
      await load();
      return;
    }

    try {
      const result = await api.newMessages(room.id, { createdAt: last.createdAt, id: last.id });
      if (!alive.current) return;

      // มีข้อความใหม่เกินหนึ่งรอบ ให้เริ่มโหลดใหม่ทั้งช่วงล่าสุด
      if (result.hasMore) {
        await load();
        return;
      }

      if (result.messages.length > 0 || result.deletedIds.length > 0) {
        const gone = new Set(result.deletedIds);
        setMessages((prev) =>
          mergeMessages(
            prev.filter((m) => !gone.has(m.id)),
            result.messages,
          ),
        );
      }

      const t = await api.tasks(room.id);
      if (alive.current) setTasks(t.tasks);
    } catch (e) {
      if (isUnauthorized(e)) return onLogout();
      if (alive.current) setError('การเชื่อมต่อขาดหาย กำลังลองใหม่…');
    }
  }, [room.id, load, onLogout]);

  // เลื่อนขึ้นดูข้อความเก่า: ขอเพิ่มอีกช่วง
  const loadOlder = useCallback(async () => {
    const first = messagesRef.current[0];
    if (!first || loadingOlderRef.current) return;

    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const result = await api.olderMessages(room.id, { createdAt: first.createdAt, id: first.id });
      if (!alive.current) return;
      setMessages((prev) => mergeMessages(result.messages, prev));
      setHasMore(result.hasMore);
    } catch (e) {
      if (isUnauthorized(e)) return onLogout();
      if (alive.current) setError((e as Error).message);
    } finally {
      loadingOlderRef.current = false;
      if (alive.current) setLoadingOlder(false);
    }
  }, [room.id, onLogout]);

  const loadMembers = useCallback(async () => {
    try {
      const r = await api.room(room.id);
      if (alive.current) setMembers(r.members);
    } catch (e) {
      if (isUnauthorized(e)) onLogout();
      else if (alive.current) setError((e as Error).message);
    }
  }, [room.id, onLogout]);

  useEffect(() => {
    setRoomName(room.name);
    setDraftName(room.name);
    setEditingName(false);
  }, [room.id, room.name]);

  useEffect(() => {
    alive.current = true;
    setReady(false);
    load();
    loadMembers();
    // ถามซ้ำทุก 1.5 วินาที แต่ขอเฉพาะข้อความใหม่ ไม่ดึงทั้งห้อง
    const timer = setInterval(poll, 1500);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [load, loadMembers, poll]);

  async function send(payload: {
    kind: Kind;
    body?: string;
    mediaUrl?: string;
    lat?: number;
    lng?: number;
  }) {
    const message = await api.send(room.id, payload);
    setMessages((prev) => mergeMessages(prev, [message]));
  }

  async function deleteMessage(message: Message) {
    if (!window.confirm('ลบข้อความนี้และไฟล์แนบหรือไม่?')) return;
    try {
      await api.deleteMessage(room.id, message.id);
      setMessages((prev) => prev.filter((m) => m.id !== message.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function addTask(title: string) {
    const task = await api.addTask(room.id, title);
    setTasks((list) => [task, ...list]);
  }

  async function patchTask(id: string, patch: { done?: boolean; pinned?: boolean }) {
    const updated = await api.updateTask(room.id, id, patch);
    setTasks((list) => list.map((t) => (t.id === id ? updated : t)));
  }

  async function removeTask(id: string) {
    await api.deleteTask(room.id, id);
    setTasks((list) => list.filter((t) => t.id !== id));
  }

  async function setRole(userId: string, role: 'admin' | 'member') {
    setBusyId(userId);
    setError('');
    try {
      const result = await api.setRole(room.id, userId, role);
      setMembers(result.members);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function leaveRoom() {
    try {
      await api.leave(room.id);
      onBack();
    } catch (e) {
      setError((e as Error).message);
      setShowMembers(false);
    }
  }

  async function renameRoom() {
    const name = draftName.trim();
    if (!name || name === roomName) {
      setEditingName(false);
      setDraftName(roomName);
      return;
    }
    setSavingName(true);
    setError('');
    try {
      const result = await api.renameRoom(room.id, name);
      setRoomName(result.room.name);
      setDraftName(result.room.name);
      setEditingName(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingName(false);
    }
  }

  function copyCode() {
    navigator.clipboard?.writeText(room.inviteCode).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => setError('คัดลอกรหัสไม่สำเร็จ'),
    );
  }

  return (
    <div className="app">
      <header className="header">
        <button className="icon back" title="กลับไปหน้ารวมห้อง" aria-label="กลับ" onClick={onBack}>
          ‹
        </button>
        <div className="brand">
          <div>
            {editingName ? (
              <div className="stack rename-row">
                <input
                  className="input"
                  value={draftName}
                  maxLength={60}
                  autoFocus
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') renameRoom();
                    if (e.key === 'Escape') {
                      setEditingName(false);
                      setDraftName(roomName);
                    }
                  }}
                />
                <button className="send" disabled={!draftName.trim() || savingName} onClick={renameRoom}>
                  บันทึก
                </button>
                <button
                  className="send ghost"
                  onClick={() => {
                    setEditingName(false);
                    setDraftName(roomName);
                  }}
                >
                  ยกเลิก
                </button>
              </div>
            ) : (
              <h1>
                {roomName}
                {room.isDefault && <span className="room-badge">ห้องกลาง</span>}
              </h1>
            )}
            <p className="muted small">
              {error ? <span className="warn">{error}</span> : ready ? `${members.length} สมาชิก` : 'กำลังโหลด…'}
            </p>
          </div>
        </div>

        {room.ownerId === user.id && !editingName && (
          <button className="members-btn" title="เปลี่ยนชื่อห้อง" onClick={() => setEditingName(true)}>
            ✏️
          </button>
        )}

        <button className="invite" onClick={copyCode} title="คัดลอกรหัสเชิญ">
          รหัสเชิญ <strong>{room.inviteCode}</strong>
          <span className="muted small">{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
        </button>

        <button
          className="members-btn"
          title="ดูรายชื่อสมาชิก"
          onClick={() => {
            setError('');
            setShowMembers(true);
            loadMembers();
          }}
        >
          👥 <span>{members.length}</span>
        </button>

        <button
          className="members-btn"
          title="แผนที่ตำแหน่งที่แชร์ในห้อง"
          aria-label="แผนที่ตำแหน่งที่แชร์ในห้อง"
          onClick={() => setView((v) => (v === 'map' ? 'chat' : 'map'))}
        >
          📍
        </button>

        <nav className="tabs" aria-label="สลับหน้า">
          <button className={view === 'chat' ? 'tab active' : 'tab'} onClick={() => setView('chat')}>
            แชท
          </button>
          <button className={view === 'tasks' ? 'tab active' : 'tab'} onClick={() => setView('tasks')}>
            งาน {tasks.filter((t) => t.pinned && !t.done).length > 0 && <span className="dot" />}
          </button>
          <button className={view === 'map' ? 'tab active' : 'tab'} onClick={() => setView('map')}>
            แผนที่
          </button>
        </nav>

        <button className="chip" onClick={onBack} title="กลับไปหน้ารวมห้อง">
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="chip-name">{user.name}</span>
        </button>
      </header>

      <main className={`main show-${view}`}>
        <section className="chat">
          <MessageList
            messages={messages}
            me={user}
            loading={!ready}
            canDelete={room.ownerId === user.id}
            onDelete={deleteMessage}
            hasMore={hasMore}
            loadingOlder={loadingOlder}
            onLoadOlder={loadOlder}
          />
          <Composer roomId={room.id} author={user.name} onSend={send} onError={setError} />
        </section>

        <TaskPanel tasks={tasks} onAdd={addTask} onPatch={patchTask} onRemove={removeTask} />

        {view === 'map' && <MapPanel roomId={room.id} />}
      </main>

      {showMembers && (
        <MembersPanel
          room={room}
          members={members}
          meId={user.id}
          busyId={busyId}
          error={error}
          onClose={() => setShowMembers(false)}
          onSetRole={setRole}
          onLeave={leaveRoom}
          onOpenStorage={() => {
            setShowMembers(false);
            setShowStorage(true);
          }}
        />
      )}

      {showStorage && <StoragePanel roomId={room.id} onClose={() => setShowStorage(false)} />}
    </div>
  );
}
