import { useEffect, useState } from 'react';
import type { Room, User } from './api';
import { api } from './api';
import AuthScreen from './components/AuthScreen';
import ResetPassword from './components/ResetPassword';
import Rooms from './components/Rooms';
import RoomView from './components/RoomView';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [room, setRoom] = useState<Room | null>(null);
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.search).get('reset') || '',
  );

  useEffect(() => {
    api
      .me()
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  if (resetToken) {
    return (
      <ResetPassword
        token={resetToken}
        onDone={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setResetToken('');
          setUser(null);
          setRoom(null);
        }}
      />
    );
  }

  if (checking) {
    return (
      <div className="gate">
        <p className="muted">กำลังโหลด…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onDone={(next) => {
          setUser(next);
          setRoom(null);
        }}
      />
    );
  }

  if (!room) {
    return <Rooms user={user} onOpen={setRoom} onLogout={() => setUser(null)} />;
  }

  return (
    <RoomView
      user={user}
      room={room}
      onBack={() => setRoom(null)}
      onLogout={() => {
        setRoom(null);
        setUser(null);
      }}
    />
  );
}
