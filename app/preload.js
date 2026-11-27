'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const selfTest = process.argv.includes('--cd-selftest');
const lookArg = process.argv.find(a => a.startsWith('--cd-look='));
let selfTestLook = null;
try { if (lookArg) selfTestLook = JSON.parse(atob(lookArg.slice('--cd-look='.length))); } catch (e) { /* ignore */ }

contextBridge.exposeInMainWorld('cardApi', {
  selfTest,
  selfTestLook,
  wco: process.platform === 'win32',     // the window-controls overlay is drawn over our title bar
  paths: () => ipcRenderer.invoke('paths'),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  readProject: file => ipcRenderer.invoke('projects:read', file),
  saveProject: (name, json, opts) => ipcRenderer.invoke('projects:save', name, json, opts),
  deleteProject: file => ipcRenderer.invoke('projects:delete', file),
  exportPng: (name, bytes) => ipcRenderer.invoke('export:png', name, bytes),
  openFolder: which => ipcRenderer.invoke('folder:open', which),
  reveal: p => ipcRenderer.invoke('folder:reveal', p),
  pendingOpen: () => ipcRenderer.invoke('app:pending-open'),
  onOpenFile: cb => ipcRenderer.on('open-file', (_e, data) => cb(data)),
  quit: () => ipcRenderer.send('app:quit'),
  reportSelfTest: result => ipcRenderer.send('selftest:result', result),
});
