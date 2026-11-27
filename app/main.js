'use strict';
/*
 * Card Designer - main process.
 * Owns the folders on disk:
 *     C:\Users\<you>\Card Designer\Projects   saved projects (*.cardproj)
 *     C:\Users\<you>\Card Designer\Exports    exported PNGs
 */
const { app, BrowserWindow, ipcMain, shell, protocol, net, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const EXT = '.cardproj';
const RENDERER = path.join(__dirname, 'renderer');
const SELFTEST = process.argv.includes('--selftest');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let ROOT, PROJECTS, EXPORTS;
let win = null;
let pendingOpen = null;   // a .cardproj the program was started with (double-click in Explorer)

function initFolders() {
  // <user folder>\Card Designer  (not Documents: Windows "Controlled folder access" blocks new apps from
  // writing there, and OneDrive often redirects it). CARD_DESIGNER_HOME is only used by automated tests.
  ROOT = process.env.CARD_DESIGNER_HOME || path.join(app.getPath('home'), 'Card Designer');
  PROJECTS = path.join(ROOT, 'Projects');
  EXPORTS = path.join(ROOT, 'Exports');
  fs.mkdirSync(PROJECTS, { recursive: true });
  fs.mkdirSync(EXPORTS, { recursive: true });
}

// File-system safe name: no path characters, no reserved Windows names, not too long.
function safeName(name) {
  let n = String(name == null ? '' : name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 80)
    .replace(/[\s.]+$/g, '');
  if (!n || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(n)) n = n ? '_' + n : 'Untitled';
  return n;
}
const projectPath = file => path.join(PROJECTS, path.basename(file));
const isProjectFile = f => typeof f === 'string' && f.toLowerCase().endsWith(EXT) && path.basename(f) === f;

function writeAtomic(target, data) {
  const tmp = target + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, target);
}

/* ---------------------------------------------------------------- IPC */

function registerIpc() {
  ipcMain.handle('paths', () => ({ root: ROOT, projects: PROJECTS, exports: EXPORTS }));

  ipcMain.handle('projects:list', () => {
    const out = [];
    for (const f of fs.readdirSync(PROJECTS)) {
      if (!isProjectFile(f)) continue;
      try {
        const full = path.join(PROJECTS, f);
        const p = JSON.parse(fs.readFileSync(full, 'utf8'));
        out.push({ file: f, name: path.basename(f, EXT), savedAt: p.savedAt || fs.statSync(full).mtime.toISOString(), thumb: p.thumb || null });
      } catch (e) { /* skip unreadable files */ }
    }
    return out.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  });

  ipcMain.handle('projects:read', (_e, file) => {
    if (!isProjectFile(file)) throw new Error('Invalid project name');
    return fs.readFileSync(projectPath(file), 'utf8');
  });

  ipcMain.handle('projects:save', (_e, name, json, opts) => {
    opts = opts || {};
    const stem = safeName(name);
    let file = stem + EXT;
    const replace = isProjectFile(opts.replaceFile) ? opts.replaceFile : null;
    if (fs.existsSync(projectPath(file)) && file !== replace && opts.mode !== 'overwrite') {
      if (opts.mode !== 'copy') return { conflict: true, file };
      let n = 2;
      while (fs.existsSync(projectPath(stem + ' (' + n + ')' + EXT))) n++;
      file = stem + ' (' + n + ')' + EXT;
    }
    const obj = JSON.parse(json);
    obj.name = path.basename(file, EXT);
    writeAtomic(projectPath(file), JSON.stringify(obj));
    return { file, path: projectPath(file) };
  });

  ipcMain.handle('projects:delete', async (_e, file) => {
    if (!isProjectFile(file)) throw new Error('Invalid project name');
    await shell.trashItem(projectPath(file));
    return true;
  });

  ipcMain.handle('export:png', (_e, name, bytes) => {
    const target = path.join(EXPORTS, safeName(name) + '.png');
    writeAtomic(target, Buffer.from(bytes));
    return target;
  });

  ipcMain.handle('folder:open', async (_e, which) => {
    const dir = which === 'exports' ? EXPORTS : which === 'projects' ? PROJECTS : ROOT;
    await shell.openPath(dir);
  });

  ipcMain.handle('folder:reveal', (_e, p) => {
    const full = path.resolve(String(p));
    if (full.startsWith(ROOT + path.sep) && fs.existsSync(full)) shell.showItemInFolder(full);
  });

  ipcMain.handle('app:pending-open', () => {
    const p = pendingOpen; pendingOpen = null; return p;
  });
  ipcMain.on('app:quit', () => app.quit());

  ipcMain.on('selftest:result', (_e, result) => {
    const outArg = process.argv.find(a => a.startsWith('--selftest-out='));
    const out = outArg ? outArg.slice('--selftest-out='.length) : null;
    // verify the exported PNG on disk
    try {
      const png = path.join(EXPORTS, 'SelfTest Card.png');
      const buf = fs.readFileSync(png);
      result.png = { bytes: buf.length, signature: buf.slice(0, 8).toString('hex'), width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    } catch (e) { result.png = { error: String(e) }; }
    if (out) fs.writeFileSync(out, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    app.exit(result.ok ? 0 : 1);
  });
}

/* ------------------------------------------------------ project files */

function readProjectArg(argv) {
  const f = argv.find(a => !a.startsWith('-') && a.toLowerCase().endsWith(EXT));
  if (!f) return null;
  try {
    const full = path.resolve(f);
    const json = fs.readFileSync(full, 'utf8');
    JSON.parse(json);
    const inProjects = path.dirname(full).toLowerCase() === PROJECTS.toLowerCase();
    return { json, file: inProjects ? path.basename(full) : null, name: path.basename(full) };
  } catch (e) { return null; }
}

/* ------------------------------------------------------------- window */

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1060, minHeight: 640,
    backgroundColor: '#323232',
    title: 'Card Designer',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    show: !SELFTEST,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1d1d1d', symbolColor: '#dcdcdc', height: 46 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      additionalArguments: [SELFTEST ? '--cd-selftest' : '--cd-normal'].concat(
        // automated tests only: CARD_SELFTEST_LOOK = layer settings (JSON) for the self-test card
        SELFTEST && process.env.CARD_SELFTEST_LOOK ? ['--cd-look=' + Buffer.from(process.env.CARD_SELFTEST_LOOK).toString('base64')] : []),
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadURL('app://card/index.html');
  win.on('closed', () => { win = null; });
}

/* ---------------------------------------------------------- lifecycle */

const gotLock = SELFTEST ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const p = readProjectArg(argv.slice(1));
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (p) win.webContents.send('open-file', p);
    }
  });

  app.whenReady().then(() => {
    protocol.handle('app', req => {
      const url = new URL(req.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const full = path.normalize(path.join(RENDERER, rel));
      if (full !== RENDERER && !full.startsWith(RENDERER + path.sep)) return new Response('Forbidden', { status: 403 });
      return net.fetch(pathToFileURL(full).toString());
    });
    Menu.setApplicationMenu(null);
    initFolders();
    registerIpc();
    pendingOpen = readProjectArg(process.argv.slice(1));
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
