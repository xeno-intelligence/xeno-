/*
 * xeno games — grid + youtube-style player, all inside the games tab.
 * Data: /games.json (618 games). Votes + recently played live in localStorage.
 * Proxy-needing games ask the parent app for a scramjet-encoded url over
 * postMessage — the proxy core itself is never touched.
 */
(() => {
        const VOTE_KEY = "xeno:games:votes:v1";
        const RECENT_KEY = "xeno:games:recent:v1";
        const THEME_CACHE_KEY = "xeno:theme:vars:v1";

        const $ = (s) => document.querySelector(s);
        const sectionsEl = $("#sections");
        const countEl = $("#count");
        const qEl = $("#q");
        const browseEl = $("#browse");
        const playerEl = $("#player");
        const frame = $("#p-frame");
        const spin = $("#p-spin");
        const hint = $("#p-hint");

        let GAMES = [];
        let filter = "all";
        let query = "";
        let current = null; // game object currently open in the player
        let pendingProxyReq = 0;
        let spinTimer = 0;

        /* ---------------- storage ---------------- */

        function loadJson(key, fallback) {
                try {
                        const v = JSON.parse(localStorage.getItem(key) || "null");
                        return v == null ? fallback : v;
                } catch {
                        return fallback;
                }
        }

        let votes = loadJson(VOTE_KEY, {});
        let recent = loadJson(RECENT_KEY, []);

        function persist() {
                try {
                        localStorage.setItem(VOTE_KEY, JSON.stringify(votes));
                        localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
                } catch {}
        }

        /* ---------------- deterministic social-proof counts ---------------- */

        function hash(s) {
                let h = 2166136261;
                for (let i = 0; i < s.length; i++) {
                        h ^= s.charCodeAt(i);
                        h = Math.imul(h, 16777619);
                }
                return h >>> 0;
        }

        const baseLikes = (n) => 400 + (hash(n) % 42000);
        const baseDislikes = (n) => 20 + (hash(n + "d") % 8200);
        const fmt = (n) => n.toLocaleString("en-US");

        function likeCount(name) {
                return baseLikes(name) + (votes[name] === "like" ? 1 : 0);
        }

        function dislikeCount(name) {
                return baseDislikes(name) + (votes[name] === "dislike" ? 1 : 0);
        }

        /* ---------------- fallback tile art ---------------- */

        const HUES = [348, 215, 130, 25, 275, 190, 320, 55];

        function fallbackTile(name) {
                const h = HUES[hash(name) % HUES.length];
                const letter = (name[0] || "?").toUpperCase();
                const svg =
                        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
                        `<rect width="120" height="120" rx="18" fill="hsl(${h} 42% 20%)"/>` +
                        `<circle cx="96" cy="22" r="34" fill="hsl(${h} 55% 28%)" opacity="0.7"/>` +
                        `<text x="60" y="82" font-family="system-ui,sans-serif" font-size="56" font-weight="700" fill="hsl(${h} 85% 78%)" text-anchor="middle">${letter}</text></svg>`;
                return "data:image/svg+xml," + encodeURIComponent(svg);
        }

        /* ---------------- theme (vars pushed by the parent app) ---------------- */

        function applyThemeVars(vars) {
                if (!vars || typeof vars !== "object") return;
                const map = {
                        bg: "--bg",
                        surface: "--surface",
                        surfaceStrong: "--surface-strong",
                        line: "--line",
                        txt: "--txt",
                        txtDim: "--txt-dim",
                        accent: "--accent",
                };
                for (const [k, css] of Object.entries(map)) {
                        if (vars[k]) document.documentElement.style.setProperty(css, vars[k]);
                }
        }

        applyThemeVars(loadJson(THEME_CACHE_KEY, null));

        window.addEventListener("message", (e) => {
                const d = e.data;
                if (!d || typeof d !== "object") return;
                if (d.type === "xeno:theme") applyThemeVars(d.vars);
                if (d.type === "xeno:gamesCmd") {
                        if (d.cmd === "search") {
                                qEl.value = String(d.query || "");
                                query = qEl.value;
                                renderGrid();
                        } else if (d.cmd === "open") {
                                const g = GAMES.find(
                                        (x) => x.name.toLowerCase() === String(d.name || "").toLowerCase()
                                );
                                if (g) openGame(g);
                        }
                }
        });

        /* ---------------- parent bridge ---------------- */

        function askParent(msg) {
                try {
                        parent.postMessage(msg, "*");
                } catch {}
        /* let ctrl+k reach the shell's command palette from inside this page */
        window.addEventListener("keydown", (e) => {
                if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
                        e.preventDefault();
                        askParent({ type: "xeno:palette" });
                }
        });

        }

        function proxiedUrl(game) {
                return new Promise((resolve) => {
                        const reqId = "pq" + ++pendingProxyReq;
                        const onReply = (e) => {
                                const d = e.data;
                                if (d && d.type === "xeno:proxyUrl:reply" && d.reqId === reqId) {
                                        window.removeEventListener("message", onReply);
                                        resolve(d.url || game.url);
                                }
                        };
                        window.addEventListener("message", onReply);
                        askParent({ type: "xeno:proxyUrl", reqId, url: game.url });
                        setTimeout(() => {
                                window.removeEventListener("message", onReply);
                                resolve(game.url); // fall back to direct
                        }, 4000);
                });
        }

        /* ---------------- grid rendering ---------------- */

        const ICON_THUMB =
                '<svg viewBox="0 0 24 24"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
        const ICON_THUMB_DOWN =
                '<svg viewBox="0 0 24 24" style="transform: rotate(180deg)"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
        const ICON_HEART =
                '<svg viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>';
        const ICON_FLAME =
                '<svg viewBox="0 0 24 24"><path d="M12 2v4"/><path d="m16.2 7.8 2.9-2.9"/><path d="M18 12h4"/><path d="m16.2 16.2 2.9 2.9"/><path d="M12 18v4"/><path d="m4.9 19.1 2.9-2.9"/><path d="M2 12h4"/><path d="m4.9 4.9 2.9 2.9"/></svg>';
        const ICON_CLOCK =
                '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>';
        const ICON_GAMEPAD =
                '<svg viewBox="0 0 24 24"><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/></svg>';

        function makeTile(game) {
                const tile = document.createElement("button");
                tile.className = "tile";
                tile.type = "button";
                tile.title = game.name;

                const img = document.createElement("img");
                img.loading = "lazy";
                img.draggable = false;
                img.alt = game.name;
                img.src = game.image;
                img.addEventListener("error", () => {
                        img.src = fallbackTile(game.name);
                });

                const name = document.createElement("span");
                name.className = "tile-name";
                name.textContent = game.name;

                tile.append(img, name);

                if (game.new) {
                        const b = document.createElement("span");
                        b.className = "new-badge";
                        b.textContent = "NEW";
                        tile.appendChild(b);
                }

                const vote = votes[game.name];
                if (vote) {
                        const f = document.createElement("span");
                        f.className = "vote-flag " + vote;
                        f.innerHTML = vote === "like" ? ICON_THUMB : ICON_THUMB_DOWN;
                        tile.appendChild(f);
                }

                tile.addEventListener("click", () => openGame(game));
                return tile;
        }

        function makeSection(cls, iconSvg, title, list) {
                const sec = document.createElement("div");
                sec.className = "sec " + cls;

                const head = document.createElement("div");
                head.className = "sec-head";
                head.innerHTML = iconSvg + `<span class="sec-name"></span><span class="sec-n"></span>`;
                head.querySelector(".sec-name").textContent = title;
                head.querySelector(".sec-n").textContent = list.length;

                const grid = document.createElement("div");
                grid.className = "grid";
                for (const g of list) grid.appendChild(makeTile(g));

                sec.append(head, grid);
                return sec;
        }

        function matches(g) {
                if (!query) return true;
                return g.name.toLowerCase().includes(query.trim().toLowerCase());
        }

        function renderGrid() {
                sectionsEl.textContent = "";

                const q = query.trim().toLowerCase();
                const liked = GAMES.filter((g) => matches(g) && votes[g.name] === "like");
                const disliked = GAMES.filter((g) => matches(g) && votes[g.name] === "dislike");
                const mid = GAMES.filter(
                        (g) => matches(g) && !votes[g.name]
                );
                let shown = 0;

                if (filter === "all") {
                        if (liked.length) {
                                sectionsEl.appendChild(makeSection("liked", ICON_THUMB, "Liked Games", liked));
                                shown += liked.length;
                        }
                        if (mid.length) {
                                sectionsEl.appendChild(makeSection("plain", ICON_GAMEPAD, "All Games", mid));
                                shown += mid.length;
                        }
                        if (disliked.length) {
                                sectionsEl.appendChild(
                                        makeSection("disliked", ICON_THUMB_DOWN, "Disliked Games", disliked)
                                );
                                shown += disliked.length;
                        }
                        if (!shown) {
                                sectionsEl.appendChild(emptyEl(q ? "No games found" : "Nothing here yet"));
                        }
                } else if (filter === "liked") {
                        if (liked.length) {
                                sectionsEl.appendChild(makeSection("liked", ICON_THUMB, "Liked Games", liked));
                        } else {
                                sectionsEl.appendChild(emptyEl("No liked games yet"));
                        }
                        shown = liked.length;
                } else if (filter === "new") {
                        const fresh = GAMES.filter((g) => matches(g) && g.new);
                        if (fresh.length) {
                                sectionsEl.appendChild(makeSection("plain", ICON_FLAME, "New Games", fresh));
                        } else {
                                sectionsEl.appendChild(emptyEl("No new games right now"));
                        }
                        shown = fresh.length;
                } else if (filter === "recent") {
                        const byName = new Map(GAMES.map((g) => [g.name, g]));
                        const rec = recent.map((n) => byName.get(n)).filter((g) => g && matches(g));
                        if (rec.length) {
                                sectionsEl.appendChild(makeSection("plain", ICON_CLOCK, "Recently Played", rec));
                        } else {
                                sectionsEl.appendChild(emptyEl("Play something and it shows up here"));
                        }
                        shown = rec.length;
                }

                countEl.textContent = `${shown} of ${GAMES.length} games`;
        }

        function emptyEl(title) {
                const d = document.createElement("div");
                d.className = "empty";
                d.innerHTML = "<b></b>hit the search or try another filter";
                d.querySelector("b").textContent = title;
                return d;
        }

        /* ---------------- player ---------------- */

        function openGame(game) {
                current = game;
                browseEl.hidden = true;
                playerEl.hidden = false;

                $("#p-name").textContent = game.name;
                let host = "web game";
                try {
                        host = new URL(game.url).host;
                } catch {}
                $("#p-host").textContent = host;
                $("#p-mode").textContent = game.proxy ? "proxied" : "direct";
                $("#p-crumbs").textContent = "Games / " + game.name;

                renderVotes();
                renderUpNext(game);

                spin.classList.remove("gone");
                clearTimeout(spinTimer);
                spinTimer = setTimeout(() => spin.classList.add("gone"), 9000);

                const show = () => spin.classList.add("gone");
                frame.removeEventListener("load", show);
                frame.addEventListener("load", show, { once: true });

                if (game.proxy) {
                        proxiedUrl(game).then((url) => {
                                frame.src = url;
                        });
                } else {
                        frame.src = game.url;
                }

                // track recently played
                recent = [game.name, ...recent.filter((n) => n !== game.name)].slice(0, 30);
                persist();

                askParent({ type: "xeno:gameMeta", name: game.name });
        }

        function closePlayer() {
                current = null;
                frame.src = "about:blank"; // unloads the game, even cross-origin
                playerEl.hidden = true;
                browseEl.hidden = false;
                renderGrid();
                askParent({ type: "xeno:gameMeta", name: null });
        }

        function renderUpNext(from) {
                const box = $("#p-next");
                box.textContent = "";
                const pool = GAMES.filter((g) => g !== from);
                for (let i = pool.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [pool[i], pool[j]] = [pool[j], pool[i]];
                }
                for (const g of pool.slice(0, 9)) {
                        const card = document.createElement("button");
                        card.className = "next-card";
                        card.type = "button";
                        card.title = g.name;

                        const img = document.createElement("img");
                        img.loading = "lazy";
                        img.draggable = false;
                        img.alt = "";
                        img.src = g.image;
                        img.addEventListener("error", () => {
                                img.src = fallbackTile(g.name);
                        });

                        const name = document.createElement("span");
                        name.className = "next-name";
                        name.textContent = g.name;

                        card.append(img, name);
                        card.addEventListener("click", () => openGame(g));
                        box.appendChild(card);
                }
        }

        function renderVotes() {
                if (!current) return;
                const likeBtn = $("#v-like");
                const dislikeBtn = $("#v-dislike");
                likeBtn.querySelector("#v-like-n").textContent = fmt(likeCount(current.name));
                dislikeBtn.querySelector("#v-dislike-n").textContent = fmt(dislikeCount(current.name));
                likeBtn.classList.toggle("on", votes[current.name] === "like");
                dislikeBtn.classList.toggle("on", votes[current.name] === "dislike");
        }

        function vote(kind) {
                if (!current) return;
                votes[current.name] = votes[current.name] === kind ? undefined : kind;
                if (!votes[current.name]) delete votes[current.name];
                persist();
                renderVotes();
        }

        $("#v-like").addEventListener("click", () => vote("like"));
        $("#v-dislike").addEventListener("click", () => vote("dislike"));

        $("#p-back").addEventListener("click", closePlayer);

        /* the shell's back button asks us to leave the player */
        window.addEventListener("message", (e) => {
                const d = e.data;
                if (d && d.type === "xeno:gamesBack" && !playerEl.hidden) closePlayer();
        });

        /* fullscreen — the little button in the frame corner */
        $("#p-full").addEventListener("click", () => {
                if (document.fullscreenElement) {
                        document.exitFullscreen().catch(() => {});
                } else {
                        frame.requestFullscreen().catch(() => {});
                }
        });

        document.addEventListener("fullscreenchange", () => {
                hint.classList.toggle("show", !!document.fullscreenElement);
                if (document.fullscreenElement) {
                        setTimeout(() => hint.classList.remove("show"), 2600);
                }
        });

        /* open the game full-page in a real xeno tab */
        $("#p-open").addEventListener("click", () => {
                if (!current) return;
                askParent({ type: "xeno:navigate", raw: current.url, newTab: true });
        });

        /* ---------------- browse controls ---------------- */

        let searchTimer = 0;
        qEl.addEventListener("input", () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => {
                        query = qEl.value;
                        renderGrid();
                }, 110);
        });

        qEl.addEventListener("keydown", (e) => {
                if (e.key === "Escape") {
                        qEl.value = "";
                        query = "";
                        renderGrid();
                        qEl.blur();
                }
        });

        document.addEventListener("keydown", (e) => {
                if (e.key === "/" && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) {
                        e.preventDefault();
                        if (browseEl.hidden) return;
                        qEl.focus();
                }
        });

        document.getElementById("chips").addEventListener("click", (e) => {
                const chip = e.target.closest(".chip");
                if (!chip) return;
                filter = chip.dataset.filter;
                for (const c of document.querySelectorAll(".chip")) {
                        c.classList.toggle("active", c === chip);
                }
                renderGrid();
        });

        $("#btn-random").addEventListener("click", () => {
                if (!GAMES.length) return;
                openGame(GAMES[Math.floor(Math.random() * GAMES.length)]);
        });

        /* ---------------- boot ---------------- */

        fetch("/games.json")
                .then((r) => {
                        if (!r.ok) throw new Error("games.json " + r.status);
                        return r.json();
                })
                .then((data) => {
                        GAMES = (Array.isArray(data) ? data : []).filter(
                                (g) => g && g.name && g.url
                        );
                        renderGrid();
                })
                .catch((err) => {
                        console.error("xeno games: failed to load games.json", err);
                        sectionsEl.appendChild(emptyEl("Couldn't load the games list"));
                });
})();
