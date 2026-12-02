// セーブデータ（localStorage）。使えない環境ではメモリのみで動く。
const KEY = 'futsutsuka-proposal-demo.save.v1';

const defaults = () => ({
  version: 1,
  levels: {}, // { [levelId]: { stars, best, clears, plays } }
  seen: {}, // { [sceneId]: true }
  flags: {}, // 会話の選択肢などで立てるフラグ
  settings: { sound: true, textSpeed: 'normal', voice: true, tts: false, voiceVolume: 1 },
});

export class Save {
  constructor() {
    this.data = defaults();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        this.data = { ...defaults(), ...d, settings: { ...defaults().settings, ...(d.settings || {}) } };
      }
    } catch {
      /* 読めなければ初期状態 */
    }
    return this;
  }

  persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* 保存不可の環境 */
    }
  }

  reset() {
    this.data = defaults();
    this.persist();
  }

  // レベル
  level(id) { return this.data.levels[id] || null; }
  isCleared(id) { return (this.data.levels[id]?.clears || 0) > 0; }
  stars(id) { return this.data.levels[id]?.stars || 0; }

  recordPlay(id) {
    const l = (this.data.levels[id] ||= { stars: 0, best: 0, clears: 0, plays: 0 });
    l.plays++;
    this.persist();
  }

  /** @returns {{firstClear:boolean, newBest:boolean}} */
  recordResult(id, { win, score, stars }) {
    const l = (this.data.levels[id] ||= { stars: 0, best: 0, clears: 0, plays: 0 });
    const firstClear = win && !l.clears;
    const newBest = score > l.best;
    if (win) {
      l.clears++;
      l.stars = Math.max(l.stars, stars);
    }
    l.best = Math.max(l.best, score);
    this.persist();
    return { firstClear, newBest };
  }

  totalStars() {
    return Object.values(this.data.levels).reduce((s, l) => s + (l.stars || 0), 0);
  }

  // 会話
  hasSeen(sceneId) { return !!this.data.seen[sceneId]; }
  markSeen(sceneId) { this.data.seen[sceneId] = true; this.persist(); }

  // フラグ
  flag(name) { return this.data.flags[name]; }
  setFlags(obj) { Object.assign(this.data.flags, obj); this.persist(); }

  // 設定
  get settings() { return this.data.settings; }
  setSetting(k, v) { this.data.settings[k] = v; this.persist(); }
}
