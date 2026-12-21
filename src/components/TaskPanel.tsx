import { useState } from 'react';
import type { Task } from '../api';

const time = (ms: number) =>
  new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(ms),
  );

type Props = {
  tasks: Task[];
  onAdd: (title: string) => Promise<void>;
  onPatch: (id: string, patch: { done?: boolean; pinned?: boolean }) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
};

export default function TaskPanel({ tasks, onAdd, onPatch, onRemove }: Props) {
  const [title, setTitle] = useState('');
  const pinned = tasks.filter((t) => t.pinned);
  const others = tasks.filter((t) => !t.pinned);

  async function add() {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    try {
      await onAdd(value);
    } catch {
      setTitle(value);
    }
  }

  const item = (task: Task) => (
    <li key={task.id} className={task.done ? 'task done' : 'task'}>
      <label className="check">
        <input type="checkbox" checked={!!task.done} onChange={() => onPatch(task.id, { done: !task.done })} />
        <span className="task-title">{task.title}</span>
      </label>
      <div className="task-side">
        <button
          className={task.pinned ? 'pin on' : 'pin'}
          title={task.pinned ? 'เลิกปักหมุด' : 'ปักหมุดงานนี้'}
          aria-label={task.pinned ? 'เลิกปักหมุด' : 'ปักหมุดงานนี้'}
          onClick={() => onPatch(task.id, { pinned: !task.pinned })}
        >
          📌
        </button>
        <button className="del" title="ลบงาน" aria-label="ลบงาน" onClick={() => onRemove(task.id)}>
          ✕
        </button>
      </div>
      <span className="task-meta">{task.author} · {time(task.createdAt)}</span>
    </li>
  );

  return (
    <aside className="tasks">
      <div className="tasks-head">
        <h2>งาน</h2>
        <span className="count">{tasks.filter((t) => !t.done).length} ค้างอยู่</span>
      </div>

      <div className="add-task">
        <input
          className="input"
          placeholder="เพิ่มงาน เช่น ส่งรายงานวันศุกร์"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
          maxLength={200}
        />
        <button className="add" onClick={add} disabled={!title.trim()}>
          เพิ่ม
        </button>
      </div>

      <div className="tasks-body">
        <h3>
          ปักหมุด <span className="badge">{pinned.length}</span>
        </h3>
        {pinned.length === 0 ? (
          <p className="muted small">กด 📌 เพื่อปักหมุดงานที่สำคัญ</p>
        ) : (
          <ul className="task-list">{pinned.map(item)}</ul>
        )}

        <h3>งานทั้งหมด</h3>
        {others.length === 0 ? (
          <p className="muted small">ยังไม่มีงาน</p>
        ) : (
          <ul className="task-list">{others.map(item)}</ul>
        )}
      </div>
    </aside>
  );
}
