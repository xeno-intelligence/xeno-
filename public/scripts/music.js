/*
 * xeno music — real catalog search + a hidden full-song player.
 *
 * How it works:
 *  - search hits the server (/api/music/search), which proxies the public
 *    iTunes catalog API: real songs, artists, albums, artwork.
 *  - when you play something, the page resolves a full-length stream for
 *    "artist - title" via /api/music/yt and plays it inside an INVISIBLE
 *    2x2px iframe (the "hidden player") controlled over postMessage.
 *    you get the full song; the UI stays 100% xeno.
 *  - if the hidden stream can't start, it falls back to the official
 *    30-second preview so the song always plays.
 *  - likes, playlists, recents + queue live in localStorage.
 */
(() => {
        const LIKE_KEY = "xeno:music:liked:v1";
        const PL_KEY = "xeno:music:playlists:v1";
        const RECENT_KEY = "xeno:music:recent:v1";
        const THEME_CACHE_KEY = "xeno:theme:vars:v1";

        const $ = (s) => document.querySelector(s);
        const sectionsEl = $("#sections");
        const countEl = $("#count");
        const qEl = $("#q");
        const browseEl = $("#browse");
        const plviewEl = $("#plview");
        const ytframe = $("#yt-host");
        const audio = $("#aud");

        /* ---------------- storage ---------------- */

        function loadJson(key, fallback) {
                try {
                        const v = JSON.parse(localStorage.getItem(key) || "null");
                        return v == null ? fallback : v;
                } catch {
                        return fallback;
                }
        }
        function saveJson(key, val) {
                try {
                        localStorage.setItem(key, JSON.stringify(val));
                } catch {}
        }

        let liked = loadJson(LIKE_KEY, []);
        let playlists = loadJson(PL_KEY, []);
        let recent = loadJson(RECENT_KEY, []);

        /* ---------------- state ---------------- */

        let filter = "home"; // home | liked | playlists
        let query = "";
        let results = []; // current search results
        let openPl = null; // playlist object open in detail view
        let queue = [];
        let qpos = -1;
        let current = null; // track object
        let mode = null; // 'full' | 'preview'
        let playing = false;
        let shuffle = false;
        let repeat = 0; // 0 off, 1 all, 2 one
        let ytReady = false; // got an infoDelivery from this video
        let ytHandshake = 0;
        let fallbackTimer = 0;
        let seeking = false;
        let loadToken = 0;
        let homeRows = null; // recommended rows (Top Hits / Pop / ...)
        let homeLoading = true;

        /* ---------------- theme ---------------- */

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
                if (d.type === "xeno:musicCmd") musicCmd(d.cmd);
        });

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

        /* ---------------- helpers ---------------- */

        const esc = (s) => String(s == null ? "" : s);
        function fmtTime(sec) {
                sec = Math.max(0, Math.floor(sec || 0));
                const m = Math.floor(sec / 60);
                const s = sec % 60;
                return m + ":" + String(s).padStart(2, "0");
        }

        let toastTimer = 0;
        function toast(msg) {
                const t = $("#toast");
                t.textContent = msg;
                t.classList.add("show");
                clearTimeout(toastTimer);
                toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
        }

        const ART_FALLBACK =
                "data:image/svg+xml," +
                encodeURIComponent(
                        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="rgba(255,255,255,.07)"/><path d="M19 34V15l14-2.5V31" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15.5" cy="34" r="3.6" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.2"/><circle cx="29.5" cy="31" r="3.6" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.2"/></svg>'
                );

        /* ---------------- playback engine ---------------- */

        function stopAll() {
                clearTimeout(fallbackTimer);
                clearInterval(ytHandshake);
                try {
                        ytCmd("stopVideo");
                } catch {}
                ytframe.src = "about:blank";
                audio.pause();
                audio.removeAttribute("src");
                playing = false;
                mode = null;
        }

        function ytCmd(func, args) {
                try {
                        ytframe.contentWindow?.postMessage(
                                JSON.stringify({ event: "command", func, args: args || [] }),
                                "*"
                        );
                } catch {}
        }

        window.addEventListener("message", (e) => {
                if (e.origin !== "https://www.youtube.com") return;
                let d = e.data;
                if (typeof d === "string") {
                        try {
                                d = JSON.parse(d);
                        } catch {
                                return;
                        }
                }
                if (!d || typeof d !== "object") return;

                if (d.event === "infoDelivery" && d.info) {
                        const info = d.info;
                        if (!ytReady) {
                                ytReady = true;
                                clearInterval(ytHandshake);
                                ytCmd("setVolume", [Number($("#b-vol").value)]);
                        }
                        const st = info.playerState;
                        if (st === 1 || st === 3) {
                                // playing or buffering — the full song is real
                                clearTimeout(fallbackTimer);
                                if (st === 1) setPlaying(true);
                        } else if (st === 2) {
                                setPlaying(false);
                        } else if (st === 0) {
                                setPlaying(false);
                                onEnded();
                        }
                        if (!seeking) {
                                const cur = info.currentTime || 0;
                                const dur = info.duration || 0;
                                updateProgress(cur, dur);
                        }
                }
        });

        function playFull(track, token) {
                mode = "full";
                ytReady = false;
                setBadge("full");
                $("#b-src").hidden = false;
                const q = encodeURIComponent(
                        (track.artist ? track.artist + " " : "") + track.title + " audio"
                );
                // resolve the stream, then load it into the hidden frame
                fetch("/api/music/yt?q=" + q)
                        .then((r) => r.json())
                        .then((d) => {
                                if (token !== loadToken) return;
                                const vid = d.results && d.results[0] && d.results[0].id;
                                if (!vid) {
                                        playPreview(track, token, true);
                                        return;
                                }
                                startHandshake();
                                ytframe.src =
                                        "https://www.youtube.com/embed/" +
                                        vid +
                                        "?enablejsapi=1&autoplay=1&playsinline=1&controls=0&rel=0&origin=" +
                                        encodeURIComponent(location.origin);
                                // if nothing confirms playback in 12s -> preview
                                clearTimeout(fallbackTimer);
                                fallbackTimer = setTimeout(() => {
                                        if (token === loadToken && !ytReady) playPreview(track, token, true);
                                }, 12000);
                        })
                        .catch(() => {
                                if (token === loadToken) playPreview(track, token, true);
                        });
        }

        function startHandshake() {
                clearInterval(ytHandshake);
                ytHandshake = setInterval(() => {
                        if (ytReady) {
                                clearInterval(ytHandshake);
                                return;
                        }
                        try {
                                ytframe.contentWindow?.postMessage(
                                        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
                                        "*"
                                );
                        } catch {}
                }, 700);
        }

        async function playPreview(track, token, silent) {
                if (!track.preview) {
                        // last resort: look up the official preview by name
                        try {
                                const r = await fetch(
                                        "/api/music/search?q=" +
                                                encodeURIComponent((track.artist ? track.artist + " " : "") + track.title)
                                );
                                const d = await r.json();
                                if (token !== loadToken) return;
                                const hit = (d.results || []).find(
                                        (t) => t.preview && t.title.toLowerCase() === String(track.title).toLowerCase()
                                );
                                if (hit) track.preview = hit.preview;
                        } catch {}
                }
                if (!track.preview) {
                        if (!silent) toast("couldn't find a way to play that one");
                        setPlaying(false);
                        return;
                }
                mode = "preview";
                setBadge("prev");
                $("#b-src").hidden = false;
                audio.src = track.preview;
                audio.volume = Number($("#b-vol").value) / 100;
                audio.play().catch(() => setPlaying(false));
        }

        function setBadge(kind) {
                const b = $("#b-src");
                b.classList.toggle("full", kind === "full");
                b.classList.toggle("prev", kind === "prev");
                b.textContent = kind === "full" ? "full song" : "30s preview";
        }

        function playTrack(track, list) {
                if (list) {
                        queue = list.slice();
                        qpos = queue.findIndex((t) => t.id === track.id);
                        if (qpos === -1) {
                                queue.unshift(track);
                                qpos = 0;
                        }
                }
                current = track;
                loadToken++;
                const token = loadToken;
                stopAll();
                renderBarMeta();
                renderRowsPlaying();
                pushRecent(track);
                playFull(track, token);
                syncParent();
        }

        function onEnded() {
                if (repeat === 2) {
                        playTrack(current); // replay same
                        return;
                }
                nextTrack(true);
        }

        function nextTrack(auto) {
                if (!queue.length) return;
                let idx;
                if (shuffle && queue.length > 1) {
                        do {
                                idx = Math.floor(Math.random() * queue.length);
                        } while (idx === qpos);
                } else {
                        idx = qpos + 1;
                }
                if (idx >= queue.length) {
                        if (repeat === 1 || !auto) idx = 0;
                        else {
                                setPlaying(false);
                                return;
                        }
                }
                qpos = idx;
                playTrack(queue[qpos]);
        }

        function prevTrack() {
                if (!queue.length) return;
                const cur = currentProgress();
                if (cur > 4) {
                        seekTo(0);
                        return;
                }
                let idx = qpos - 1;
                if (idx < 0) idx = repeat === 1 ? queue.length - 1 : 0;
                qpos = idx;
                playTrack(queue[qpos]);
        }

        function togglePlay() {
                if (!current) {
                        // nothing yet — play liked, recent or first playlist
                        const seed = liked.length ? liked : recent.length ? recent : null;
                        if (seed) playTrack(seed[0], seed);
                        else toast("search a song and hit play");
                        return;
                }
                if (mode === "full") {
                        ytCmd(playing ? "pauseVideo" : "playVideo");
                        if (!playing) setPlaying(true); // optimistic; events correct it
                } else if (mode === "preview") {
                        if (audio.paused) {
                                audio.play().catch(() => {});
                                setPlaying(true);
                        } else {
                                audio.pause();
                                setPlaying(false);
                        }
                }
        }

        function musicCmd(cmd) {
                if (cmd === "playpause") togglePlay();
                else if (cmd === "next") nextTrack(false);
                else if (cmd === "prev") prevTrack();
                else if (cmd && typeof cmd === "object" && cmd.op === "playquery") playQuery(String(cmd.query || ""));
        }

        /* play a song by name without anyone touching the tab — used by the
           AI tab / command palette: finds the best match and starts it */
        async function playQuery(q) {
                q = q.trim();
                if (!q) return;
                try {
                        const r = await fetch("/api/music/search?q=" + encodeURIComponent(q));
                        const d = await r.json();
                        const hits = (d.results || []).filter((t) => t && t.title);
                        if (!hits.length) {
                                toast("couldn't find \"" + q + "\"");
                                return;
                        }
                        playTrack(hits[0], hits);
                } catch {
                        toast("couldn't play \"" + q + "\" — server unreachable");
                }
        }

        function currentProgress() {
                if (mode === "full") {
                        const v = lastYtInfo || { currentTime: 0, duration: 0 };
                        return v.currentTime || 0;
                }
                return audio.currentTime || 0;
        }

        function seekTo(sec) {
                if (mode === "full") ytCmd("seekTo", [sec, true]);
                else if (mode === "preview") audio.currentTime = sec;
        }

        let lastYtInfo = null;
        function updateProgress(cur, dur) {
                lastYtInfo = { currentTime: cur, duration: dur };
                if (seeking) return;
                $("#b-cur").textContent = fmtTime(cur);
                $("#b-dur").textContent = fmtTime(dur || (current && current.duration) || 0);
                if (dur > 0) $("#b-seek").value = String(Math.round((cur / dur) * 1000));
        }

        audio.addEventListener("timeupdate", () => {
                if (!seeking) updateProgress(audio.currentTime || 0, audio.duration || 0);
        });
        audio.addEventListener("ended", onEnded);
        audio.addEventListener("waiting", () => {
                if (mode === "preview") setPlaying(true);
        });
        audio.addEventListener("playing", () => {
                if (mode === "preview") setPlaying(true);
        });
        audio.addEventListener("pause", () => {
                if (mode === "preview") setPlaying(false);
        });

        function setPlaying(v) {
                playing = v;
                $("#b-play-ic").innerHTML = v
                        ? '<rect x="5.5" y="4" width="4.5" height="16" rx="1.2"/><rect x="14" y="4" width="4.5" height="16" rx="1.2"/>'
                        : '<polygon points="6 4 20 12 6 20 6 4"/>';
                syncParent();
                renderRowsPlaying();
        }

        function renderBarMeta() {
                $("#b-title").textContent = current ? current.title : "Nothing playing";
                $("#b-artist").textContent = current
                        ? current.artist + (current.album ? " — " + current.album : "")
                        : "pick a song to start";
                $("#b-art").src = current && current.art ? current.art : ART_FALLBACK;
                if (current) {
                        $("#b-cur").textContent = "0:00";
                        $("#b-dur").textContent = fmtTime(current.duration || 0);
                }
        }

        function syncParent() {
                askParent({
                        type: "xeno:musicState",
                        title: current ? current.title : null,
                        artist: current ? current.artist : null,
                        art: current && current.art ? current.art : null,
                        playing,
                });
        }

        /* ---------------- library ops ---------------- */

        function pushRecent(track) {
                recent = [track, ...recent.filter((t) => t.id !== track.id)].slice(0, 14);
                saveJson(RECENT_KEY, recent);
        }

        function isLiked(track) {
                return liked.some((t) => t.id === track.id);
        }

        function toggleLike(track) {
                if (isLiked(track)) liked = liked.filter((t) => t.id !== track.id);
                else liked = [track, ...liked];
                saveJson(LIKE_KEY, liked);
                render();
        }

        function createPlaylist(name) {
                const pl = { id: "pl" + Date.now().toString(36), name, tracks: [] };
                playlists.push(pl);
                saveJson(PL_KEY, playlists);
                return pl;
        }

        function addToPlaylist(pl, track) {
                if (pl.tracks.some((t) => t.id === track.id)) {
                        toast("already in " + pl.name);
                        return;
                }
                pl.tracks.push(track);
                saveJson(PL_KEY, playlists);
                toast("added to " + pl.name);
                render();
        }

        /* ---------------- rendering ---------------- */

        const SVG = {
                heart: '<svg viewBox="0 0 24 24"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
                plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
                x: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
                clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
                flame: '<svg viewBox="0 0 24 24"><path d="M12 2v4"/><path d="m16.2 7.8 2.9-2.9"/><path d="M18 12h4"/><path d="m16.2 16.2 2.9 2.9"/><path d="M12 18v4"/><path d="m4.9 19.1 2.9-2.9"/><path d="M2 12h4"/><path d="m4.9 4.9 2.9 2.9"/></svg>',
                list: '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h12"/></svg>',
                play: '<svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
        };

        function makeSection(iconSvg, title, count) {
                const sec = document.createElement("div");
                sec.className = "sec";
                const head = document.createElement("div");
                head.className = "sec-head";
                head.innerHTML = iconSvg + '<span class="sec-name"></span><span class="sec-n"></span>';
                head.querySelector(".sec-name").textContent = title;
                head.querySelector(".sec-n").textContent = count;
                sec.appendChild(head);
                return sec;
        }

        function makeTrackRow(track, list, opts = {}) {
                const row = document.createElement("button");
                row.className = "trow";
                row.type = "button";
                row.dataset.tid = track.id;

                const art = document.createElement("img");
                art.className = "art";
                art.loading = "lazy";
                art.src = track.art || ART_FALLBACK;
                art.addEventListener("error", () => (art.src = ART_FALLBACK));

                const tt = document.createElement("div");
                tt.className = "tt";
                const t1 = document.createElement("div");
                t1.className = "t1";
                t1.innerHTML = '<span class="eq" ><i></i><i></i><i></i></span><span class="nm"></span>';
                t1.querySelector(".nm").textContent = track.title;
                const t2 = document.createElement("div");
                t2.className = "t2";
                t2.textContent = track.artist + (track.year ? " • " + track.year : "");
                tt.append(t1, t2);

                const alb = document.createElement("div");
                alb.className = "alb";
                alb.textContent = track.album || "";

                const acts = document.createElement("div");
                acts.className = "acts";

                const heart = document.createElement("span");
                heart.className = "icon-btn heart" + (isLiked(track) ? " on" : "");
                heart.innerHTML = SVG.heart;
                heart.title = isLiked(track) ? "Unlike" : "Like";
                heart.addEventListener("click", (e) => {
                        e.stopPropagation();
                        toggleLike(track);
                });

                const plus = document.createElement("span");
                plus.className = "icon-btn";
                plus.innerHTML = SVG.plus;
                plus.title = "Add to playlist";
                plus.addEventListener("click", (e) => {
                        e.stopPropagation();
                        openAddMenu(plus, track);
                });

                const dur = document.createElement("span");
                dur.className = "dur";
                dur.textContent = fmtTime(track.duration);

                acts.append(heart, plus, dur);
                if (opts.remove) {
                        const rm = document.createElement("span");
                        rm.className = "icon-btn";
                        rm.innerHTML = SVG.x;
                        rm.title = "Remove from playlist";
                        rm.addEventListener("click", (e) => {
                                e.stopPropagation();
                                openPl.tracks = openPl.tracks.filter((t) => t.id !== track.id);
                                saveJson(PL_KEY, playlists);
                                renderPlaylistView();
                        });
                        acts.insertBefore(rm, dur);
                }

                row.append(art, tt, alb, acts);
                row.addEventListener("click", () => playTrack(track, list || [track]));
                return row;
        }

        function makeCard(track, list) {
                const card = document.createElement("button");
                card.className = "scard";
                card.type = "button";
                card.dataset.tid = track.id;
                if (track.art) {
                        const img = document.createElement("img");
                        img.className = "art";
                        img.loading = "lazy";
                        img.src = track.art;
                        img.addEventListener("error", () => (img.src = ART_FALLBACK));
                        card.appendChild(img);
                } else {
                        const ph = document.createElement("div");
                        ph.className = "art ph";
                        ph.textContent = (track.title || "?")[0].toUpperCase();
                        card.appendChild(ph);
                }
                const nm = document.createElement("div");
                nm.className = "nm";
                nm.textContent = track.title;
                const sub = document.createElement("div");
                sub.className = "sub";
                sub.textContent = track.artist;
                const fab = document.createElement("span");
                fab.className = "playfab";
                fab.innerHTML = SVG.play;
                fab.addEventListener("click", (e) => {
                        e.stopPropagation();
                        playTrack(track, list);
                });
                card.append(nm, sub, fab);
                card.addEventListener("click", () => playTrack(track, list));
                return card;
        }

        function makePlaylistCard(pl) {
                const card = document.createElement("button");
                card.className = "scard";
                card.type = "button";
                const ph = document.createElement("div");
                ph.className = "art ph";
                ph.textContent = (pl.name || "?")[0].toUpperCase();
                const n = document.createElement("div");
                n.className = "nm";
                n.textContent = pl.name;
                const sub = document.createElement("div");
                sub.className = "sub";
                sub.textContent = pl.tracks.length + " songs";
                const fab = document.createElement("span");
                fab.className = "playfab";
                fab.innerHTML = SVG.play;
                fab.title = "Play " + pl.name;
                fab.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (pl.tracks.length) playTrack(pl.tracks[0], pl.tracks);
                        else toast("that playlist is empty");
                });
                card.append(ph, n, sub, fab);
                card.addEventListener("click", () => openPlaylist(pl));
                return card;
        }

        function emptyEl(title, sub) {
                const d = document.createElement("div");
                d.className = "empty";
                d.innerHTML = "<b></b><span></span>";
                d.querySelector("b").textContent = title;
                d.querySelector("span").textContent = sub || "";
                return d;
        }

        function render() {
                sectionsEl.textContent = "";
                countEl.textContent = "";

                if (query) {
                        if (results.length) {
                                const sec = makeSection(SVG.list, "Results", results.length + " songs");
                                const rows = document.createElement("div");
                                rows.className = "rows";
                                for (const t of results) rows.appendChild(makeTrackRow(t, results));
                                sec.appendChild(rows);
                                sectionsEl.appendChild(sec);
                                countEl.textContent = results.length + " results";
                        } else {
                                sectionsEl.appendChild(emptyEl("No results", "try a different spelling or a shorter search"));
                        }
                        return;
                }

                if (filter === "home") {
                        if (recent.length) {
                                const sec = makeSection(SVG.clock, "Jump back in", recent.length);
                                const grid = document.createElement("div");
                                grid.className = "cards";
                                for (const t of recent) grid.appendChild(makeCard(t, recent));
                                sec.appendChild(grid);
                                sectionsEl.appendChild(sec);
                        }
                        /* recommended browse rows (Top Hits / Pop / Hip-Hop ...) */
                        if (homeLoading) {
                                const load = document.createElement("div");
                                load.className = "browse-loading";
                                load.innerHTML = '<span class="spin"></span><span>finding songs you might like...</span>';
                                sectionsEl.appendChild(load);
                        } else if (homeRows && homeRows.length) {
                                const browseIcons = [SVG.flame, SVG.list, SVG.play, SVG.clock];
                                homeRows.forEach((row, i) => {
                                        if (!row.tracks || !row.tracks.length) return;
                                        const sec = makeSection(
                                                browseIcons[i % browseIcons.length],
                                                row.name,
                                                row.tracks.length + " songs"
                                        );
                                        const strip = document.createElement("div");
                                        strip.className = "cards hscroll";
                                        for (const t of row.tracks) strip.appendChild(makeCard(t, row.tracks));
                                        sec.appendChild(strip);
                                        sectionsEl.appendChild(sec);
                                });
                        }
                        const plSec = makeSection(SVG.list, "Your playlists", playlists.length);
                        const grid = document.createElement("div");
                        grid.className = "cards";
                        const newCard = document.createElement("div");
                        newCard.className = "scard";
                        newCard.style.background = "transparent";
                        const np = document.createElement("button");
                        np.className = "newpl";
                        np.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>New playlist';
                        np.addEventListener("click", openNewPlaylist);
                        newCard.appendChild(np);
                        grid.appendChild(newCard);
                        for (const pl of playlists) grid.appendChild(makePlaylistCard(pl));
                        plSec.appendChild(grid);
                        sectionsEl.appendChild(plSec);
                        if (!recent.length && !playlists.length) {
                                countEl.textContent = "search a song to get going";
                        }
                } else if (filter === "liked") {
                        if (liked.length) {
                                const sec = makeSection(SVG.heart, "Liked songs", liked.length);
                                const rows = document.createElement("div");
                                rows.className = "rows";
                                for (const t of liked) rows.appendChild(makeTrackRow(t, liked));
                                sec.appendChild(rows);
                                sectionsEl.appendChild(sec);
                                countEl.textContent = liked.length + " liked";
                        } else {
                                sectionsEl.appendChild(emptyEl("Nothing liked yet", "tap the heart on any song"));
                        }
                } else if (filter === "playlists") {
                        const sec = makeSection(SVG.list, "Playlists", playlists.length);
                        const grid = document.createElement("div");
                        grid.className = "cards";
                        const newCard = document.createElement("div");
                        newCard.className = "scard";
                        newCard.style.background = "transparent";
                        const np = document.createElement("button");
                        np.className = "newpl";
                        np.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>New playlist';
                        np.addEventListener("click", openNewPlaylist);
                        newCard.appendChild(np);
                        grid.appendChild(newCard);
                        for (const pl of playlists) grid.appendChild(makePlaylistCard(pl));
                        sec.appendChild(grid);
                        sectionsEl.appendChild(sec);
                }
        }

        function renderRowsPlaying() {
                for (const row of sectionsEl.querySelectorAll(".trow")) {
                        row.classList.toggle("playing", !!current && row.dataset.tid === current.id);
                }
                for (const card of sectionsEl.querySelectorAll(".scard[data-tid]")) {
                        card.classList.toggle("playing-now", !!current && card.dataset.tid === current.id);
                }
        }

        /* ---------------- playlist detail ---------------- */

        function openPlaylist(pl) {
                openPl = pl;
                browseEl.hidden = true;
                plviewEl.hidden = false;
                renderPlaylistView();
        }

        function closePlaylist() {
                openPl = null;
                plviewEl.hidden = true;
                browseEl.hidden = false;
        }

        function renderPlaylistView() {
                if (!openPl) return;
                $("#pl-name").textContent = openPl.name;
                $("#pl-sub").textContent = openPl.tracks.length + " songs";
                const box = $("#pl-rows");
                box.textContent = "";
                if (!openPl.tracks.length) {
                        box.appendChild(emptyEl("Empty playlist", "add songs with the + button"));
                        return;
                }
                for (const t of openPl.tracks) box.appendChild(makeTrackRow(t, openPl.tracks, { remove: true }));
        }

        $("#pl-back").addEventListener("click", closePlaylist);
        $("#pl-playall").addEventListener("click", () => {
                if (openPl && openPl.tracks.length) playTrack(openPl.tracks[0], openPl.tracks);
                else toast("that playlist is empty");
        });
        $("#pl-del").addEventListener("click", () => {
                if (!openPl) return;
                if (!confirm('Delete the playlist "' + openPl.name + '"?')) return;
                playlists = playlists.filter((p) => p.id !== openPl.id);
                saveJson(PL_KEY, playlists);
                closePlaylist();
                render();
        });

        /* ---------------- add to playlist menu ---------------- */

        const addMenu = $("#add-menu");

        function closeAddMenu() {
                addMenu.hidden = true;
        }

        function openAddMenu(anchor, track) {
                addMenu.textContent = "";
                if (!playlists.length) {
                        const none = document.createElement("div");
                        none.className = "none";
                        none.textContent = "no playlists yet —";
                        addMenu.appendChild(none);
                }
                for (const pl of playlists) {
                        const b = document.createElement("button");
                        b.className = "mi";
                        b.innerHTML = SVG.list + "<span></span>";
                        b.querySelector("span").textContent = pl.name;
                        b.addEventListener("click", () => {
                                addToPlaylist(pl, track);
                                closeAddMenu();
                        });
                        addMenu.appendChild(b);
                }
                const nb = document.createElement("button");
                nb.className = "mi new";
                nb.innerHTML = SVG.plus + "<span>New playlist</span>";
                nb.addEventListener("click", () => {
                        pendingAdd = track;
                        closeAddMenu();
                        openNewPlaylist();
                });
                addMenu.appendChild(nb);

                addMenu.hidden = false;
                const r = anchor.getBoundingClientRect();
                const mw = addMenu.offsetWidth || 190;
                addMenu.style.left = Math.max(6, Math.min(r.left, innerWidth - mw - 8)) + "px";
                const top = Math.min(r.bottom + 6, innerHeight - addMenu.offsetHeight - 90);
                addMenu.style.top = Math.max(6, top) + "px";
        }

        document.addEventListener("click", (e) => {
                if (!addMenu.hidden && !e.target.closest("#add-menu")) closeAddMenu();
        });

        /* ---------------- new playlist modal ---------------- */

        const npModal = $("#np-modal");
        const npName = $("#np-name");
        const npCreate = $("#np-create");
        let pendingAdd = null;

        function openNewPlaylist() {
                npModal.hidden = false;
                npName.value = "";
                npCreate.disabled = true;
                setTimeout(() => npName.focus(), 30);
        }

        function closeNewPlaylist() {
                npModal.hidden = true;
                pendingAdd = null;
        }

        npName.addEventListener("input", () => {
                npCreate.disabled = !npName.value.trim();
        });
        npName.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && npName.value.trim()) npCreate.click();
        });
        npCreate.addEventListener("click", () => {
                const name = npName.value.trim();
                if (!name) return;
                const pl = createPlaylist(name);
                if (pendingAdd) addToPlaylist(pl, pendingAdd);
                closeNewPlaylist();
                render();
        });
        npCancel();
        function npCancel() {
                $("#np-cancel").addEventListener("click", closeNewPlaylist);
                npModal.addEventListener("click", (e) => {
                        if (e.target === npModal) closeNewPlaylist();
                });
        }

        /* ---------------- bar controls ---------------- */

        $("#b-play").addEventListener("click", togglePlay);
        $("#b-next").addEventListener("click", () => nextTrack(false));
        $("#b-prev").addEventListener("click", prevTrack);

        $("#b-shuffle").addEventListener("click", () => {
                shuffle = !shuffle;
                $("#b-shuffle").classList.toggle("on", shuffle);
        });

        $("#b-repeat").addEventListener("click", () => {
                repeat = (repeat + 1) % 3;
                const b = $("#b-repeat");
                b.classList.toggle("on", repeat > 0);
                b.title = repeat === 0 ? "Repeat off" : repeat === 1 ? "Repeat all" : "Repeat one";
                if (repeat === 2) b.style.color = "var(--green)";
                else b.style.color = "";
        });

        const seekEl = $("#b-seek");
        seekEl.addEventListener("pointerdown", () => (seeking = true));
        seekEl.addEventListener("change", () => {
                const dur = (lastYtInfo && lastYtInfo.duration) || (current && current.duration) || 0;
                const frac = Number(seekEl.value) / 1000;
                if (dur > 0) seekTo(frac * dur);
                seeking = false;
        });
        seekEl.addEventListener("input", () => {
                const dur = (lastYtInfo && lastYtInfo.duration) || (current && current.duration) || 0;
                if (dur > 0) $("#b-cur").textContent = fmtTime((Number(seekEl.value) / 1000) * dur);
        });

        $("#b-vol").addEventListener("input", () => {
                const v = Number($("#b-vol").value);
                ytCmd("setVolume", [v]);
                audio.volume = v / 100;
        });

        $("#b-spotify").addEventListener("click", () => {
                const q = current ? current.artist + " " + current.title : qEl.value.trim();
                if (!q) {
                        toast("play something first");
                        return;
                }
                askParent({
                        type: "xeno:navigate",
                        raw: "https://open.spotify.com/search/" + encodeURIComponent(q),
                        newTab: true,
                });
        });

        /* ---------------- search ---------------- */

        let searchTimer = 0;
        let searchSeq = 0;

        qEl.addEventListener("input", () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(doSearch, 260);
        });

        qEl.addEventListener("keydown", (e) => {
                if (e.key === "Escape") {
                        qEl.value = "";
                        query = "";
                        results = [];
                        render();
                        qEl.blur();
                }
        });

        document.addEventListener("keydown", (e) => {
                if (e.key === "/" && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) {
                        e.preventDefault();
                        qEl.focus();
                }
        });

        async function doSearch() {
                const q = qEl.value.trim();
                query = q;
                if (q.length < 2) {
                        results = [];
                        render();
                        return;
                }
                const seq = ++searchSeq;
                countEl.textContent = "searching...";
                try {
                        const r = await fetch("/api/music/search?q=" + encodeURIComponent(q));
                        const d = await r.json();
                        if (seq !== searchSeq) return;
                        results = (d.results || []).filter((t) => t && t.title);
                        render();
                        renderRowsPlaying();
                } catch {
                        if (seq !== searchSeq) return;
                        results = [];
                        render();
                        toast("search failed — is the server running?");
                }
        }

        /* ---------------- chips ---------------- */

        $("#chips").addEventListener("click", (e) => {
                const chip = e.target.closest(".chip");
                if (!chip) return;
                filter = chip.dataset.filter;
                // leaving search — clear the query so the picked view actually shows
                if (query) {
                        query = "";
                        qEl.value = "";
                }
                for (const c of document.querySelectorAll("#chips .chip")) {
                        c.classList.toggle("active", c === chip);
                }
                render();
        });

        /* ---------------- recommended rows ---------------- */

        async function loadHome() {
                try {
                        const r = await fetch("/api/music/home");
                        const d = await r.json();
                        homeRows = d.rows || [];
                } catch {
                        homeRows = [];
                }
                homeLoading = false;
                if (!query && filter === "home") {
                        render();
                        renderRowsPlaying();
                }
        }

        /* ---------------- boot ---------------- */

        render();
        loadHome();
})();
