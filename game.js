export const SIZE = 15;

// 닉네임을 로그인용 가짜 이메일로 바꿈 (실제 메일은 쓰지 않음)
export function nickToEmail(nick) {
  const bytes = new TextEncoder().encode(nick.toLowerCase());
  return "u" + [...bytes].map(b => b.toString(16).padStart(2, "0")).join("") + "@omok.example.com";
}
export const validNick = n => /^[가-힣a-zA-Z0-9]{2,10}$/.test(n);
export const validRoom = r => /^[가-힣a-zA-Z0-9_-]{1,20}$/.test(r);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

// 착수 기록만으로 판을 다시 계산한다. 승패를 따로 저장하지 않으므로 조작이 어렵다.
export function judge(match) {
  const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  const moves = Object.entries(match.game?.moves || {}).sort((a, b) => a[1] - b[1]);
  let last = null;
  for (const [key, n] of moves) {
    const [r, c] = key.split("_").map(Number);
    const color = n % 2 === 1 ? 1 : 2;           // 1=흑, 2=백
    board[r][c] = color; last = key;
    const line = fiveAt(board, r, c);
    if (line) return { board, last, line, over: true, winner: color, reason: "five" };
  }
  const base = { board, last, line: null, turn: moves.length % 2 === 0 ? 1 : 2 };
  if (match.resign) return { ...base, over: true, winner: match.resign === match.black.uid ? 2 : 1, reason: "resign" };
  if (moves.length >= SIZE * SIZE) return { ...base, over: true, winner: 0, reason: "draw" };
  if (match.ended) return { ...base, over: true, winner: null, reason: "cancel" };
  return { ...base, over: false, winner: null };
}

function fiveAt(board, r, c) {
  const color = board[r][c];
  for (const [dr, dc] of [[0,1],[1,0],[1,1],[1,-1]]) {
    const line = [`${r}_${c}`];
    for (const s of [1, -1]) {
      let y = r + dr * s, x = c + dc * s;
      while (board[y]?.[x] === color) { line.push(`${y}_${x}`); y += dr * s; x += dc * s; }
    }
    if (line.length >= 5) return line;
  }
  return null;
}

export function record(matches, uid) {
  const t = { w: 0, l: 0, d: 0 };
  for (const m of matches) {
    if (!m) continue;
    const j = judge(m);
    if (!j.over || j.winner === null) continue;
    const mine = m.black.uid === uid ? 1 : 2;
    if (j.winner === 0) t.d++; else if (j.winner === mine) t.w++; else t.l++;
  }
  return t;
}

export function drawBoard(el, state, canPlay, onPick) {
  el.innerHTML = "";
  const stars = ["3_3","3_11","7_7","11_3","11_11"];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const key = `${r}_${c}`, v = state.board[r][c];
    const b = document.createElement("button");
    b.className = "cell" + (r === 0 ? " top" : "") + (r === SIZE-1 ? " bottom" : "")
      + (c === 0 ? " left" : "") + (c === SIZE-1 ? " right" : "") + (stars.includes(key) ? " star" : "");
    b.setAttribute("aria-label", `${r+1}행 ${c+1}열 ${v === 1 ? "흑돌" : v === 2 ? "백돌" : "빈칸"}`);
    if (v) {
      const s = document.createElement("span");
      s.className = "stone " + (v === 1 ? "black" : "white")
        + (state.last === key ? " last" : "") + (state.line?.includes(key) ? " win" : "");
      b.appendChild(s);
    }
    b.disabled = !!v || !canPlay;
    if (!b.disabled) b.onclick = () => onPick(key);
    el.appendChild(b);
  }
}
