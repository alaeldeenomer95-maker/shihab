// Lesson Recorder: captures whiteboard canvas (30fps) + microphone audio into .webm
export class LessonRecorder {
  constructor(canvas, { onTick, onStateChange }) {
    this.canvas = canvas;
    this.onTick = onTick;
    this.onStateChange = onStateChange;
    this.recorder = null;
    this.chunks = [];
    this.audioStream = null;
    this.timer = null;
    this.elapsedMs = 0;
    this.lastTick = 0;
    this.state = 'idle'; // idle | recording | paused
  }

  async start() {
    if (this.state !== 'idle') return;
    const videoStream = this.canvas.captureStream(30);
    let combinedTracks = [...videoStream.getVideoTracks()];
    let hasAudio = false;

    try {
      this.audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      combinedTracks = combinedTracks.concat(this.audioStream.getAudioTracks());
      hasAudio = true;
    } catch {
      // Fallback gracefully to silent canvas recording if microphone is unavailable/denied
      this.audioStream = null;
    }

    const stream = new MediaStream(combinedTracks);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : 'video/webm';

    this.chunks = [];
    this.recorder = new MediaRecorder(stream, { mimeType });
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      a.href = url;
      a.download = `shihab-lesson-${stamp}.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      this._cleanup();
    };

    this.recorder.start(1000);
    this.elapsedMs = 0;
    this.lastTick = Date.now();
    this.state = 'recording';
    this.onStateChange?.('recording', { hasAudio });
    this.timer = setInterval(() => {
      if (this.state === 'recording') {
        const now = Date.now();
        this.elapsedMs += now - this.lastTick;
        this.lastTick = now;
        this.onTick?.(this._formatTime(this.elapsedMs));
      }
    }, 300);
  }

  togglePause() {
    if (!this.recorder) return;
    if (this.state === 'recording') {
      this.recorder.pause();
      this.state = 'paused';
      this.onStateChange?.('paused');
    } else if (this.state === 'paused') {
      this.recorder.resume();
      this.lastTick = Date.now();
      this.state = 'recording';
      this.onStateChange?.('recording');
    }
  }

  stop() {
    if (this.recorder && this.state !== 'idle') {
      this.recorder.stop();
    }
  }

  _cleanup() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.audioStream) {
      this.audioStream.getTracks().forEach(t => t.stop());
      this.audioStream = null;
    }
    this.recorder = null;
    this.state = 'idle';
    this.onStateChange?.('idle');
    this.onTick?.('00:00');
  }

  _formatTime(ms) {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }
}
