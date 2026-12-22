import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LocationPin } from '../api';
import { api } from '../api';

const when = (ms: number) =>
  new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));

// สร้างเนื้อหาป๊อปอัปเป็นข้อความธรรมดา ไม่ใส่ชื่อผู้ใช้ลงเป็น HTML
// ชื่อที่มีแท็ก HTML จึงแสดงเป็นตัวอักษร ไม่ถูกรันเป็นสคริปต์
function popupBody(pin: LocationPin) {
  const box = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = pin.author;

  const time = document.createElement('div');
  time.textContent = when(pin.createdAt);

  const coords = document.createElement('div');
  coords.textContent = `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}`;

  box.append(name, time, coords);
  return box;
}

// หมุดใช้รูปอิโมจิ จึงไม่ต้องโหลดไฟล์รูปเพิ่ม
const pinIcon = L.divIcon({
  className: 'pin-marker',
  html: '<span>📍</span>',
  iconSize: [26, 26],
  iconAnchor: [13, 25],
  popupAnchor: [0, -22],
});

export default function MapPanel({ roomId }: { roomId: string }) {
  const [pins, setPins] = useState<LocationPin[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mapReady, setMapReady] = useState(0);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef(new Map<string, L.Marker>());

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

  // สร้างแผนที่เมื่อกล่องถูกใส่ลงหน้าเว็บแล้ว (กล่องจะเกิดหลังโหลดหมุดเสร็จ)
  const setBox = useCallback((box: HTMLDivElement | null) => {
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
      markersRef.current.clear();
    }
    if (!box) return;

    const map = L.map(box, { scrollWheelZoom: true }).setView([13.7563, 100.5018], 6);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© ผู้ร่วมสร้างแผนที่ OpenStreetMap',
    }).addTo(map);
    mapRef.current = map;

    // รอให้กล่องได้ขนาดจริงก่อนวาด
    setTimeout(() => map.invalidateSize(), 200);
    setMapReady((n) => n + 1);
  }, []);

  // ใส่หมุดทุกจุด แล้วซูมให้เห็นครบ
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();
    if (pins.length === 0) return;

    const bounds = L.latLngBounds([]);
    for (const pin of pins) {
      const marker = L.marker([pin.lat, pin.lng], { icon: pinIcon, title: pin.author })
        .addTo(map)
        .bindPopup(popupBody(pin));
      marker.on('click', () => setSelectedId(pin.id));
      markersRef.current.set(pin.id, marker);
      bounds.extend([pin.lat, pin.lng]);
    }
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
  }, [pins, mapReady]);

  function select(pin: LocationPin) {
    setSelectedId(pin.id);
    const map = mapRef.current;
    const marker = markersRef.current.get(pin.id);
    if (!map || !marker) return;
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 15));
    marker.openPopup();
  }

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
      ) : !pins.length ? (
        error ? null : (
          <div className="empty">
            <h2>ยังไม่มีหมุดในห้องนี้</h2>
            <p className="muted small">กดปุ่ม 📍 ในช่องพิมพ์ข้อความเพื่อแชร์ตำแหน่งของคุณ</p>
          </div>
        )
      ) : (
        <div className="mapview-body">
          <div className="map-col">
            <div className="map-box" ref={setBox} />
            <p className="muted small">กดหมุดบนแผนที่หรือในรายการเพื่อดูรายละเอียด</p>
          </div>

          <ul className="pin-list">
            {pins.map((pin) => (
              <li key={pin.id}>
                <button
                  className={pin.id === selectedId ? 'pin-item active' : 'pin-item'}
                  onClick={() => select(pin)}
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
