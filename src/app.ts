/*
 * xeno — client app
 * Wires the xeno UI to an untouched, official Scramjet build.
 *
 * Functional: tabs (new / close / switch, lazy session restore), search/URL
 * navigation, back/forward/reload, bookmarks (bookmarks bar + omnibox star,
 * persisted in localStorage), automatic favicon fetching through the proxy
 * transport, the games arcade (grid + youtube-style player), and a full
 * settings surface: themes, search engines, cloaking (tab disguise, auto
 * cover frame, panic key, confirm-before-leave, about:blank launcher),
 * data import/export and dev diagnostics. The proxy core itself stays
 * untouched — this file only ever calls its public API.
 */
import EpoxyClient from "@mercuryworkshop/epoxy-transport";
import { Controller } from "@mercuryworkshop/scramjet-controller";
import { defaultConfig, rewriteUrl } from "@mercuryworkshop/scramjet";
import {
        HttpCachePlugin,
        UrlWatcherPlugin,
        CatchEscapedLinksPlugin,
} from "@mercuryworkshop/scramjet-utils";

const HOME_LABEL = "xeno://home";
const GAMES_LABEL = "xeno://games";
const MUSIC_LABEL = "xeno://music";
const BM_KEY = "xeno:bookmarks:v1";
const SESSION_KEY = "xeno:session:v1";
const SET_KEY = "xeno:settings:v1";
const THEME_CACHE_KEY = "xeno:theme:vars:v1";
const MAX_RESTORED_TABS = 8;

const GLOBE_ICON =
        "data:image/svg+xml," +
        encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#8d7c7e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
        );

const MUSIC_ICON =
        "data:image/svg+xml," +
        encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#ee4a62" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>'
        );

const GAMEPAD_ICON =
        "data:image/svg+xml," +
        encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#ee4a62" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/></svg>'
        );

/* ------------------------------------------------------------------ */
/* search engines                                                      */
/* ------------------------------------------------------------------ */

const ENGINES = {
        bing: { name: "Bing", url: "https://www.bing.com/search?q=" },
        google: { name: "Google", url: "https://www.google.com/search?q=" },
        ddg: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=" },
        brave: { name: "Brave", url: "https://search.brave.com/search?q=" },
        wikipedia: { name: "Wikipedia", url: "https://en.wikipedia.org/w/index.php?search=" },
} as const;

/* ------------------------------------------------------------------ */
/* themes — flat maps of css vars shared by the shell + internal pages */
/* ------------------------------------------------------------------ */

type ThemeVars = {
        bg: string;
        bgSide: string;
        bgTabstrip: string;
        bgToolbar: string;
        bgTabActive: string;
        bgPill: string;
        line: string;
        txt: string;
        txtDim: string;
        accent: string;
        icon: string;
        surface: string;
        surfaceStrong: string;
};

const THEMES: Record<string, { name: string; vars: ThemeVars }> = {
        xeno: {
                name: "Xeno",
                vars: {
                        bg: "#150b0c", bgSide: "#0d0607", bgTabstrip: "#0b0506", bgToolbar: "#0f0709",
                        bgTabActive: "#2a1418", bgPill: "#1a0e10", line: "rgba(255,255,255,.055)",
                        txt: "#efe2e3", txtDim: "#8d7c7e", accent: "#ee4a62", icon: "#c9b6b8",
                        surface: "rgba(255,255,255,.045)", surfaceStrong: "rgba(255,255,255,.08)",
                },
        },
        midnight: {
                name: "Midnight",
                vars: {
                        bg: "#0a0e16", bgSide: "#060910", bgTabstrip: "#05080e", bgToolbar: "#080c14",
                        bgTabActive: "#131b2c", bgPill: "#101725", line: "rgba(160,190,255,.07)",
                        txt: "#e6ebf5", txtDim: "#7e8aa3", accent: "#5b8cff", icon: "#b3bdd4",
                        surface: "rgba(140,170,255,.05)", surfaceStrong: "rgba(140,170,255,.09)",
                },
        },
        darker: {
                name: "Darker",
                vars: {
                        bg: "#0a0a0a", bgSide: "#050505", bgTabstrip: "#040404", bgToolbar: "#070707",
                        bgTabActive: "#171717", bgPill: "#121212", line: "rgba(255,255,255,.06)",
                        txt: "#ececec", txtDim: "#828282", accent: "#cfcfcf", icon: "#b8b8b8",
                        surface: "rgba(255,255,255,.04)", surfaceStrong: "rgba(255,255,255,.08)",
                },
        },
        forest: {
                name: "Forest",
                vars: {
                        bg: "#0b120d", bgSide: "#060c08", bgTabstrip: "#050a06", bgToolbar: "#08100a",
                        bgTabActive: "#14261a", bgPill: "#101d13", line: "rgba(140,220,170,.07)",
                        txt: "#e4efe6", txtDim: "#7f9486", accent: "#3fae6a", icon: "#b3c9b8",
                        surface: "rgba(120,220,160,.05)", surfaceStrong: "rgba(120,220,160,.09)",
                },
        },
        sunset: {
                name: "Sunset",
                vars: {
                        bg: "#150d0b", bgSide: "#0d0706", bgTabstrip: "#0b0605", bgToolbar: "#0f0908",
                        bgTabActive: "#2a1a15", bgPill: "#1d120e", line: "rgba(255,170,120,.07)",
                        txt: "#f2e5df", txtDim: "#94837c", accent: "#ff7a59", icon: "#cbb6ae",
                        surface: "rgba(255,150,110,.05)", surfaceStrong: "rgba(255,150,110,.09)",
                },
        },
        nord: {
                name: "Nord",
                vars: {
                        bg: "#2e3440", bgSide: "#242933", bgTabstrip: "#232831", bgToolbar: "#272c37",
                        bgTabActive: "#3b4252", bgPill: "#333a46", line: "rgba(216,222,233,.08)",
                        txt: "#eceff4", txtDim: "#9aa3b2", accent: "#88c0d0", icon: "#c0c8d2",
                        surface: "rgba(216,222,233,.05)", surfaceStrong: "rgba(216,222,233,.09)",
                },
        },
        mono: {
                name: "Mono",
                vars: {
                        bg: "#111213", bgSide: "#0b0c0d", bgTabstrip: "#090a0b", bgToolbar: "#0d0e10",
                        bgTabActive: "#1d1f21", bgPill: "#17181a", line: "rgba(255,255,255,.07)",
                        txt: "#e8e8e8", txtDim: "#8a8a8a", accent: "#e0e0e0", icon: "#c6c6c6",
                        surface: "rgba(255,255,255,.045)", surfaceStrong: "rgba(255,255,255,.09)",
                },
        },
        light: {
                name: "Light",
                vars: {
                        bg: "#f7f3f4", bgSide: "#efe8ea", bgTabstrip: "#ece4e6", bgToolbar: "#f2ecee",
                        bgTabActive: "#ffffff", bgPill: "#ffffff", line: "rgba(40,20,25,.1)",
                        txt: "#2a1d20", txtDim: "#8a7a7e", accent: "#e0425c", icon: "#6d5e62",
                        surface: "rgba(255,255,255,.65)", surfaceStrong: "rgba(255,255,255,.92)",
                },
        },
        abyss: {
                name: "Abyss",
                vars: {
                        bg: "#07111a", bgSide: "#040a11", bgTabstrip: "#03080d", bgToolbar: "#050d15",
                        bgTabActive: "#0f2233", bgPill: "#0b1a29", line: "rgba(90,200,230,.08)",
                        txt: "#ddeef5", txtDim: "#6f8898", accent: "#2fc6d8", icon: "#a4bcc7",
                        surface: "rgba(80,190,220,.05)", surfaceStrong: "rgba(80,190,220,.09)",
                },
        },
        matcha: {
                name: "Matcha",
                vars: {
                        bg: "#101408", bgSide: "#0a0d05", bgTabstrip: "#080b04", bgToolbar: "#0c1006",
                        bgTabActive: "#1d2610", bgPill: "#171f0c", line: "rgba(180,220,110,.08)",
                        txt: "#e9eedd", txtDim: "#8a937a", accent: "#9ccc65", icon: "#bec9ab",
                        surface: "rgba(170,210,100,.05)", surfaceStrong: "rgba(170,210,100,.09)",
                },
        },
        ember: {
                name: "Ember",
                vars: {
                        bg: "#130d0a", bgSide: "#0c0705", bgTabstrip: "#0a0604", bgToolbar: "#0e0906",
                        bgTabActive: "#271812", bgPill: "#1b110c", line: "rgba(255,150,90,.08)",
                        txt: "#f1e4dc", txtDim: "#937f74", accent: "#f4693b", icon: "#c9b3a6",
                        surface: "rgba(255,140,90,.05)", surfaceStrong: "rgba(255,140,90,.09)",
                },
        },
        glacier: {
                name: "Glacier",
                vars: {
                        bg: "#0d1216", bgSide: "#080b0e", bgTabstrip: "#06090c", bgToolbar: "#0a0e12",
                        bgTabActive: "#18232c", bgPill: "#121a21", line: "rgba(150,200,240,.08)",
                        txt: "#e2ecf4", txtDim: "#7f919f", accent: "#a8d8ff", icon: "#b5c6d3",
                        surface: "rgba(150,200,240,.05)", surfaceStrong: "rgba(150,200,240,.09)",
                },
        },
        void: {
                name: "Void",
                vars: {
                        bg: "#080609", bgSide: "#040305", bgTabstrip: "#030203", bgToolbar: "#050406",
                        bgTabActive: "#140f19", bgPill: "#0f0b13", line: "rgba(170,130,255,.08)",
                        txt: "#eae4f2", txtDim: "#857a94", accent: "#7c4dff", icon: "#b9aed0",
                        surface: "rgba(150,110,255,.05)", surfaceStrong: "rgba(150,110,255,.09)",
                },
        },
        peach: {
                name: "Peach",
                vars: {
                        bg: "#17100d", bgSide: "#0f0a08", bgTabstrip: "#0d0806", bgToolbar: "#110b09",
                        bgTabActive: "#2b1d16", bgPill: "#1e140f", line: "rgba(255,190,150,.07)",
                        txt: "#f3e7df", txtDim: "#96837a", accent: "#ffab91", icon: "#cbb8ae",
                        surface: "rgba(255,180,150,.05)", surfaceStrong: "rgba(255,180,150,.09)",
                },
        },
        synthwave: {
                name: "Synthwave",
                vars: {
                        bg: "#120a18", bgSide: "#0b0610", bgTabstrip: "#090510", bgToolbar: "#0d0714",
                        bgTabActive: "#241234", bgPill: "#1a0e26", line: "rgba(230,120,255,.09)",
                        txt: "#f0e5f5", txtDim: "#937fa0", accent: "#e34fd0", icon: "#c3aed0",
                        surface: "rgba(220,120,255,.05)", surfaceStrong: "rgba(220,120,255,.09)",
                },
        },
};

/* ------------------------------------------------------------------ */
/* cloaking disguises — REAL site logos (bundled in /cloaks) + the      */
/* real tab titles each site uses, so disguises look legit              */
/* ------------------------------------------------------------------ */

const CLOAK = (f) => "/cloaks/" + f;

const DISGUISES: Record<string, { name: string; title: string; icon: string }> = {
        none: { name: "None", title: "", icon: "" },
        docs: {
                name: "Google Docs",
                title: "Untitled document - Google Docs",
                icon: CLOAK("docs.ico"),
        },
        classroom: {
                name: "Google Classroom",
                title: "Classes",
                icon: CLOAK("classroom.png"),
        },
        drive: {
                name: "Google Drive",
                title: "My Drive - Google Drive",
                icon: CLOAK("drive.png"),
        },
        gmail: {
                name: "Gmail",
                title: "Inbox - Gmail",
                icon: CLOAK("gmail.ico"),
        },
        slides: {
                name: "Google Slides",
                title: "Untitled presentation - Google Slides",
                icon: CLOAK("slides.png"),
        },
        sheets: {
                name: "Google Sheets",
                title: "Untitled spreadsheet - Google Sheets",
                icon: CLOAK("sheets.png"),
        },
        google: {
                name: "Google",
                title: "Google",
                icon: CLOAK("google.png"),
        },
        canvas: {
                name: "Canvas",
                title: "Dashboard",
                icon: CLOAK("canvas.png"),
        },
        khan: {
                name: "Khan Academy",
                title: "Dashboard | Khan Academy",
                icon: CLOAK("khan.ico"),
        },
        clever: {
                name: "Clever",
                title: "Clever | Portal",
                icon: CLOAK("clever.png"),
        },
        schoology: {
                name: "Schoology",
                title: "Home | Schoology",
                icon: CLOAK("schoology.ico"),
        },
        powerschool: {
                name: "PowerSchool",
                title: "PowerSchool SIS",
                icon: CLOAK("powerschool.ico"),
        },
        wikipedia: {
                name: "Wikipedia",
                title: "Wikipedia, the free encyclopedia",
                icon: CLOAK("wikipedia.ico"),
        },
        desmos: {
                name: "Desmos",
                title: "Desmos | Graphing Calculator",
                icon: CLOAK("desmos.ico"),
        },
        quizlet: {
                name: "Quizlet",
                title: "Flashcards, learning tools and textbook solutions | Quizlet",
                icon: CLOAK("quizlet.webp"),
        },
        bing: {
                name: "Bing",
                title: "Bing",
                icon: CLOAK("bing.png"),
        },
        ddg: {
                name: "DuckDuckGo",
                title: "DuckDuckGo — Protection. Privacy. Ease.",
                icon: CLOAK("ddg.png"),
        },
        brave: {
                name: "Brave Search",
                title: "Brave Search",
                icon: CLOAK("brave.png"),
        },
        zoom: {
                name: "Zoom",
                title: "Zoom",
                icon: CLOAK("zoom.png"),
        },
        edpuzzle: {
                name: "Edpuzzle",
                title: "Edpuzzle",
                icon: CLOAK("edpuzzle.png"),
        },
        notion: {
                name: "Notion",
                title: "Notion",
                icon: CLOAK("notion.ico"),
        },
        github: {
                name: "GitHub",
                title: "GitHub",
                icon: CLOAK("github.ico"),
        },
        forms: {
                name: "Google Forms",
                title: "Google Forms",
                icon: CLOAK("forms.png"),
        },
};

/** which cover-page skeleton each disguise uses */
const DOC_COVERS = new Set(["docs", "notion", "github", "wikipedia"]);
const DASH_COVERS = new Set([
        "classroom", "khan", "canvas", "drive", "gmail", "slides", "sheets",
        "clever", "schoology", "powerschool",
]);


const $ = (sel) => document.querySelector(sel);

const tabstrip = $("#tabstrip");
const btnNewTab = $("#btn-newtab");
const content = $("#content");
const omniboxForm = $("#omnibox-form");
const omniboxInput = $("#omnibox-input");
const btnStar = $("#btn-star");
const btnBack = $("#btn-back");
const btnForward = $("#btn-forward");
const btnReload = $("#btn-reload");
const pageInfo = $("#page-info");
const bmAddBtn = $("#bm-add");
const bmList = $("#bm-list");
const bmModal = $("#bm-modal");
const bmUrlInput = $("#bm-url");
const bmNameInput = $("#bm-name");
const bmHint = $("#bm-hint");
const bmSaveBtn = $("#bm-save");
const bmCancelBtn = $("#bm-cancel");
const ctxMenu = $("#ctx-menu");
const ctxOpenBtn = $("#ctx-open");
const ctxDeleteBtn = $("#ctx-delete");
const sideGamesBtn = $("#side-games");
const sideSettingsBtn = $("#side-settings");
const settingsOverlay = $("#settings-overlay");

let controller = null;
let navStart = 0;
let tabCounter = 0;
let activeId = null;
let bookmarks = loadBookmarks();
let ctxTargetId = null;

/** @type {Array<{id:string, iframe:HTMLIFrameElement, el:HTMLElement, frame:any, page:'home'|'games'|'music'|'web', url:string, title:string, faviconReal:string|null, needsNav:string|null, baseTitle:string|null}>} */
const tabs = [];

/** origin -> objectURL of proxied favicon ("" = fetch in flight) */
const iconCache = new Map();

/* ------------------------------------------------------------------ */
/* settings — persisted, deep-merged over these defaults               */
/* ------------------------------------------------------------------ */

const DEFAULT_SETTINGS = {
        appearance: { theme: "xeno", customAccent: "#ee4a62", customBase: "dark" },
        engine: "bing",
        openBookmarksIn: "current",
        showTiming: true,
        cloak: {
                disguise: "none",
                autoCover: false,
                confirmLeave: false,
                blurCloak: false,
                panicKey: "`",
                panicUrl: "https://classroom.google.com/h",
        },
};

function deepMerge(base, extra) {
        if (extra == null) return base;
        const out = Array.isArray(base) ? [...base] : { ...base };
        for (const k of Object.keys(extra)) {
                const v = extra[k];
                if (
                        v &&
                        typeof v === "object" &&
                        !Array.isArray(v) &&
                        base && typeof base[k] === "object" && !Array.isArray(base[k])
                ) {
                        out[k] = deepMerge(base[k], v);
                } else if (v !== undefined) {
                        out[k] = v;
                }
        }
        return out;
}

function loadSettings() {
        try {
                return deepMerge(
                        JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
                        JSON.parse(localStorage.getItem(SET_KEY) || "null")
                );
        } catch {
                return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
        }
}

// declared here (not with the other lets) so DEFAULT_SETTINGS exists first
let settings = loadSettings();

function saveSettings() {
        try {
                localStorage.setItem(SET_KEY, JSON.stringify(settings));
        } catch {}
}

/* ------------------------------------------------------------------ */
/* themes                                                              */
/* ------------------------------------------------------------------ */

function currentThemeVars() {
        const a = settings.appearance || DEFAULT_SETTINGS.appearance;
        if (a.theme === "custom") {
                const base =
                        a.customBase === "light" ? THEMES.light.vars : THEMES.xeno.vars;
                return { ...base, accent: a.customAccent || "#ee4a62" };
        }
        const t = THEMES[a.theme];
        return t ? t.vars : THEMES.xeno.vars;
}

function applyTheme() {
        const vars = currentThemeVars();
        const root = document.documentElement;
        const map = {
                bg: "--bg",
                bgSide: "--bg-side",
                bgTabstrip: "--bg-tabstrip",
                bgToolbar: "--bg-toolbar",
                bgTabActive: "--bg-tab-active",
                bgPill: "--bg-pill",
                line: "--line",
                txt: "--txt",
                txtDim: "--txt-dim",
                accent: "--accent",
                icon: "--icon",
        };
        for (const [k, css] of Object.entries(map)) {
                if (vars[k]) root.style.setProperty(css, vars[k]);
        }
        try {
                // internal pages (home/games) read this cache for an instant,
                // flash-free paint before the live push arrives
                localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(vars));
        } catch {}
        broadcastTheme();
}

/** push current theme vars into every open internal page */
function broadcastTheme() {
        const vars = currentThemeVars();
        for (const t of tabs) {
                if (t.page === "web") continue;
                try {
                        t.iframe.contentWindow?.postMessage({ type: "xeno:theme", vars }, "*");
                } catch {}
        }
}

/* ------------------------------------------------------------------ */
/* cloaking — tab disguise, cover frames, panic key, leave-guard       */
/* ------------------------------------------------------------------ */

let cloakOn = false;
let cloakOriginalTitle = null;
let cloakOriginalIcon = null;
let autoCoverArmed = false;
let autoCoverHandler = null;

function ensureCloakIconLink() {
        let l = document.getElementById("xeno-cloak-icon");
        if (!l) {
                l = document.createElement("link");
                l.id = "xeno-cloak-icon";
                l.rel = "icon";
                document.head.appendChild(l);
        }
        return l;
}

function escapeHtml(s) {
        return String(s)
                .replaceAll("&", "&amp;")
                .replaceAll("<", "&lt;")
                .replaceAll(">", "&gt;")
                .replaceAll('"', "&quot;");
}

function applyDisguise(id) {
        const d = DISGUISES[id];
        if (!d || id === "none" || !d.title) {
                restoreDisguise();
                return;
        }
        if (!cloakOn) {
                cloakOriginalTitle = document.title;
                const l = document.querySelector('link[rel="icon"]');
                cloakOriginalIcon = l ? l.getAttribute("href") : null;
        }
        document.title = d.title;
        ensureCloakIconLink().href = d.icon;
        cloakOn = true;
}

function restoreDisguise() {
        if (!cloakOn) return;
        document.title = cloakOriginalTitle != null ? cloakOriginalTitle : "xeno";
        ensureCloakIconLink().href = cloakOriginalIcon || "/icon.svg";
        cloakOn = false;
}

function activeCloakKind() {
        const c = settings.cloak;
        return c.disguise && c.disguise !== "none" ? c.disguise : "docs";
}

/** a believable, self-contained cover page for the disguise */
function coverHtml(kind) {
        const d = DISGUISES[kind] || DISGUISES.docs;
        const icon = d.icon.replace(/"/g, "&quot;");
        const head = `<title>${escapeHtml(d.title)}</title><link rel="icon" href="${icon}">`;
        const style = `<style>html,body{margin:0;height:100%;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#f6f8fc;overflow:hidden}
                .bar{height:52px;background:#fff;border-bottom:1px solid #e2e6ea;display:flex;align-items:center;gap:12px;padding:0 16px}
                .logo{display:flex;align-items:center;gap:9px;font-size:17px;color:#3c4043;font-weight:600}
                .logo img{width:26px;height:26px;border-radius:6px}
                .doc{width:min(760px,92%);height:calc(100% - 150px);margin:26px auto 0;background:#fff;border:1px solid #e2e6ea;border-radius:6px;box-shadow:0 1px 6px rgba(32,33,36,.14);padding:56px 64px;color:#d5d8db;font-size:15px;line-height:2}
                .doc i{display:block;height:11px;border-radius:5px;background:#e8eaed;margin:11px 0}
                .banner{height:110px;background:linear-gradient(90deg,#1a73e8,#34a853);border-radius:12px;margin:20px;width:min(1040px,94%)}
                .cards{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:0 20px;width:min(1040px,94%);margin:0 auto}
                .card{height:170px;background:#fff;border:1px solid #e2e6ea;border-radius:10px}
                .pad{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:16px;color:#5f6368}
                .pad img{width:74px;height:74px;border-radius:16px}
                .pad .nm{font-size:21px;font-weight:600;color:#3c4043}
                .pad .ld{width:44px;height:44px;border-radius:50%;border:4px solid #e8eaed;border-top-color:#1a73e8;animation:sp 1s linear infinite}
                @keyframes sp{to{transform:rotate(360deg)}}</style>`;

        if (kind === "docs" || kind === "notion" || kind === "wikipedia" || kind === "github") {
                return `<!doctype html><html><head>${head}${style}</head><body>
                        <div class="bar"><div class="logo"><img src="${icon}">${escapeHtml(d.name)}</div></div>
                        <div class="doc"><i style="width:34%"></i><i style="width:88%"></i><i style="width:92%"></i><i style="width:81%"></i><i style="width:90%"></i><i style="width:46%"></i><i style="width:86%"></i><i style="width:77%"></i><i style="width:89%"></i><i style="width:38%"></i></div>
                </body></html>`;
        }
        if (kind === "classroom" || kind === "khan" || kind === "canvas" || kind === "drive" || kind === "gmail") {
                return `<!doctype html><html><head>${head}${style}</head><body>
                        <div class="bar"><div class="logo"><img src="${icon}">${escapeHtml(d.name)}</div></div>
                        <div class="banner"></div>
                        <div class="cards"><div class="card"></div><div class="card"></div><div class="card"></div><div class="card"></div><div class="card"></div><div class="card"></div></div>
                </body></html>`;
        }
        return `<!doctype html><html><head>${head}${style}</head><body>
                <div class="pad"><img src="${icon}"><div class="nm">${escapeHtml(d.name)}</div><div class="ld"></div></div>
        </body></html>`;
}

function openCoverTab(kind) {
        try {
                const w = window.open("about:blank", "_blank");
                if (!w) return false;
                w.document.open();
                w.document.write(coverHtml(kind));
                w.document.close();
                return true;
        } catch {
                return false;
        }
}

/** panic: cover tab + this tab goes to the panic url, fast */
function triggerPanic() {
        const c = settings.cloak;
        try {
                openCoverTab(activeCloakKind());
        } catch {}
        const raw = (c.panicUrl || "").trim() || "https://classroom.google.com/h";
        const url = normalizeBare(raw) || raw;
        try {
                location.replace(url);
        } catch {}
}

function armAutoCover() {
        if (autoCoverArmed) return;
        autoCoverArmed = true;
        autoCoverHandler = () => {
                if (settings.cloak.autoCover) triggerPanic();
        };
        window.addEventListener("pointerdown", autoCoverHandler, { capture: true });
        window.addEventListener("keydown", autoCoverHandler, { capture: true });
}

function disarmAutoCover() {
        if (!autoCoverArmed) return;
        autoCoverArmed = false;
        if (autoCoverHandler) {
                window.removeEventListener("pointerdown", autoCoverHandler, { capture: true });
                window.removeEventListener("keydown", autoCoverHandler, { capture: true });
                autoCoverHandler = null;
        }
}

/** apply every cloak-related setting (called on boot + on change) */
function applyCloakSettings() {
        const c = settings.cloak;
        if (c.disguise && c.disguise !== "none") applyDisguise(c.disguise);
        else restoreDisguise();

        if (c.autoCover) armAutoCover();
        else disarmAutoCover();
}

/** xeno-in-about:blank launcher — borderless window, disguise pre-applied */
function launchAboutBlank() {
        const kind = activeCloakKind();
        const d = DISGUISES[kind] || DISGUISES.docs;
        const icon = d.icon.replace(/"/g, "&quot;");
        try {
                const w = window.open("about:blank", "_blank");
                if (!w) {
                        alert("xeno needs pop-ups for this one — allow them and try again.");
                        return;
                }
                w.document.open();
                w.document.write(
                        `<!doctype html><html><head><title>${escapeHtml(
                                d.title || "xeno"
                        )}</title><link rel="icon" href="${icon}">` +
                                `<style>html,body{margin:0;height:100%;overflow:hidden;background:#fff}iframe{border:0;width:100%;height:100%}</style></head>` +
                                `<body><iframe src="${location.origin}" allow="fullscreen"></iframe></body></html>`
                );
                w.document.close();
        } catch (e) {
                console.error("xeno: about:blank launch failed", e);
        }
}

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

function getTab(id) {
        return tabs.find((t) => t.id === id) || null;
}

function activeTab() {
        return getTab(activeId);
}

function hostOf(url) {
        try {
                return new URL(url).host || null;
        } catch {
                return null;
        }
}

function startTiming() {
        navStart = performance.now();
}

function stopTiming() {
        if (!navStart) return;
        const ms = Math.round(performance.now() - navStart);
        pageInfo.textContent = `Page: ${ms} ms`;
        navStart = 0;
}

function setOmnibox(value) {
        omniboxInput.value = value;
}

/** omnibox / home-search input -> bare url (or search engine url) */
function resolveInput(raw) {
        raw = (raw || "").trim();
        if (!raw) return null;
        if (/^xeno:/.test(raw)) return null;
        if (/^(https?:\/\/|about:|data:)/i.test(raw)) return raw;
        if (!/\s/.test(raw) && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(raw)) {
                return "https://" + raw;
        }
        const engine = ENGINES[settings.engine] || ENGINES.bing;
        return engine.url + encodeURIComponent(raw);
}

/** strict url-only normalization for the bookmark dialog */
function normalizeBare(raw) {
        raw = (raw || "").trim();
        if (!raw) return null;
        if (/^https?:\/\//i.test(raw)) return raw;
        if (!/\s/.test(raw) && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(raw)) {
                return "https://" + raw;
        }
        return null;
}

/**
 * The url watcher may report a bare url or a proxied same-origin path
 * depending on the page. Normalize everything back to the bare url.
 */
function bareFromReported(raw) {
        const s = String(raw);
        if (/^https?:\/\//i.test(s)) return s;
        try {
                const u = new URL(s, location.origin);
                if (u.origin === location.origin && u.pathname.startsWith("/~/sj/")) {
                        for (const t of tabs) {
                                const p = t.frame && t.frame.prefix;
                                if (p && u.pathname.startsWith(p)) {
                                        const tail = u.pathname.slice(p.length) + u.search;
                                        try {
                                                return decodeURIComponent(tail);
                                        } catch {
                                                return tail;
                                        }
                                }
                        }
                }
        } catch {}
        return s;
}

function displayUrl(bare) {
        return bare || HOME_LABEL;
}

/* ------------------------------------------------------------------ */
/* favicons — fetched through the proxy transport, cached per origin   */
/* ------------------------------------------------------------------ */

/** fetch an image through the proxy transport; reject non-images (block pages etc.) */
async function tryFetchImageBytes(urlStr) {
        try {
                // epoxy's request() requires an iterable headers argument
                const res = await controller.transport.request(
                        new URL(urlStr),
                        "GET",
                        undefined,
                        []
                );
                const body = res && res.body;
                if (!body || (res.status && res.status >= 400)) return null;
                const bytes = new Uint8Array(await new Response(body).arrayBuffer());
                if (bytes.length < 64) return null;
                if (bytes[0] === 0x3c) return null; // '<' — html page, not an image

                let type = "image/x-icon";
                const h = res.headers;
                let ct = null;
                if (Array.isArray(h)) {
                        const hit = h.find(([k]) => String(k).toLowerCase() === "content-type");
                        if (hit) ct = String(hit[1]);
                } else if (h && h.get) {
                        ct = h.get("content-type");
                }
                if (ct) {
                        if (/image\//i.test(ct) || /octet-stream/i.test(ct)) type = ct;
                        else return null;
                }
                return { bytes, type };
        } catch {
                return null;
        }
}

/**
 * Favicons, fetched through the proxy (works on locked-down networks):
 * 1. the site's own /favicon.ico
 * 2. duckduckgo's icon service as a fallback
 * Cached per origin (stores the shared promise so parallel callers wait).
 */
function fetchFavicon(bare) {
        const origin = hostOf(bare);
        if (!origin || !controller || !controller.transport) return Promise.resolve(null);
        if (iconCache.has(origin)) return iconCache.get(origin);
        const p = (async () => {
                const sources = [
                        `${origin}/favicon.ico`,
                        `https://icons.duckduckgo.com/ip3/${hostOf(bare)}.ico`,
                ];
                for (const src of sources) {
                        const img = await tryFetchImageBytes(src);
                        if (img) {
                                return URL.createObjectURL(new Blob([img.bytes], { type: img.type }));
                        }
                }
                return null; // globe fallback for this session
        })();
        iconCache.set(origin, p);
        return p;
}

/* ------------------------------------------------------------------ */
/* tabs                                                                */
/* ------------------------------------------------------------------ */

function makePlugins(tab) {
        const urlWatcher = new UrlWatcherPlugin((url) => onFrameUrl(tab, url));
        const catchEscaped = new CatchEscapedLinksPlugin(
                (u) => new URL(`/?goto=${encodeURIComponent(u.href)}`, location.origin)
        );
        return [new HttpCachePlugin(), urlWatcher, catchEscaped];
}

function createTab(opts = {}) {
        const { activate = true, url = null, page = null, lazy = false } = opts;
        const id = "t" + ++tabCounter;

        const iframe = document.createElement("iframe");
        iframe.className = "tab-frame";
        iframe.dataset.tabId = id;
        iframe.title = "xeno browser";
        iframe.setAttribute("allowfullscreen", "");
        iframe.setAttribute("allow", "fullscreen; autoplay; gamepad");
        content.appendChild(iframe);

        const el = document.createElement("div");
        el.className = "tab";
        el.dataset.tabId = id;
        el.title = "";
        el.innerHTML =
                '<img class="tab-fav" src="/icon.svg" alt="" draggable="false" />' +
                '<span class="tab-title">New Tab</span>' +
                '<button class="tab-close" aria-label="Close tab"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>';
        tabstrip.insertBefore(el, btnNewTab);

        const tab = {
                id,
                iframe,
                el,
                frame: null,
                page: "home",
                url: HOME_LABEL,
                title: "New Tab",
                faviconReal: null,
                needsNav: null,
        };
        tabs.push(tab);

        el.addEventListener("click", (e) => {
                if (e.target.closest(".tab-close")) return;
                activateTab(id);
        });
        el.addEventListener("auxclick", (e) => {
                if (e.button === 1) {
                        e.preventDefault();
                        closeTab(id);
                }
        });
        el.querySelector(".tab-close").addEventListener("click", (e) => {
                e.stopPropagation();
                closeTab(id);
        });

        iframe.addEventListener("load", () => {
                // fires for /home + /games and same-origin proxied documents;
                // cross-document proxied pages report through the url watcher
                if (tab.page !== "web") {
                        // fresh internal page: hand it the current theme
                        try {
                                tab.iframe.contentWindow?.postMessage(
                                        { type: "xeno:theme", vars: currentThemeVars() },
                                        "*"
                                );
                        } catch {}
                }
                scheduleMetaProbe(tab);
                if (tab.id === activeId) stopTiming();
        });

        tab.frame = controller.createFrame(iframe, { plugins: makePlugins(tab) });

        if (page === "games") {
                goGamesTab(tab);
        } else if (page === "music") {
                goMusicTab(tab);
        } else if (url) {
                if (lazy) {
                        tab.page = "web";
                        tab.url = url;
                        tab.needsNav = url;
                        tab.title = hostOf(url) || "New Tab";
                        renderTabMeta(tab);
                } else {
                        navigateTab(tab, url);
                }
        } else {
                goHomeTab(tab);
        }

        syncTabVisibility();
        updateNavState();
        if (activate) activateTab(id);
        saveSession();
        return tab;
}

function closeTab(id) {
        const idx = tabs.findIndex((t) => t.id === id);
        if (idx === -1) return;
        const tab = tabs[idx];

        tab.el.remove();
        tab.iframe.remove();
        try {
                const fi = controller.frames.indexOf(tab.frame);
                if (fi !== -1) controller.frames.splice(fi, 1);
        } catch {}
        tabs.splice(idx, 1);

        if (!tabs.length) {
                activeId = null;
                createTab();
                return;
        }
        if (activeId === id) {
                const next = tabs[Math.min(idx, tabs.length - 1)];
                activeId = null;
                activateTab(next.id);
        } else {
                saveSession();
        }
}

function syncTabVisibility() {
        for (const t of tabs) {
                const active = t.id === activeId;
                t.el.classList.toggle("active", active);
                t.iframe.style.display = active ? "" : "none";
        }
}

function activateTab(id) {
        const tab = getTab(id);
        if (!tab) return;
        if (activeId !== id) {
                activeId = id;
                syncTabVisibility();
                broadcastTheme(); // keep any internal page we just revealed in sync
        }
        if (tab.needsNav) {
                // lazy session-restore tab: load it for real now
                const url = tab.needsNav;
                tab.needsNav = null;
                navigateTab(tab, url);
        } else {
                setOmnibox(tab.page === "web" ? displayUrl(tab.url) : internalLabel(tab));
                updateStar();
                updateNavState();
        }
        saveSession();
}

function internalLabel(tab) {
        if (tab.page === "games") return GAMES_LABEL;
        if (tab.page === "music") return MUSIC_LABEL;
        return HOME_LABEL;
}

function updateNavState() {
        const t = activeTab();
        const web = t && t.page === "web";
        btnBack.classList.toggle("disabled", !web);
        btnForward.classList.toggle("disabled", !web);
}

function navigateTab(tab, url) {
        tab.page = "web";
        tab.needsNav = null;
        tab.url = url;
        startTiming();
        try {
                tab.frame.go(url);
        } catch (e) {
                console.error("xeno: navigation failed", e);
        }
        if (tab.id === activeId) {
                setOmnibox(displayUrl(url));
                updateStar();
                updateNavState();
        }
        renderTabMeta(tab);
        saveSession();
}

function goHomeTab(tab) {
        tab.page = "home";
        tab.needsNav = null;
        tab.url = HOME_LABEL;
        tab.title = "New Tab";
        tab.faviconReal = null;
        startTiming();
        tab.iframe.removeAttribute("src");
        tab.iframe.src = "/home";
        if (tab.id === activeId) {
                setOmnibox(HOME_LABEL);
                updateStar();
                updateNavState();
        }
        renderTabMeta(tab);
        saveSession();
}

function goGamesTab(tab) {
        tab.page = "games";
        tab.needsNav = null;
        tab.url = GAMES_LABEL;
        tab.title = "Games";
        tab.faviconReal = null;
        startTiming();
        tab.iframe.removeAttribute("src");
        tab.iframe.src = "/games";
        if (tab.id === activeId) {
                setOmnibox(GAMES_LABEL);
                updateStar();
                updateNavState();
        }
        renderTabMeta(tab);
        saveSession();
}

function goMusicTab(tab) {
        tab.page = "music";
        tab.needsNav = null;
        tab.url = MUSIC_LABEL;
        tab.title = "Music";
        tab.faviconReal = null;
        startTiming();
        tab.iframe.removeAttribute("src");
        tab.iframe.src = "/music";
        if (tab.id === activeId) {
                setOmnibox(MUSIC_LABEL);
                updateStar();
                updateNavState();
        }
        renderTabMeta(tab);
        saveSession();
}

/** open the games arcade from the home chip / sidebar */
function openGames() {
        const t = activeTab();
        if (t && t.page === "games") return; // already there
        if (t && t.page === "home") {
                goGamesTab(t);
        } else {
                // don't bury whatever they're doing — new tab
                createTab({ page: "games" });
        }
}

/** open the music player from the home chip / sidebar */
function openMusic() {
        const t = activeTab();
        if (t && t.page === "music") return; // already there
        if (t && t.page === "home") {
                goMusicTab(t);
        } else {
                createTab({ page: "music" });
        }
}

function onFrameUrl(tab, raw) {
        const bare = bareFromReported(raw);
        tab.page = "web";
        tab.url = bare;
        if (tab.id === activeId) {
                setOmnibox(displayUrl(bare));
                updateStar();
                stopTiming();
                updateNavState();
        }
        renderTabMeta(tab);
        saveSession();
        scheduleMetaProbe(tab);
}

/* ------------------------------------------------------------------ */
/* per-tab title + favicon probing                                     */
/* ------------------------------------------------------------------ */

function scheduleMetaProbe(tab) {
        [200, 700, 1600].forEach((ms) => setTimeout(() => probeMeta(tab), ms));
}

function probeMeta(tab) {
        if (tab.page !== "web" || !tabs.includes(tab)) return;
        let doc = null;
        try {
                doc = tab.iframe.contentDocument;
        } catch {}
        if (!doc) return;
        let touched = false;

        const title = (doc.title || "").trim();
        if (title && tab.title !== title) {
                tab.title = title;
                touched = true;
        }
        if (!tab.faviconReal) {
                const link = doc.querySelector(
                        'link[rel~="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'
                );
                if (link && link.href) {
                        tab.faviconReal = link.href;
                        touched = true;
                }
        }
        if (touched) renderTabMeta(tab);
}

function renderTabMeta(tab) {
        const favEl = tab.el.querySelector(".tab-fav");
        const titleEl = tab.el.querySelector(".tab-title");
        titleEl.textContent = tab.title || "New Tab";
        tab.el.title = tab.page === "web" ? `${tab.title}\n${tab.url}` : tab.title || "New Tab";
        favEl.src =
                tab.page === "home"
                        ? "/icon.svg"
                        : tab.page === "games"
                        ? GAMEPAD_ICON
                        : tab.page === "music"
                        ? MUSIC_ICON
                        : tab.faviconReal || GLOBE_ICON;
        if (tab.page === "web" && !tab.faviconReal && !iconCache.has(hostOf(tab.url))) {
                fetchFavicon(tab.url).then((objUrl) => {
                        if (objUrl && tabs.includes(tab)) {
                                tab.faviconReal = objUrl;
                                renderTabMeta(tab);
                        }
                });
        }
}

/* ------------------------------------------------------------------ */
/* bookmarks                                                           */
/* ------------------------------------------------------------------ */

function loadBookmarks() {
        try {
                const arr = JSON.parse(localStorage.getItem(BM_KEY) || "[]");
                return Array.isArray(arr) ? arr.filter((b) => b && b.url && b.name) : [];
        } catch {
                return [];
        }
}

function saveBookmarks() {
        try {
                localStorage.setItem(BM_KEY, JSON.stringify(bookmarks));
        } catch {}
}

function findBookmark(url) {
        if (!url || url === HOME_LABEL) return null;
        const trim = (s) => String(s).replace(/\/+$/, "");
        return bookmarks.find((b) => trim(b.url) === trim(url)) || null;
}

function addBookmark(url, name) {
        if (!url || findBookmark(url)) return;
        const id =
                window.crypto && crypto.randomUUID
                        ? crypto.randomUUID()
                        : "bm" + Date.now() + Math.random().toString(36).slice(2);
        bookmarks.push({ id, name: name || hostOf(url) || url, url });
        saveBookmarks();
        renderBookmarks();
        updateStar();
}

function removeBookmark(id) {
        bookmarks = bookmarks.filter((b) => b.id !== id);
        saveBookmarks();
        renderBookmarks();
        updateStar();
}

function renderBookmarks() {
        bmList.textContent = "";
        for (const bm of bookmarks) {
                const chip = document.createElement("button");
                chip.type = "button";
                chip.className = "bm-chip";
                chip.dataset.bmId = bm.id;
                chip.title = bm.url;

                const img = document.createElement("img");
                img.className = "bm-icon";
                img.draggable = false;
                img.alt = "";
                img.src = GLOBE_ICON;
                fetchFavicon(bm.url).then((objUrl) => {
                        if (objUrl) img.src = objUrl;
                });

                const label = document.createElement("span");
                label.className = "bm-label";
                label.textContent = bm.name;

                chip.append(img, label);

                chip.addEventListener("click", () => {
                        const t = activeTab();
                        if (!t) return;
                        if (settings.openBookmarksIn === "new") createTab({ url: bm.url });
                        else navigateTab(t, bm.url);
                });
                chip.addEventListener("auxclick", (e) => {
                        if (e.button === 1) createTab({ url: bm.url });
                });
                chip.addEventListener("contextmenu", (e) => {
                        e.preventDefault();
                        openCtxMenu(e.clientX, e.clientY, bm.id);
                });
                bmList.appendChild(chip);
        }
}

function updateStar() {
        const t = activeTab();
        const bare = t && t.page === "web" ? t.url : null;
        const marked = bare ? findBookmark(bare) : null;
        btnStar.classList.toggle("active", !!marked);
        btnStar.title = marked ? "Remove bookmark" : "Bookmark this page";
}

function popStar() {
        btnStar.classList.remove("fx-press");
        void btnStar.offsetWidth;
        btnStar.classList.add("fx-press");
}

/* ------------------------------------------------------------------ */
/* add-bookmark dialog                                                 */
/* ------------------------------------------------------------------ */

function openBmModal() {
        bmModal.hidden = false;
        bmUrlInput.value = "";
        bmNameInput.value = "";
        bmSaveBtn.disabled = true;
        bmHint.textContent = "the icon is found automatically";
        bmHint.classList.remove("error");
        setTimeout(() => bmUrlInput.focus(), 30);
}

function closeBmModal() {
        bmModal.hidden = true;
}

function saveFromModal() {
        const url = normalizeBare(bmUrlInput.value);
        if (!url) return;
        const name = bmNameInput.value.trim() || hostOf(url) || url;
        addBookmark(url, name);
        closeBmModal();
}

/* ------------------------------------------------------------------ */
/* bookmark context menu                                               */
/* ------------------------------------------------------------------ */

function openCtxMenu(x, y, bmId) {
        ctxTargetId = bmId;
        ctxMenu.hidden = false;
        const r = ctxMenu.getBoundingClientRect();
        ctxMenu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 8)) + "px";
        ctxMenu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 8)) + "px";
}

function hideCtxMenu() {
        ctxMenu.hidden = true;
        ctxTargetId = null;
}

/* ------------------------------------------------------------------ */
/* session persistence                                                 */
/* ------------------------------------------------------------------ */

function saveSession() {
        try {
                const data = {
                        tabs: tabs.map((t) => ({
                                url:
                                        t.page === "web"
                                                ? t.url
                                                : t.page === "games"
                                                ? GAMES_LABEL
                                                : t.page === "music"
                                                ? MUSIC_LABEL
                                                : null,
                        })),
                        active: tabs.findIndex((t) => t.id === activeId),
                };
                localStorage.setItem(SESSION_KEY, JSON.stringify(data));
        } catch {}
}

function restoreSession() {
        let data = null;
        try {
                data = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
        } catch {}
        const list =
                data && Array.isArray(data.tabs) ? data.tabs.slice(-MAX_RESTORED_TABS) : [];
        if (!list.length) {
                createTab();
                return;
        }
        let last = null;
        for (const item of list) {
                if (item && item.url === GAMES_LABEL) {
                        last = createTab({ page: "games", activate: false });
                } else if (item && item.url === MUSIC_LABEL) {
                        last = createTab({ page: "music", activate: false });
                } else if (item && typeof item.url === "string" && item.url) {
                        last = createTab({ url: item.url, lazy: true, activate: false });
                } else {
                        last = createTab({ activate: false });
                }
        }
        const activeIdx =
                typeof data.active === "number" && data.active >= 0 && data.active < tabs.length
                        ? data.active
                        : tabs.length - 1;
        activateTab(tabs[activeIdx].id);
}

/* ------------------------------------------------------------------ */
/* top-level controls                                                  */
/* ------------------------------------------------------------------ */

btnNewTab.addEventListener("click", () => createTab());

omniboxForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const tab = activeTab();
        if (!tab) return;
        const url = resolveInput(omniboxInput.value);
        if (url) navigateTab(tab, url);
        try {
                tab.iframe.contentWindow?.focus();
        } catch {}
});

btnBack.addEventListener("click", () => {
        const t = activeTab();
        if (!t) return;
        if (t.page === "web") t.frame?.back();
        else if (t.page === "games") {
                // leave the game player — same-origin, so click its own back
                try {
                        const doc = t.iframe.contentDocument;
                        const player = doc && doc.getElementById("player");
                        if (player && !player.hidden) doc.getElementById("p-back").click();
                } catch {}
        }
});

btnForward.addEventListener("click", () => {
        const t = activeTab();
        if (t && t.page === "web") t.frame?.forward();
});

btnReload.addEventListener("click", () => {
        const t = activeTab();
        if (!t) return;
        if (t.page === "web") {
                t.frame?.reload();
        } else {
                try {
                        t.iframe.contentWindow.location.reload();
                } catch {
                        t.iframe.src =
                                t.page === "games" ? "/games" : t.page === "music" ? "/music" : "/home";
                }
        }
});

/* star in the omnibox — bookmarks the page you're on, chrome style */
btnStar.addEventListener("click", () => {
        const t = activeTab();
        if (!t || t.page !== "web") {
                popStar(); // nothing to bookmark on internal pages
                return;
        }
        const existing = findBookmark(t.url);
        if (existing) {
                removeBookmark(existing.id);
                popStar();
        } else {
                const name =
                        t.title && t.title !== "New Tab" ? t.title : hostOf(t.url) || t.url;
                addBookmark(t.url, name);
                popStar();
        }
});

/* bookmarks bar */
bmAddBtn.addEventListener("click", openBmModal);
bmCancelBtn.addEventListener("click", closeBmModal);
bmSaveBtn.addEventListener("click", saveFromModal);
bmModal.addEventListener("click", (e) => {
        if (e.target === bmModal) closeBmModal();
});

bmUrlInput.addEventListener("input", () => {
        const ok = !!normalizeBare(bmUrlInput.value);
        bmSaveBtn.disabled = !ok;
        const hasText = bmUrlInput.value.trim().length > 0;
        bmHint.classList.toggle("error", hasText && !ok);
        bmHint.textContent = hasText && !ok
                ? "that doesn't look like a link yet"
                : "the icon is found automatically";
});

bmUrlInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && normalizeBare(bmUrlInput.value)) {
                e.preventDefault();
                saveFromModal();
        }
});
bmNameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
                e.preventDefault();
                saveFromModal();
        }
});

document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
                if (!bmModal.hidden) closeBmModal();
                if (!settingsOverlay.hidden) closeSettings();
                hideCtxMenu();
        }
});

ctxOpenBtn.addEventListener("click", () => {
        const bm = bookmarks.find((b) => b.id === ctxTargetId);
        if (bm) createTab({ url: bm.url });
        hideCtxMenu();
});

ctxDeleteBtn.addEventListener("click", () => {
        if (ctxTargetId) removeBookmark(ctxTargetId);
        hideCtxMenu();
});

document.addEventListener("click", (e) => {
        if (!ctxMenu.hidden && !e.target.closest(".ctx-menu")) hideCtxMenu();
});

/* messages from internal pages (home + games) and their children */
window.addEventListener("message", (e) => {
        const data = e.data;
        if (!data || typeof data !== "object") return;

        if (data.type === "xeno:navigate") {
                let tab = tabs.find((t) => t.iframe.contentWindow === e.source);
                if (!tab) tab = activeTab();
                if (!tab) return;
                const url = resolveInput(data.raw);
                if (!url) return;
                if (data.newTab) createTab({ url });
                else navigateTab(tab, url);
                return;
        }

        if (data.type === "xeno:openGames") {
                openGames();
                return;
        }

        if (data.type === "xeno:proxyUrl") {
                // games page needs a scramjet-encoded url for a proxy:true game —
                // same call Frame.go() makes internally, proxy core untouched
                let tab = tabs.find((t) => t.iframe.contentWindow === e.source);
                let out = data.url;
                if (tab && tab.frame) {
                        try {
                                out = rewriteUrl(data.url, tab.frame.context, {
                                        origin: new URL(location.href),
                                        base: new URL(location.href),
                                });
                        } catch (err) {
                                console.error("xeno: proxy url encode failed", err);
                        }
                }
                try {
                        e.source?.postMessage(
                                { type: "xeno:proxyUrl:reply", reqId: data.reqId, url: out },
                                "*"
                        );
                } catch {}
                return;
        }

        if (data.type === "xeno:gameMeta") {
                const tab = tabs.find((t) => t.iframe.contentWindow === e.source);
                if (tab && tab.page === "games") {
                        tab.title = data.name ? String(data.name) : "Games";
                        renderTabMeta(tab);
                        saveSession();
                }
                return;
        }

        if (data.type === "xeno:openMusic") {
                openMusic();
                return;
        }

        if (data.type === "xeno:musicState") {
                // now-playing lives in the tab title — ♪ song — artist
                const tab = tabs.find((t) => t.iframe.contentWindow === e.source);
                if (tab && tab.page === "music") {
                        const t = data.title ? String(data.title) : null;
                        const a = data.artist ? String(data.artist) : null;
                        tab.title =
                                t && data.playing ? "\u266A " + t + (a ? " — " + a : "") : "Music";
                        renderTabMeta(tab);
                }
                return;
        }
});

/* ------------------------------------------------------------------ */
/* sidebar: games + settings                                           */
/* ------------------------------------------------------------------ */

function popEl(el) {
        el.classList.remove("fx-press");
        void el.offsetWidth;
        el.classList.add("fx-press");
}

sideGamesBtn.addEventListener("click", () => {
        popEl(sideGamesBtn);
        openGames();
});

const sideMusicBtn = $("#side-music");
sideMusicBtn.addEventListener("click", () => {
        popEl(sideMusicBtn);
        openMusic();
});

sideSettingsBtn.addEventListener("click", () => {
        popEl(sideSettingsBtn);
        openSettings();
});

/* ------------------------------------------------------------------ */
/* settings modal                                                      */
/* ------------------------------------------------------------------ */

const PANE_TITLES = {
        appearance: "Appearance",
        search: "Search",
        proxy: "Proxy",
        cloaking: "Cloaking",
        data: "Data",
        dev: "Dev",
        legal: "Legal",
        about: "About",
};

let recordingPanicKey = false;

function openSettings() {
        refreshSettingsUi();
        settingsOverlay.hidden = false;
}

function closeSettings() {
        settingsOverlay.hidden = true;
        recordingPanicKey = false;
}

function switchPane(pane) {
        for (const nav of document.querySelectorAll(".set-nav")) {
                nav.classList.toggle("active", nav.dataset.pane === pane);
        }
        for (const p of document.querySelectorAll(".set-pane")) {
                p.hidden = p.dataset.pane !== pane;
        }
        $("#set-title").textContent = PANE_TITLES[pane] || "Settings";
}

settingsOverlay.addEventListener("click", (e) => {
        if (e.target === settingsOverlay) closeSettings();
});
$("#set-close").addEventListener("click", closeSettings);
document.querySelectorAll(".set-nav").forEach((nav) => {
        nav.addEventListener("click", () => switchPane(nav.dataset.pane));
});

function kvFill(el, rows) {
        el.textContent = "";
        for (const [k, v] of rows) {
                const row = document.createElement("div");
                row.className = "kv-row";
                const ke = document.createElement("span");
                ke.className = "k";
                ke.textContent = k;
                const ve = document.createElement("span");
                ve.className = "v";
                ve.textContent = v;
                row.append(ke, ve);
                el.appendChild(row);
        }
}

function readJsonKey(key, fallback) {
        try {
                const v = JSON.parse(localStorage.getItem(key) || "null");
                return v == null ? fallback : v;
        } catch {
                return fallback;
        }
}

/* --- appearance: theme grid + custom --- */

function buildThemeGrid() {
        const grid = $("#theme-grid");
        grid.textContent = "";
        const entries = Object.entries(THEMES);
        entries.push(["custom", { name: "Custom", vars: null }]);
        for (const [id, t] of entries) {
                const card = document.createElement("button");
                card.className = "theme-card";
                card.type = "button";
                card.dataset.theme = id;

                const dot = document.createElement("span");
                dot.className = "theme-dot";
                dot.style.setProperty(
                        "--tc",
                        id === "custom" ? settings.appearance.customAccent : t.vars.accent
                );

                const name = document.createElement("span");
                name.className = "theme-name";
                name.textContent = t.name;

                card.append(dot, name);
                card.addEventListener("click", () => {
                        settings.appearance.theme = id;
                        saveSettings();
                        applyTheme();
                        refreshSettingsUi();
                });
                grid.appendChild(card);
        }
}

$("#custom-apply").addEventListener("click", () => {
        settings.appearance.customAccent = $("#custom-accent").value;
        settings.appearance.customBase = $("#custom-base").value;
        settings.appearance.theme = "custom";
        saveSettings();
        applyTheme();
        refreshSettingsUi();
});

/* --- search: engine grid + bookmark mode --- */

const ENGINE_ICONS = {
        bing: "M12 2 3 6.5v11L12 22l9-4.5v-11Z",
        google: "M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.06 10 5.35 0 9.36-3.67 9.36-9.09 0-1.15-.15-1.81-.1-1.81Z",
        ddg: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.9 5.4-1.9 6.5-4.5-3.1-1.5 4.9-1.7-.6L9.7 8l4.5 3.2 1.3-4.3Z",
        brave: "M6.5 3 12 4.5 17.5 3 21 7l-2 4 1 4.5L12 21 4 15.5 5 11 3 7Z",
        wikipedia: "M12 3c-5 0-9 4-9 9s4 9 9 9 9-4 9-9-4-9-9-9Zm2.4 13.2-.4-.1-1.7-4.2-1.6 4.3h-.4l-2.2-5.6-.5-.1v-.6h3v.6l-.6.1 1 2.7 1.2-3.3h.5l1.3 3.3.9-2.7-.6-.1v-.5h2.4v.5Z",
};

function buildEngineGrid() {
        const grid = $("#engine-grid");
        grid.textContent = "";
        for (const [id, e] of Object.entries(ENGINES)) {
                const card = document.createElement("button");
                card.className = "pick-card";
                card.type = "button";
                card.dataset.engine = id;

                const ico = document.createElement("span");
                ico.className = "pick-ico";
                ico.innerHTML = `<svg viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="${ENGINE_ICONS[id]}"/></svg>`;

                const label = document.createElement("span");
                label.textContent = e.name;

                card.append(ico, label);
                card.addEventListener("click", () => {
                        settings.engine = id;
                        saveSettings();
                        refreshSettingsUi();
                });
                grid.appendChild(card);
        }
}

$("#bm-open-mode").addEventListener("change", (e) => {
        settings.openBookmarksIn = e.target.value;
        saveSettings();
});

/* --- cloaking --- */

function buildCloakGrid() {
        const grid = $("#cloak-grid");
        grid.textContent = "";
        for (const [id, d] of Object.entries(DISGUISES)) {
                const card = document.createElement("button");
                card.className = "pick-card";
                card.type = "button";
                card.dataset.cloak = id;

                const ico = document.createElement("span");
                ico.className = "pick-ico";
                if (id === "none") {
                        ico.innerHTML =
                                '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m5.5 5.5 13 13"/></svg>';
                } else {
                        const img = document.createElement("img");
                        img.src = d.icon;
                        img.alt = "";
                        ico.appendChild(img);
                }

                const label = document.createElement("span");
                label.textContent = d.name;

                card.append(ico, label);
                card.addEventListener("click", () => {
                        settings.cloak.disguise = id;
                        saveSettings();
                        applyCloakSettings();
                        refreshSettingsUi();
                });
                grid.appendChild(card);
        }
}

$("#cloak-autocover").addEventListener("change", (e) => {
        settings.cloak.autoCover = e.target.checked;
        saveSettings();
        applyCloakSettings();
});

$("#cloak-confirmleave").addEventListener("change", (e) => {
        settings.cloak.confirmLeave = e.target.checked;
        saveSettings();
});

$("#cloak-blur").addEventListener("change", (e) => {
        settings.cloak.blurCloak = e.target.checked;
        saveSettings();
        if (!e.target.checked) applyCloakSettings();
});

$("#cloak-panic-key").addEventListener("click", () => {
        const inp = $("#cloak-panic-key");
        recordingPanicKey = true;
        inp.value = "press a key";
        inp.blur();
});

$("#cloak-panic-key").addEventListener("keydown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPanicKey(e.key);
});

window.addEventListener("keydown", (e) => {
        if (!recordingPanicKey) return;
        if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return;
        e.preventDefault();
        e.stopPropagation();
        setPanicKey(e.key);
}, true);

function setPanicKey(key) {
        recordingPanicKey = false;
        settings.cloak.panicKey = key;
        saveSettings();
        refreshSettingsUi();
}

$("#cloak-panic-url").addEventListener("change", (e) => {
        settings.cloak.panicUrl = e.target.value.trim() || "https://classroom.google.com/h";
        saveSettings();
});

$("#cloak-launch").addEventListener("click", launchAboutBlank);

/* --- global cloak runtime listeners (settings checked at event time) --- */

window.addEventListener("keydown", (e) => {
        const c = settings.cloak;
        if (!c.panicKey) return;
        const t = e.target;
        const typing =
                t &&
                (t.tagName === "INPUT" ||
                        t.tagName === "TEXTAREA" ||
                        t.tagName === "SELECT" ||
                        t.isContentEditable);
        if (typing) return;
        if (e.key === c.panicKey) {
                e.preventDefault();
                triggerPanic();
        }
});

window.addEventListener("blur", () => {
        if (settings.cloak.blurCloak) applyDisguise(activeCloakKind());
});

window.addEventListener("focus", () => {
        if (settings.cloak.blurCloak) applyCloakSettings();
});

window.addEventListener("beforeunload", (e) => {
        if (settings.cloak.confirmLeave) {
                e.preventDefault();
                e.returnValue = "";
        }
});

/* --- proxy + sw + dev + about info --- */

function fillInfoPanes() {
        const wisp = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/`;
        kvFill($("#proxy-kv"), [
                ["Transport", "epoxy (wisp)"],
                ["Server", wisp],
                ["Prefix", controller ? controller.prefix : "starting..."],
                ["Engine", (ENGINES[settings.engine] || ENGINES.bing).name],
        ]);
        const sw = navigator.serviceWorker;
        kvFill($("#sw-kv"), [
                ["Controller", sw.controller ? "active" : "pending"],
                ["Scramjet", "2.0.67-alpha.2 (official dist)"],
                ["Modifications", "none — core served as-is"],
        ]);
        kvFill($("#dev-kv"), [
                ["Tabs open", String(tabs.length)],
                ["Frames", controller ? String(controller.frames.length) : "0"],
                ["Bookmarks", String(bookmarks.length)],
                ["User agent", navigator.userAgent.slice(0, 60) + "..."],
        ]);
        kvFill($("#about-kv"), [
                ["Version", "xeno v1.1"],
                ["Proxy", "Scramjet 2.0.67-alpha.2"],
                ["License", "AGPL-3.0 (proxy core)"],
                ["Storage", "100% on this device"],
        ]);
}

$("#btn-restart").addEventListener("click", () => location.reload());

/* --- dev --- */

$("#dev-timing").addEventListener("change", (e) => {
        settings.showTiming = e.target.checked;
        saveSettings();
        applyUiSettings();
});

$("#dev-copy").addEventListener("click", () => {
        const info = [
                `xeno v1.1`,
                `scramjet 2.0.67-alpha.2 (official)`,
                `url: ${location.href}`,
                `tabs: ${tabs.length}`,
                `sw: ${navigator.serviceWorker.controller ? "active" : "none"}`,
                `settings: ${JSON.stringify(settings)}`,
                `ua: ${navigator.userAgent}`,
        ].join("\n");
        const done = () => {
                $("#dev-copy").textContent = "Copied!";
                setTimeout(() => ($("#dev-copy").textContent = "Copy debug info"), 1400);
        };
        if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(info).then(done, () => prompt("Debug info:", info));
        } else {
                prompt("Debug info:", info);
        }
});

/* --- data --- */

function refreshDataPane() {
        const votes = readJsonKey("xeno:games:votes:v1", {});
        const recent = readJsonKey("xeno:games:recent:v1", []);
        kvFill($("#data-kv"), [
                ["Bookmarks", String(bookmarks.length)],
                ["Liked / disliked games", String(Object.keys(votes).length)],
                ["Recently played", String(recent.length)],
                ["Saved tabs session", String(readJsonKey(SESSION_KEY, { tabs: [] }).tabs?.length || 0)],
        ]);
}

function download(name, text) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

$("#data-export").addEventListener("click", () => {
        download(
                "xeno-data.json",
                JSON.stringify(
                        {
                                exported: new Date().toISOString(),
                                settings,
                                bookmarks,
                                votes: readJsonKey("xeno:games:votes:v1", {}),
                                recent: readJsonKey("xeno:games:recent:v1", []),
                                session: readJsonKey(SESSION_KEY, null),
                        },
                        null,
                        2
                )
        );
});

$("#data-import").addEventListener("click", () => $("#data-import-file").click());

$("#data-import-file").addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
                try {
                        const d = JSON.parse(String(reader.result));
                        if (d.settings) {
                                settings = deepMerge(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), d.settings);
                                localStorage.setItem(SET_KEY, JSON.stringify(settings));
                        }
                        if (Array.isArray(d.bookmarks)) {
                                bookmarks = d.bookmarks.filter((b) => b && b.url && b.name);
                                localStorage.setItem(BM_KEY, JSON.stringify(bookmarks));
                        }
                        if (d.votes && typeof d.votes === "object") {
                                localStorage.setItem("xeno:games:votes:v1", JSON.stringify(d.votes));
                        }
                        if (Array.isArray(d.recent)) {
                                localStorage.setItem("xeno:games:recent:v1", JSON.stringify(d.recent));
                        }
                        location.reload();
                } catch (err) {
                        alert("That file didn't look like a xeno data export.");
                }
        };
        reader.readAsText(file);
});

$("#data-clear-bm").addEventListener("click", () => {
        if (!confirm("Delete all bookmarks?")) return;
        bookmarks = [];
        saveBookmarks();
        renderBookmarks();
        refreshDataPane();
});

$("#data-clear-votes").addEventListener("click", () => {
        if (!confirm("Reset all game likes/dislikes?")) return;
        localStorage.removeItem("xeno:games:votes:v1");
        refreshDataPane();
});

$("#data-clear-recent").addEventListener("click", () => {
        if (!confirm("Clear recently played games?")) return;
        localStorage.removeItem("xeno:games:recent:v1");
        refreshDataPane();
});

$("#data-clear-session").addEventListener("click", () => {
        if (!confirm("Forget the saved tabs? Next launch starts on the home page.")) return;
        localStorage.removeItem(SESSION_KEY);
        refreshDataPane();
});

$("#data-erase").addEventListener("click", () => {
        if (!confirm("Erase EVERYTHING xeno saved on this device — bookmarks, votes, settings, tabs?")) return;
        if (!confirm("Last chance. Really erase it all?")) return;
        const kill = [];
        for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith("xeno:")) kill.push(k);
        }
        kill.forEach((k) => localStorage.removeItem(k));
        location.reload();
});

/* --- ui settings (timing visibility) --- */

function applyUiSettings() {
        pageInfo.style.display = settings.showTiming ? "" : "none";
}

function refreshSettingsUi() {
        const a = settings.appearance;
        for (const card of document.querySelectorAll(".theme-card")) {
                card.classList.toggle("active", card.dataset.theme === a.theme);
        }
        $("#custom-accent").value = a.customAccent;
        $("#custom-base").value = a.customBase;

        for (const card of document.querySelectorAll("[data-engine]")) {
                card.classList.toggle("active", card.dataset.engine === settings.engine);
        }
        $("#bm-open-mode").value = settings.openBookmarksIn;

        for (const card of document.querySelectorAll("[data-cloak]")) {
                card.classList.toggle("active", card.dataset.cloak === settings.cloak.disguise);
        }
        $("#cloak-autocover").checked = !!settings.cloak.autoCover;
        $("#cloak-confirmleave").checked = !!settings.cloak.confirmLeave;
        $("#cloak-blur").checked = !!settings.cloak.blurCloak;
        $("#cloak-panic-key").value = settings.cloak.panicKey || "";
        $("#cloak-panic-url").value = settings.cloak.panicUrl || "";
        $("#dev-timing").checked = !!settings.showTiming;

        fillInfoPanes();
        refreshDataPane();
}

/* ------------------------------------------------------------------ */
/* inert-but-clickable controls (sidebar + chrome extras)              */
/* ------------------------------------------------------------------ */

document.querySelectorAll("[data-fx]").forEach((el) => {
        el.addEventListener("click", (e) => {
                e.preventDefault();
                el.classList.remove("fx-press");
                // restart the pop animation on every click
                void el.offsetWidth;
                el.classList.add("fx-press");
        });
        el.addEventListener("animationend", () => el.classList.remove("fx-press"));
});

/* ------------------------------------------------------------------ */
/* boot: service worker -> controller -> tabs                          */
/* ------------------------------------------------------------------ */

function waitForControllerOrReady(timeoutMs = 10000) {
        if (navigator.serviceWorker.controller) return Promise.resolve();
        const ready = navigator.serviceWorker.ready.then(() => {});
        const controllerChanged = new Promise((resolve) => {
                const onChange = () => {
                        navigator.serviceWorker.removeEventListener("controllerchange", onChange);
                        resolve();
                };
                navigator.serviceWorker.addEventListener("controllerchange", onChange, {
                        once: true,
                });
        });
        const timeout = new Promise((resolve) => setTimeout(resolve, timeoutMs));
        return Promise.race([ready, controllerChanged, timeout]);
}

async function init() {
        const loading = $("#loading");

        try {
                const registration = await navigator.serviceWorker.register("./sw.js");
                loading.textContent = "registering service worker...";
                await waitForControllerOrReady(10000);

                const readySw = navigator.serviceWorker.controller ?? registration.active;
                if (!readySw) throw new Error("no service worker available");

                loading.textContent = "starting transport...";

                const wispUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${
                        location.host
                }/`;
                const transport = new EpoxyClient({ wisp: wispUrl });
                try {
                        await transport.init();
                } catch (e) {
                        // frames still work through the service worker's own transport;
                        // only main-thread requests (favicons) would be affected
                        console.warn("xeno: transport init failed", e);
                }

                loading.textContent = "initializing scramjet...";
                controller = new Controller({
                        serviceworker: readySw,
                        transport,
                        scramjetConfig: defaultConfig,
                });
                await controller.wait();

                loading.textContent = "ready";
        } catch (e) {
                console.error("xeno: init failed", e);
                loading.textContent = "failed to start — check the console";
                return;
        }

        // theme + cloak + settings UI before tabs render
        buildThemeGrid();
        buildEngineGrid();
        buildCloakGrid();
        applyTheme();
        applyCloakSettings();
        applyUiSettings();
        refreshSettingsUi();

        // support /?goto=<url> deep links
        const goto = new URL(location.href).searchParams.get("goto");
        if (goto) {
                history.replaceState(null, "", location.pathname);
                createTab({ url: resolveInput(goto) || goto });
        } else {
                restoreSession();
        }

        renderBookmarks();
        $("#loading").remove();
        document.body.classList.add("ready");
}

init();
