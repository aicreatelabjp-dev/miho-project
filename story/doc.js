// 台本と設定の文章を、編集できる部品に分ける、元の文章に戻す
const BEAT = /^- (\d+) \[(日常|AI)\] \[([A-Z, ]+)\] (.+)$/;

export function parse(md) {
  const [head, ...rest] = md.replace(/\r\n/g, "\n").split(/^## /m);
  return { head: head.trim(), sections: rest.map((s) => {
    const at = s.indexOf("\n"), title = (at < 0 ? s : s.slice(0, at)).trim(), body = at < 0 ? "" : s.slice(at + 1).trim();
    if (!title.startsWith("第")) return { title, body };
    const c = { title, aim: "", beats: [] };
    for (const l of body.split("\n")) {
      const m = BEAT.exec(l);
      if (m) c.beats.push({ no: m[1], kind: m[2], cast: m[3].split(",").map((x) => x.trim()), text: m[4] });
      else if (l.startsWith("ねらい:")) c.aim = l.slice(4).trim();
      else if (l.trim()) return { title, body }; // 形が違う章は、そのままの文章で直してもらう
    }
    return c;
  }) };
}

const one = (s) => s.replace(/\s*\n\s*/g, " ").trim();
const line = (b) => `- ${b.no} [${b.kind}] [${b.cast.join(", ")}] ${one(b.text)}`;
export const format = (d) => [d.head, ...d.sections.map((s) => `## ${one(s.title)}\n` +
  (s.beats ? [`ねらい: ${one(s.aim)}`, ...s.beats.map(line)].join("\n") : s.body.trim()))].join("\n\n") + "\n";

export const beats = (d) => d.sections.flatMap((s) => s.beats || []);

export function problems(d) {
  const e = [], seen = new Set();
  for (const s of d.sections) {
    if (!one(s.title)) e.push("見出しが空の所があります。");
    if (s.beats && !one(s.title).startsWith("第")) e.push(`章の名前は「第5章 …」のように「第」で始めてください: ${s.title}`);
    if (!s.beats && s.title.startsWith("第")) e.push(`「${s.title}」に、話の形になっていない行があります。`);
    if (!s.beats && /^## /m.test(s.body)) e.push(`「${s.title}」の中に「## 」で始まる行があります。`);
  }
  for (const b of beats(d)) {
    if (!one(b.text)) e.push(`${b.no}話の内容が空です。`);
    if (!b.cast.length) e.push(`${b.no}話に出る人を1人以上選んでください。`);
    if (seen.has(b.no)) e.push(`${b.no}話が2つあります。`);
    seen.add(b.no);
  }
  return e;
}

// 何が変わったかを短い文にする。履歴とDiscordの知らせに使う
export function summary(a, b) {
  const map = (d) => new Map(beats(d).map((x) => [x.no, line(x)])), x = map(a), y = map(b), out = [];
  const say = (l, w) => l.length && out.push(`${l.join("、")}${w}`);
  say([...y.keys()].filter((k) => x.has(k) && x.get(k) !== y.get(k)).map((k) => k + "話"), "を変更");
  say([...y.keys()].filter((k) => !x.has(k)).map((k) => k + "話"), "を追加");
  say([...x.keys()].filter((k) => !y.has(k)).map((k) => k + "話"), "を削除");
  const keep = (m, n) => [...m.keys()].filter((k) => n.has(k)).join();
  if (keep(x, y) !== keep(y, x)) out.push("話の順番を変更");
  const text = (s) => (s.beats ? s.aim : s.body.trim()), old = new Map(a.sections.map((s) => [one(s.title), text(s)])), now = new Set(b.sections.map((s) => one(s.title)));
  say(b.sections.filter((s) => old.get(one(s.title)) !== text(s)).map((s) => `「${one(s.title)}」`), "を変更");
  say(a.sections.filter((s) => !now.has(one(s.title))).map((s) => `「${one(s.title)}」`), "を削除");
  return out.join("、") || "文章を変更";
}
