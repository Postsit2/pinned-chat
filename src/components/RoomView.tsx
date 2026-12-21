import { useCallback, useEffect, useRef, useState } from 'react';
import type { Kind, Member, Message, Room, Task, User } from '../api';
import { api, isUnauthorized } from '../api';
import MessageList from './MessageList';
import Composer from './Composer';
import TaskPanel from './TaskPanel';
import MembersPanel from './MembersPanel';
import StoragePanel from './StoragePanel';

type Props = { user: User; room: Room; onBack: () => void; onLogout: () => void };

export default function RoomView({ user, room, onBack, onLogout }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [showMembers, setShowMembers] = useState(false);
  const [showStorage, setShowStorage] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState<'chat' | 'tasks'>('chat');
  const [ready, setReady] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const [m, t] = await Promise.all([api.messages(room.id), api.tasks(room.id)]);
      if (!alive.current) return;
      setMessages(m.messages);
      setTasks(t.tasks);
      setError('');
      setReady(true);
    } catch (e) {
      if (isUnauthorized(e)) return onLogout();
      if (alive.current) setError('การเชื่อมต่อขาดหาย กำลังลองใหม่…');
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
    alive.current = true;
    setReady(false);
    load();
    loadMembers();
    const timer = setInterval(load, 1500);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [load, loadMembers]);

  async function send(payload: {
    kind: Kind;
    body?: string;
    mediaUrl?: string;
    lat?: number;
    lng?: number;
  }) {
    await api.send(room.id, payload);
    await load();
  }

  async function deleteMessage(message: Message) {
    if (!window.confirm('ลบข้อความนี้และไฟล์แนบหรือไม่?')) return;
    try {
      await api.deleteMessage(room.id, message.id);
      await load();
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
            <h1>{room.name}</h1>
            <p className="muted small">
              {error ? <span className="warn">{error}</span> : ready ? `${members.length} สมาชิก` : 'กำลังโหลด…'}
            </p>
          </div>
        </div>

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

        <nav className="tabs" aria-label="สลับหน้า">
          <button className={view === 'chat' ? 'tab active' : 'tab'} onClick={() => setView('chat')}>
            แชท
          </button>
          <button className={view === 'tasks' ? 'tab active' : 'tab'} onClick={() => setView('tasks')}>
            งาน {tasks.filter((t) => t.pinned && !t.done).length > 0 && <span className="dot" />}
          </button>
        </nav>

        <button className="chip" onClick={onBack} title="กลับไปหน้ารวมห้อง">
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="chip-name">{user.name}</span>
        </button>
      </header>

      <main className={view === 'chat' ? 'main show-chat' : 'main show-tasks'}>
        <section className="chat">
          <MessageList
            messages={messages}
            me={user}
            loading={!ready}
            canDelete={room.ownerId === user.id}
            onDelete={deleteMessage}
          />
          <Composer roomId={room.id} author={user.name} onSend={send} onError={setError} />
        </section>

        <TaskPanel tasks={tasks} onAdd={addTask} onPatch={patchTask} onRemove={removeTask} />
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
