import { auth, db, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  ref, get, set, update, remove, onValue, onDisconnect, serverTimestamp } from "./fb.js";
import { nickToEmail, validNick, validRoom, esc, judge, record, drawBoard } from "./game.js";

const $ = id => document.getElementById(id);
const room = new URLSearchParams(location.search).get("room") || "";
let uid = null, nick = "", offs = [], matchOff = null, matchId = null, match = null, picked = null, seen = null;
let joining = false;

const show = v => ["loginView","lobbyView","gameView"].forEach(id => $(id).hidden = id !== v);
$("roomLabel").textContent = room ? `· ${room} 방` : "";

async function enter(isNew) {
  const n = $("nick").value.trim(), p = $("pin").value;
  const msg = t => $("loginMsg").textContent = t;
  if (!validRoom(room)) return msg("선생님이 보내 준 링크로 다시 들어와 주세요.");
  if (!validNick(n)) return msg("닉네임은 한글·영어·숫자 2~10자예요.");
  if (!/^\d{6}$/.test(p)) return msg("비밀번호는 숫자 6자리예요.");
  msg("확인 중...");
  $("loginBtn").disabled = $("joinBtn").disabled = true;
  joining = true;
  try {
    const fn = isNew ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
    const cred = await fn(auth, nickToEmail(n), p);
    const u = ref(db, `users/${cred.user.uid}`);
    if (!(await get(u)).exists()) await set(u, { nickname: n });
    joining = false;
    await start(cred.user);
    msg("");
  } catch (e) {
    joining = false;
    msg(e.code === "auth/email-already-in-use" ? "이미 있는 닉네임이에요. 내 것이라면 '로그인'을 눌러요."
      : e.code === "auth/invalid-credential" ? "닉네임이나 비밀번호가 달라요."
      : "들어가지 못했어요: " + (e.code || e.message));
  }
  $("loginBtn").disabled = $("joinBtn").disabled = false;
}
$("loginBtn").onclick = () => enter(false);
$("joinBtn").onclick = () => enter(true);
$("pin").onkeydown = e => { if (e.key === "Enter") enter(false); };

onAuthStateChanged(auth, user => {
  if (joining) return;
  if (user && validRoom(room)) start(user);
  else { stop(); show("loginView"); }
});

function stop() { offs.forEach(f => f()); offs = []; matchOff?.(); matchOff = null; matchId = match = null; uid = null; }

async function start(user) {
  if (uid === user.uid) return;
  stop();
  const me = await get(ref(db, `users/${user.uid}`));
  if (!me.exists()) { await signOut(auth); return; }
  uid = user.uid; nick = me.val().nickname; seen = null;
  $("hello").textContent = `${nick} 님, 안녕!`;
  show("lobbyView");

  const mine = ref(db, `rooms/${room}/lobby/${uid}`);
  offs.push(onValue(ref(db, ".info/connected"), async s => {
    if (!s.val()) return;
    await onDisconnect(mine).remove();
    await set(mine, { nickname: nick, at: serverTimestamp() });
  }));
  offs.push(onValue(ref(db, `rooms/${room}/lobby`), s => {
    const list = Object.entries(s.val() || {});
    $("friends").innerHTML = list.map(([id, p]) =>
      `<span class="person${id === uid ? " sel" : ""}">${esc(p.nickname)}</span>`).join("");
  }));
  offs.push(onValue(ref(db, `rooms/${room}/assign/${uid}`), s => { if (s.val()) watch(s.val()); }));
  loadRecord();
}

async function loadRecord() {
  const ids = Object.keys((await get(ref(db, `history/${uid}`))).val() || {});
  const list = await Promise.all(ids.map(async id => (await get(ref(db, `matches/${id}`))).val()));
  const t = record(list, uid);
  $("myRecord").innerHTML = `내 전적: <b>${t.w}승 ${t.l}패 ${t.d}무</b>`;
}

function watch(id) {
  if (id === matchId) return;
  matchOff?.(); matchId = id; match = null; picked = null;
  matchOff = onValue(ref(db, `matches/${id}`), s => {
    match = s.val();
    if (!match) return;
    // 이미 끝난 지난 판은 다시 띄우지 않음
    if (seen !== id && judge(match).over) return;
    seen = id;
    show("gameView"); render();
  });
}

function render() {
  const s = judge(match), mine = match.black.uid === uid ? 1 : 2;
  const myTurn = !s.over && s.turn === mine;
  $("vs").innerHTML = `⚫ ${esc(match.black.name)} &nbsp;vs&nbsp; ⚪ ${esc(match.white.name)}`;
  $("status").textContent = !s.over ? (myTurn ? `내 차례예요 (${mine === 1 ? "흑" : "백"})` : "상대가 생각 중...")
    : s.winner === null ? "선생님이 게임을 끝냈어요 (기록 없음)"
    : s.winner === 0 ? "무승부!"
    : s.winner === mine ? "🎉 이겼어요!" : "아쉽게 졌어요. 다음 판에 도전!";
  if (!myTurn) picked = null;
  drawBoard($("board"), s, myTurn, key => { picked = key; render(); });
  if (picked) {
    const [r, c] = picked.split("_").map(Number);
    $("board").children[r * 15 + c].classList.add("picked");
  }
  $("putBtn").disabled = !picked;
  $("putBtn").hidden = $("resignBtn").hidden = s.over;
  $("backBtn").hidden = !s.over;
}

$("putBtn").onclick = async () => {
  if (!picked || !match) return;
  const key = picked, n = (match.game.count || 0) + 1;
  picked = null; $("putBtn").disabled = true; $("gameMsg").textContent = "";
  try {
    await update(ref(db, `matches/${matchId}/game`), { count: n, last: key, [`moves/${key}`]: n });
  } catch { $("gameMsg").textContent = "돌을 놓지 못했어요. 다시 눌러 주세요."; }
};
$("resignBtn").onclick = () => {
  if (confirm("정말 기권할까요? 패배로 기록돼요.")) set(ref(db, `matches/${matchId}/resign`), uid);
};
$("backBtn").onclick = () => { show("lobbyView"); loadRecord(); };
$("logoutBtn").onclick = async () => {
  await remove(ref(db, `rooms/${room}/lobby/${uid}`)); stop(); await signOut(auth);
};
