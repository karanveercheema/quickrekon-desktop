// QuickRekon for Windows: the live site in its own window. It keeps running by the clock so alerts arrive.
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, session, nativeImage, screen, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_URL = process.env.QUICKREKON_URL || 'https://www.quickrekon.com/';
const ORIGIN = new URL(APP_URL).origin;
const icon = path.join(__dirname, 'icon.png');
let win = null, tray = null, quitting = false, updateReady = false;

const ours = (url) => { try { return new URL(url).origin === ORIGIN; } catch (e) { return false; } };

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// Our own alert box by the clock. Windows' pop-ups are silenced by Do Not Disturb; this one is not.
// Each person can switch that off from the icon by the clock, which goes back to Windows pop-ups.
const toasts = [];
const W = 380, H = 112, GAP = 10, STAY = 20000;
const offFlag = () => path.join(app.getPath('userData'), 'use-windows-popups');
const ownBox = () => !fs.existsSync(offFlag());

function place() {
  const a = screen.getPrimaryDisplay().workArea;
  toasts.forEach((t, i) => t.setPosition(a.x + a.width - W - 12, a.y + a.height - (i + 1) * (H + GAP)));
}

function toast(n) {
  if (toasts.length >= 4) toasts[0].destroy();
  const t = new BrowserWindow({
    width: W, height: H, show: false, frame: false, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false,
    backgroundColor: '#16202b', title: 'QuickRekon alert',
    webPreferences: { preload: path.join(__dirname, 'toast-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  t.setAlwaysOnTop(true, 'screen-saver');
  t.alert = n;
  toasts.push(t);
  const timer = setTimeout(() => { if (!t.isDestroyed()) t.destroy(); }, STAY);
  t.on('closed', () => { clearTimeout(timer); toasts.splice(toasts.indexOf(t), 1); place(); });
  t.loadFile(path.join(__dirname, 'toast.html'), { query: { title: n.title, body: n.body } });
  t.once('ready-to-show', () => { place(); t.showInactive(); shell.beep(); });
}

const text = (v, max) => String(v ?? '').slice(0, max);
ipcMain.on('alert', (e, n) => {
  if (!ours(e.senderFrame?.url) || !n) return;
  const a = { id: text(n.id, 64), title: text(n.title, 120), body: text(n.body, 240), vehicle: text(n.vehicle_id, 80) };
  if (ownBox()) return toast(a);
  const { Notification } = require('electron');
  const x = new Notification({ title: a.title, body: a.body, icon });
  x.on('click', () => open(a));
  x.show();
});
function open(a) {
  show();
  if (a.vehicle) win.webContents.send('open-unit', a.vehicle);
}
ipcMain.on('toast-click', (e, how) => {
  const t = BrowserWindow.fromWebContents(e.sender);
  if (!toasts.includes(t)) return;
  if (how === 'open') open(t.alert);
  t.destroy();
});

function create(hidden) {
  win = new BrowserWindow({
    width: 1280, height: 850, minWidth: 420, minHeight: 600, show: !hidden, icon,
    title: 'QuickRekon', backgroundColor: '#16202b', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.removeMenu();
  win.loadURL(APP_URL);
  // closing the window only hides it, like Outlook; Quit is on the icon by the clock
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => { if (isMain && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'), { query: { to: APP_URL } }); });
  win.webContents.on('render-process-gone', () => win.loadURL(APP_URL));
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  win.webContents.on('will-redirect', (e, url, inPlace, isMain) => { if (isMain && !ours(url)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (ours(url) || url.startsWith('blob:')) return { action: 'allow' };
    if (/^(https|mailto):/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Updates install themselves: right away if the window is closed, otherwise once nobody has touched
// the computer for a few minutes. The app then reopens the way it was.
const IDLE_SECONDS = 5 * 60;
const hiddenFlag = () => path.join(app.getPath('userData'), 'restart-hidden');

function startUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  let installing = false;
  const install = () => {
    if (!updateReady || installing) return;
    const open = win.isVisible();
    if (open && powerMonitor.getSystemIdleTime() < IDLE_SECONDS) return;
    installing = true;
    if (!open || win.isMinimized()) fs.writeFileSync(hiddenFlag(), '1');
    quitting = true;
    autoUpdater.quitAndInstall(true, true);
  };
  autoUpdater.on('update-downloaded', () => { updateReady = true; install(); });
  autoUpdater.on('error', () => {});
  const check = () => { if (!updateReady) autoUpdater.checkForUpdates().catch(() => {}); };
  check();
  setInterval(check, 15 * 60e3);
  setInterval(install, 60e3);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('com.quickrekon.desktop'); // needed for Windows pop-ups
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    // pop-ups and camera for QuickRekon only
    const allowed = ['notifications', 'media', 'clipboard-sanitized-write'];
    session.defaultSession.setPermissionRequestHandler((wc, perm, done, d) => done(ours(d.requestingUrl) && allowed.includes(perm)));
    session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => ours(origin) && allowed.includes(perm));

    // start with Windows (hidden); set once so a person can turn it off and it stays off
    const flag = path.join(app.getPath('userData'), 'autostart-set');
    if (app.isPackaged && !fs.existsSync(flag)) { app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); fs.writeFileSync(flag, '1'); }

    const restartHidden = fs.existsSync(hiddenFlag());
    if (restartHidden) fs.rmSync(hiddenFlag(), { force: true });
    create(restartHidden || process.argv.includes('--hidden'));
    ipcMain.on('show', show);

    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
    tray.setToolTip('QuickRekon');
    const menu = () => Menu.buildFromTemplate([
      { label: 'Open QuickRekon', click: show },
      { label: 'Reload', click: () => win.loadURL(APP_URL) },
      { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
        click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }) },
      { label: 'Show alerts during Do Not Disturb', type: 'checkbox', checked: ownBox(),
        click: (i) => { if (i.checked) fs.rmSync(offFlag(), { force: true }); else fs.writeFileSync(offFlag(), '1'); } },
      { type: 'separator' },
      { label: 'Quit (stops pop-ups)', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu());
    tray.on('click', show);
    startUpdates();
  });
}
