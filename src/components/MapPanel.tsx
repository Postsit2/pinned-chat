import { useCallback, useEffect, useState } from 'react';
import type { LocationPin } from '../api';
import { api } from '../api';

const when = (ms: number) =>
  new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));

// แผนที่พร้อมหมุดหนึ่งจุด (OpenStreetMap ฝังในหน้าเว็บ)
function mapSrc(lat: number, lng: number) {
  const d = 0.004;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d}%2C${lat - d}%2C${lng + d}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lng}`;
}

export default function MapPanel({ roomId }: { roomId: string }) {
  const [pins, setPins] = useState<LocationPin[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.locations(roomId);
      setPins(result.locations);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    setLoading(true);
    setSelectedId('');
    load();
  }, [load]);

  const selected = pins.find((p) => p.id === selectedId) ?? pins[0];

  return (
    <section className="mapview">
      <header className="mapview-head">
        <h2>📍 แผนที่ตำแหน่งที่แชร์</h2>
        <span className="count">{pins.length} หมุด</span>
        <button className="role-btn" onClick={load} title="โหลดรายการหมุดใหม่">
          ↻ โหลดใหม่
        </button>
      </header>

      {error && <p className="warn small">{error}</p>}

      {loading ? (
        <p className="muted small">กำลังโหลด…</p>
      ) : !selected ? (
        error ? null : (
        <div className="empty">
          <h2>ยังไม่มีหมุดในห้องนี้</h2>
          <p className="muted small">กดปุ่ม 📍 ในช่องพิมพ์ข้อความเพื่อแชร์ตำแหน่งของคุณ</p>
        </div>
        )
      ) : (
        <div className="mapview-body">
          <div className="map-col">
            <iframe
              className="map-frame"
              src={mapSrc(selected.lat, selected.lng)}
              title="แผนที่ตำแหน่งที่แชร์"
              loading="lazy"
            />
            <a
              className="map-link"
              href={`https://www.openstreetmap.org/?mlat=${selected.lat}&mlon=${selected.lng}#map=17/${selected.lat}/${selected.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              เปิดหมุดที่เลือกในแผนที่ ↗
            </a>
          </div>

          <ul className="pin-list">
            {pins.map((pin) => (
              <li key={pin.id}>
                <button
                  className={pin.id === selected.id ? 'pin-item active' : 'pin-item'}
                  onClick={() => setSelectedId(pin.id)}
                >
                  <span className="pin-mark">📍</span>
                  <span className="pin-info">
                    <span className="pin-title">{pin.author}</span>
                    <span className="muted small">
                      {when(pin.createdAt)} · {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
