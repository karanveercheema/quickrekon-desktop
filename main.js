// QuickRekon for Windows: the live site in its own window. It keeps running by the clock so alerts arrive.
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, session, nativeImage } = require('electron');
const path = require('path');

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

function startUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('update-downloaded', () => {
    updateReady = true;
    // install now if nobody is looking, otherwise next time the app closes
    if (!win.isVisible()) { quitting = true; autoUpdater.quitAndInstall(true, true); }
  });
  autoUpdater.on('error', () => {});
  const check = () => { if (!updateReady) autoUpdater.checkForUpdates().catch(() => {}); };
  check();
  setInterval(check, 4 * 3600e3);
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
    const fs = require('fs'), flag = path.join(app.getPath('userData'), 'autostart-set');
    if (app.isPackaged && !fs.existsSync(flag)) { app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); fs.writeFileSync(flag, '1'); }

    create(process.argv.includes('--hidden'));
    ipcMain.on('show', show);

    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
    tray.setToolTip('QuickRekon');
    const menu = () => Menu.buildFromTemplate([
      { label: 'Open QuickRekon', click: show },
      { label: 'Reload', click: () => win.loadURL(APP_URL) },
      { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
        click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }) },
      { type: 'separator' },
      { label: 'Quit (stops pop-ups)', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu());
    tray.on('click', show);
    startUpdates();
  });
}
