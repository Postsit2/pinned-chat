import type { Member, Room } from '../api';

const ROLE_LABEL: Record<Member['role'], string> = {
  owner: 'เจ้าของห้อง',
  admin: 'ผู้ดูแล',
  member: 'สมาชิก',
};

type Props = {
  room: Room;
  members: Member[];
  meId: string;
  busyId: string;
  error?: string;
  onClose: () => void;
  onSetRole: (userId: string, role: 'admin' | 'member') => void;
  onLeave: () => void;
  onOpenStorage: () => void;
};

export default function MembersPanel({
  room,
  members,
  meId,
  busyId,
  error,
  onClose,
  onSetRole,
  onLeave,
  onOpenStorage,
}: Props) {
  const isOwner = room.ownerId === meId;
  const myRole = members.find((m) => m.id === meId)?.role;
  const canManage = isOwner || myRole === 'admin';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>สมาชิกในห้อง</h2>
          <button className="modal-close" onClick={onClose} aria-label="ปิด">
            ✕
          </button>
        </header>

        <ul className="member-list">
          {members.map((m) => (
            <li key={m.id} className="member">
              <span className="avatar">{m.name.slice(0, 1).toUpperCase()}</span>
              <span className="member-info">
                <span className="member-name">
                  {m.name}
                  {m.id === meId && <span className="muted small"> (คุณ)</span>}
                </span>
                <span className={`role role-${m.role}`}>{ROLE_LABEL[m.role]}</span>
              </span>

              {isOwner && m.role !== 'owner' && (
                <button
                  className="role-btn"
                  disabled={busyId === m.id}
                  onClick={() => onSetRole(m.id, m.role === 'admin' ? 'member' : 'admin')}
                >
                  {m.role === 'admin' ? 'ถอดผู้ดูแล' : 'ตั้งเป็นผู้ดูแล'}
                </button>
              )}
            </li>
          ))}
        </ul>

        {error && <p className="warn small">{error}</p>}

        {canManage && (
          <button className="storage-btn" onClick={onOpenStorage}>
            💾 ดูพื้นที่ใช้งาน
          </button>
        )}

        {isOwner ? (
          <p className="muted small">คุณเป็นเจ้าของห้อง จึงออกจากห้องไม่ได้ แต่ตั้งสมาชิกเป็นผู้ดูแลได้</p>
        ) : (
          <button className="send wide danger" onClick={onLeave}>
            ออกจากห้อง
          </button>
        )}
      </section>
    </div>
  );
}
