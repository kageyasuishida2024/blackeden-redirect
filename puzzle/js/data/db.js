// マスターデータ（data/*.json）の読み込みと参照チェック
const FILES = ['characters', 'backgrounds', 'scenes', 'levels', 'story'];

export class DB {
  constructor(base = 'data/') {
    this.base = base;
    this.warnings = [];
  }

  async load() {
    const loaded = await Promise.all(
      FILES.map(async (name) => {
        const res = await fetch(`${this.base}${name}.json`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`${name}.json を読み込めません (${res.status})`);
        try {
          return await res.json();
        } catch (e) {
          throw new Error(`${name}.json の書式エラー: ${e.message}`);
        }
      }),
    );
    this.setData(Object.fromEntries(FILES.map((n, i) => [n, loaded[i]])));
    return this;
  }

  /** テストやエディタから直接データを流し込む用 */
  setData({ characters = {}, backgrounds = {}, scenes = {}, levels = { levels: [] }, story = { chapters: [] } }) {
    // portraitOf: 見た目（立ち絵・色）を別キャラから借りる（例：変装・入れ替わりなど）
    // reactionsOf: パズル中の台詞を別キャラから借りる
    this.characters = {};
    for (const [id, ch] of Object.entries(characters)) {
      const look = ch.portraitOf ? characters[ch.portraitOf] || {} : {};
      const talk = ch.reactionsOf ? characters[ch.reactionsOf] || {} : {};
      this.characters[id] = {
        id,
        art: look.art, color: look.color, sub: look.sub, skin: look.skin, expressions: look.expressions,
        reactions: talk.reactions,
        ...ch,
        ...(ch.portraitOf ? { art: look.art, expressions: look.expressions } : {}),
      };
    }
    this.backgrounds = backgrounds;
    this.scenes = scenes;
    this.levels = Object.fromEntries(levels.levels.map((l) => [l.id, l]));
    this.chapters = story.chapters;
    this.validate();
  }

  character(id) { return this.characters[id] || null; }
  background(id) { return this.backgrounds[id] || null; }
  scene(id) { return this.scenes[id] || null; }
  level(id) { return this.levels[id] || null; }

  /** ストーリー順の全ノード（{chapter, node, index}） */
  allNodes() {
    const out = [];
    for (const ch of this.chapters) ch.nodes.forEach((node, i) => out.push({ chapter: ch, node, index: i }));
    return out;
  }

  /** そのレベルの次に遊べるレベルID */
  nextLevelId(levelId) {
    const list = this.allNodes().filter((n) => n.node.level);
    const i = list.findIndex((n) => n.node.level === levelId);
    return i >= 0 && list[i + 1] ? list[i + 1].node.level : null;
  }

  validate() {
    const w = (msg) => this.warnings.push(msg);
    this.warnings = [];
    const checkScene = (id, where) => { if (id && !this.scenes[id]) w(`${where}: 会話シーン "${id}" が見つかりません`); };
    for (const ch of this.chapters) {
      for (const n of ch.nodes) {
        if (n.level && !this.levels[n.level]) w(`story(${ch.id}): レベル "${n.level}" が見つかりません`);
        checkScene(n.scene, `story(${ch.id})`);
        checkScene(n.pre, `story(${ch.id})`);
        checkScene(n.post, `story(${ch.id})`);
      }
    }
    for (const [id, ch] of Object.entries(this.characters)) {
      if (ch.portraitOf && !this.characters[ch.portraitOf]) w(`character ${id}: portraitOf "${ch.portraitOf}" が見つかりません`);
      if (ch.reactionsOf && !this.characters[ch.reactionsOf]) w(`character ${id}: reactionsOf "${ch.reactionsOf}" が見つかりません`);
    }
    for (const lv of Object.values(this.levels)) {
      if (lv.partner && !this.characters[lv.partner]) w(`level ${lv.id}: パートナー "${lv.partner}" が見つかりません`);
      for (const e of lv.events || []) {
        checkScene(e.scene, `level ${lv.id}`);
        if (e.say && !this.characters[e.say.char]) w(`level ${lv.id}: キャラ "${e.say.char}" が見つかりません`);
      }
      const rows = lv.layout?.length;
      if (lv.jelly && rows && lv.jelly.length !== rows) w(`level ${lv.id}: jelly の行数が layout と違います`);
    }
    for (const [id, sc] of Object.entries(this.scenes)) {
      const labels = new Set(sc.lines.filter((l) => l.label).map((l) => l.label));
      for (const line of sc.lines) {
        const c = line.char || line.show || (line.hide !== 'all' ? line.hide : null);
        if (c && !this.characters[c]) w(`scene ${id}: キャラ "${c}" が見つかりません`);
        if (line.bg && !this.backgrounds[line.bg]) w(`scene ${id}: 背景 "${line.bg}" が見つかりません`);
        const gotos = [line.goto, ...(line.choice || []).map((o) => o.goto)].filter(Boolean);
        for (const g of gotos) if (!labels.has(g)) w(`scene ${id}: ラベル "${g}" が見つかりません`);
      }
    }
    if (this.warnings.length) console.warn('[DB] データの警告:\n' + this.warnings.join('\n'));
  }
}
