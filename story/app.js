import { parse, format, beats, problems, summary } from "./doc.js";

const FILES = { story: "story.md", character: "character.md" };
const NAMES = { MIHO: "MIHO", REINA: "レイナ", YUI: "ユイ", KAORI: "カオリ", SAKI: "サキ" };
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const un64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0));
const to64 = (s) => { let b = ""; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };

let key, token, tab = "story", status = {};
const docs = {}; // { sha, base: 保存済みの文章, doc: 編集中 }

// パスワードで、保存用の鍵を開ける
async function unlock(password) {
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  const k = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: un64(key.salt), iterations: key.iterations }, raw, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(key.iv) }, k, un64(key.data))); }
  catch { throw new Error("パスワードが違います。"); }
}

async function api(path, opt = {}) {
  let r;
  try { r = await fetch(`${key.api || "https://api.github.com"}/repos/${key.repo}/${path}`, { cache: "no-store", ...opt, headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}` } }); }
  catch { throw new Error("通信できませんでした。電波を確かめて、もう一度お願いします。"); }
  if (r.ok) return r.json();
  const why = { 401: "保存用の鍵の期限が切れています。管理者に作り直しを頼んでください。", 403: "GitHubに断られました。少し待ってからもう一度お願いします。" };
  throw Object.assign(new Error(why[r.status] || `GitHubのエラー(${r.status})`), { status: r.status });
}
async function read(file, ref) {
  const r = await api(`contents/${file}${ref ? `?ref=${ref}` : ""}`);
  return { sha: r.sha, text: new TextDecoder().decode(un64(r.content)).replace(/\r\n/g, "\n") };
}
async function load(name) {
  const r = await read(FILES[name]);
  docs[name] = { sha: r.sha, base: format(parse(r.text)), doc: parse(r.text) };
}

const dirty = (n = tab) => docs[n] && format(docs[n].doc) !== docs[n].base;
const memo = (n) => `miho-story:${n}`;
let timer;
function changed() {
  $("bar").hidden = !dirty();
  clearTimeout(timer);
  timer = setTimeout(keep, 300);
}
// タブが読み直されても、書きかけを失わない
function keep() {
  for (const n of Object.keys(FILES)) {
    if (dirty(n)) sessionStorage.setItem(memo(n), JSON.stringify({ sha: docs[n].sha, base: docs[n].base, doc: docs[n].doc }));
    else sessionStorage.removeItem(memo(n));
  }
}
let gone;
function tell(text, bad) { clearTimeout(gone); if (text && !bad) gone = setTimeout(() => tell(""), 5000); $("msg").textContent = text; $("msg").className = bad ? "bad" : ""; $("msg").hidden = !text; }

const grow = (t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; };
function area(label, value, set, disabled) {
  const t = el("textarea", { value, disabled, rows: 2 });
  t.setAttribute("aria-label", label);
  t.oninput = () => { set(t.value); grow(t); changed(); };
  return t;
}
function input(label, value, set) {
  const i = el("input", { value });
  i.setAttribute("aria-label", label);
  i.oninput = () => { set(i.value); changed(); };
  return i;
}
const button = (text, onclick, props = {}) => el("button", { type: "button", textContent: text, onclick, ...props });
const redraw = (focus) => { draw(); changed(); if (focus) document.getElementById(focus)?.scrollIntoView({ block: "center" }); };

function card(d, s, i) {
  const b = s.beats[i], state = status[b.no], lock = !!state, chapters = d.sections.filter((x) => x.beats), c = chapters.indexOf(s);
  const move = (by) => { // 章の端まで来たら、となりの章へ移す
    const to = i + by;
    if (to >= 0 && to < s.beats.length) { s.beats.splice(i, 1); s.beats.splice(to, 0, b); }
    else { const next = chapters[c + by]; s.beats.splice(i, 1); by < 0 ? next.beats.push(b) : next.beats.unshift(b); }
    redraw("b" + b.no);
  };
  const kind = el("select", { disabled: lock }, ...["日常", "AI"].map((k) => el("option", { textContent: k, selected: k === b.kind })));
  kind.setAttribute("aria-label", `${b.no}話の種類`);
  kind.onchange = () => { b.kind = kind.value; changed(); };
  const cast = el("div", { className: "cast" }, ...Object.entries(NAMES).map(([id, name]) => {
    const x = el("input", { type: "checkbox", checked: b.cast.includes(id), disabled: lock });
    x.onchange = () => { b.cast = Object.keys(NAMES).filter((k) => (k === id ? x.checked : b.cast.includes(k))); changed(); };
    return el("label", {}, x, el("span", { textContent: name }));
  }));
  const tools = el("div", { className: "tools" },
    button("↑", () => move(-1), { ariaLabel: `${b.no}話を前へ`, disabled: lock || (i === 0 && c === 0) }),
    button("↓", () => move(1), { ariaLabel: `${b.no}話を後ろへ`, disabled: lock || (i === s.beats.length - 1 && c === chapters.length - 1) }),
    button("削除", () => { if (confirm(`${b.no}話を削除しますか?`)) { s.beats.splice(i, 1); redraw(); } }, { disabled: lock }));
  return el("article", { id: "b" + b.no, className: lock ? "beat lock" : "beat" },
    el("div", { className: "top" }, el("strong", { textContent: b.no + "話" }), kind, lock ? el("em", { textContent: state === "posted" ? "投稿済み" : "確認待ち" }) : tools),
    cast, area(`${b.no}話の内容`, b.text, (v) => (b.text = v), lock));
}

function draw() {
  const main = $("main"), d = docs[tab]?.doc;
  main.replaceChildren();
  for (const b of document.querySelectorAll("nav button")) b.setAttribute("aria-current", b.dataset.tab === tab);
  $("bar").hidden = !dirty();
  if (tab === "history") return void history();
  const add = (s) => {
    const no = Math.max(0, ...beats(d).map((b) => +b.no), ...Object.keys(status).map(Number)) + 1, b = { no: String(no).padStart(2, "0"), kind: "日常", cast: ["MIHO"], text: "" };
    s.beats.push(b); redraw("b" + b.no);
    document.querySelector(`#b${b.no} textarea`).focus({ preventScroll: true });
  };
  if (tab === "story") main.append(el("p", { className: "hint", textContent: "上から順に1話ずつ投稿案になります。書くのはあらすじで十分です。「【要事実】」と書いた話は、実際の出来事を入れないと作られません。" }));
  for (const s of d.sections) {
    const box = el("section");
    if (s.beats) box.append(
      el("div", { className: "chapter" }, input("章の名前", s.title, (v) => (s.title = v)), el("label", { className: "aim" }, el("span", { textContent: "ねらい" }), area("章のねらい", s.aim, (v) => (s.aim = v)))),
      ...s.beats.map((_, i) => card(d, s, i)), button("+ この章に話を足す", () => add(s), { className: "add" }));
    else box.append(el("h2", { textContent: s.title }), area(s.title, s.body, (v) => (s.body = v)));
    main.append(box);
  }
  if (tab === "story") main.append(button("+ 章を足す", () => {
    d.sections.push({ title: `第${d.sections.filter((s) => s.beats).length + 1}章 `, aim: "", beats: [] }); redraw();
    [...document.querySelectorAll(".chapter > input")].at(-1).focus();
  }, { className: "add" }));
  for (const t of main.querySelectorAll("textarea")) grow(t);
}

async function history() {
  const main = $("main");
  main.append(el("p", { className: "hint", textContent: "前の版を開くと、編集画面に読み込みます。「保存する」を押すまでは変わりません。" }));
  for (const [name, title] of [["story", "台本"], ["character", "人物と決まり"]]) {
    const list = el("ul", { className: "log" }, el("li", { textContent: "読み込み中…" }));
    main.append(el("section", {}, el("h2", { textContent: title }), list));
    api(`commits?path=${FILES[name]}&per_page=20`).then((l) => list.replaceChildren(...l.map((c, i) => el("li", {},
      el("time", { textContent: new Date(c.commit.committer.date).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" }) }),
      el("span", { textContent: c.commit.message.split("\n")[0] }),
      i ? button("この版を開く", async () => {
        if (dirty(name) && !confirm("保存していない変更があります。前の版で置きかえますか?")) return;
        try { docs[name].doc = parse((await read(FILES[name], c.sha)).text); tab = name; redraw(); scrollTo(0, 0); } catch (e) { tell(e.message, true); }
      }) : el("em", { textContent: "いまの版" })))), (e) => list.replaceChildren(el("li", { textContent: e.message })));
  }
}

let saving = false;
async function save() {
  const name = tab, d = docs[name], bad = problems(d.doc);
  if (bad.length) return tell(bad.join("\n"), true);
  if (saving) return;
  saving = true; $("save").disabled = true; tell("保存しています…");
  const text = format(d.doc);
  const put = async (sha) => (await api(`contents/${FILES[name]}`, { method: "PUT", body: JSON.stringify({ message: summary(parse(d.base), parse(text)), content: to64(text), sha }) })).content.sha;
  try {
    try { d.sha = await put(d.sha); }
    catch (e) {
      if (e.status !== 409) throw e;
      const now = await read(FILES[name]);
      if (now.sha !== d.sha) { // 同じ番号なら、別のファイルの保存と重なっただけなので、そのままもう一度
        const other = summary(parse(d.base), parse(now.text));
        if (!confirm(`ほかの人が先に保存しています(${other})。\n\nOK: 自分の版で上書きする(相手の版は履歴に残ります)\nキャンセル: 保存せずに編集に戻る`)) return tell("保存していません。相手の版は「履歴」から見られます。", true);
      }
      d.base = format(parse(now.text));
      d.sha = await put(now.sha);
    }
    d.base = text;
    tell("保存しました。次の投稿案から使われます。");
  } catch (e) { tell(`保存できませんでした。${e.message}`, true); }
  finally { saving = false; $("save").disabled = false; changed(); }
}

$("save").onclick = save;
$("undo").onclick = () => { if (confirm("保存していない変更をすべて取り消しますか?")) { docs[tab].doc = parse(docs[tab].base); tell(""); redraw(); } };
for (const b of document.querySelectorAll("nav button")) b.onclick = () => { tab = b.dataset.tab; tell(""); draw(); scrollTo(0, 0); };
addEventListener("pagehide", keep);
addEventListener("beforeunload", (e) => { if (token && Object.keys(FILES).some((n) => dirty(n))) e.preventDefault(); });
addEventListener("resize", () => { for (const t of document.querySelectorAll("main textarea")) grow(t); });

$("login").onsubmit = async (e) => {
  e.preventDefault();
  const out = $("why"), go = $("go");
  go.disabled = true; out.textContent = "開いています…";
  try {
    if (!key) {
      const r = await fetch("key.json", { cache: "no-store" });
      if (!r.ok) throw new Error("このページはまだ準備中です。");
      key = await r.json();
    }
    token = await unlock($("password").value);
    await Promise.all([load("story"), load("character"), read("status.json").then((r) => (status = JSON.parse(r.text)), (x) => { if (x.status !== 404) throw x; })]);
    let back = false;
    for (const n of Object.keys(FILES)) {
      const m = JSON.parse(sessionStorage.getItem(memo(n)) || "null");
      if (m) { docs[n] = m; back = true; }
    }
    $("password").value = "";
    $("login").hidden = true; $("app").hidden = false;
    draw();
    if (back) tell("前回の書きかけを戻しました。まだ保存していません。");
  } catch (x) { token = ""; out.textContent = x.message; }
  finally { go.disabled = false; if (token) out.textContent = ""; }
};
