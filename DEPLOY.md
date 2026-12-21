# วิธี deploy แบบสั้น

แอปนี้เป็นเซิร์ฟเวอร์ Node.js ตัวเดียว เก็บข้อมูลในโฟลเดอร์ `data/` ใช้ Node.js 24 (มี `node:sqlite` ในตัว) ไม่ต้องใช้ฐานข้อมูลภายนอก

## แบบที่ 1: Node + systemd + Tailscale (แนะนำ)

ไม่ต้องมีโดเมน ไม่ต้องใช้ Docker ไม่ต้องเปิดพอร์ตออกอินเทอร์เน็ต เข้าใช้ได้จากทุกเครื่องใน tailnet เดียวกัน

### บนเซิร์ฟเวอร์ (Ubuntu)

```bash
# 1. ติดตั้ง Node.js 24, git, Tailscale
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs git
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up

# 2. เตรียมผู้ใช้และโฟลเดอร์เก็บข้อมูล
sudo useradd -r -s /usr/sbin/nologin chat
sudo mkdir -p /opt/pinned-chat /var/lib/pinned-chat/data/uploads
sudo chown -R chat:chat /var/lib/pinned-chat

# 3. วางโค้ด
sudo git clone <repo-url> /opt/pinned-chat
cd /opt/pinned-chat
sudo npm ci --no-audit --no-fund
sudo npm run build

# 4. ตั้งค่า
sudo cp .env.example .env
sudo nano .env
```

ใน `.env` ใส่:
```
APP_URL=https://<ชื่อเครื่อง>.<tailnet>.ts.net
HOST=127.0.0.1
```
(ดูชื่อเครื่องได้จาก `tailscale status` ข้อความด้านบนสุด)

```bash
# 5. ติดตั้ง service ให้รันตลอด
sudo cp deploy/chat.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chat

# 6. เปิด HTTPS ของ Tailscale แล้วชี้มาที่แอป
sudo tailscale serve --bg 3001

# 7. ตรวจ
systemctl status chat
tailscale serve status
```

เปิดที่อยู่ `https://<ชื่อเครื่อง>.<tailnet>.ts.net` จากเครื่องที่ติดตั้ง Tailscale แล้วได้เลย

อัปเดตเวอร์ชันใหม่:
```bash
cd /opt/pinned-chat
sudo git pull
sudo npm ci --no-audit --no-fund && sudo npm run build
sudo systemctl restart chat
```

ดู log:
```bash
journalctl -u chat -f
```

### ถ้าไม่ต้องการ HTTPS ของ Tailscale

รันแบบรันเองในหน้าจอ (ปิดหน้าต่างแล้วหยุด):
```bash
npm run build
PORT=3001 npm start
```
แล้วเปิด `http://100.x.x.x:3001` จากเครื่องใน tailnet (ดู IP ด้วย `tailscale ip -4`)
แบบนี้คุกกี้ login จะไม่มีธง `Secure` เพราะเป็น HTTP แต่ข้อมูลยังถูกเข้ารหัสด้วย Tailscale อยู่ดี

## แบบที่ 2: Docker + Caddy (ทางเลือก เมื่อต้องการโดเมนจริง)

```bash
git clone <repo-url> /opt/pinned-chat && cd /opt/pinned-chat
cp .env.example .env && nano .env     # แก้ CHAT_DOMAIN และ APP_URL
docker compose up -d --build          # รันทั้งแอปและ Caddy
```

ใช้ได้ทั้งกับโดเมนจริง (ชี้ DNS มาที่ IP เซิร์ฟเวอร์) และกับ Tailscale:
```bash
docker compose up -d --build app
tailscale serve --bg 3001
```
ข้อมูลอยู่ใน Docker volume ชื่อ `chat-data`
สำรองข้อมูล:
```bash
docker run --rm -v pinned-chat_chat-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/chat-data-$(date +%F).tar.gz -C /data .
```

## ค่าที่ตั้งได้ใน .env
| ชื่อ | ใช้ทำอะไร |
|---|---|
| `APP_URL` | ที่อยู่เต็มของเว็บ ใช้สร้างลิงก์ลืมรหัสผ่านในอีเมล |
| `PORT` | พอร์ตของเซิร์ฟเวอร์ ค่าเริ่มต้น 3001 |
| `HOST` | ค่าเริ่มต้น `0.0.0.0` (รับทุกเครือข่าย) ตั้ง `127.0.0.1` เมื่อเข้าทาง `tailscale serve` เท่านั้น |
| `DATA_DIR` | ที่เก็บฐานข้อมูล `chat.db` (systemd ตั้งเป็น `/var/lib/pinned-chat/data` ให้แล้ว) |
| `UPLOADS_DIR` | ที่เก็บรูปและวิดีโอ (systemd ตั้งเป็น `/var/lib/pinned-chat/data/uploads` ให้แล้ว) |
| `COOKIE_SECURE` | `1` บังคับให้คุกกี้ login มีธง Secure เสมอ, `0` ปิด (ปกติเปิดให้เองเมื่อเข้าทาง HTTPS) |
| `RESEND_API_KEY`, `MAIL_FROM` | ถ้าต้องการส่งอีเมลลืมรหัสผ่านจริง ถ้าไม่ตั้ง ลิงก์จะอยู่แค่ใน log |
| `ROOM_QUOTA_MB` | พื้นที่รวมของไฟล์ในแต่ละห้อง หน่วยเมกะไบต์ ค่าเริ่มต้น 2000, ตั้ง `0` = ไม่จำกัด |
| `BACKUP_EVERY_HOURS` | สำรองฐานข้อมูลอัตโนมัติทุกกี่ชั่วโมง ค่าเริ่มต้น 24 (วันละครั้ง) |
| `BACKUP_KEEP` | เก็บไฟล์สำรองไว้กี่ชุด ค่าเริ่มต้น 7 ชุด เก่ากว่านั้นถูกลบ |

## สำรองข้อมูลอัตโนมัติ
เซิร์ฟเวอร์สำรองฐานข้อมูลเองทันทีที่เริ่มทำงาน และสำรองซ้ำเมื่อชุดล่าสุดเก่ากว่ากำหนด ไฟล์อยู่ที่ `<DATA_DIR>/backups/chat-วัน-เวลา.db`

- สำรองระหว่างใช้งานได้ ไม่ต้องหยุดระบบ
- ไฟล์เก่าเกิน `BACKUP_KEEP` ชุดถูกลบอัตโนมัติ
- เปิดดูได้ในแอปที่ปุ่ม **ดูพื้นที่ใช้งาน** ในหน้าสมาชิกของห้อง (เฉพาะเจ้าของห้องและผู้ดูแล)
- กู้คืน: หยุดเซิร์ฟเวอร์ คัดลอกไฟล์สำรองไปทับ `chat.db` ใน `<DATA_DIR>` แล้วเริ่มเซิร์ฟเวอร์ใหม่
- ไฟล์สำรองอยู่ในเครื่องเดียวกัน ถ้าเครื่องเสียหายทั้งหมดจะหายด้วย ควรคัดลอกออกไปเก็บที่อื่นเป็นครั้งคราว

## พื้นที่ของแต่ละห้อง
แต่ละห้องมีโควตาพื้นที่ของตัวเอง (ค่าเริ่มต้น 2000 MB) เมื่อเต็ม การอัปโหลดใหม่จะถูกปฏิเสธพร้อมบอกให้ลบข้อความเก่า การลบข้อความที่มีรูปหรือวิดีโอจะคืนพื้นที่ทันที

## สำรองข้อมูลเพิ่มเติม (แบบ Node/systemd)

เซิร์ฟเวอร์สำรองฐานข้อมูลให้เองอยู่แล้วใน `/var/lib/pinned-chat/data/backups/` ถ้าต้องการสำเนาไว้นอกเครื่อง ให้คัดลอกโฟลเดอร์ `/var/lib/pinned-chat/data/` ทั้งโฟลเดอร์ (ควรหยุดก่อนด้วย `sudo systemctl stop chat` แล้วค่อยคัดลอก)

## ตรวจหลัง deploy
- เปิดหน้าเว็บแล้วสมัครบัญชีใหม่ได้
- `journalctl -u chat -f` ต้องไม่มี error
- อัปโหลดรูปหนึ่งรูป แล้วสั่ง `sudo systemctl restart chat` ต้องยังเห็นรูปเดิม → ข้อมูลถาวรจริง
