// Assembles the Windows app folder: dist/Card Designer-win32-x64/Card Designer.exe
// Run from the app folder:  node ../tools/package.js
// Uses the Electron runtime from node_modules, wraps the app in app.asar and stamps the exe with the icon + version info.
const path = require('path');
const fs = require('fs');

const appDir = process.cwd();
const nm = p => path.join(appDir, 'node_modules', p);
const asar = require(nm('@electron/asar'));
let ResEdit;   // resedit is ESM-only; loaded in main()

const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const NAME = pkg.productName;
const out = path.resolve(appDir, '..', 'dist', NAME + '-win32-x64');
const stage = path.resolve(appDir, '..', 'dist', '_stage');

(async () => {
  ResEdit = await require(nm('resedit/cjs.cjs')).load();
  fs.rmSync(out, { recursive: true, force: true });
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  // 1. Electron runtime (English language pack only)
  const dist = nm('electron/dist');
  fs.cpSync(dist, out, {
    recursive: true,
    filter: src => {
      const rel = path.relative(dist, src).replace(/\\/g, '/');
      if (rel.startsWith('locales/') && rel !== 'locales/en-US.pak') return false;
      if (rel === 'resources/default_app.asar') return false;
      return true;
    },
  });
  fs.renameSync(path.join(out, 'electron.exe'), path.join(out, NAME + '.exe'));

  // 2. the app itself, as app.asar
  fs.mkdirSync(stage, { recursive: true });
  for (const f of ['main.js', 'preload.js']) fs.copyFileSync(path.join(appDir, f), path.join(stage, f));
  fs.cpSync(path.join(appDir, 'renderer'), path.join(stage, 'renderer'), { recursive: true });
  fs.mkdirSync(path.join(stage, 'build'));
  fs.copyFileSync(path.join(appDir, 'build', 'icon.ico'), path.join(stage, 'build', 'icon.ico'));
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
    name: pkg.name, productName: NAME, version: pkg.version, description: pkg.description, main: 'main.js', author: pkg.author,
  }, null, 2));
  await asar.createPackage(stage, path.join(out, 'resources', 'app.asar'));
  fs.rmSync(stage, { recursive: true, force: true });

  // 3. exe icon + version info
  const exePath = path.join(out, NAME + '.exe');
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);
  const icons = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(appDir, 'build', 'icon.ico'))).icons.map(i => i.data);
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const g = groups[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g ? g.id : 1, g ? g.lang : 1033, icons);
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [a, b, c] = pkg.version.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, 1033);
  vi.setProductVersion(a, b, c, 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: NAME, ProductName: NAME, CompanyName: NAME, InternalName: NAME,
    OriginalFilename: NAME + '.exe', ProductVersion: pkg.version, FileVersion: pkg.version,
    LegalCopyright: 'Card Designer',
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));

  const size = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((s, d) => s + (d.isDirectory() ? size(path.join(dir, d.name)) : fs.statSync(path.join(dir, d.name)).size), 0);
  console.log('packaged:', out, '(' + Math.round(size(out) / 1048576) + ' MB)');
})().catch(e => { console.error('PACKAGING FAILED:', e && e.stack || e); process.exit(1); });
