import { auth, db, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  ref, get, update, set, push, onValue, serverTimestamp } from "./fb.js";
import { validRoom, esc, judge, record, drawBoard } from "./game.js";

const $ = id => document.getElementById(id);
let room = "", lobby = {}, assign = {}, matches = {}, users = {}, selected = [], watching = null;
let offs = [], roomOffs = [];

$("loginBtn").onclick = async () => {
  try { await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pw").value); }
  catch { $("loginMsg").textContent = "이메일이나 비밀번호를 확인해 주세요."; }
};
$("pw").onkeydown = e => { if (e.key === "Enter") $("loginBtn").click(); };
$("logoutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, async user => {
  offs.concat(roomOffs).forEach(f => f()); offs = []; roomOffs = [];
  const ok = user && (await get(ref(db, `teachers/${user.uid}`))).val() === true;
  $("app").hidden = !ok; $("loginView").hidden = !!ok; $("roomArea").hidden = true;
  if (user && !ok) $("loginMsg").textContent = `교사로 등록되지 않은 계정이에요. (UID: ${user.uid})`;
  if (!ok) return;
  offs.push(onValue(ref(db, "users"), s => { users = s.val() || {}; render(); }));
  offs.push(onValue(ref(db, "matches"), s => { matches = s.val() || {}; render(); }));
  const last = localStorage.getItem("omokRoom") || "omok";
  if (last) { $("room").value = last; open(); }
});

const linkFor = r => `${location.origin}${location.pathname.replace(/teacher(\.html)?$/, "")}?room=${encodeURIComponent(r)}`;

function open() {
  const r = $("room").value.trim();
  if (!validRoom(r)) { $("link").textContent = "방 이름은 한글·영어·숫자·-·_ 로 20자까지예요."; return; }
  room = r; selected = []; watching = null; lobby = {}; assign = {};
  localStorage.setItem("omokRoom", r);
  roomOffs.forEach(f => f()); roomOffs = [
    onValue(ref(db, `rooms/${r}/lobby`), s => { lobby = s.val() || {}; render(); }),
    onValue(ref(db, `rooms/${r}/assign`), s => { assign = s.val() || {}; render(); })
  ];
  $("link").textContent = linkFor(r);
  $("copyBtn").disabled = false; $("roomArea").hidden = false;
}
$("openBtn").onclick = open;
$("copyBtn").onclick = async () => {
  await navigator.clipboard.writeText(linkFor(room));
  $("copyBtn").textContent = "복사했어요!";
  setTimeout(() => $("copyBtn").textContent = "학생 링크 복사", 1500);
};

const busy = uid => { const m = matches[assign[uid]]; return !!m && !judge(m).over; };
const free = () => Object.keys(lobby).filter(id => !busy(id));

async function makeMatches(pairs) {
  const up = {};
  for (const [b, w] of pairs) {
    const id = push(ref(db, "matches")).key;
    up[`matches/${id}`] = { room, createdAt: serverTimestamp(), game: { count: 0, last: "" },
      black: { uid: b, name: lobby[b].nickname }, white: { uid: w, name: lobby[w].nickname } };
    for (const u of [b, w]) { up[`history/${u}/${id}`] = true; up[`rooms/${room}/assign/${u}`] = id; }
  }
  try { await update(ref(db), up); $("msg").textContent = `${pairs.length}판을 시작했어요.`; }
  catch (e) { $("msg").textContent = "매치를 만들지 못했어요: " + e.message; }
}

$("pairBtn").onclick = () => {
  if (selected.length === 2) { const pair = [...selected]; selected = []; makeMatches([pair]); render(); }
};
$("autoBtn").onclick = () => {
  const list = free();
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  if (list.length < 2) { $("msg").textContent = "기다리는 학생이 2명 이상이어야 해요."; return; }
  const pairs = [];
  for (let i = 0; i + 1 < list.length; i += 2) pairs.push([list[i], list[i+1]]);
  selected = [];
  makeMatches(pairs);
};
$("closeBtn").onclick = () => { watching = null; render(); };

function render() {
  const all = Object.values(matches);
  const rows = Object.entries(users).map(([id, u]) => ({ name: u.nickname, ...record(all.filter(m => m.black.uid === id || m.white.uid === id), id) }))
    .sort((a, b) => b.w - a.w || a.l - b.l || a.name.localeCompare(b.name, "ko"));
  $("rank").innerHTML = rows.map(r => `<tr><td>${esc(r.name)}</td><td>${r.w}</td><td>${r.l}</td><td>${r.d}</td></tr>`).join("");
  if (!room) return;

  selected = selected.filter(id => lobby[id] && !busy(id));
  $("count").textContent = `접속 ${Object.keys(lobby).length}명 · 대기 ${free().length}명`;
  $("people").innerHTML = "";
  for (const [id, p] of Object.entries(lobby)) {
    const b = document.createElement("button"), i = selected.indexOf(id);
    b.className = "person" + (i >= 0 ? " sel" : "");
    b.textContent = (i === 0 ? "⚫ " : i === 1 ? "⚪ " : "") + p.nickname + (busy(id) ? " (게임 중)" : "");
    b.disabled = busy(id);
    b.onclick = () => {
      if (i >= 0) selected.splice(i, 1); else if (selected.length < 2) selected.push(id);
      render();
    };
    $("people").appendChild(b);
  }
  $("pairBtn").disabled = selected.length !== 2;

  const live = Object.entries(matches).filter(([, m]) => m.room === room && !judge(m).over);
  $("live").innerHTML = live.length ? live.map(([id, m]) =>
    `<tr><td>⚫ ${esc(m.black.name)} vs ⚪ ${esc(m.white.name)}</td><td>${m.game.count || 0}수</td>
     <td><button class="btn sub" data-watch="${esc(id)}">보기</button> <button class="btn warn" data-end="${esc(id)}">끝내기</button></td></tr>`).join("")
    : `<tr><td class="muted">진행 중인 게임이 없어요.</td></tr>`;
  $("live").querySelectorAll("[data-watch]").forEach(b => b.onclick = () => { watching = b.dataset.watch; render(); });
  $("live").querySelectorAll("[data-end]").forEach(b => b.onclick = () => {
    if (confirm("이 게임을 기록 없이 끝낼까요?")) set(ref(db, `matches/${b.dataset.end}/ended`), true);
  });

  const w = matches[watching];
  $("watchCard").hidden = !w;
  if (w) { $("watchTitle").textContent = `⚫ ${w.black.name} vs ⚪ ${w.white.name}`; drawBoard($("board"), judge(w), false); }
}
