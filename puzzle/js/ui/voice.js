// キャラクターボイス
//
// 収録音声を assets/voice/<ボイスID>.mp3 に置くと自動で再生される。
// ボイスIDの決まり方:
//   会話シーン   … 行に "voice" があればそれ、無ければ <シーンID>_<行番号3桁>   例: prologue_007
//   パズル中台詞 … <キャラID>_<種類>_<番号>                                   例: violetta_great_1
//   レベル内台詞 … say に "voice" があればそれ、無ければ <レベルID>_ev<番号>   例: 1-6_ev0
// node tools/assets.js で、必要なボイスID・台詞の一覧（収録台本）を出力できる。
//
// 音声ファイルが無いときは、設定「仮ボイス（読み上げ）」がONならブラウザの音声合成で代読する。
export const VOICE_DIR = 'assets/voice/';
export const VOICE_EXT = '.mp3';

export function sceneVoiceId(sceneId, index, line) {
  return line.voice || `${sceneId}_${String(index).padStart(3, '0')}`;
}
export function reactionVoiceId(charId, kind, index) {
  return `${charId}_${kind}_${index + 1}`;
}
export function eventVoiceId(levelId, index, say) {
  return say.voice || `${levelId}_ev${index}`;
}

export class Voice {
  constructor(app) {
    this.app = app;
    this.audio = null;
    this.missing = new Set();
    this.token = 0;
  }

  get settings() {
    return this.app.save.settings;
  }

  stop() {
    this.token++;
    if (this.audio) {
      this.audio.pause();
      this.audio = null;
    }
    try { window.speechSynthesis?.cancel(); } catch { /* 無視 */ }
  }

  /** ボイスIDの音声を再生（無ければ仮ボイス） */
  play(id, text, charId) {
    this.stop();
    if (!this.settings.voice) return;
    const token = this.token;
    const fallback = () => {
      if (token === this.token) this.tts(text, charId);
    };
    if (!id || this.missing.has(id)) return fallback();
    const a = new Audio(VOICE_DIR + id + VOICE_EXT);
    a.volume = this.settings.voiceVolume ?? 1;
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      this.missing.add(id);
      fallback();
    };
    a.addEventListener('error', fail);
    a.play().catch((e) => {
      // 自動再生ブロックは「ファイルが無い」のとは別なので記録しない
      if (e?.name === 'NotAllowedError') return;
      fail();
    });
    this.audio = a;
  }

  tts(text, charId) {
    if (!this.settings.tts || !text || !window.speechSynthesis) return;
    const ch = this.app.db.character(charId);
    const u = new SpeechSynthesisUtterance(text.replace(/[「」『』…―]/g, ' '));
    u.lang = 'ja-JP';
    u.pitch = ch?.ttsPitch ?? 1;
    u.rate = 1.1;
    u.volume = this.settings.voiceVolume ?? 1;
    window.speechSynthesis.speak(u);
  }
}
