// 画面遷移とストーリー進行
import { DB } from './data/db.js';
import { Save } from './data/save.js';
import { Sfx } from './ui/audio.js';
import { DialoguePlayer } from './ui/dialogue.js';
import { Voice } from './ui/voice.js';
import { injectDefs, goalIconSvg, goalLabel } from './ui/pieces.js';
import { portrait } from './ui/portrait.js';
import { openModal } from './ui/modal.js';
import { h, starsText, formatNum } from './ui/dom.js';
import { TitleScreen } from './screens/title.js';
import { MapScreen } from './screens/map.js';
import { PuzzleScreen } from './screens/puzzle.js';

export class App {
  constructor(root) {
    this.root = root;
    this.params = new URLSearchParams(location.search);
    this.debug = this.params.has('debug');
  }

  async boot() {
    try {
      this.db = await new DB().load();
    } catch (e) {
      this.root.innerHTML = `<div class="boot-error"><h2>データを読み込めませんでした</h2><p>${e.message}</p>
        <p class="small">index.html を直接開くと読み込めません。<br>puzzle フォルダで <code>python3 -m http.server</code> を実行し、http://localhost:8000/ を開いてください。</p></div>`;
      throw e;
    }
    this.save = new Save().load();
    this.sfx = new Sfx(this.save.settings);
    this.voice = new Voice(this);
    this.dialogue = new DialoguePlayer(this);
    injectDefs();
    document.addEventListener('pointerdown', () => this.sfx.unlock());
    if (this.debug && this.db.warnings.length) {
      openModal({ title: 'データの警告', body: this.db.warnings.map((w) => h('p.small', {}, w)) });
    }

    // ?level=1-3 で直接レベルを開く / ?scene=prologue で会話だけ再生（制作確認用）
    const lv = this.params.get('level');
    const sc = this.params.get('scene');
    if (lv && this.db.level(lv)) return this.startLevel(lv);
    if (sc && this.db.scene(sc)) {
      this.showTitle();
      await this.dialogue.play(sc);
      return;
    }
    this.showTitle();
  }

  setScreen(screen) {
    this.voice?.stop();
    this.screen?.destroy?.();
    this.root.replaceChildren(screen.el);
    this.screen = screen;
    screen.mounted?.();
  }

  showTitle() { this.setScreen(new TitleScreen(this)); }
  showMap() { this.setScreen(new MapScreen(this)); }

  // ---------- ストーリー進行 ----------
  isNodeDone(node) {
    if (node.level) return this.save.isCleared(node.level);
    if (node.scene) return this.save.hasSeen(node.scene);
    return true;
  }

  /** Map<node, 'done'|'open'|'locked'>。順番に1つずつ解放される */
  nodeStates() {
    const states = new Map();
    let blocked = false;
    for (const { node } of this.db.allNodes()) {
      if (this.isNodeDone(node)) states.set(node, 'done');
      else if (!blocked || this.debug) { states.set(node, 'open'); blocked = true; }
      else states.set(node, 'locked');
    }
    return states;
  }

  async openNode(node) {
    if (node.scene) {
      await this.dialogue.play(node.scene);
      return this.showMap();
    }
    if (node.level) return this.startLevel(node.level, node);
  }

  nodeOfLevel(levelId) {
    return this.db.allNodes().find((n) => n.node.level === levelId)?.node || null;
  }

  async startLevel(levelId, node = this.nodeOfLevel(levelId), { skipIntro = false } = {}) {
    const level = this.db.level(levelId);
    if (!level) return this.showMap();
    if (node?.pre && !this.save.hasSeen(node.pre)) await this.dialogue.play(node.pre);
    if (!skipIntro && !(await this.levelIntro(level))) return this.showMap();
    this.setScreen(new PuzzleScreen(this, level, (result, action) => this.afterLevel(level, node, result, action)));
  }

  async afterLevel(level, node, result, action) {
    if (result.win && result.firstClear && node?.post) await this.dialogue.play(node.post);
    if (action === 'retry') return this.startLevel(level.id, node, { skipIntro: true });
    if (action === 'next') {
      // 次の未完了ノード（会話のみのノードなら再生してマップへ）
      const states = this.nodeStates();
      const all = this.db.allNodes().map((n) => n.node);
      const idx = all.indexOf(node);
      const next = idx < 0 ? null : all.slice(idx + 1).find((n) => states.get(n) !== 'locked');
      if (next) return this.openNode(next);
    }
    this.showMap();
  }

  levelIntro(level) {
    const partner = this.db.character(level.partner);
    const best = this.save.level(level.id);
    return openModal({
      title: `レベル ${level.id}`,
      className: 'intro',
      body: [
        h('div.intro-name', {}, level.name || ''),
        partner ? h('div.intro-partner', {}, h('div.intro-face', {}, portrait(partner, 'smile')), h('div.intro-line', {}, level.intro || 'がんばろう！')) : null,
        h('div.intro-goals', {}, (level.goals?.length ? level.goals : [{ type: 'score' }]).map((g) =>
          h('div.intro-goal', {},
            h('span.goal-icon', { html: goalIconSvg(g) }),
            h('span', {}, goalLabel(g)),
            h('b', {}, g.type === 'score' ? formatNum(g.count ?? level.stars?.[0] ?? 0) : g.count ? `×${g.count}` : '')))),
        h('div.intro-meta', {}, h('span', {}, `手数 ${level.moves ?? 20}`), best ? h('span', {}, `ベスト ${formatNum(best.best)} ${starsText(best.stars)}`) : null),
      ],
      buttons: [
        { label: 'もどる', value: false },
        { label: 'スタート', value: true, primary: true },
      ],
    });
  }
}
