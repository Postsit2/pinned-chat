export type Kind = 'text' | 'image' | 'video' | 'location';

export type User = { id: string; name: string; email: string };

export type Room = {
  id: string;
  name: string;
  inviteCode: string;
  ownerId: string;
  createdAt: number;
  memberCount?: number;
  // true = ห้องกลางที่ทุกคนเข้าได้
  isDefault?: boolean;
  // ใช้ในรายการห้องทั้งหมด: true = ผู้ใช้คนนี้อยู่แล้ว
  joined?: boolean;
};

export type Member = { id: string; name: string; role: 'owner' | 'admin' | 'member' };

export type Message = {
  id: string;
  roomId: string;
  userId: string;
  author: string;
  kind: Kind;
  body: string | null;
  mediaUrl: string | null;
  lat: number | null;
  lng: number | null;
  createdAt: number;
};

// หมุดตำแหน่งที่ถูกแชร์ในห้อง (ใช้ในหน้าแผนที่)
export type LocationPin = {
  id: string;
  userId: string;
  author: string;
  lat: number;
  lng: number;
  createdAt: number;
};

export type MessagePage = { messages: Message[]; hasMore: boolean; deletedIds?: string[] };

// ตัวชี้ตำแหน่งสำหรับขอข้อความช่วงถัดไป (เวลาและรหัสของข้อความสุดท้ายที่เห็น)
export type Cursor = { createdAt: number; id: string };

export type BackupFile = { name: string; bytes: number; createdAt: number };

export type StorageInfo = {
  room: { name: string; bytes: number; files: number };
  quotaBytes: number;
  percent: number;
  uploads: { bytes: number; files: number };
  databaseBytes: number;
  maxFileBytes: number;
  freeDiskBytes: number | null;
  backups: BackupFile[];
  backupKeep: number;
};

export type Task = {
  id: string;
  roomId: string;
  userId: string;
  title: string;
  author: string;
  done: number;
  pinned: number;
  createdAt: number;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const isUnauthorized = (e: unknown) => e instanceof ApiError && e.status === 401;

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError((data as { error?: string }).error || 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', res.status);
  }
  return res.json() as Promise<T>;
}

const post = <T>(url: string, body?: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  }).then((r) => json<T>(r));

export const api = {
  me: () => fetch('/api/me').then((r) => json<{ user: User }>(r)),

  register: (email: string, name: string, password: string) =>
    post<{ user: User }>('/api/auth/register', { email, name, password }),

  login: (email: string, password: string) => post<{ user: User }>('/api/auth/login', { email, password }),

  logout: () => post<{ ok: true }>('/api/auth/logout'),

  forgot: (email: string) => post<{ ok: true; mailSent: boolean }>('/api/auth/forgot', { email }),

  resetPassword: (token: string, password: string) => post<{ ok: true }>('/api/auth/reset', { token, password }),

  rooms: () => fetch('/api/rooms').then((r) => json<{ rooms: Room[] }>(r)),

  createRoom: (name: string) => post<{ room: Room }>('/api/rooms', { name }),

  joinRoom: (code: string) => post<{ room: Room }>('/api/rooms/join', { code }),

  // ห้องทั้งหมดในระบบ พร้อมบอกว่าอยู่แล้วหรือยัง
  allRooms: () => fetch('/api/rooms/all').then((r) => json<{ rooms: Room[] }>(r)),

  joinRoomById: (roomId: string) => post<{ room: Room }>(`/api/rooms/${roomId}/join`),

  renameRoom: (roomId: string, name: string) =>
    fetch(`/api/rooms/${roomId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    }).then((r) => json<{ room: Room }>(r)),

  room: (roomId: string) => fetch(`/api/rooms/${roomId}`).then((r) => json<{ room: Room; members: Member[] }>(r)),

  setRole: (roomId: string, userId: string, role: 'admin' | 'member') =>
    fetch(`/api/rooms/${roomId}/members/${userId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role }),
    }).then((r) => json<{ members: Member[] }>(r)),

  leave: (roomId: string) => post<{ ok: true }>(`/api/rooms/${roomId}/leave`),

  storage: (roomId: string) => fetch(`/api/rooms/${roomId}/storage`).then((r) => json<StorageInfo>(r)),

  messages: (roomId: string) => fetch(`/api/rooms/${roomId}/messages`).then((r) => json<MessagePage>(r)),

  olderMessages: (roomId: string, cursor: Cursor) =>
    fetch(
      `/api/rooms/${roomId}/messages?before=${cursor.createdAt}&beforeId=${encodeURIComponent(cursor.id)}`,
    ).then((r) => json<MessagePage>(r)),

  newMessages: (roomId: string, cursor: Cursor) =>
    fetch(
      `/api/rooms/${roomId}/messages?after=${cursor.createdAt}&afterId=${encodeURIComponent(cursor.id)}`,
    ).then((r) => json<MessagePage & { deletedIds: string[] }>(r)),

  locations: (roomId: string) =>
    fetch(`/api/rooms/${roomId}/locations`).then((r) => json<{ locations: LocationPin[] }>(r)),

  send: (roomId: string, payload: { kind: Kind; body?: string; mediaUrl?: string; lat?: number; lng?: number }) =>
    post<Message>(`/api/rooms/${roomId}/messages`, payload),

  deleteMessage: (roomId: string, id: string) =>
    fetch(`/api/rooms/${roomId}/messages/${id}`, { method: 'DELETE' }).then((r) => json(r)),

  upload: (roomId: string, file: File) =>
    fetch(`/api/rooms/${roomId}/upload`, {
      method: 'POST',
      headers: { 'content-type': file.type },
      body: file,
    }).then((r) => json<{ url: string; kind: 'image' | 'video' }>(r)),

  tasks: (roomId: string) =>
    fetch(`/api/rooms/${roomId}/tasks`).then((r) => json<{ tasks: Task[] }>(r)),

  addTask: (roomId: string, title: string) => post<Task>(`/api/rooms/${roomId}/tasks`, { title }),

  updateTask: (roomId: string, id: string, patch: { done?: boolean; pinned?: boolean }) =>
    fetch(`/api/rooms/${roomId}/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    }).then((r) => json<Task>(r)),

  deleteTask: (roomId: string, id: string) =>
    fetch(`/api/rooms/${roomId}/tasks/${id}`, { method: 'DELETE' }).then((r) => json(r)),
};
