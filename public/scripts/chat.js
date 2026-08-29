/* xeno lounge — discord-style chatroom (auth, live chat, reactions, typing,
   presence, member list, profile editor, owner ban tools) */
(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const TOKEN_KEY = "xeno:chat:token:v1";
  const BG_KEY = "xeno:chat:bg:v1";
  const SOUND_KEY = "xeno:chat:sound:v1";

  /* ---------------- state ---------------- */
  let token = localStorage.getItem(TOKEN_KEY) || "";
  let me = null;
  let myBan = null;
  let users = [];
  let online = [];
  let mode = "login";
  let seenIds = new Set();
  let es = null;
  let bgChoice = localStorage.getItem(BG_KEY) || "";
  let pendingBg = undefined;
  let pendingPfp = undefined;
  let soundOn = localStorage.getItem(SOUND_KEY) !== "0";
  let searchQ = "";
  let lastRendered = [];
  let typingMap = new Map(); /* uid -> {name, ts} */
  let typingTimer = null;

  const GRADIENTS = [
    { id: "", css: "linear-gradient(120deg,#2b1d4d,#53307e 55%,#9b6bff)" },
    { id: "sunset", css: "linear-gradient(120deg,#3d1330,#8a2f4f 55%,#ff7d5c)" },
    { id: "ocean", css: "linear-gradient(120deg,#0d2b3d,#155e75 55%,#22d3ee)" },
    { id: "forest", css: "linear-gradient(120deg,#10231a,#1f6f43 55%,#4ade80)" },
    { id: "candy", css: "linear-gradient(120deg,#3b1030,#a12a72 55%,#f9a8d4)" },
    { id: "gold", css: "linear-gradient(120deg,#33230a,#8a6413 55%,#fbbf24)" },
    { id: "slate", css: "linear-gradient(120deg,#1c2230,#39445c 55%,#94a3b8)" },
    { id: "blood", css: "linear-gradient(120deg,#2d0a0e,#7f1d2d 55%,#f87171)" },
  ];
  const QUICK_EMOJI = ["💀", "🔥", "😂", "🤡", "😤", "🫡", "👀", "❤️", "🤔", "🤬", "🧌", "🅿️", "🏆", "🤓", "😭", "🐐", "🍿", "🎮", "📢", "✅", "🚫", "🧹", "👑", "🅰️"];

  /* ---------------- helpers ---------------- */
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch {}
    return { ok: res.ok, code: res.status, data: data || {} };
  }
  const esc = (s) => String(s == null ? "" : s);
  const isOwner = () => me && me.tag === "owner";
  const myLower = () => (me ? me.username.toLowerCase() : "");

  function fmtTime(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function fmtDay(ts) {
    const d = new Date(ts);
    const today = new Date();
    const y = new Date(today.getTime() - 864e5);
    if (d.toDateString() === today.toDateString()) return "today";
    if (d.toDateString() === y.toDateString()) return "yesterday";
    return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  }
  function fullStamp(ts) {
    return new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function toast(text, kind = "") {
    const t = document.createElement("div");
    t.className = "toast " + kind;
    t.textContent = text;
    $("#toasts").appendChild(t);
    setTimeout(() => {
      t.style.transition = "opacity .3s, transform .3s";
      t.style.opacity = "0";
      t.style.transform = "translateY(8px)";
      setTimeout(() => t.remove(), 320);
    }, 3400);
  }

  /* soft pop sound via WebAudio — no files needed */
  let actx = null;
  function blip(freq, dur, gainVal) {
    if (!soundOn) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(gainVal, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
      o.connect(g).connect(actx.destination);
      o.start();
      o.stop(actx.currentTime + dur);
    } catch {}
  }
  const sndRecv = () => blip(620, 0.12, 0.045);
  const sndMention = () => { blip(760, 0.1, 0.06); setTimeout(() => blip(980, 0.14, 0.06), 90); };
  const sndSend = () => blip(500, 0.08, 0.035);

  function badgeEl(tag) {
    if (tag === "owner") {
      const b = document.createElement("span");
      b.className = "badge owner";
      b.textContent = "👑 OWNER";
      return b;
    }
    if (tag === "system") {
      const b = document.createElement("span");
      b.className = "badge member";
      b.textContent = "SYSTEM";
      return b;
    }
    return null;
  }

  function avatar(user, cls) {
    const d = document.createElement("div");
    d.className = "avatar " + cls;
    if (user && user.pfp) {
      const img = document.createElement("img");
      img.src = user.pfp;
      img.alt = "";
      d.appendChild(img);
    } else {
      d.textContent = esc((user && (user.display || user.username) || "?").trim()[0] || "?").toUpperCase();
    }
    return d;
  }

  function userOf(uid) {
    return users.find((u) => u.username.toLowerCase() === String(uid).toLowerCase()) || null;
  }

  /* ---------------- view switching ---------------- */
  function show(view) {
    $("#auth").classList.toggle("show", view === "auth");
    $("#ban").classList.toggle("show", view === "ban");
    $("#app").classList.toggle("show", view === "app");
    document.title = view === "app" ? "xeno lounge — #general" : view === "ban" ? "xeno lounge — banned" : "xeno lounge";
    notifyShell();
  }
  function notifyShell() {
    try {
      parent.postMessage({ type: "xeno:chatAuth", user: me ? { ...me } : null }, "*");
    } catch {}
  }

  function showBan(ban) {
    myBan = ban || myBan;
    if (!myBan) return show("auth");
    $("#ban-reason").textContent = myBan.reason || "rule violation";
    $("#ban-by").textContent = myBan.by || "xeno";
    $("#ban-date").textContent = myBan.ts ? fullStamp(myBan.ts) : "—";
    const note = $("#ban-note");
    if (myBan.note) {
      note.hidden = false;
      note.innerHTML = "";
      const b = document.createElement("b");
      b.textContent = "message from " + (myBan.by || "xeno") + ": ";
      note.appendChild(b);
      note.appendChild(document.createTextNode(myBan.note));
    } else note.hidden = true;
    if (es) { es.close(); es = null; }
    show("ban");
  }

  /* ---------------- auth ---------------- */
  function setMode(m) {
    mode = m;
    $("#tab-login").classList.toggle("on", m === "login");
    $("#tab-signup").classList.toggle("on", m === "signup");
    $("#f-email").hidden = m === "login";
    $("#auth-go").textContent = m === "login" ? "Log in" : "Create my account";
    $("#a-pass").autocomplete = m === "login" ? "current-password" : "new-password";
    $("#auth-err").textContent = "";
    $("#owner-note").hidden = m !== "signup";
    $("#auth-title").textContent = m === "login" ? "Welcome back!" : "Join the lounge";
    $("#auth-sub").textContent =
      m === "login" ? "We're so excited to see you again!" : "grab a username before someone else does.";
  }
  $("#tab-login").addEventListener("click", () => setMode("login"));
  $("#tab-signup").addEventListener("click", () => setMode("signup"));

  $("#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#auth-go");
    const err = $("#auth-err");
    err.textContent = "";
    btn.disabled = true;
    btn.textContent = mode === "login" ? "logging in…" : "creating…";
    try {
      const body = {
        username: $("#a-user").value.trim(),
        password: $("#a-pass").value,
        email: $("#a-email").value.trim(),
      };
      const r = await api(mode === "login" ? "/api/auth/login" : "/api/auth/signup", { method: "POST", body });
      if (!r.ok) {
        if (r.data.banned) { showBan(r.data.banned); return; }
        err.textContent = r.data.error || "something went wrong";
        return;
      }
      token = r.data.token;
      me = r.data.user;
      localStorage.setItem(TOKEN_KEY, token);
      if (me.tag === "owner") localStorage.setItem("xeno:chat:owner:v1", "1");
      else localStorage.removeItem("xeno:chat:owner:v1");
      enterChat();
    } finally {
      btn.disabled = false;
      btn.textContent = mode === "login" ? "Log in" : "Create my account";
    }
  });

  $("#btn-logout").addEventListener("click", async () => {
    try { await api("/api/auth/logout", { method: "POST", body: { token } }); } catch {}
    localStorage.removeItem(TOKEN_KEY);
    if (es) { es.close(); es = null; }
    token = "";
    me = null;
    seenIds = new Set();
    $("#msgs").textContent = "";
    show("auth");
  });

  /* ---------------- chat rendering ---------------- */
  function nearBottom() {
    const m = $("#msgs");
    return m.scrollHeight - m.scrollTop - m.clientHeight < 140;
  }
  function scrollDown(force) {
    const m = $("#msgs");
    if (force || nearBottom()) m.scrollTop = m.scrollHeight;
  }
  $("#msgs").addEventListener("scroll", () => $("#jump").classList.toggle("show", !nearBottom() && $("#msgs").scrollHeight > 400));
  $("#jump").addEventListener("click", () => scrollDown(true));

  function mentionsMe(text) {
    if (!me) return false;
    const t = String(text).toLowerCase();
    return t.includes("@" + myLower()) || t.includes("@" + (me.display || "").toLowerCase());
  }

  function renderText(el, text) {
    /* safe linkify + @mention highlight */
    const parts = String(text).split(/(https?:\/\/[^\s<]+|@[a-zA-Z0-9_]+)/g);
    for (const p of parts) {
      if (/^https?:\/\//.test(p)) {
        const a = document.createElement("a");
        a.href = "#";
        a.textContent = p.length > 60 ? p.slice(0, 57) + "…" : p;
        a.addEventListener("click", (e) => {
          e.preventDefault();
          try { parent.postMessage({ type: "xeno:navigate", raw: p }, "*"); } catch {}
        });
        el.appendChild(a);
      } else if (/^@[a-zA-Z0-9_]+/.test(p)) {
        const s = document.createElement("span");
        s.className = "mention-tag";
        s.textContent = p;
        el.appendChild(s);
      } else if (p) {
        el.appendChild(document.createTextNode(p));
      }
    }
  }

  function msgVisible(m) {
    if (!searchQ) return true;
    const q = searchQ.toLowerCase();
    return String(m.text || "").toLowerCase().includes(q) || String(m.name || "").toLowerCase().includes(q);
  }

  function renderMsg(m, opts = {}) {
    if (!msgVisible(m)) return;
    const wrap = $("#msgs");
    if (m.sys) {
      const row = document.createElement("div");
      row.className = "sysmsg";
      row.dataset.id = m.id;
      const ico = document.createElement("span");
      ico.className = "ico";
      ico.textContent = m.text.startsWith("⛔") ? "🔨" : m.text.startsWith("👑") ? "👑" : m.text.startsWith("✅") ? "✅" : m.text.startsWith("🧹") ? "🧹" : "📣";
      row.appendChild(ico);
      const body = document.createElement("div");
      body.innerHTML = "";
      renderText(body, m.text.replace(/^⛔|^👑|^✅|^🧹|^📣/, "").trim());
      row.appendChild(body);
      wrap.appendChild(row);
      return;
    }
    const day = fmtDay(m.ts);
    if (wrap.dataset.lastDay !== day) {
      wrap.dataset.lastDay = day;
      const sep = document.createElement("div");
      sep.className = "day-sep";
      sep.textContent = day;
      wrap.appendChild(sep);
    }
    const prev = opts.prev;
    const sameAuthor =
      prev && !prev.sys && prev.uid === m.uid && m.ts - prev.ts < 5 * 60 * 1000;
    const row = document.createElement("div");
    row.className =
      "msg" + (sameAuthor ? " grouped" : "") + (mentionsMe(m.text) ? " mention" : "");
    row.dataset.id = m.id;
    row.dataset.uid = m.uid;

    const pfpWrap = document.createElement("div");
    pfpWrap.className = "m-pfp";
    const av = avatar(userOf(m.uid) || { username: m.uid, display: m.name, pfp: m.pfp }, "sz-40");
    pfpWrap.appendChild(av);
    pfpWrap.addEventListener("click", () => openPop(userOf(m.uid) || { username: m.uid, display: m.name, tag: m.tag, pfp: m.pfp }));
    row.appendChild(pfpWrap);

    const body = document.createElement("div");
    body.className = "m-body";
    if (!sameAuthor) {
      const head = document.createElement("div");
      head.className = "m-head";
      const nm = document.createElement("span");
      nm.className = "m-name";
      nm.textContent = esc(m.name);
      nm.addEventListener("click", () => openPop(userOf(m.uid) || { username: m.uid, display: m.name, tag: m.tag, pfp: m.pfp }));
      head.appendChild(nm);
      const b = badgeEl(m.tag);
      if (b) head.appendChild(b);
      const t = document.createElement("span");
      t.className = "m-time";
      t.textContent = fmtTime(m.ts);
      head.appendChild(t);
      body.appendChild(head);
    }
    const tx = document.createElement("div");
    tx.className = "m-text";
    renderText(tx, m.text);
    body.appendChild(tx);

    if (m.reactions && Object.keys(m.reactions).length) {
      body.appendChild(renderReactions(m));
    }
    row.appendChild(body);

    /* hover actions: react + delete */
    const rb = document.createElement("div");
    rb.className = "m-react-btn";
    const rbtn = document.createElement("button");
    rbtn.textContent = "😀";
    rbtn.title = "add reaction";
    rbtn.addEventListener("click", (e) => openEmoji(e.clientX, e.clientY, (emo) => react(m.id, emo)));
    rb.appendChild(rbtn);
    row.appendChild(rb);

    const canDel = me && (m.uid === myLower() || isOwner());
    if (canDel) {
      const del = document.createElement("div");
      del.className = "m-del show-del";
      const dbtn = document.createElement("button");
      dbtn.className = "danger";
      dbtn.title = "delete message";
      dbtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      dbtn.addEventListener("click", async () => {
        const r = await api("/api/chat/delete", { method: "POST", body: { token, id: m.id } });
        if (r.ok) { row.remove(); toast("message deleted", "ok"); }
        else toast(r.data.error || "couldn't delete", "err");
      });
      del.appendChild(dbtn);
      row.appendChild(del);
    }
    wrap.appendChild(row);
  }

  function renderReactions(m) {
    const box = document.createElement("div");
    box.className = "reactions";
    for (const emo in m.reactions) {
      const arr = m.reactions[emo] || [];
      if (!arr.length) continue;
      const chip = document.createElement("button");
      chip.className = "react-chip" + (me && arr.includes(myLower()) ? " mine" : "");
      chip.innerHTML = "";
      chip.appendChild(document.createTextNode(emo));
      const cnt = document.createElement("span");
      cnt.className = "cnt";
      cnt.textContent = arr.length;
      chip.appendChild(cnt);
      chip.title = arr.map((u) => (u === myLower() ? "you" : "@" + u)).join(", ");
      chip.addEventListener("click", () => react(m.id, emo));
      box.appendChild(chip);
    }
    return box;
  }

  function renderHistory(msgs) {
    const wrap = $("#msgs");
    wrap.dataset.lastDay = "";
    wrap.textContent = "";
    seenIds = new Set();
    lastRendered = msgs;
    if (!msgs.length) {
      const e = document.createElement("div");
      e.className = "empty-chat";
      e.innerHTML = '<div class="big">👋</div><h2>Welcome to #general!</h2><p>this is the start of the lounge. say hi — first message wins.</p>';
      wrap.appendChild(e);
      return;
    }
    let prev = null;
    for (const m of msgs) {
      renderMsg(m, { prev });
      seenIds.add(m.id);
      prev = m;
    }
    scrollDown(true);
  }

  function rerenderAll() {
    const keep = lastRendered;
    renderHistory(keep);
  }

  /* ---------------- reactions ---------------- */
  async function react(id, emoji) {
    const r = await api("/api/chat/react", { method: "POST", body: { token, id, emoji } });
    if (r.ok) applyReactions(id, r.data.reactions || {});
  }
  function applyReactions(id, reactions) {
    const row = $("#msgs").querySelector(`[data-id="${id}"]`);
    if (!row) return;
    const m = lastRendered.find((x) => x.id === id);
    if (m) m.reactions = reactions;
    const old = row.querySelector(".reactions");
    if (old) old.remove();
    if (reactions && Object.keys(reactions).length) {
      const fake = { reactions };
      const el = renderReactions(fake);
      row.querySelector(".m-body").appendChild(el);
    }
  }

  /* ---------------- emoji palette ---------------- */
  const emojiPop = $("#emoji-pop");
  function buildEmoji() {
    emojiPop.textContent = "";
    for (const e of QUICK_EMOJI) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = e;
      emojiPop.appendChild(b);
    }
  }
  buildEmoji();
  let emojiCb = null;
  function openEmoji(x, y, cb) {
    emojiCb = cb;
    emojiPop.classList.add("show");
    const w = 6 * 41 + 20;
    const h = 4 * 41 + 20;
    emojiPop.style.left = Math.min(x, window.innerWidth - w - 10) + "px";
    emojiPop.style.top = Math.max(10, y - h) + "px";
  }
  emojiPop.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (emojiCb) emojiCb(b.textContent);
    emojiPop.classList.remove("show");
  });
  document.addEventListener("click", (e) => {
    if (!emojiPop.contains(e.target) && !e.target.closest(".m-react-btn") && !e.target.closest("#btn-emoji"))
      emojiPop.classList.remove("show");
  });
  $("#btn-emoji").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    openEmoji(r.right, r.top, (emo) => {
      const inp = $("#comp-input");
      inp.value = (inp.value + emo).slice(0, 240);
      inp.focus();
      syncSend();
    });
  });

  /* ---------------- SSE ---------------- */
  function connectStream() {
    if (es) es.close();
    const url = "/api/chat/stream" + (token ? "?token=" + encodeURIComponent(token) : "");
    es = new EventSource(url);
    es.addEventListener("msg", (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (seenIds.has(m.id)) return;
        seenIds.add(m.id);
        lastRendered.push(m);
        if (lastRendered.length > 300) lastRendered = lastRendered.slice(-300);
        const wasBottom = nearBottom();
        const empty = $("#msgs").querySelector(".empty-chat");
        if (empty) empty.remove();
        renderMsg(m, { prev: lastRendered[lastRendered.length - 2] || null });
        scrollDown(!wasBottom ? false : true);
        if (m.uid !== myLower()) {
          if (mentionsMe(m.text)) sndMention();
          else sndRecv();
          if (!document.hasFocus()) document.title = "💬 new msg — xeno lounge";
        }
      } catch {}
    });
    es.addEventListener("presence", (ev) => {
      try {
        const d = JSON.parse(ev.data);
        online = d.online || [];
        renderPresence();
      } catch {}
    });
    es.addEventListener("del", (ev) => {
      try {
        const d = JSON.parse(ev.data);
        const row = $("#msgs").querySelector(`[data-id="${d.id}"]`);
        if (row) row.remove();
        lastRendered = lastRendered.filter((x) => x.id !== d.id);
      } catch {}
    });
    es.addEventListener("react", (ev) => {
      try {
        const d = JSON.parse(ev.data);
        applyReactions(d.id, d.reactions);
      } catch {}
    });
    es.addEventListener("typing", (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.uid === myLower()) return;
        typingMap.set(d.uid, { name: d.name, ts: Date.now() });
        renderTyping();
      } catch {}
    });
    es.addEventListener("clear", () => {
      lastRendered = [];
      seenIds = new Set();
      renderHistory([]);
      toast("chat cleared by owner", "");
    });
    es.addEventListener("purge", (ev) => {
      try {
        const d = JSON.parse(ev.data);
        lastRendered = lastRendered.filter((x) => x.uid !== d.uid);
        rerenderAll();
      } catch {}
    });
    es.addEventListener("banned", (ev) => {
      try {
        showBan(JSON.parse(ev.data));
      } catch {}
    });
  }

  function renderTyping() {
    const now = Date.now();
    const names = [];
    for (const [uid, v] of typingMap) {
      if (now - v.ts > 4200) typingMap.delete(uid);
      else names.push(uid === myLower() ? null : v.name);
    }
    const box = $("#typing");
    box.textContent = "";
    const live = names.filter(Boolean);
    if (!live.length) return;
    const dots = document.createElement("span");
    dots.className = "tdots";
    dots.innerHTML = "<i></i><i></i><i></i>";
    box.appendChild(dots);
    const txt = document.createElement("span");
    txt.textContent =
      live.length === 1 ? live[0] + " is typing…" : live.length === 2 ? live.join(" and ") + " are typing…" : "several people are typing…";
    box.appendChild(txt);
  }
  typingTimer = setInterval(renderTyping, 1500);

  /* ---------------- presence + members ---------------- */
  function memberRow(u, isOnline) {
    const row = document.createElement("div");
    row.className = "mem-row" + (isOnline ? "" : " off") + (u.tag === "owner" ? " is-owner" : "");
    const av = avatar(u, "sz-32");
    if (isOnline) {
      const i = document.createElement("span");
      i.className = "status-dot";
      av.appendChild(i);
    }
    row.appendChild(av);
    const nm = document.createElement("div");
    nm.style.minWidth = "0";
    const sp = document.createElement("div");
    sp.className = "mem-name";
    sp.textContent = esc(u.display || u.username);
    nm.appendChild(sp);
    if (u.tag === "owner") {
      const sub = document.createElement("div");
      sub.className = "mem-sub";
      sub.textContent = "👑 server owner";
      nm.appendChild(sub);
    }
    row.appendChild(nm);
    row.addEventListener("click", () => openPop(u));
    return row;
  }

  function renderPresence() {
    $("#rail-online").textContent = online.length;
    const box = $("#members");
    box.textContent = "";
    const ownerList = online.filter((u) => u.tag === "owner");
    const memberOnline = online.filter((u) => u.tag !== "owner");
    const offline = users.filter(
      (u) => u.tag !== "owner" && !online.some((o) => o.username.toLowerCase() === u.username.toLowerCase())
    );
    const offOwners = users.filter(
      (u) => u.tag === "owner" && !online.some((o) => o.username.toLowerCase() === u.username.toLowerCase())
    );
    const cat = (label) => {
      const c = document.createElement("div");
      c.className = "mem-cat";
      c.textContent = label + " — " + 0;
      return c;
    };
    const groups = [
      ["owner", ownerList.length ? ownerList : offOwners, true],
      ["online", memberOnline, true],
      ["offline", offline, false],
    ];
    for (const [label, list, isOn] of groups) {
      if (!list.length) continue;
      const c = document.createElement("div");
      c.className = "mem-cat";
      c.textContent = label + " — " + list.length;
      box.appendChild(c);
      for (const u of list) box.appendChild(memberRow(u, isOn));
    }
  }

  async function loadMembers() {
    const r = await api("/api/users/public");
    if (r.ok) {
      users = r.data.users || [];
      renderPresence();
    }
  }

  /* ---------------- profile popcard + owner ban/unban ---------------- */
  let popUser = null;
  function openPop(u) {
    if (!u || !u.username) return;
    if (u.username.toLowerCase() === "system") return;
    popUser = u;
    const full = userOf(u.username) || u;
    $("#pop-banner").style.background = full.bg
      ? `url(${full.bg}) center/cover`
      : full.bgStyle
      ? GRADIENTS.find((g) => g.id === full.bgStyle)?.css || GRADIENTS[0].css
      : GRADIENTS[0].css;
    const pfp = $("#pop-pfp");
    pfp.textContent = "";
    if (full.pfp) {
      const img = document.createElement("img");
      img.src = full.pfp;
      pfp.appendChild(img);
    } else {
      pfp.textContent = esc((full.display || "?")[0].toUpperCase());
    }
    $("#pop-name").textContent = esc(full.display || full.username);
    $("#pop-uname").textContent = "@" + full.username;
    const badgeSlot = $("#pop-badge");
    badgeSlot.textContent = "";
    const b = badgeEl(full.tag || "member");
    if (b) badgeSlot.appendChild(b);
    const roleDot = document.querySelector("#pop-role .role-dot");
    const roleTxt = $("#pop-role-txt");
    if (full.tag === "owner") {
      roleDot.style.background = "linear-gradient(135deg,#f0b232,#faa61a)";
      roleTxt.textContent = "server owner";
    } else {
      roleDot.style.background = "var(--d-green)";
      roleTxt.textContent = online.some((o) => o.username.toLowerCase() === full.username.toLowerCase()) ? "online" : "member";
    }
    const secs = $("#pop-sections");
    secs.textContent = "";
    const add = (label, val) => {
      if (!val) return;
      const s = document.createElement("div");
      s.className = "pop-sec";
      const k = document.createElement("div");
      k.className = "k";
      k.textContent = label;
      const v = document.createElement("div");
      v.className = "v";
      v.textContent = esc(val);
      s.appendChild(k);
      s.appendChild(v);
      secs.appendChild(s);
    };
    add("about me", full.bio);
    add("favorite games", full.favGames);
    add("hobbies", full.hobbies);
    add("joined", full.created ? fullStamp(full.created) : "");

    const banInfo = $("#pop-baninfo");
    const actions = $("#pop-actions");
    actions.textContent = "";
    banInfo.hidden = true;
    const banState = (window.__bans || []).find((x) => x.username.toLowerCase() === full.username.toLowerCase());

    const myMsg = me && full.username.toLowerCase() === myLower();
    if (myMsg) {
      const edit = document.createElement("button");
      edit.className = "pop-btn";
      edit.innerHTML = "✏️ edit profile";
      edit.addEventListener("click", () => {
        $("#pop-overlay").classList.remove("show");
        openProfile();
      });
      actions.appendChild(edit);
    }
    if (isOwner() && !myMsg && full.tag !== "owner") {
      if (banState) {
        banInfo.hidden = false;
        banInfo.textContent = "⛔ banned — " + (banState.reason || "") + (banState.note ? " — “" + banState.note + "”" : "");
        const ub = document.createElement("button");
        ub.className = "pop-btn unban";
        ub.innerHTML = "♻️ unban";
        ub.addEventListener("click", async () => {
          const r = await api("/api/owner/unban", { method: "POST", body: { token, target: full.username } });
          if (r.ok) {
            toast(full.username + " unbanned", "ok");
            $("#pop-overlay").classList.remove("show");
            refreshBans();
          } else toast(r.data.error || "failed", "err");
        });
        actions.appendChild(ub);
      } else {
        const banBtn = document.createElement("button");
        banBtn.className = "pop-btn ban";
        banBtn.innerHTML = "🔨 ban user";
        banBtn.addEventListener("click", () => {
          $("#pop-overlay").classList.remove("show");
          openBanFlow(full);
        });
        actions.appendChild(banBtn);
      }
    }
    $("#pop-overlay").classList.add("show");
  }
  $("#pop-overlay").addEventListener("click", (e) => {
    if (e.target === $("#pop-overlay")) $("#pop-overlay").classList.remove("show");
  });

  function openBanFlow(u) {
    $("#bf-name").textContent = u.display || u.username;
    $("#bf-note").value = "";
    $("#banflow-overlay").classList.add("show");
    $("#bf-go").onclick = async () => {
      const reason = $("#bf-reason").value;
      const note = $("#bf-note").value.trim();
      const r = await api("/api/owner/ban", { method: "POST", body: { token, target: u.username, reason, note } });
      if (r.ok) {
        toast(u.username + " was banned", "ok");
        $("#banflow-overlay").classList.remove("show");
        refreshBans();
        loadMembers();
      } else toast(r.data.error || "ban failed", "err");
    };
  }
  $("#bf-cancel").addEventListener("click", () => $("#banflow-overlay").classList.remove("show"));
  $("#banflow-overlay").addEventListener("click", (e) => {
    if (e.target === $("#banflow-overlay")) $("#banflow-overlay").classList.remove("show");
  });

  async function refreshBans() {
    if (!isOwner()) { window.__bans = []; return; }
    const r = await api("/api/owner/bans?token=" + encodeURIComponent(token));
    window.__bans = r.ok ? r.data.bans || [] : [];
  }

  /* ---------------- composer ---------------- */
  const input = $("#comp-input");
  function syncSend() {
    $("#comp-send").classList.toggle("on", input.value.trim().length > 0);
    $("#char-note").textContent = input.value.length >= 210 ? input.value.length + " / 240" : "";
  }
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 130) + "px";
    syncSend();
    if (me) {
      try {
        api("/api/chat/typing", { method: "POST", body: { token } });
      } catch {}
    }
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendCurrent();
    }
  });
  $("#composer").addEventListener("submit", (e) => {
    e.preventDefault();
    sendCurrent();
  });
  async function sendCurrent() {
    const text = input.value.trim();
    if (!text || !me) return;
    input.value = "";
    input.style.height = "auto";
    syncSend();
    sndSend();
    const r = await api("/api/chat/send", { method: "POST", body: { token, text } });
    if (!r.ok) {
      if (r.data.banned) return showBan(r.data.banned);
      toast(r.data.error || "couldn't send", "err");
    }
  }
  $("#msg-search").addEventListener("input", (e) => {
    searchQ = e.target.value.trim();
    rerenderAll();
  });

  /* bell toggle */
  function paintBell() {
    $("#btn-bell").style.color = soundOn ? "var(--d-green)" : "";
    $("#btn-bell").title = soundOn ? "Message sounds: on" : "Message sounds: off";
  }
  $("#btn-bell").addEventListener("click", () => {
    soundOn = !soundOn;
    localStorage.setItem(SOUND_KEY, soundOn ? "1" : "0");
    paintBell();
    if (soundOn) sndRecv();
  });
  paintBell();

  $("#btn-members").addEventListener("click", () => $("#members").classList.toggle("hidden"));
  $("#rail-logo").addEventListener("click", () => {
    try { parent.postMessage({ type: "xeno:newTab" }, "*"); } catch {}
  });
  $("#chan-general").addEventListener("click", () => toast("you're already in #general 😄"));
  $("#chan-rules").addEventListener("click", () => {
    toast("1. no impersonating xeno  2. no spam  3. be chill  4. owner word is law", "");
  });

  /* ---------------- profile editor ---------------- */
  function openProfile() {
    if (!me) return;
    pendingBg = undefined;
    pendingPfp = undefined;
    applyHero();
    $("#pm-pfp").textContent = "";
    if (me.pfp) {
      const img = document.createElement("img");
      img.src = me.pfp;
      $("#pm-pfp").appendChild(img);
    } else {
      $("#pm-pfp").appendChild(document.createTextNode(esc((me.display || "?")[0].toUpperCase())));
    }
    const cam = document.createElement("span");
    cam.className = "cam";
    cam.innerHTML = "CHANGE<br />AVATAR";
    $("#pm-pfp").appendChild(cam);
    $("#pm-uname").textContent = "@" + me.username;
    $("#pm-joined").textContent = "joined " + new Date(me.created || Date.now()).toLocaleDateString();
    $("#p-display").value = me.display || "";
    $("#p-bio").value = me.bio || "";
    $("#p-games").value = me.favGames || "";
    $("#p-hobbies").value = me.hobbies || "";
    $("#profile-err").textContent = "";
    buildSwatches();
    $("#profile-overlay").classList.add("show");
  }
  $("#btn-profile").addEventListener("click", openProfile);
  $("#up-me").addEventListener("click", openProfile);
  $("#pm-cancel").addEventListener("click", () => $("#profile-overlay").classList.remove("show"));
  $("#profile-overlay").addEventListener("click", (e) => {
    if (e.target === $("#profile-overlay")) $("#profile-overlay").classList.remove("show");
  });

  function applyHero() {
    const hero = $("#pm-hero");
    if (pendingBg) hero.style.background = `url(${pendingBg}) center/cover`;
    else if (pendingBg === "") hero.style.background = currentGradCss();
    else hero.style.background = me && me.bg ? `url(${me.bg}) center/cover` : (me && me.bgStyle) || currentGradCss();
  }
  function currentGradCss() {
    const g = GRADIENTS.find((x) => x.id === bgChoice);
    return g ? g.css : GRADIENTS[0].css;
  }
  function buildSwatches() {
    const box = $("#bg-swatches");
    box.textContent = "";
    for (const g of GRADIENTS) {
      const s = document.createElement("div");
      s.className = "swatch" + (bgChoice === g.id ? " on" : "");
      s.style.background = g.css;
      s.title = g.id || "default";
      s.addEventListener("click", () => {
        bgChoice = g.id;
        pendingBg = "";
        localStorage.setItem(BG_KEY, bgChoice);
        buildSwatches();
        applyHero();
      });
      box.appendChild(s);
    }
  }

  function fileToDataUrl(file, size, cb) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        if (size === "square") {
          canvas.width = 256;
          canvas.height = 256;
          const sw = Math.min(img.width, img.height);
          canvas.getContext("2d").drawImage(img, (img.width - sw) / 2, (img.height - sw) / 2, sw, sw, 0, 0, 256, 256);
        } else {
          const scale = Math.min(1, 1280 / img.width);
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        cb(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => cb(null);
      img.src = reader.result;
    };
    reader.onerror = () => cb(null);
    reader.readAsDataURL(file);
  }

  $("#pm-pfp").addEventListener("click", () => $("#file-pfp").click());
  $("#file-pfp").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    fileToDataUrl(f, "square", (data) => {
      if (!data) return;
      pendingPfp = data;
      const slot = $("#pm-pfp");
      slot.textContent = "";
      const img = document.createElement("img");
      img.src = data;
      slot.appendChild(img);
      const cam = document.createElement("span");
      cam.className = "cam";
      cam.innerHTML = "CHANGE<br />AVATAR";
      slot.appendChild(cam);
    });
  });
  $("#btn-bg").addEventListener("click", () => $("#file-bg").click());
  $("#file-bg").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    fileToDataUrl(f, "wide", (data) => {
      if (!data) return;
      pendingBg = data;
      applyHero();
    });
  });

  $("#pm-save").addEventListener("click", async () => {
    const err = $("#profile-err");
    err.textContent = "";
    const btn = $("#pm-save");
    btn.disabled = true;
    btn.textContent = "saving…";
    try {
      const body = {
        token,
        display: $("#p-display").value.trim(),
        bio: $("#p-bio").value,
        favGames: $("#p-games").value,
        hobbies: $("#p-hobbies").value,
        bgStyle: bgChoice,
      };
      if (pendingBg !== undefined) body.bg = pendingBg;
      let r = await api("/api/profile/update", { method: "POST", body });
      if (r.ok && pendingPfp !== undefined) {
        r = await api("/api/profile/pfp", { method: "POST", body: { token, pfp: pendingPfp } });
      }
      if (!r.ok) {
        err.textContent = r.data.error || "couldn't save";
        return;
      }
      me = r.data.user;
      paintUserPanel();
      $("#profile-overlay").classList.remove("show");
      loadMembers();
      notifyShell();
      toast("profile saved", "ok");
    } finally {
      btn.disabled = false;
      btn.textContent = "Save profile";
    }
  });

  /* ---------------- theme sync + shell messages ---------------- */
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (d.type === "xeno:theme" && d.vars && d.vars.accent) {
      document.documentElement.style.setProperty("--accent", d.vars.accent);
    }
    if (d.type === "xeno:openProfilePanel") {
      if (me) openProfile();
    }
  });

  /* ---------------- boot ---------------- */
  function paintUserPanel() {
    $("#up-letter").textContent = esc(((me.display || me.username || "?")[0]) || "?").toUpperCase();
    const pfpBox = $("#up-pfp");
    const old = pfpBox.querySelector("img");
    if (old) old.remove();
    if (me.pfp) {
      const img = document.createElement("img");
      img.src = me.pfp;
      pfpBox.insertBefore(img, pfpBox.firstChild);
    }
    $("#up-name").textContent = me.display || me.username;
    $("#up-tag").textContent = me.tag === "owner" ? "👑 owner" : "online";
  }

  async function boot() {
    if (token) {
      const r = await api("/api/auth/me?token=" + encodeURIComponent(token));
      if (r.ok) {
        me = r.data.user;
        if (r.data.banned) return showBan(r.data.banned);
        enterChat();
        return;
      }
      token = "";
      localStorage.removeItem(TOKEN_KEY);
    }
    show("auth");
    const pub = await api("/api/users/public");
    if (pub.ok && (pub.data.users || []).length === 0) setMode("signup");
  }

  function enterChat() {
    show("app");
    paintUserPanel();
    connectStream();
    loadMembers();
    refreshBans();
    api("/api/chat/recent").then((r) => {
      if (r.ok) renderHistory(r.data.msgs || []);
    });
    if (new URLSearchParams(location.search).get("panel") === "profile") {
      setTimeout(openProfile, 250);
    }
  }

  boot();
})();
