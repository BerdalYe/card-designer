/*
 * storage.js - where projects and exports go.
 *
 * In the installed program this talks to the main process (window.cardApi), which keeps
 *     C:\Users\<you>\Card Designer\Projects   (saved projects, *.cardproj)
 *     C:\Users\<you>\Card Designer\Exports    (exported PNGs)
 * In a plain browser (used only for development) it falls back to localStorage / downloads.
 */
(function (global) {
  'use strict';
  const api = global.cardApi;

  if (api) {
    global.CardStorage = {
      desktop: true,
      paths: () => api.paths(),
      list: () => api.listProjects(),
      load: file => api.readProject(file),
      save: (name, json, opts) => api.saveProject(name, json, opts || {}),
      remove: file => api.deleteProject(file),
      exportPng: (name, bytes) => api.exportPng(name, bytes),
      openFolder: which => api.openFolder(which),
      reveal: p => api.reveal(p),
      pendingOpen: () => api.pendingOpen(),
      onOpenFile: cb => api.onOpenFile(cb),
      quit: () => api.quit(),
      wco: !!api.wco,
      selfTest: !!api.selfTest,
      selfTestLook: api.selfTestLook || null,
      reportSelfTest: r => api.reportSelfTest(r),
    };
    return;
  }

  // ---- browser fallback (development only)
  const KEY = 'cd.dev.projects';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const write = o => localStorage.setItem(KEY, JSON.stringify(o));
  const fileOf = name => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() + '.cardproj';

  global.CardStorage = {
    desktop: false,
    async paths() { return { root: 'Browser storage (development mode)', projects: 'Browser storage', exports: 'Downloads' }; },
    async list() {
      const all = read();
      return Object.keys(all).map(file => {
        const p = JSON.parse(all[file]);
        return { file, name: p.name, savedAt: p.savedAt, thumb: p.thumb };
      }).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
    },
    async load(file) { return read()[file] || null; },
    async save(name, json, opts) {
      const all = read();
      let file = fileOf(name);
      if (all[file] && file !== opts.replaceFile && opts.mode !== 'overwrite') {
        if (opts.mode !== 'copy') return { conflict: true, file };
        let n = 2;
        const base = name;
        while (all[fileOf(base + ' (' + n + ')')]) n++;
        file = fileOf(base + ' (' + n + ')');
      }
      all[file] = json;
      write(all);
      return { file, path: 'Browser storage/' + file };
    },
    async remove(file) { const all = read(); delete all[file]; write(all); return true; },
    async exportPng(name, bytes) {
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      const a = document.createElement('a');
      a.href = url; a.download = name + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return 'Downloads/' + name + '.png';
    },
    async openFolder() { }, async reveal() { },
    async pendingOpen() { return null; }, onOpenFile() { },
    quit: () => window.close(), wco: false, selfTest: false, reportSelfTest() { },
  };
})(window);
