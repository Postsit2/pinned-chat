import { useState } from 'react';
import { api } from '../api';

type Props = { token: string; onDone: () => void };

export default function ResetPassword({ token, onDone }: Props) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < 6) return setError('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
    if (password !== confirm) return setError('รหัสผ่านทั้งสองช่องไม่ตรงกัน');

    setBusy(true);
    setError('');
    try {
      await api.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gate">
      <form className="gate-card" onSubmit={submit}>
        <span className="brand-mark big">🔑</span>
        <h1>ตั้งรหัสผ่านใหม่</h1>

        {done ? (
          <>
            <p className="muted">เปลี่ยนรหัสผ่านเรียบร้อยแล้ว อุปกรณ์อื่นถูกออกจากระบบให้ด้วย</p>
            <button className="send wide" type="button" onClick={onDone}>
              ไปหน้าเข้าสู่ระบบ
            </button>
          </>
        ) : (
          <>
            <p className="muted">ตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ</p>

            <label className="field">
              <span>รหัสผ่านใหม่</span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="อย่างน้อย 6 ตัวอักษร"
                autoComplete="new-password"
                autoFocus
                required
              />
            </label>

            <label className="field">
              <span>พิมพ์รหัสผ่านใหม่อีกครั้ง</span>
              <input
                className="input"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="พิมพ์อีกครั้ง"
                autoComplete="new-password"
                required
              />
            </label>

            {error && <p className="warn small">{error}</p>}

            <button className="send wide" type="submit" disabled={busy || !password || !confirm}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกรหัสผ่านใหม่'}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
