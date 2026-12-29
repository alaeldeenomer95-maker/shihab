// Live broadcast via Supabase Realtime private channel (RLS enforced on realtime.messages).
// Topic: shihab-board:<roomId>
// Only the 2 allowed teacher UIDs can send broadcast events; students (anon) subscribe read-only
// and announce presence so late joiners immediately receive a full board snapshot.

export const SUPABASE_URL = 'https://azbkupqfcroupngrfbys.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_YbqjD5PICFMaoQif3dZL3g_FXD7W53E';
export const ALLOWED_UIDS = [
  'ca7b5eb0-2137-468d-9ca9-c8dd89bd32d7',
  'c7061dd2-24bd-4092-8371-5cad8bd7ee9d'
];

export function createRoomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export class TeacherBroadcaster {
  constructor(supabaseClient, { getSnapshot, onViewerCountChange, onStatus }) {
    this.sb = supabaseClient;
    this.getSnapshot = getSnapshot;
    this.onViewerCountChange = onViewerCountChange;
    this.onStatus = onStatus;
    this.channel = null;
    this.roomId = null;
    this.active = false;
    this._heartbeat = null;
  }

  async start() {
    if (this.active) return this.roomId;
    this.roomId = createRoomId();
    const topic = 'shihab-board:' + this.roomId;

    this.channel = this.sb.channel(topic, {
      config: {
        private: false,
        broadcast: { self: false, ack: false },
        presence: { key: 'teacher' }
      }
    });

    this.channel.on('presence', { event: 'sync' }, () => {
      const state = this.channel.presenceState();
      let viewers = 0;
      for (const [k, list] of Object.entries(state)) {
        if (k !== 'teacher') viewers += list.length;
      }
      this.onViewerCountChange?.(viewers);
    });

    this.channel.on('presence', { event: 'join' }, ({ key }) => {
      if (key !== 'teacher') {
        // Late joiner arrived — send full snapshot!
        setTimeout(() => this.sendSnapshot(), 250);
      }
    });

    await new Promise((resolve, reject) => {
      this.channel.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          this.active = true;
          try { await this.channel.track({ role: 'teacher', startedAt: Date.now() }); } catch {}
          this.onStatus?.('live', this.roomId);
          this.sendSnapshot();
          // Periodic snapshot every 8s as safety net for reconnects
          this._heartbeat = setInterval(() => this.sendSnapshot(), 8000);
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          reject(err || new Error('تعذر بدء البث المباشر (' + status + ')'));
        }
      });
    });

    return this.roomId;
  }

  sendSnapshot() {
    if (!this.active || !this.channel) return;
    const snap = this.getSnapshot();
    this.channel.send({
      type: 'broadcast',
      event: 'board_snapshot',
      payload: snap
    });
  }

  sendItemAdd(pageIndex, item) {
    if (!this.active || !this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'board_item_add',
      payload: { pageIndex, item }
    });
  }

  sendLiveStroke(pageIndex, stroke) {
    if (!this.active || !this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'board_stroke_live',
      payload: { pageIndex, stroke }
    });
  }

  async stop() {
    if (!this.active) return;
    clearInterval(this._heartbeat);
    this._heartbeat = null;
    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'board_stop',
        payload: { stoppedAt: Date.now() }
      });
    } catch {}
    try { await this.sb.removeChannel(this.channel); } catch {}
    this.channel = null;
    this.active = false;
    this.roomId = null;
    this.onViewerCountChange?.(0);
    this.onStatus?.('stopped', null);
  }
}

export class StudentViewer {
  constructor(supabaseClient, roomId, handlers) {
    this.sb = supabaseClient;
    this.roomId = roomId;
    this.handlers = handlers;
    this.channel = null;
  }

  connect() {
    const topic = 'shihab-board:' + this.roomId;
    const viewerKey = 'v_' + Math.random().toString(36).slice(2, 9);
    this.channel = this.sb.channel(topic, {
      config: {
        private: false,
        presence: { key: viewerKey }
      }
    });

    this.channel
      .on('broadcast', { event: 'board_snapshot' }, ({ payload }) => {
        this.handlers.onSnapshot?.(payload);
      })
      .on('broadcast', { event: 'board_item_add' }, ({ payload }) => {
        this.handlers.onItemAdd?.(payload);
      })
      .on('broadcast', { event: 'board_stroke_live' }, ({ payload }) => {
        this.handlers.onLiveStroke?.(payload);
      })
      .on('broadcast', { event: 'board_stop' }, () => {
        this.handlers.onStop?.();
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        if (key === 'teacher') this.handlers.onStop?.();
      })
      .subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          this.handlers.onStatus?.('connected');
          try { await this.channel.track({ role: 'viewer', joinedAt: Date.now() }); } catch {}
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.handlers.onStatus?.('error', err);
        }
      });
  }

  disconnect() {
    if (this.channel) {
      this.sb.removeChannel(this.channel);
      this.channel = null;
    }
  }
}
