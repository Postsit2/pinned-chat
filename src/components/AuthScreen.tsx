import { useState } from 'react';
import type { User } from '../api';
import { api } from '../api';

type Props = { onDone: (user: User) => void };
type Mode = 'login' | 'register' | 'forgot';

export default function AuthScreen({ onDone }: Props) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  function switchMode(next: Mode) {
    setMode(next);
    setError('');
    setNotice('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');

    try {
      if (mode === 'forgot') {
        await api.forgot(email.trim());
        setNotice('ถ้าอีเมลนี้มีบัญชี เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว (ใช้ได้ 30 นาที)');
        return;
      }

      const result =
        mode === 'login'
          ? await api.login(email.trim(), password)
          : await api.register(email.trim(), name.trim(), password);
      onDone(result.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'login' ? 'เข้าสู่ระบบ' : mode === 'register' ? 'สมัครสมาชิก' : 'ลืมรหัสผ่าน';

  return (
    <div className="gate">
      <form className="gate-card" onSubmit={submit}>
        <span className="brand-mark big">💬</span>
        <h1>{title}</h1>
        <p className="muted">
          {mode === 'forgot'
            ? 'ใส่รหัสอีเมลของคุณ เราจะส่งลิงก์ตั้งรหัสผ่านใหม่ให้'
            : 'เข้าสู่ระบบเพื่อดูห้องแชทและงานของคุณ'}
        </p>

        {mode !== 'forgot' && (
          <div className="switch">
            <button
              type="button"
              className={mode === 'login' ? 'segment active' : 'segment'}
              onClick={() => switchMode('login')}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'segment active' : 'segment'}
              onClick={() => switchMode('register')}
            >
              สมัครใหม่
            </button>
          </div>
        )}

        {mode === 'register' && (
          <label className="field">
            <span>ชื่อที่แสดง</span>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="เช่น สมชาย"
              maxLength={40}
              autoComplete="nickname"
            />
          </label>
        )}

        <label className="field">
          <span>อีเมล</span>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </label>

        {mode !== 'forgot' && (
          <label className="field">
            <span>รหัสผ่าน</span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'อย่างน้อย 6 ตัวอักษร' : 'รหัสผ่าน'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </label>
        )}

        {error && <p className="warn small">{error}</p>}
        {notice && <p className="notice small">{notice}</p>}

        <button
          className="send wide"
          type="submit"
          disabled={busy || !email.trim() || (mode !== 'forgot' && !password)}
        >
          {busy
            ? 'กำลังทำงาน…'
            : mode === 'login'
              ? 'เข้าสู่ระบบ'
              : mode === 'register'
                ? 'สมัครและเข้าใช้งาน'
                : 'ส่งลิงก์ตั้งรหัสผ่านใหม่'}
        </button>

        {mode === 'forgot' ? (
          <button type="button" className="link-btn" onClick={() => switchMode('login')}>
            กลับไปหน้าเข้าสู่ระบบ
          </button>
        ) : (
          <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>
            ลืมรหัสผ่าน?
          </button>
        )}
      </form>
    </div>
  );
}
