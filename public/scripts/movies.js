/*
 * xeno — movies & tv
 * Browsing + metadata from Cinemeta (Stremio's open metadata service, no key).
 * Playback through a curated list of community embed hosters — if one is down,
 * click another source. The player iframe is sandboxed WITHOUT
 * allow-top-navigation / allow-popups, so host redirects and popup ads die
 * inside the frame. "Load via proxy" re-routes a stubborn host through the
 * bundled scramjet proxy (the proxy core itself is never modified).
 */
(() => {
        const $ = (s) => document.querySelector(s);

        /* ---------------- theme ---------------- */
        function applyThemeVars(vars) {
                if (!vars) return;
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
        applyThemeVars(
                (() => {
                        try {
                                return JSON.parse(localStorage.getItem("xeno:theme:vars:v1") || "null");
                        } catch {
                                return null;
                        }
                })()
        );
        window.addEventListener("message", (e) => {
                const d = e.data;
                if (!d || typeof d !== "object") return;
                if (d.type === "xeno:theme") applyThemeVars(d.vars);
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


        /* ---------------- state ---------------- */
        const CW_KEY = "xeno:movies:cw:v1";
        const HOSTER_KEY = "xeno:movies:hoster";
        let filter = "all"; // all | movie | series
        let query = "";
        let searchTimer = null;
        let heroList = [];
        let heroIdx = 0;
        let heroTimer = null;
        const metaCache = new Map();

        const ICON_PLAY_TRIANGLE =
                "M6 4 L20 12 L6 20 Z";
        const POSTER_FALLBACK = null; // css letter tile

        /* ---------------- hosters ---------------- */
        const HOSTERS = [
                { id: "mapletv", name: "MapleTv", m: (i) => `https://mapletv.tv/watch/movie/${i.tmdb}`, t: (i, s, e) => `https://mapletv.tv/watch/tv/${i.tmdb}-${s}-${e}` },
                { id: "pstream", name: "P-Stream", m: (i) => `https://landing.pstream.net/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://landing.pstream.net/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "multiembed", name: "MultiEmbed", m: (i) => `https://multiembed.mov/?video_id=${i.imdb}`, t: (i, s, e) => `https://multiembed.mov/?video_id=${i.imdb}&s=${s}&e=${e}` },
                { id: "moviesapi", name: "MoviesAPI", m: (i) => `https://moviesapi.club/movie/${i.tmdb}`, t: (i, s, e) => `https://moviesapi.club/tv/${i.tmdb}/${s}/${e}` },
                { id: "embedsu", name: "EmbedSU", m: (i) => `https://embed.su/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://embed.su/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "hexa", name: "Hexa", m: (i) => `https://hexa.watch/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://hexa.watch/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidlink", name: "VidLink", m: (i) => `https://vidlink.pro/movie/${i.tmdb}`, t: (i, s, e) => `https://vidlink.pro/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidsrcxyz", name: "VidSrcXyz", m: (i) => `https://vidsrc.xyz/embed/movie?tmdb=${i.tmdb}`, t: (i, s, e) => `https://vidsrc.xyz/embed/tv?tmdb=${i.tmdb}&season=${s}&episode=${e}` },
                { id: "vidsrcrip", name: "VidSrcRIP", m: (i) => `https://vidsrc.rip/embed/movie/${i.imdb}`, t: (i, s, e) => `https://vidsrc.rip/embed/tv/${i.imdb}/${s}-${e}` },
                { id: "vidsrcsu", name: "VidSrcSU", m: (i) => `https://vidsrc.su/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://vidsrc.su/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidsrcvip", name: "VidSrcVIP", m: (i) => `https://vidsrc.vip/embed/movie/${i.imdb}`, t: (i, s, e) => `https://vidsrc.vip/embed/tv/${i.imdb}/${s}-${e}` },
                { id: "2embed", name: "2Embed", m: (i) => `https://www.2embed.cc/embed/${i.imdb}`, t: (i, s, e) => `https://www.2embed.cc/embedtv/${i.imdb}&s=${s}&e=${e}` },
                { id: "123embed", name: "123Embed", m: (i) => `https://123embed.net/?video_id=${i.imdb}`, t: (i, s, e) => `https://123embed.net/?video_id=${i.imdb}&s=${s}&e=${e}` },
                { id: "111movies", name: "111Movies", m: (i) => `https://111movies.com/movie/${i.tmdb}`, t: (i, s, e) => `https://111movies.com/tv/${i.tmdb}/${s}/${e}` },
                { id: "smashy", name: "SmashyStream", m: (i) => `https://player.smashy.stream/movie/${i.tmdb}`, t: (i, s, e) => `https://player.smashy.stream/tv/${i.tmdb}?s=${s}&e=${e}` },
                { id: "autoembed", name: "AutoEmbed", m: (i) => `https://autoembed.cc/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://autoembed.cc/embed/tv/${i.tmdb}-${s}-${e}` },
                { id: "videasy", name: "VidEasy (4K)", m: (i) => `https://videasy.net/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://videasy.net/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidfast", name: "VidFast (4K)", m: (i) => `https://vidfast.pro/movie/${i.tmdb}?autoPlay=true`, t: (i, s, e) => `https://vidfast.pro/tv/${i.tmdb}/${s}/${e}?autoPlay=true` },
                { id: "vidify", name: "Vidify", m: (i) => `https://vidify.top/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://vidify.top/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "flicky", name: "Flicky", m: (i) => `https://flicky.host/embed/movie/?id=${i.tmdb}`, t: (i, s, e) => `https://flicky.host/embed/tv/?id=${i.tmdb}&s=${s}&e=${e}` },
                { id: "rivestream", name: "RiveStream", m: (i) => `https://rivestream.org/embed?type=movie&id=${i.tmdb}`, t: (i, s, e) => `https://rivestream.org/embed?type=tv&id=${i.tmdb}&season=${s}&episode=${e}` },
                { id: "vidora", name: "Vidora", m: (i) => `https://vidora.su/movie/${i.tmdb}`, t: (i, s, e) => `https://vidora.su/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidsrccc", name: "VidSrcCC", m: (i) => `https://vidsrc.cc/v2/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://vidsrc.cc/v2/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "streamflix", name: "StreamFlix", m: (i) => `https://streamflix.pk/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://streamflix.pk/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "nebulaflix", name: "NebulaFlix", m: (i) => `https://nebulaflix.pages.dev/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://nebulaflix.pages.dev/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidjoy", name: "VidJoy", m: (i) => `https://vidjoy.pro/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://vidjoy.pro/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidzee", name: "VidZee", m: (i) => `https://player.vidzee.wtf/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://player.vidzee.wtf/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "spenflix", name: "SpenFlix", m: (i) => `https://spenflix.xyz/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://spenflix.xyz/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "frembed", name: "Frembed", m: (i) => `https://frembed.pro/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://frembed.pro/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "uembed", name: "UEmbed (premium)", m: (i) => `https://uembed.site/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://uembed.site/embed/tv/${i.tmdb}/${s}/${e}` },
                { id: "vidsrccx", name: "VidSrcCX", m: (i) => `https://vidsrc.cx/embed/movie/${i.tmdb}`, t: (i, s, e) => `https://vidsrc.cx/embed/tv/${i.tmdb}/${s}/${e}` },
        ];
        let hoster = localStorage.getItem(HOSTER_KEY) || "vidsrcxyz";
        if (!HOSTERS.find((h) => h.id === hoster)) hoster = "vidsrcxyz";
        let viaProxy = false;

        /* ---------------- data ---------------- */
        const catalogCache = new Map();
        async function catalog(type, cat, opts = {}) {
                const sp = new URLSearchParams();
                sp.set("type", type);
                sp.set("cat", cat);
                if (opts.genre) sp.set("genre", opts.genre);
                if (opts.search) sp.set("search", opts.search);
                if (opts.skip) sp.set("skip", opts.skip);
                const key = sp.toString();
                if (catalogCache.has(key)) return catalogCache.get(key);
                try {
                        const r = await fetch("/api/movie/catalog?" + key);
                        const d = await r.json();
                        const metas = (d && d.metas) || [];
                        catalogCache.set(key, metas);
                        return metas;
                } catch {
                        catalogCache.set(key, []);
                        return [];
                }
        }

        async function getMeta(type, id) {
                const key = type + ":" + id;
                if (metaCache.has(key)) return metaCache.get(key);
                try {
                        const r = await fetch(`/api/movie/meta?type=${type}&id=${id}`);
                        const d = await r.json();
                        const m = (d && d.meta) || null;
                        metaCache.set(key, m);
                        return m;
                } catch {
                        metaCache.set(key, null);
                        return null;
                }
        }

        const bgOf = (imdb) => `https://images.metahub.space/background/medium/${imdb}/img`;
        const logoOf = (imdb) => `https://images.metahub.space/logo/medium/${imdb}/img`;
        const posterOf = (m) => m.poster || "";

        function esc(s) {
                const d = document.createElement("div");
                d.textContent = s == null ? "" : String(s);
                return d.innerHTML;
        }

        /* ---------------- continue watching ---------------- */
        function loadCW() {
                try {
                        return JSON.parse(localStorage.getItem(CW_KEY) || "[]");
                } catch {
                        return [];
                }
        }
        function saveCW(list) {
                try {
                        localStorage.setItem(CW_KEY, JSON.stringify(list.slice(0, 12)));
                } catch {}
        }
        function pushCW(entry) {
                const list = loadCW().filter((x) => x.id !== entry.id);
                list.unshift(entry);
                saveCW(list);
        }

        /* ---------------- render: cards + rows ---------------- */
        function makeCard(m, opts = {}) {
                const el = document.createElement("button");
                el.className = "card";
                el.type = "button";
                const year = m.year ? String(m.year).slice(0, 4) : "";
                const rating = m.imdbRating ? Number(m.imdbRating).toFixed(1) : "";
                const isTV = m.type === "series";
                el.innerHTML = `
                        <span class="card-poster">
                                ${m.poster ? `<img loading="lazy" alt="" src="${esc(posterOf(m))}">` : `<span class="noimg">${esc((m.name || "?")[0].toUpperCase())}</span>`}
                                ${opts.epLabel ? `<span class="card-ep">${esc(opts.epLabel)}</span>` : ""}
                                ${opts.removable ? `<span class="card-x" title="Remove">✕</span>` : ""}
                        </span>
                        <span class="card-name">${esc(m.name)}</span>
                        <span class="card-sub">${year ? `<span>${esc(year)}</span>` : ""}${rating ? `<span class="dot">·</span><svg viewBox="0 0 24 24" fill="#f5c518" stroke="none"><polygon points="12 2 15 8.5 22 9.3 17 14 18.2 21 12 17.6 5.8 21 7 14 2 9.3 9 8.5"/></svg><span>${esc(rating)}</span>` : ""}</span>`;
                el.addEventListener("click", (e) => {
                        if (e.target.closest(".card-x")) {
                                saveCW(loadCW().filter((x) => x.id !== m.id));
                                renderRows();
                                return;
                        }
                        openDetail(m.type || (isTV ? "series" : "movie"), m.imdb_id, opts);
                });
                return el;
        }

        function rowShell(icon, title) {
                const sec = document.createElement("div");
                sec.className = "row";
                sec.innerHTML = `<div class="row-head">${icon}<h2>${esc(title)}</h2></div><div class="row-scroll"></div>`;
                return sec;
        }
        const IC_TREND = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>';
        const IC_POP = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
        const IC_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
        const IC_STAR = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

        function skeletons(n) {
                const f = document.createDocumentFragment();
                for (let i = 0; i < n; i++) {
                        const s = document.createElement("div");
                        s.className = "skeleton";
                        f.appendChild(s);
                }
                return f;
        }

        async function renderRows() {
                const rows = $("#rows");
                rows.textContent = "";

                /* continue watching first */
                const cw = loadCW();
                if (cw.length) {
                        const sec = rowShell(IC_CLOCK, "Continue Watching");
                        for (const entry of cw) {
                                sec.querySelector(".row-scroll").appendChild(
                                        makeCard(
                                                {
                                                        id: entry.id,
                                                        imdb_id: entry.id,
                                                        name: entry.name,
                                                        year: entry.year,
                                                        poster: entry.poster,
                                                        type: entry.type,
                                                },
                                                {
                                                        removable: true,
                                                        epLabel: entry.type === "series" && entry.s ? `S${entry.s} E${entry.e}` : "",
                                                }
                                        )
                                );
                        }
                        rows.appendChild(sec);
                }

                if (query.trim().length >= 2) {
                        const sec = rowShell(IC_STAR, `Results for “${query.trim()}”`);
                        sec.querySelector(".row-scroll").appendChild(skeletons(6));
                        rows.appendChild(sec);
                        const types = filter === "all" ? ["movie", "series"] : [filter];
                        const found = await Promise.all(types.map((t) => catalog(t, "top", { search: query.trim() })));
                        const metas = found.flat().slice(0, 24);
                        const scroll = sec.querySelector(".row-scroll");
                        scroll.textContent = "";
                        if (!metas.length) {
                                scroll.innerHTML = `<div class="empty">nothing found for <b>${esc(query.trim())}</b> — try another spelling</div>`;
                                return;
                        }
                        for (const m of metas) scroll.appendChild(makeCard(m));
                        return;
                }

                const defs = buildRowDefs();
                for (const def of defs) {
                        const sec = rowShell(def.icon, def.title);
                        sec.querySelector(".row-scroll").appendChild(skeletons(8));
                        rows.appendChild(sec);
                        const metas = await catalog(def.type, def.cat, def.opts || {});
                        const scroll = sec.querySelector(".row-scroll");
                        scroll.textContent = "";
                        if (!metas.length) {
                                sec.remove();
                                continue;
                        }
                        for (const m of metas.slice(0, 18)) scroll.appendChild(makeCard(m));
                }
        }

        function buildRowDefs() {
                if (filter === "movie") {
                        return [
                                { icon: IC_TREND, title: "Trending This Week", type: "movie", cat: "popular" },
                                { icon: IC_POP, title: "Popular Movies", type: "movie", cat: "top" },
                                { icon: IC_STAR, title: "Fresh Out The Oven", type: "movie", cat: "year" },
                                { icon: IC_POP, title: "Action & Adventure", type: "movie", cat: "top", opts: { genre: "Action" } },
                                { icon: IC_POP, title: "Comedy", type: "movie", cat: "top", opts: { genre: "Comedy" } },
                                { icon: IC_POP, title: "Horror", type: "movie", cat: "top", opts: { genre: "Horror" } },
                                { icon: IC_POP, title: "Sci-Fi & Fantasy", type: "movie", cat: "top", opts: { genre: "Sci-Fi & Fantasy" } },
                                { icon: IC_POP, title: "Animation", type: "movie", cat: "top", opts: { genre: "Animation" } },
                                { icon: IC_POP, title: "Crime", type: "movie", cat: "top", opts: { genre: "Crime" } },
                        ];
                }
                if (filter === "series") {
                        return [
                                { icon: IC_TREND, title: "Trending Shows", type: "series", cat: "popular" },
                                { icon: IC_POP, title: "Popular TV", type: "series", cat: "top" },
                                { icon: IC_STAR, title: "New Seasons", type: "series", cat: "year" },
                                { icon: IC_POP, title: "Animation", type: "series", cat: "top", opts: { genre: "Animation" } },
                                { icon: IC_POP, title: "Comedy", type: "series", cat: "top", opts: { genre: "Comedy" } },
                                { icon: IC_POP, title: "Crime", type: "series", cat: "top", opts: { genre: "Crime" } },
                                { icon: IC_POP, title: "Sci-Fi & Fantasy", type: "series", cat: "top", opts: { genre: "Sci-Fi & Fantasy" } },
                                { icon: IC_POP, title: "Reality", type: "series", cat: "top", opts: { genre: "Reality" } },
                        ];
                }
                return [
                        { icon: IC_TREND, title: "Trending This Week", type: "movie", cat: "popular" },
                        { icon: IC_POP, title: "Popular Movies", type: "movie", cat: "top" },
                        { icon: IC_POP, title: "Popular TV", type: "series", cat: "top" },
                        { icon: IC_STAR, title: "Fresh Movies", type: "movie", cat: "year" },
                        { icon: IC_POP, title: "Action & Adventure", type: "movie", cat: "top", opts: { genre: "Action" } },
                        { icon: IC_POP, title: "Animation", type: "series", cat: "top", opts: { genre: "Animation" } },
                        { icon: IC_POP, title: "Comedy", type: "movie", cat: "top", opts: { genre: "Comedy" } },
                        { icon: IC_POP, title: "Horror", type: "movie", cat: "top", opts: { genre: "Horror" } },
                ];
        }

        /* ---------------- hero ---------------- */
        function setHero(i) {
                if (!heroList.length) return;
                heroIdx = (i + heroList.length) % heroList.length;
                const m = heroList[heroIdx];
                const bg = $("#hero-bg");
                bg.classList.remove("on");
                const img = new Image();
                img.onload = () => {
                        bg.src = img.src;
                        bg.classList.add("on");
                };
                img.src = bgOf(m.imdb_id);
                const logo = $("#hero-logo");
                const fb = $("#hero-fallback");
                logo.hidden = true;
                fb.hidden = true;
                const li = new Image();
                li.onload = () => {
                        logo.src = li.src;
                        logo.hidden = false;
                };
                li.onerror = () => {
                        fb.textContent = m.name;
                        fb.hidden = false;
                };
                li.src = logoOf(m.imdb_id);
                const rating = m.imdbRating ? Number(m.imdbRating).toFixed(1) : "";
                $("#hero-meta").innerHTML = `<span>${esc(m.year ? String(m.year).slice(0, 4) : "")}</span>${
                        rating ? `<span class="dot"></span><span class="badge-imdb">IMDb ${esc(rating)}</span>` : ""
                }${m.genre ? `<span class="dot"></span><span>${esc(Array.isArray(m.genre) ? m.genre[0] : m.genre)}</span>` : ""}`;
                $("#hero-desc").textContent = m.description || "";
                document.querySelectorAll("#hero-dots i").forEach((d, di) => d.classList.toggle("on", di === heroIdx));
        }

        async function initHero() {
                let metas = await catalog("movie", "popular");
                if (!metas.length) metas = await catalog("movie", "top");
                heroList = metas.filter((m) => m.imdb_id && m.name).slice(0, 5);
                const dots = $("#hero-dots");
                dots.textContent = "";
                heroList.forEach((_, i) => {
                        const d = document.createElement("i");
                        d.addEventListener("click", () => {
                                setHero(i);
                                restartHeroTimer();
                        });
                        dots.appendChild(d);
                });
                if (heroList.length) setHero(0);
                restartHeroTimer();
        }
        function restartHeroTimer() {
                clearInterval(heroTimer);
                heroTimer = setInterval(() => setHero(heroIdx + 1), 9000);
        }

        /* ---------------- detail ---------------- */
        let current = null; // { type, id, meta, s, e }

        function seasonEpisodes(meta, s) {
                const vids = (meta && meta.videos) || [];
                return vids.filter((v) => (v.season ?? v.season_number) === s);
        }

        function buildEmbed() {
                if (!current || !current.meta) return "";
                const ids = {
                        imdb: current.meta.imdb_id,
                        tmdb: current.meta.moviedb_id || current.meta.moviedb || current.meta.tmdbId || "",
                };
                const h = HOSTERS.find((x) => x.id === hoster) || HOSTERS[7];
                if (current.type === "series") return h.t(ids, current.s || 1, current.e || 1);
                return h.m(ids);
        }

        function loadPlayer() {
                const url = buildEmbed();
                const frame = $("#player-frame");
                $("#player-msg").textContent = viaProxy
                        ? "routing through the xeno proxy…"
                        : "warming up the projector…";
                $("#player-load").style.display = "";
                frame.style.display = "none";
                if (!url) return;
                if (viaProxy) {
                        const reqId = "pr" + Date.now();
                        const onReply = (e) => {
                                const d = e.data;
                                if (!d || d.type !== "xeno:proxyUrl:reply" || d.reqId !== reqId) return;
                                window.removeEventListener("message", onReply);
                                frame.src = d.url || "";
                        };
                        window.addEventListener("message", onReply);
                        askParent({ type: "xeno:proxyUrl", reqId, url });
                } else {
                        frame.removeAttribute("src");
                        frame.src = url;
                }
        }

        function renderPills() {
                const box = $("#src-pills");
                box.textContent = "";
                for (const h of HOSTERS) {
                        const b = document.createElement("button");
                        b.className = "pill" + (h.id === hoster ? " on" : "");
                        b.textContent = h.name;
                        b.addEventListener("click", () => {
                                hoster = h.id;
                                try {
                                        localStorage.setItem(HOSTER_KEY, hoster);
                                } catch {}
                                renderPills();
                                loadPlayer();
                                if (current) rememberProgress();
                        });
                        box.appendChild(b);
                }
        }

        function fillMetaLine(meta) {
                const bits = [];
                if (meta.year) bits.push(esc(String(meta.year).slice(0, 4)));
                if (meta.imdbRating) bits.push(`<svg viewBox="0 0 24 24" fill="#f5c518" stroke="none" style="width:11px;height:11px"><polygon points="12 2 15 8.5 22 9.3 17 14 18.2 21 12 17.6 5.8 21 7 14 2 9.3 9 8.5"/></svg> ${esc(Number(meta.imdbRating).toFixed(1))}`);
                if (meta.runtime) bits.push(esc(meta.runtime));
                const genres = (meta.genres || meta.genre || []);
                if (Array.isArray(genres) && genres.length)
                        bits.push(genres.slice(0, 3).map((g) => `<span class="gen">${esc(g)}</span>`).join('<span class="dot"></span>'));
                $("#d-meta").innerHTML = bits.join('<span class="dot"></span>');
        }

        function fillTvPicker(meta) {
                const vids = (meta && meta.videos) || [];
                const pick = $("#tv-pick");
                if (current.type !== "series" || !vids.length) {
                        pick.hidden = true;
                        return;
                }
                pick.hidden = false;
                const seasons = [...new Set(vids.map((v) => v.season ?? v.season_number))].sort((a, b) => a - b);
                const selS = $("#sel-season");
                const selE = $("#sel-episode");
                selS.innerHTML = seasons.map((s) => `<option value="${s}">Season ${s}</option>`).join("");
                if (!seasons.includes(current.s)) current.s = seasons.includes(1) ? 1 : seasons[0];
                selS.value = String(current.s);
                fillEpisodes(meta);
                selS.onchange = () => {
                        current.s = parseInt(selS.value, 10);
                        fillEpisodes(meta);
                        current.e = 1;
                        $("#sel-episode").value = "1";
                        loadPlayer();
                        rememberProgress();
                };
                selE.onchange = () => {
                        current.e = parseInt(selE.value, 10);
                        loadPlayer();
                        rememberProgress();
                };
        }

        function fillEpisodes(meta) {
                const selE = $("#sel-episode");
                const eps = seasonEpisodes(meta, current.s);
                selE.innerHTML = eps
                        .map((v) => `<option value="${v.episode ?? v.episode_number}">E${v.episode ?? v.episode_number}${v.name || v.title ? " · " + esc(v.name || v.title) : ""}</option>`)
                        .join("");
                if (eps.length && ![...selE.options].some((o) => o.value === String(current.e))) current.e = eps[0].episode ?? eps[0].episode_number;
                selE.value = String(current.e);
        }

        function rememberProgress() {
                if (!current || !current.meta) return;
                pushCW({
                        id: current.meta.imdb_id,
                        type: current.type,
                        name: current.meta.name,
                        year: current.meta.year ? String(current.meta.year).slice(0, 4) : "",
                        poster: current.meta.poster || "",
                        s: current.s,
                        e: current.e,
                        ts: Date.now(),
                });
        }

        async function openDetail(type, id, opts = {}) {
                $("#browse").style.display = "none";
                $("#detail").classList.add("on");
                $("#d-title").textContent = "Loading…";
                $("#d-meta").textContent = "";
                $("#d-desc").textContent = "";
                $("#d-cast").textContent = "";
                document.querySelector("#detail").scrollIntoView();
                current = { type, id, meta: null, s: opts.s || 1, e: opts.e || 1 };
                if (opts.hoster) {
                        hoster = opts.hoster;
                }
                $("#proxy-toggle").classList.toggle("on", viaProxy);
                renderPills();
                const meta = await getMeta(type, id);
                if (!meta) {
                        $("#d-title").textContent = "Couldn't load this title";
                        $("#d-desc").textContent = "The metadata service didn't answer. Go back and try again, or search for something else.";
                        return;
                }
                current.meta = meta;
                $("#d-title").textContent = meta.name || "Untitled";
                fillMetaLine(meta);
                $("#d-desc").textContent = meta.description || "No overview available.";
                const cast = meta.cast || [];
                $("#d-cast").innerHTML = cast.length
                        ? `<b>Cast:</b> ${cast.slice(0, 6).map(esc).join(", ")}${cast.length > 6 ? " & more" : ""}${meta.director ? ` &nbsp;·&nbsp; <b>Director:</b> ${esc(Array.isArray(meta.director) ? meta.director.join(", ") : meta.director)}` : ""}`
                        : "";
                fillTvPicker(meta);
                loadPlayer();
                rememberProgress();
        }

        function backToBrowse() {
                $("#detail").classList.remove("on");
                $("#browse").style.display = "";
                const frame = $("#player-frame");
                frame.removeAttribute("src");
                current = null;
        }

        /* ---------------- events ---------------- */
        document.querySelectorAll("#chips .chip").forEach((c) => {
                c.addEventListener("click", () => {
                        document.querySelectorAll("#chips .chip").forEach((x) => x.classList.remove("active"));
                        c.classList.add("active");
                        filter = c.dataset.k;
                        renderRows();
                });
        });
        $("#q").addEventListener("input", () => {
                query = $("#q").value;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(renderRows, 350);
        });
        $("#d-back").addEventListener("click", backToBrowse);
        $("#hero-play").addEventListener("click", () => {
                const m = heroList[heroIdx];
                if (m) openDetail(m.type === "series" ? "series" : "movie", m.imdb_id);
        });
        $("#hero-info").addEventListener("click", () => {
                const m = heroList[heroIdx];
                if (m) openDetail(m.type === "series" ? "series" : "movie", m.imdb_id);
        });
        $("#player-frame").addEventListener("load", () => {
                if (frameHasContent()) {
                        $("#player-load").style.display = "none";
                        $("#player-frame").style.display = "";
                }
        });
        function frameHasContent() {
                const f = $("#player-frame");
                try {
                        return !!(f.contentWindow && f.getAttribute("src"));
                } catch {
                        return !!f.getAttribute("src");
                }
        }
        $("#proxy-toggle").addEventListener("click", () => {
                viaProxy = !viaProxy;
                $("#proxy-toggle").classList.toggle("on", viaProxy);
                loadPlayer();
        });

        /* command bus — the AI tab / palette can open a movie directly */
        window.addEventListener("message", (e) => {
                const d = e.data;
                if (!d || typeof d !== "object") return;
                if (d.type === "xeno:movieCmd") {
                        if (d.cmd === "search") {
                                $("#q").value = d.query || "";
                                query = d.query || "";
                                backToBrowse();
                                renderRows();
                        } else if (d.cmd === "open" && d.id) {
                                openDetail(d.movieType || d.type || "movie", d.id, d.opts || {});
                        }
                }
        });

        /* ---------------- boot ---------------- */
        initHero();
        renderRows();
})();
