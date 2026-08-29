/*
 * xeno — server
 * Serves the xeno UI + official Scramjet client files, and handles the
 * wisp:// websocket transport on the same port. Zero runtime dependencies
 * (wisp server is bundled in at build time).
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { server: wisp } = require("@mercuryworkshop/wisp-js/server");

/* ------------------------------------------------------------------ */
/* music metadata + stream-finder apis (server-side, no CORS issues)   */
/* ------------------------------------------------------------------ */

const apiCache = new Map(); // key -> { at, data }
const API_TTL = 10 * 60 * 1000;

function cacheGet(key) {
        const hit = apiCache.get(key);
        if (hit && Date.now() - hit.at < API_TTL) return hit.data;
        return null;
}

function cacheSet(key, data) {
        apiCache.set(key, { at: Date.now(), data });
        if (apiCache.size > 400) {
                const oldest = apiCache.keys().next().value;
                apiCache.delete(oldest);
        }
}

async function fetchJson(urlStr, timeoutMs = 12000) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
                const res = await fetch(urlStr, {
                        signal: ctrl.signal,
                        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
                });
                if (!res.ok) return null;
                return await res.json();
        } catch {
                return null;
        } finally {
                clearTimeout(timer);
        }
}

/** search the itunes catalog: real songs, artists, albums + artwork */
async function musicSearch(q) {
        const key = "it:" + q.toLowerCase();
        const hit = cacheGet(key);
        if (hit) return hit;
        const url =
                "https://itunes.apple.com/search?media=music&entity=song&limit=60&term=" +
                encodeURIComponent(q);
        const data = await fetchJson(url);
        const out = { results: [] };
        if (data && Array.isArray(data.results)) {
                out.results = data.results
                        .filter((r) => r.trackName && (r.previewUrl || r.trackViewUrl))
                        .map((r) => ({
                                id: "it" + r.trackId,
                                title: r.trackName,
                                artist: r.artistName || "",
                                album: r.collectionName || "",
                                art: (r.artworkUrl100 || "").replace("100x100", "400x400"),
                                preview: r.previewUrl || "",
                                duration: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 0,
                                year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : "",
                                genre: r.primaryGenreName || "",
                        }));
        }
        cacheSet(key, out);
        return out;
}

/** find a playable youtube video id for a song (full-length stream) */
async function ytSearch(q) {
        const key = "yt:" + q.toLowerCase();
        const hit = cacheGet(key);
        if (hit) return hit;
        const out = { results: [] };
        try {
                const url =
                        "https://www.youtube.com/results?sp=EgIQAQ%3D%3D&search_query=" +
                        encodeURIComponent(q);
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 12000);
                const res = await fetch(url, {
                        signal: ctrl.signal,
                        headers: {
                                "User-Agent":
                                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
                                "Accept-Language": "en-US,en;q=0.9",
                        },
                });
                clearTimeout(timer);
                const html = await res.text();
                const m = html.match(/ytInitialData\s*=\s*(\{.+?\});</s);
                if (m) {
                        try {
                                const data = JSON.parse(m[1]);
                                const walk = (node, acc) => {
                                        if (!node || typeof node !== "object") return;
                                        if (Array.isArray(node)) {
                                                for (const x of node) walk(x, acc);
                                                return;
                                        }
                                        if (node.videoRenderer) {
                                                const v = node.videoRenderer;
                                                const id = v.videoId;
                                                const title =
                                                        v.title && v.title.runs
                                                                ? v.title.runs.map((r) => r.text).join("")
                                                                : v.title && v.title.simpleText
                                                                ? v.title.simpleText
                                                                : "";
                                                const ch =
                                                        v.ownerText && v.ownerText.runs
                                                                ? v.ownerText.runs.map((r) => r.text).join("")
                                                                : "";
                                                if (id && title) acc.push({ id, title, channel: ch });
                                        }
                                        for (const k of Object.keys(node)) walk(node[k], acc);
                                };
                                const acc = [];
                                walk(data, acc);
                                // keep likely-official uploads near the top, cap at 8
                                out.results = acc.slice(0, 8);
                        } catch {}
                }
                if (!out.results.length) {
                        // fallback: raw id scrape straight off the page
                        const seen = new Set();
                        for (const mm of html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)) {
                                if (!seen.has(mm[1])) {
                                        seen.add(mm[1]);
                                        out.results.push({ id: mm[1], title: "", channel: "" });
                                }
                                if (seen.size >= 8) break;
                        }
                }
        } catch {}
        cacheSet(key, out);
        return out;
}

function sendJson(res, code, obj) {
        const body = JSON.stringify(obj);
        res.writeHead(code, {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-cache",
                "Content-Length": Buffer.byteLength(body),
        });
        res.end(body);
}

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");

const MIME = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".cjs": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".svg": "image/svg+xml",
        ".ico": "image/x-icon",
        ".webp": "image/webp",
        ".woff": "font/woff",
        ".woff2": "font/woff2",
        ".ttf": "font/ttf",
        ".otf": "font/otf",
        ".wasm": "application/wasm",
        ".map": "application/json; charset=utf-8",
        ".txt": "text/plain; charset=utf-8",
};

wisp.options.allow_private_ips = true;
wisp.options.allow_loopback_ips = true;

function serveFile(res, filePath, cache) {
        fs.stat(filePath, (err, stat) => {
                if (err || !stat.isFile()) {
                        res.writeHead(404, { "Content-Type": "text/plain" });
                        res.end("404 not found");
                        return;
                }
                const ext = path.extname(filePath).toLowerCase();
                res.writeHead(200, {
                        "Content-Type": MIME[ext] || "application/octet-stream",
                        "Content-Length": stat.size,
                        "Cache-Control": cache
                                ? "public, max-age=31536000, immutable"
                                : "no-cache",
                });
                fs.createReadStream(filePath).pipe(res);
        });
}

const server = http.createServer(async (req, res) => {
        let urlPath;
        try {
                urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
        } catch {
                res.writeHead(400);
                res.end("bad request");
                return;
        }

        if (urlPath === "/") urlPath = "/index.html";
        if (urlPath === "/home") urlPath = "/home.html";
        if (urlPath === "/games") urlPath = "/games.html";
        if (urlPath === "/music") urlPath = "/music.html";

        // ---- music apis ----
        if (urlPath === "/api/music/search" || urlPath === "/api/music/yt") {
                const q = String(
                        new URL(req.url, "http://x").searchParams.get("q") || ""
                ).trim();
                if (!q) {
                        sendJson(res, 200, { results: [] });
                        return;
                }
                if (urlPath === "/api/music/search") {
                        sendJson(res, 200, await musicSearch(q.slice(0, 120)));
                } else {
                        sendJson(res, 200, await ytSearch(q.slice(0, 160)));
                }
                return;
        }
        if (urlPath.startsWith("/api/")) {
                res.writeHead(404, { "Content-Type": "application/json" });
                res.end('{"results":[]}');
                return;
        }

        const resolved = path.normalize(path.join(PUBLIC_DIR, urlPath));
        if (!resolved.startsWith(PUBLIC_DIR)) {
                res.writeHead(403);
                res.end("forbidden");
                return;
        }

        // official scramjet / controller bundles never change -> cache hard
        const immutable =
                urlPath.startsWith("/scramjet/") || urlPath.startsWith("/controller/");
        serveFile(res, resolved, immutable);
});

server.on("upgrade", (req, socket, head) => {
        wisp.routeRequest(req, socket, head);
});

server.listen(PORT, HOST, () => {
        console.log("");
        console.log("  ┌─────────────────────────────────────────┐");
        console.log("  │             xeno is running             │");
        console.log("  └─────────────────────────────────────────┘");
        console.log("");
        console.log(`    local     http://localhost:${PORT}`);
        console.log(`    wisp      ws://localhost:${PORT}/`);
        console.log("");
        console.log("  keep this window open while using xeno.");
        console.log("");
});
