/*
 * xeno ai — bring-your-own-key chat
 * - drop an api key from groq / openai / gemini / openrouter / any
 *   openai-compatible host; the model list comes straight from that key
 * - the key lives in this browser's local storage, nowhere else
 * - system commands (play / open / search / game / watch, music controls,
 *   help) run 100% locally — they work with NO key at all
 */
(() => {
        const $ = (s) => document.querySelector(s);

        /* ---------------- theme ---------------- */
        function applyThemeVars(vars) {
                if (!vars) return;
                const map = { bg: "--bg", surface: "--surface", surfaceStrong: "--surface-strong", line: "--line", txt: "--txt", txtDim: "--txt-dim", accent: "--accent" };
                for (const [k, css] of Object.entries(map)) if (vars[k]) document.documentElement.style.setProperty(css, vars[k]);
        }
        try {
                applyThemeVars(JSON.parse(localStorage.getItem("xeno:theme:vars:v1") || "null"));
        } catch {}
        window.addEventListener("message", (e) => {
                const d = e.data;
                if (d && d.type === "xeno:theme") applyThemeVars(d.vars);
        });
        function askParent(msg) {
                try {
                        parent.postMessage(msg, "*");
                } catch {}
        }
        /* let ctrl+k reach the shell's command palette from inside this page */
        window.addEventListener("keydown", (e) => {
                if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
                        e.preventDefault();
                        askParent({ type: "xeno:palette" });
                }
        });


        /* ---------------- settings ---------------- */
        const CFG_KEY = "xeno:ai:v1";
        const PROVIDERS = {
                groq: { label: "Groq", base: "https://api.groq.com/openai/v1", gemini: false, keyUrl: "https://console.groq.com/keys" },
                openai: { label: "OpenAI", base: "https://api.openai.com/v1", gemini: false, keyUrl: "https://platform.openai.com/api-keys" },
                openrouter: { label: "OpenRouter", base: "https://openrouter.ai/api/v1", gemini: false, keyUrl: "https://openrouter.ai/keys" },
                gemini: { label: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta", gemini: true, keyUrl: "https://aistudio.google.com/apikey" },
                custom: { label: "Custom", base: "", gemini: false, keyUrl: "" },
        };
        let cfg = { provider: "groq", key: "", base: "", model: "", models: [] };
        try {
                Object.assign(cfg, JSON.parse(localStorage.getItem(CFG_KEY) || "{}"));
        } catch {}

        function saveCfg() {
                try {
                        localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
                } catch {}
        }
        function activeBase() {
                if (cfg.provider === "custom") return (cfg.base || "").replace(/\/+$/, "");
                return PROVIDERS[cfg.provider].base;
        }
        function hasKey() {
                return !!(cfg.key && activeBase());
        }

        async function fetchModels() {
                const base = activeBase();
                if (!base || !cfg.key) throw new Error("enter a key first");
                let names = [];
                if (PROVIDERS[cfg.provider].gemini) {
                        const r = await fetch(base + "/models?key=" + encodeURIComponent(cfg.key) + "&pageSize=100");
                        if (!r.ok) throw new Error("key rejected (" + r.status + ")");
                        const d = await r.json();
                        names = (d.models || [])
                                .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
                                .map((m) => String(m.name || "").replace(/^models\//, ""))
                                .filter(Boolean);
                } else {
                        const r = await fetch(base + "/models", { headers: { Authorization: "Bearer " + cfg.key } });
                        if (!r.ok) throw new Error("key rejected (" + r.status + ")");
                        const d = await r.json();
                        names = (d.data || []).map((m) => m.id).filter(Boolean);
                }
                names = [...new Set(names)].sort();
                cfg.models = names;
                if (!names.includes(cfg.model)) cfg.model = names[0] || "";
                saveCfg();
                renderModels();
                return names.length;
        }

        function renderModels() {
                const sel = $("#model-select");
                if (!hasKey() || !cfg.models.length) {
                        sel.innerHTML = '<option>no key</option>';
                        return;
                }
                sel.innerHTML = cfg.models.map((m) => `<option value="${esc(m)}"${m === cfg.model ? " selected" : ""}>${esc(m)}</option>`).join("");
        }
        $("#model-select").addEventListener("change", () => {
                cfg.model = $("#model-select").value;
                saveCfg();
        });

        /* ---------------- settings modal ---------------- */
        const overlay = $("#overlay");
        function openSettings() {
                $("#f-provider").value = cfg.provider;
                $("#f-base").value = cfg.base || "";
                $("#f-key").value = cfg.key || "";
                $("#f-base-wrap").hidden = cfg.provider !== "custom";
                $("#f-status").textContent = "";
                $("#key-note").innerHTML = keyNote();
                overlay.classList.add("on");
                setTimeout(() => $("#f-key").focus(), 60);
        }
        function keyNote() {
                const p = PROVIDERS[cfg.provider];
                const where = p.keyUrl ? ` grab a free one at <a href="${p.keyUrl}" target="_blank" rel="noreferrer">${p.keyUrl.replace(/^https?:\/\//, "")}</a>.` : "";
                return "stored in this browser's local storage only." + where;
        }
        $("#btn-settings").addEventListener("click", openSettings);
        $("#under-open").addEventListener("click", openSettings);
        $("#btn-close").addEventListener("click", () => overlay.classList.remove("on"));
        overlay.addEventListener("click", (e) => {
                if (e.target === overlay) overlay.classList.remove("on");
        });
        $("#f-provider").addEventListener("change", () => {
                cfg.provider = $("#f-provider").value;
                $("#f-base-wrap").hidden = cfg.provider !== "custom";
                $("#key-note").innerHTML = keyNote();
        });
        $("#f-peek").addEventListener("click", () => {
                const k = $("#f-key");
                k.type = k.type === "password" ? "text" : "password";
                $("#f-peek").textContent = k.type === "password" ? "show" : "hide";
        });
        $("#f-fetch").addEventListener("click", async () => {
                cfg.key = $("#f-key").value.trim();
                cfg.base = $("#f-base").value.trim();
                const st = $("#f-status");
                st.className = "status";
                st.textContent = "checking key…";
                try {
                        const n = await fetchModels();
                        st.className = "status ok";
                        st.textContent = "key works — " + n + " models found. hit save.";
                } catch (err) {
                        st.className = "status bad";
                        st.textContent = String(err.message || err);
                }
        });
        $("#f-save").addEventListener("click", async () => {
                cfg.key = $("#f-key").value.trim();
                cfg.base = $("#f-base").value.trim();
                saveCfg();
                const st = $("#f-status");
                if (hasKey() && !cfg.models.length) {
                        st.className = "status";
                        st.textContent = "loading models…";
                        try {
                                await fetchModels();
                        } catch (err) {
                                st.className = "status bad";
                                st.textContent = String(err.message || err);
                                return;
                        }
                }
                renderModels();
                refreshUnder();
                overlay.classList.remove("on");
                addAiNote(
                        hasKey()
                                ? `locked in. using **${PROVIDERS[cfg.provider].label}** with **${cfg.model || "default model"}**. system commands keep working no matter what.`
                                : "no key set — ai replies are off, but system commands still work. hit the gear to add one."
                );
        });
        function refreshUnder() {
                $("#under-note").textContent = hasKey()
                        ? PROVIDERS[cfg.provider].label + " · " + (cfg.model || "no model picked") + " · key stays local ·"
                        : "system commands work without a key ·";
        }

        /* ---------------- markdown-lite ---------------- */
        function esc(s) {
                const d = document.createElement("div");
                d.textContent = s == null ? "" : String(s);
                return d.innerHTML;
        }
        function md(src) {
                const blocks = [];
                let text = esc(src);
                text = text.replace(/```([a-zA-Z0-9+#-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
                        blocks.push('<pre><code>' + code.replace(/\n$/, "") + "</code></pre>");
                        return "\x00B" + (blocks.length - 1) + "\x00";
                });
                text = text
                        .replace(/`([^`\n]+)`/g, "<code>$1</code>")
                        .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
                        .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<i>$2</i>")
                        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
                const lines = text.split("\n");
                let out = "", list = null;
                const closeList = () => {
                        if (list) { out += "</" + list + ">"; list = null; }
                };
                for (const raw of lines) {
                        const line = raw.trimEnd();
                        let m;
                        if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
                                if (list !== "ul") { closeList(); out += "<ul>"; list = "ul"; }
                                out += "<li>" + m[1] + "</li>";
                                continue;
                        }
                        if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
                                if (list !== "ol") { closeList(); out += "<ol>"; list = "ol"; }
                                out += "<li>" + m[1] + "</li>";
                                continue;
                        }
                        if (/^#{1,6}\s+/.test(line)) {
                                closeList();
                                out += "<p><b>" + line.replace(/^#{1,6}\s+/, "") + "</b></p>";
                                continue;
                        }
                        if (!line.trim()) { closeList(); continue; }
                        closeList();
                        out += "<p>" + line + "</p>";
                }
                closeList();
                out = out.replace(/\x00B(\d+)\x00/g, (_, i) => blocks[+i]);
                return out;
        }

        /* ---------------- chat rendering ---------------- */
        const chatInner = $("#chat-inner");
        let msgs = []; // {role, content}
        let generating = false;
        let aborter = null;

        function scrollDown() {
                const c = $("#chat");
                c.scrollTop = c.scrollHeight;
        }
        function hideWelcome() {
                const w = $("#welcome");
                if (w) w.remove();
        }
        function userMsg(text) {
                hideWelcome();
                const el = document.createElement("div");
                el.className = "msg user";
                el.innerHTML = '<div class="avatar">you</div><div class="bubble"><div class="body"></div></div>';
                el.querySelector(".body").textContent = text;
                chatInner.appendChild(el);
                scrollDown();
        }
        function cmdMsg(text, resultLine) {
                hideWelcome();
                const el = document.createElement("div");
                el.className = "msg cmd";
                el.innerHTML =
                        '<div class="avatar">⚡</div><div class="bubble"><div class="body"><svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg><span class="t"></span></div><div class="who" style="margin-top:7px"></div></div>';
                el.querySelector(".t").textContent = text;
                el.querySelector(".who").textContent = resultLine;
                chatInner.appendChild(el);
                scrollDown();
        }
        function aiMsgLive() {
                hideWelcome();
                const el = document.createElement("div");
                el.className = "msg ai";
                el.innerHTML =
                        '<div class="avatar"><svg viewBox="0 0 24 24"><path d="M12 2l2.4 6.1L21 9.9l-5 4.2 1.7 6.4L12 17l-5.7 3.5L8 14.1 3 9.9l6.6-.8L12 2z"/></svg></div><div class="bubble"><div class="who">xeno ai</div><div class="body"><span class="typing"><i></i><i></i><i></i></span></div></div>';
                chatInner.appendChild(el);
                scrollDown();
                return el.querySelector(".body");
        }
        function addAiNote(text) {
                hideWelcome();
                const el = document.createElement("div");
                el.className = "msg ai";
                el.innerHTML =
                        '<div class="avatar"><svg viewBox="0 0 24 24"><path d="M12 2l2.4 6.1L21 9.9l-5 4.2 1.7 6.4L12 17l-5.7 3.5L8 14.1 3 9.9l6.6-.8L12 2z"/></svg></div><div class="bubble"><div class="who">xeno ai</div><div class="body"></div></div>';
                el.querySelector(".body").innerHTML = md(text);
                chatInner.appendChild(el);
                scrollDown();
        }
        function addError(text) {
                const el = document.createElement("div");
                el.className = "msg ai";
                el.innerHTML = '<div class="avatar">!</div><div class="bubble"><div class="body"><div class="err"></div></div></div>';
                el.querySelector(".err").textContent = text;
                chatInner.appendChild(el);
                scrollDown();
        }

        /* ---------------- system command engine (no key needed) ---------------- */
        const HELP_TEXT = [
                "**system commands** — run locally, no api key needed:",
                "- `play <song>` — plays any song instantly (e.g. *play not like us*)",
                "- `pause` / `resume` / `next song` / `previous song` — control playback",
                "- `open <site or url>` — opens a site (e.g. *open youtube.com*)",
                "- `search <query>` — web search in a new tab",
                "- `game <name>` — finds a game in the arcade",
                "- `watch <title>` — finds a movie or show",
                "- `help` — this list",
                "everything else goes to your ai model (needs a key in settings).",
        ].join("\n");

        function trySystemCommand(raw) {
                const text = raw.trim();
                const low = text.toLowerCase();
                const m = (re) => low.match(re);
                let mm;

                if (low === "help" || low === "commands" || low === "what can you do") {
                        addAiNote(HELP_TEXT);
                        return true;
                }
                if ((mm = m(/^(?:play|listen to|put on)\s+(.+)$/))) {
                        cmdMsg(text, "playing “" + mm[1] + "” — no key needed ⚡");
                        askParent({ type: "xeno:musicPlay", query: mm[1].trim() });
                        return true;
                }
                if (/^(pause|resume|playpause)$/.test(low)) {
                        cmdMsg(text, low === "pause" ? "pausing ⚡" : "resuming ⚡");
                        askParent({ type: "xeno:musicCtl", cmd: "playpause" });
                        return true;
                }
                if (/^(next|skip|next song|skip song)$/.test(low)) {
                        cmdMsg(text, "next track ⚡");
                        askParent({ type: "xeno:musicCtl", cmd: "next" });
                        return true;
                }
                if (/^(previous|prev|previous song|back)$/.test(low)) {
                        cmdMsg(text, "previous track ⚡");
                        askParent({ type: "xeno:musicCtl", cmd: "prev" });
                        return true;
                }
                if ((mm = m(/^(?:open|go to|visit|launch)\s+(.+)$/))) {
                        const target = mm[1].trim().replace(/^["']|["']$/g, "");
                        const looksUrl = /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(target) || /^https?:\/\//i.test(target);
                        cmdMsg(text, looksUrl ? "opening " + target + " ⚡" : "searching for “" + target + "” ⚡");
                        askParent({ type: "xeno:navigate", raw: looksUrl ? target : target, newTab: false, forceSearch: !looksUrl });
                        return true;
                }
                if ((mm = m(/^(?:search|google|look up|find)\s+(.+)$/))) {
                        cmdMsg(text, "searching the web for “" + mm[1] + "” ⚡");
                        askParent({ type: "xeno:webSearch", query: mm[1].trim() });
                        return true;
                }
                if ((mm = m(/^(?:game|games|arcade)\s+(.+)$/))) {
                        cmdMsg(text, "searching games for “" + mm[1] + "” ⚡");
                        askParent({ type: "xeno:gamesSearch", query: mm[1].trim() });
                        return true;
                }
                if ((mm = m(/^(?:watch|movie|movies|tv|show|series)\s+(.+)$/))) {
                        cmdMsg(text, "searching movies & tv for “" + mm[1] + "” ⚡");
                        askParent({ type: "xeno:moviesSearch", query: mm[1].trim() });
                        return true;
                }
                return false;
        }

        /* ---------------- llm streaming ---------------- */
        const SYS_PROMPT =
                "You are xeno ai, the built-in assistant of the xeno browser — a slick proxy browser made for students. " +
                "Be friendly, casual and helpful. Keep answers tight unless asked for detail. " +
                "You can mention that system commands exist: play <song>, open <site>, search <query>, game <name>, watch <title> — they run without any api key.";

        async function streamLLM() {
                const body = aiMsgLive();
                const cursor = () => {};
                let acc = "";
                aborter = new AbortController();
                generating = true;
                setSendState();

                const finish = () => {
                        generating = false;
                        aborter = null;
                        setSendState();
                        if (!acc.trim()) {
                                body.innerHTML = '<div class="err">empty response — try another model</div>';
                        }
                };

                try {
                        const base = activeBase();
                        const isGemini = PROVIDERS[cfg.provider].gemini;
                        let url, payload;
                        if (isGemini) {
                                url =
                                        base +
                                        "/models/" +
                                        encodeURIComponent(cfg.model) +
                                        ":streamGenerateContent?alt=sse&key=" +
                                        encodeURIComponent(cfg.key);
                                payload = {
                                        systemInstruction: { parts: [{ text: SYS_PROMPT }] },
                                        contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
                                };
                        } else {
                                url = base + "/chat/completions";
                                payload = {
                                        model: cfg.model,
                                        stream: true,
                                        messages: [{ role: "system", content: SYS_PROMPT }, ...msgs.map((m) => ({ role: m.role, content: m.content }))],
                                };
                        }
                        const res = await fetch(url, {
                                method: "POST",
                                signal: aborter.signal,
                                headers: Object.assign(
                                        { "Content-Type": "application/json" },
                                        isGemini ? {} : { Authorization: "Bearer " + cfg.key }
                                ),
                                body: JSON.stringify(payload),
                        });
                        if (!res.ok) {
                                let msg = "http " + res.status;
                                try {
                                        const j = await res.json();
                                        msg = (j.error && (j.error.message || j.error)) || msg;
                                } catch {}
                                throw new Error(String(msg).slice(0, 300));
                        }
                        const reader = res.body.getReader();
                        const dec = new TextDecoder();
                        let buf = "";
                        for (;;) {
                                const { done, value } = await reader.read();
                                if (done) break;
                                buf += dec.decode(value, { stream: true });
                                const parts = buf.split("\n");
                                buf = parts.pop();
                                for (const line of parts) {
                                        const t = line.trim();
                                        if (!t.startsWith("data:")) continue;
                                        const data = t.slice(5).trim();
                                        if (data === "[DONE]") continue;
                                        try {
                                                const j = JSON.parse(data);
                                                let piece = "";
                                                if (isGemini) {
                                                        piece = (((j.candidates || [])[0] || {}).content || {}).parts
                                                                ? j.candidates[0].content.parts.map((p) => p.text || "").join("")
                                                                : "";
                                                } else {
                                                        piece = (((j.choices || [])[0] || {}).delta || {}).content || "";
                                                }
                                                if (piece) {
                                                        acc += piece;
                                                        body.innerHTML = md(acc) + '<span class="cursor"></span>';
                                                        scrollDown();
                                                }
                                        } catch {}
                                }
                        }
                        finish();
                } catch (err) {
                        generating = false;
                        aborter = null;
                        setSendState();
                        if (String(err.name) === "AbortError") {
                                if (acc.trim()) body.innerHTML = md(acc + "\n\n*(stopped)*");
                                else body.innerHTML = "<i>stopped.</i>";
                                return;
                        }
                        body.innerHTML =
                                '<div class="err">' +
                                esc("couldn't reach " + PROVIDERS[cfg.provider].label + ": " + (err.message || err)) +
                                '</div><div class="who" style="margin-top:7px">check the key / model, or pick another source in settings</div>';
                }
        }

        function setSendState() {
                const b = $("#btn-send");
                b.classList.toggle("stop", generating);
                b.title = generating ? "Stop" : "Send";
                b.innerHTML = generating
                        ? '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>'
                        : '<svg viewBox="0 0 24 24"><path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z"/></svg>';
        }

        /* ---------------- send flow ---------------- */
        function send() {
                const ta = $("#input");
                const text = ta.value.trim();
                if (!text || generating) return;
                ta.value = "";
                autoGrow();

                if (trySystemCommand(text)) return;

                if (!hasKey()) {
                        addAiNote(
                                "**i need a key for that one.** system commands (`play …`, `open …`, `search …`, `game …`, `watch …`) work without one — everything else needs your own api key. hit the ⚙ up top, it takes 30 seconds."
                        );
                        return;
                }
                if (!cfg.model) {
                        addAiNote("**pick a model** from the dropdown up top (the list comes from your key).");
                        return;
                }
                userMsg(text);
                msgs.push({ role: "user", content: text });
                streamLLM().then(() => {
                        const lastBody = [...chatInner.querySelectorAll(".msg.ai .body")].pop();
                        const plain = lastBody ? lastBody.textContent : "";
                        if (plain) msgs.push({ role: "assistant", content: plain });
                });
        }

        $("#btn-send").addEventListener("click", () => {
                if (generating && aborter) aborter.abort();
                else send();
        });
        $("#input").addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                }
        });
        function autoGrow() {
                const ta = $("#input");
                ta.style.height = "auto";
                ta.style.height = Math.min(ta.scrollHeight, 130) + "px";
        }
        $("#input").addEventListener("input", autoGrow);
        $("#btn-clear").addEventListener("click", () => {
                msgs = [];
                chatInner.innerHTML = "";
                chatInner.appendChild(welcomeEl());
                buildPresets();
        });
        function welcomeEl() {
                const tpl = $("#welcome");
                if (tpl) return tpl;
                const d = document.createElement("div");
                d.className = "welcome";
                d.id = "welcome";
                d.innerHTML = '<div class="big"><svg viewBox="0 0 24 24"><path d="M12 2l2.4 6.1L21 9.9l-5 4.2 1.7 6.4L12 17l-5.7 3.5L8 14.1 3 9.9l6.6-.8L12 2z"/></svg></div><h1>hey. what\'s up?</h1><p>fresh chat. system commands still work — <b>play not like us</b>, <b>open youtube.com</b>.</p>';
                return d;
        }

        /* ---------------- presets ---------------- */
        const PRESETS = [
                { t: "play not like us", cmd: true },
                { t: "open youtube.com", cmd: true },
                { t: "search best study snacks", cmd: true },
                { t: "watch dune", cmd: true },
                { t: "game slope", cmd: true },
                { t: "explain photosynthesis like i'm 5" },
                { t: "write a hashtag poem about monday" },
                { t: "help me cram for a history test" },
        ];
        function buildPresets() {
                const box = $("#presets");
                if (!box) return;
                box.textContent = "";
                for (const p of PRESETS) {
                        const b = document.createElement("button");
                        b.className = "preset" + (p.cmd ? " cmd" : "");
                        b.textContent = p.t;
                        b.addEventListener("click", () => {
                                $("#input").value = p.t;
                                send();
                        });
                        box.appendChild(b);
                }
        }

        /* ---------------- boot ---------------- */
        renderModels();
        refreshUnder();
        buildPresets();
        setSendState();
        $("#input").focus();
})();
