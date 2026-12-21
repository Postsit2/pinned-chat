import { useRef, useState } from 'react';
import type { Kind } from '../api';
import { api } from '../api';

type Send = (payload: {
  kind: Kind;
  body?: string;
  mediaUrl?: string;
  lat?: number;
  lng?: number;
}) => Promise<void>;

type Props = { roomId: string; author: string; onSend: Send; onError: (msg: string) => void };

export default function Composer({ roomId, author, onSend, onError }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [sharing, setSharing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [accept, setAccept] = useState('image/*');

  async function upload(file: File) {
    if (file.size > 120 * 1024 * 1024) {
      onError('ไฟล์ใหญ่เกิน 120 MB');
      return;
    }
    setBusy(file.type.startsWith('video/') ? 'กำลังอัปโหลดวิดีโอ…' : 'กำลังอัปโหลดรูป…');
    try {
      const result = await api.upload(roomId, file);
      await onSend({ kind: result.kind, mediaUrl: result.url });
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function sendText() {
    const value = text.trim();
    if (!value || busy) return;
    setText('');
    try {
      await onSend({ kind: 'text', body: value });
    } catch (e) {
      setText(value);
      onError((e as Error).message);
    }
  }

  function shareLocation() {
    if (!navigator.geolocation) {
      onError('เบราว์เซอร์นี้แชร์ตำแหน่งไม่ได้');
      return;
    }
    setSharing(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await onSend({ kind: 'location', lat: pos.coords.latitude, lng: pos.coords.longitude });
        } catch (e) {
          onError((e as Error).message);
        } finally {
          setSharing(false);
        }
      },
      () => {
        setSharing(false);
        onError('ไม่ได้รับตำแหน่ง กรุณาอนุญาตการเข้าถึงตำแหน่ง');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <div className="composer">
      {busy && <p className="busy small">{busy}</p>}
      <div className="composer-row">
        <input
          ref={fileRef}
          type="file"
          accept={accept}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) upload(file);
          }}
        />
        <div className="tools">
          <button
            className="icon"
            title="ส่งรูป"
            aria-label="ส่งรูป"
            disabled={!!busy}
            onClick={() => {
              setAccept('image/*');
              setTimeout(() => fileRef.current?.click(), 0);
            }}
          >
            🖼️
          </button>
          <button
            className="icon"
            title="ส่งวิดีโอ"
            aria-label="ส่งวิดีโอ"
            disabled={!!busy}
            onClick={() => {
              setAccept('video/*');
              setTimeout(() => fileRef.current?.click(), 0);
            }}
          >
            🎬
          </button>
          <button
            className="icon"
            title="แชร์ตำแหน่ง"
            aria-label="แชร์ตำแหน่ง"
            disabled={sharing || !!busy}
            onClick={shareLocation}
          >
            {sharing ? '⏳' : '📍'}
          </button>
          <button
            className="icon cam"
            title="ถ่ายรูปหรือวิดีโอ"
            aria-label="ถ่ายรูปหรือวิดีโอ"
            disabled={!!busy}
            onClick={() => camRef.current?.click()}
          >
            📷
          </button>
          <input
            ref={camRef}
            type="file"
            accept="image/*,video/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) upload(file);
            }}
          />
        </div>

        <textarea
          className="input"
          rows={1}
          placeholder={`ข้อความถึงทุกคน ในนาม ${author}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendText();
            }
          }}
        />
        <button className="send" onClick={sendText} disabled={!text.trim() || !!busy}>
          ส่ง
        </button>
      </div>
    </div>
  );
}
