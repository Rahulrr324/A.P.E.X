// apex_desktop preload — intentionally empty of code.
//
// Does: exists so the sandboxed, contextIsolated renderer has a reviewed preload entry
// point at a real path (main.js passes it as `preload`), and so future changes to it are
// a visible diff against an audited file rather than a first introduction.
//
// Does NOT expose: no `contextBridge.exposeInMainWorld`, no IPC channels, no Node APIs,
// no token, no dataDir path, no shell handle, no globals of any kind. The page talks only
// to the loopback HTTP API, exactly as a browser tab would (ADR_DESKTOP_SHELL.md, rules 4–6).
