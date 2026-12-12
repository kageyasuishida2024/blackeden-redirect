// 必要な素材（立ち絵・背景・ボイス）の一覧と、ボイス収録台本を書き出す。
//   node tools/assets.js
// 出力:
//   docs/素材リスト.md     … 必要なファイル名と、すでに置いてあるかどうか
//   docs/ボイス台本.csv    … ボイスID・キャラ・台詞・場面（収録・権利者確認用）
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { sceneVoiceId, reactionVoiceId, eventVoiceId, VOICE_DIR, VOICE_EXT } from '../js/ui/voice.js';

const root = new URL('../', import.meta.url).pathname;
const read = (n) => JSON.parse(readFileSync(root + 'data/' + n + '.json', 'utf8'));
const characters = read('characters');
const scenes = read('scenes');
const levels = read('levels').levels;
const backgrounds = read('backgrounds');

const EXPRS = ['normal', 'smile', 'sad', 'angry', 'surprised', 'think'];
const has = (p) => existsSync(root + p);
const mark = (p) => (has(p) ? '✅' : '⬜');

// 使われている表情をキャラ（見た目の持ち主）ごとに集計
const used = {};
const lookOwner = (id) => characters[id]?.portraitOf || id;
const note = (id, expr) => { (used[lookOwner(id)] ||= new Set()).add(expr || 'normal'); };
for (const sc of Object.values(scenes)) for (const l of sc.lines) {
  if (l.show) note(l.show, l.expr);
  if (l.char) note(l.char, l.expr);
}
for (const lv of levels) {
  if (lv.partner) { note(lv.partner, 'normal'); note(lv.partner, 'smile'); note(lv.partner, 'sad'); note(lv.partner, 'surprised'); }
  for (const e of lv.events || []) if (e.say) note(e.say.char, e.say.expr);
}

// ボイス
const voices = [];
const csv = (s) => `"${String(s ?? '').replace(/"/g, '""').replace(/\n/g, ' ')}"`;
for (const [sid, sc] of Object.entries(scenes)) {
  sc.lines.forEach((l, i) => {
    if (l.text == null || !(l.char || l.voice)) return;
    voices.push({ id: sceneVoiceId(sid, i, l), char: l.char, text: l.text, where: `会話「${sc.title || sid}」` });
  });
}
for (const lv of levels) (lv.events || []).forEach((e, i) => {
  if (e.say) voices.push({ id: eventVoiceId(lv.id, i, e.say), char: e.say.char, text: e.say.text, where: `パズル ${lv.id} 中の台詞` });
});
for (const [cid, ch] of Object.entries(characters)) {
  for (const [kind, list] of Object.entries(ch.reactions || {})) {
    list.forEach((t, i) => voices.push({ id: reactionVoiceId(cid, kind, i), char: cid, text: t, where: `パズル中の反応（${kind}）` }));
  }
}

const lines = [];
lines.push('# 素材リスト（自動生成：node tools/assets.js）', '');
lines.push('ご許諾いただいた素材を、下記のファイル名で置くと自動で差し替わります。⬜＝未配置 / ✅＝配置済み', '');
lines.push('## 立ち絵（PNG・背景透過・縦長2:3推奨）', '');
for (const [id, exprs] of Object.entries(used)) {
  const ch = characters[id];
  if (!ch?.art) continue;
  lines.push(`### ${ch.name}（${id}）`);
  for (const e of EXPRS.filter((x) => exprs.has(x))) lines.push(`- ${mark(`${ch.art}_${e}.png`)} \`${ch.art}_${e}.png\``);
  lines.push('');
}
lines.push('※ portraitOf を指定したキャラ（変装・入れ替わりなど）は、見た目の持ち主の立ち絵を使います。', '');
lines.push('## 背景（JPG・横長／スマホ縦画面でも中央が見えるもの）', '');
for (const [id, bg] of Object.entries(backgrounds)) if (bg.image) lines.push(`- ${mark(bg.image)} \`${bg.image}\` … ${bg.name}`);
lines.push('', `## ボイス（${VOICE_DIR}<ボイスID>${VOICE_EXT}）全${voices.length}本`, '');
const done = voices.filter((v) => has(VOICE_DIR + v.id + VOICE_EXT)).length;
lines.push(`配置済み ${done} / ${voices.length}。台詞の一覧は docs/ボイス台本.csv を参照。`, '');

mkdirSync(root + 'docs', { recursive: true });
writeFileSync(root + 'docs/素材リスト.md', lines.join('\n') + '\n');
const rows = [['ボイスID', 'キャラID', 'キャラ名', '台詞', '使われる場面', '配置'].map(csv).join(',')];
for (const v of voices) rows.push([v.id, v.char, characters[v.char]?.name, v.text, v.where, has(VOICE_DIR + v.id + VOICE_EXT) ? '済' : ''].map(csv).join(','));
writeFileSync(root + 'docs/ボイス台本.csv', '﻿' + rows.join('\r\n') + '\r\n');
console.log(`docs/素材リスト.md と docs/ボイス台本.csv を書き出しました（立ち絵 ${Object.keys(used).length}人分・背景・ボイス ${voices.length}本）`);
