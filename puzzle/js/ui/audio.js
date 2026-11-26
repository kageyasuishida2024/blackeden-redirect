// 効果音（WebAudio で生成。音声ファイル不要）
// 後で音源を用意したら play() の中で AudioBuffer を鳴らすよう差し替える。
export class Sfx {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
  }

  get enabled() {
    return this.settings.sound;
  }

  unlock() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      this.ctx = null;
    }
  }

  tone(freq, dur = 0.1, type = 'sine', vol = 0.15, delay = 0, slide = 0) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  play(name, n = 1) {
    if (!this.enabled || !this.ctx) return;
    switch (name) {
      case 'tap': this.tone(660, 0.05, 'triangle', 0.08); break;
      case 'swap': this.tone(420, 0.08, 'triangle', 0.08, 0, 1.4); break;
      case 'invalid': this.tone(220, 0.12, 'square', 0.05); this.tone(180, 0.14, 'square', 0.05, 0.08); break;
      case 'pop': {
        const base = 520 * Math.pow(1.122, Math.min(n - 1, 12));
        this.tone(base, 0.12, 'sine', 0.14, 0, 1.5);
        break;
      }
      case 'special': this.tone(880, 0.18, 'triangle', 0.12, 0, 1.5); this.tone(1320, 0.2, 'sine', 0.08, 0.06); break;
      case 'beam': this.tone(1400, 0.25, 'sawtooth', 0.05, 0, 0.3); break;
      case 'blast': this.tone(160, 0.3, 'square', 0.08, 0, 0.4); break;
      case 'rainbow': [0, 1, 2, 3, 4].forEach((i) => this.tone(700 + i * 180, 0.15, 'sine', 0.08, i * 0.05)); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.12, i * 0.12)); break;
      case 'lose': [392, 330, 262].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.1, i * 0.16)); break;
      case 'text': this.tone(900 + Math.random() * 80, 0.025, 'square', 0.015); break;
      case 'star': this.tone(1046 + n * 200, 0.2, 'triangle', 0.12); break;
    }
  }
}
