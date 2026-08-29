===========================================================
  XENO  -  clean proxy UI powered by Scramjet  (v1.5)
===========================================================

WHAT YOU NEED
-------------
  Just Node.js 18 or newer.  Get it at https://nodejs.org
  (the LTS version is fine). Nothing else. No npm install.

HOW TO RUN
----------
  1. Unzip this folder anywhere you want.

  2. Open a terminal IN the folder:
       - Windows: open the folder, click the address bar,
         type  cmd  and hit Enter. Then run  start.bat
       - macOS/Linux:  ./start.sh

     ...or just run it manually:
       node server.cjs

  3. Open   http://localhost:8080   in your browser.

  4. Type in the search bar. That's it.

  Keep the terminal window open while you're using xeno.
  To stop it, close the terminal or press Ctrl+C.


USE IT
------
  - Search bar on the home page  -> searches through the proxy
  - Address bar (up top)         -> type a url OR a search
  - New tab (+ in the tab strip) -> opens a new tab, like chrome
  - Tabs have x buttons          -> close them, middle click also closes
  - Back / Forward / Reload      -> work like a real browser
  - Star inside the address bar  -> bookmark the page you're on
                                    (click again to remove it)
  - "Add bookmark" button        -> in the bookmarks bar under the
                                    address bar. asks for the link +
                                    name, finds the icon itself
  - Bookmarks bar                -> click a bookmark to open it,
                                    right click it to delete

GAMES  (Games button in the sidebar or on the home page)
---------------------------------------------------------
  - 907 games with covers, search, and filter chips
    (All / Liked / New / Recent) + a Random button
  - every game link is validated against the local files
    and the cdn before it ships - zero 404 dead ends
  - Click a game -> it opens like a youtube video:
      * the game runs in a big player frame
      * little FULLSCREEN button in the corner of the frame
      * LIKE and DISLIKE buttons under it (with counts)
  - Liked games   -> show up at the very top of the games
                     page in their own "LIKED GAMES" section
  - Disliked games -> sink to the very bottom in
                      "DISLIKED GAMES"
  - "Up next" row suggests more games, youtube style
  - "Open in tab" opens the game full-page like a normal site

MUSIC  (Music button in the sidebar or on the home page)
---------------------------------------------------------
  - The home tab is a full browse page: rows of recommended
    songs (Top Hits / Pop / Hip-Hop / Indie / R&B / Rock /
    Electronic / Latin / Throwback) with real album art.
    click any cover to play, scroll a row sideways for more
  - Search any song -> real catalog results with cover art,
    artist, album, year and length
  - Pick a song -> the full version plays through a hidden
    player while xeno keeps looking clean. the tab even shows
    "♪ song - artist" while it's playing
  - If the full version can't start it falls back to the
    official 30 second preview, so something always plays
  - Play/pause, next/prev, seek bar, shuffle, repeat,
    volume - all the usual controls
  - HEART a song to like it (Liked tab)
  - PLAYLISTS: make your own (New playlist button), add any
    song with the + button next to it
  - "Open in Spotify" opens that song's spotify search in a
    real xeno tab if you want the actual app
  - The media widget next to the address bar shows the song's
    COVER ART (with a glow while it plays) + the title and
    artist, and its prev / play / next buttons control the
    music from any tab. click the widget to jump to music

CHATROOM - "XENO LOUNGE"  (chat button in the sidebar or home)
------------------------------------------------------------
  - rebuilt discord-style in v1.5: server rail, channel
    sidebar, live member list, grouped messages, day
    dividers, hover actions and a proper composer
  - A real live chatroom for everyone on your xeno server
  - First time: create an account. username + password
    required, email optional (just for account recovery)
  - THE FIRST ACCOUNT CREATED BECOMES THE OWNER - it gets
    a golden OWNER tag in chat, in the members list
    and on the home page ticker. owners can also delete
    anyone's messages (hover a message for the x)
  - REACTIONS: hover any message, hit the smiley, pick an
    emoji. click a reaction chip to add yours
  - TYPING INDICATORS: see exactly who is typing, live
  - MESSAGE SEARCH: the box in the channel header filters
    every loaded message as you type
  - SOUNDS: soft pop on new messages, special sound when
    someone @mentions you. bell icon in the header mutes it
  - Messages show up INSTANTLY for everyone (live stream,
    no refresh) with profile pictures, badges and times
  - Every message also floats across the bottom of the
    HOME page as a live ticker card - they slide forward
    as people talk. click a card (or "open chat") to jump in
  - The chat button shows a little dot when new messages
    land while you're somewhere else
  - MEMBERS rail on the right: who's online right now
    (green dot) + the full member list. click anyone to
    open their profile card
  - YOUR PROFILE: click the little account button at the
    bottom of the sidebar. set your display name, bio,
    favorite games, hobbies, profile picture (auto
    resized + cropped) and a profile background (upload
    your own or pick a gradient)
  - Log out any time from the arrow button in the chat
  - Accounts + messages are stored on the SERVER in the
    data/ folder it creates next to server.cjs, so they
    survive restarts. delete that folder for a fresh start

MOVIES & TV  (clapperboard button in the sidebar / home page)
--------------------------------------------------------------
  - Netflix-style browse page: big hero banner that rotates
    through trending titles, rows of posters (Trending This
    Week, Popular Movies, Popular TV, Fresh Movies, genre
    rows), All / Movies / TV chips and a search box
  - Info comes from a free, key-less open metadata service
  - Click any poster -> the watch page:
      * big player + 31 SOURCE buttons (VidSrcXyz, VidLink,
        SmashyStream, VidFast 4K, 2Embed, MoviesAPI ...)
      * if a source is down or blank, just click another one
      * "Load via proxy" re-routes a stubborn source through
        the built-in proxy
      * the player is sandboxed: host redirects and popup ads
        are blocked inside the frame, they can't take over
      * TV shows get season + episode pickers
      * Overview + cast under the player
  - What you play shows up in "Continue Watching"

XENO AI  (sparkle button in the sidebar / home page)
------------------------------------------------------
  - Bring-your-own-key chat: Groq (free tier), OpenAI, Google
    Gemini, OpenRouter or any OpenAI-compatible url
  - Click the gear, paste your key, "load models" -> the model
    dropdown fills with YOUR key's models. the key never
    leaves this browser (saved in local storage only)
  - Streaming replies, markdown, code blocks, stop button,
    copy button, preset prompts
  - SYSTEM COMMANDS work with NO key at all (they run
    100% locally):
      play not like us        -> starts the song instantly,
                                 even with the music tab
                                 closed (hidden player)
      pause / resume / next song / previous song
      open youtube.com        -> navigates there
      search best study snacks-> web search in a new tab
      game slope              -> opens the arcade + search
      watch dune              -> opens movies & tv + search
      help                    -> lists everything

COMMAND PALETTE  (Ctrl+K anywhere)
-----------------------------------
  - One shortcut to everything: switch tabs, open
    games / music / movies / ai / settings, apply themes,
    open bookmarks, new/close tab, split view
  - Type "play ...", "watch ...", "game ...", "search ..."
    or a url right in the palette
  - Esc closes, arrows + enter to run

SPLIT VIEW
-----------
  - Right-click a tab -> "Split view" to snap two pages side
    by side (watch a movie while the ai chats, whatever)
  - Drag the divider to resize, "exit split" button up top,
    clicking any tab also exits
  - Also available from the Ctrl+K palette

WHAT'S NEW  (sparkle button at the bottom of the sidebar)
---------------------------------------------------------
  - Opens a changelog of what each version of xeno updated
  - The little dot on it means you haven't seen the latest
    update yet - it disappears once you open it

OWNER POWERS  (the owner account only)
----------------------------------------
  - BAN BY AVATAR: click anyone's picture in the lounge ->
    their profile card has a red BAN USER button. pick a
    reason from the dropdown (impersonating xeno, spamming,
    toxic, advertising...) and optionally write them a
    personal message - it shows on their ban screen
  - banned users are kicked out of the lounge instantly,
    locked out of login, and the chat shows a system line
    like "pixie was banned - impersonating xeno"
  - UNBAN: click their avatar again (shows banned + reason)
    or use the console
  - ADMIN CONSOLE: hit the terminal button in the sidebar
    (only you can see it - it sits right above Settings).
    a secret terminal slides in with:
      !ban <user>     ban form with reason dropdown +
                      message-to-them
      !unban <user>   !bans          list bans
      !purge <user>   delete all their messages
      !clear          wipe the whole chatroom
      !announce <msg> broadcast a system message
      !say <msg>      talk as yourself
      !online !users !whois <user>   server intel
      !claim          rename your account to "xeno"
                      (the reserved owner name)
      !help           all of it
    every command is verified server-side against your
    owner tag - members get nothing (the button is
    invisible to them and the server double-checks anyway)
  - IMPERSONATION IS DEAD: nobody except the owner can
    register or display the name xeno ("sorry, you can't
    impersonate xeno") and every display name must be
    unique server-wide

FUN FACT: the little message under the xeno logo on the
home page rotates through over 1,000 of them. good luck
seeing them all.

SAVED DATA  (the data/ folder next to server.cjs)
----------------------------------------
  every account, message and ban is saved to real files
  in the data/ folder - all four are created the first
  time you start the server, and they're pretty-printed
  so you can read them in any text editor:
    users.json     every account, one block per user -
                   username, password, email (if they gave
                   one), display name, bio, pfp, owner tag
    sessions.json  who is logged in
    messages.json  the whole chatroom history
    bans.json      every ban (who, why, your message)

  PASSWORD RESETS: users.json shows each account's
  password in plain text so you can help friends who
  forgot theirs. to change someone's password: stop the
  server (close the window), edit their "pass" line in
  users.json, start the server again - they log in with
  the new one and the old password stops working.

  back these up (or delete one) while the server is OFF
  and you can reset or move your server anytime.

SETTINGS  (gear button at the bottom of the sidebar)
------------------------------------------------------
  - Appearance: 15 themes (Xeno, Midnight, Nord, Light, Void,
    Synthwave, ...) + a custom theme maker (pick any accent
    color, dark or light base)
  - Search: pick your search engine (Bing, Google, DuckDuckGo,
    Brave, Wikipedia) + whether bookmarks open in the current
    tab or a new one
  - Proxy: connection info, restart button
  - CLOAKING:
      * Tab disguise - the browser tab becomes "Untitled
        document - Google Docs", Google Classroom, GitHub,
        Khan Academy, Canvas, Wikipedia, Notion, Drive or
        Gmail - with the REAL site logo + title, instantly
      * Auto cover frame - on the first click or keypress it
        opens a disguised cover tab and sends your tab to the
        panic url
      * Panic key - press it (default: `) to instantly do both
      * Disguise when unfocused - swaps the tab back to the
        disguise whenever you switch windows
      * Confirm before leave - browser asks before you close
        the tab
      * Open in about:blank - launches xeno inside a
        borderless window with the disguise already on.
        nothing in the address bar at all
  - Data: see what's saved, export/import everything as a
    file, clear parts or nuke it all
  - Dev: page load timing toggle, diagnostics, copy debug info
  - Bookmarks, games votes, open tabs and settings are saved
    automatically on this device


CHANGING THINGS
---------------
  Port:      run with a PORT env variable, e.g.
               windows:   set PORT=3000 && node server.cjs
               mac/linux: PORT=3000 node server.cjs

  Hosting it online (render/freemium hosts etc.): the server
  reads process.env.PORT automatically, so most hosts work
  with zero config. Start command:  node server.cjs


UNDER THE HOOD
--------------
  - Scramjet core: OFFICIAL prebuilt release v2.0.67-alpha.2,
    straight from @mercuryworkshop/scramjet on npm. The proxy
    code itself was NOT touched or rebuilt - only the UI around
    it is custom.
  - Server: zero dependencies, wisp transport is bundled in
    (server.cjs runs standalone).
  - Project files are organized:  pages/ (html), scripts/ (js),
    styles/ (css), assets/ (icons, fonts, cloaks, game covers),
    games/ (the actual game files), data/ (accounts + chat,
    created at runtime).
  - Credits: Scramjet by Mercury Workshop (AGPL-3.0).
