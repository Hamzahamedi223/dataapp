import { app, BrowserWindow, ipcMain, protocol, net, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openDatabase, applySchema, migrate, persist, get } from './db';
import { registerIpcHandlers } from './ipc';
import { extractArchive } from './extractArchive';

function requireSettingsRole(userId: number) {
  const user = get<{ role: string; active: number }>('SELECT role, active FROM users WHERE id = ?', [userId]);
  if (!user || !user.active || user.role !== 'admin') throw new Error("Permission refusée : réservé à l'administrateur.");
}

const isDev = !app.isPackaged;

// Dev: the working copy lives at pos-app/data/pos.db (as it always has).
// Packaged: nothing ships writable inside the install directory (Program
// Files is often read-only for normal users anyway) — the real database
// lives in the per-user app-data folder and is seeded once, on first launch,
// by decrypting the catalog bundled in the installer. Every launch after
// that just opens the already-extracted file directly.
function dbPath(): string {
  return isDev ? path.join(__dirname, '..', '..', 'data', 'pos.db') : path.join(app.getPath('userData'), 'pos.db');
}

// Where product images are read from at runtime. Dev: the scraped
// "<category>_images" folders next to this project. Packaged: the per-user
// cache populated by the same first-launch extraction as the database.
function imagesBaseDir(): string {
  return isDev ? path.join(__dirname, '..', '..', '..') : path.join(app.getPath('userData'), 'images_cache');
}

// product_images.local_path is stored relative (e.g. "bio_images/x.webp"),
// resolved against imagesBaseDir() here — never an absolute path, so the
// same database works whether it's this dev machine or an installed copy.
protocol.registerSchemesAsPrivileged([{ scheme: 'pos-img', privileges: { supportFetchAPI: true, stream: true } }]);

function registerImageProtocol() {
  protocol.handle('pos-img', (request) => {
    const encodedPath = request.url.replace('pos-img://', '').replace(/\/$/, '');
    const relativePath = decodeURIComponent(encodedPath);
    const filePath = path.join(imagesBaseDir(), relativePath);
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

async function bootstrapDatabase() {
  const DB_PATH = dbPath();
  if (!isDev && !fs.existsSync(DB_PATH)) {
    // First launch on this machine: decrypt the catalog bundled in the
    // installer (see electron/buildArchive.ts) into the user's app-data
    // folder. Takes a few seconds — the caller shows a loading screen.
    const archivePath = path.join(process.resourcesPath, 'catalog.enc');
    extractArchive(archivePath, DB_PATH, imagesBaseDir());
  }
  await openDatabase(DB_PATH);
  const schemaPath = path.join(__dirname, '..', '..', 'shared', 'schema.sql');
  applySchema(fs.readFileSync(schemaPath, 'utf8'));
  migrate();
  persist();
}

const WINDOW_OPTS = {
  width: 1440,
  height: 900,
  minWidth: 1100,
  minHeight: 700,
  title: 'Caisse POS',
  backgroundColor: '#f4f6f9',
  webPreferences: {
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
  },
};

function loadMainApp(win: BrowserWindow) {
  if (isDev) {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow(WINDOW_OPTS);
  loadMainApp(win);
  return win;
}

function loadingHtml(message: string): string {
  return (
    'data:text/html;charset=utf-8,' +
    encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
      background:#0d1016;color:#e7e9ee;font-family:'Segoe UI',system-ui,sans-serif;">
      <div style="text-align:center">
        <div style="width:36px;height:36px;border:3px solid #2b313c;border-top-color:#3282ff;border-radius:50%;margin:0 auto 16px;animation:spin .8s linear infinite"></div>
        <div style="font-size:14px;color:#9ca4b4">${message}</div>
      </div>
      <style>@keyframes spin{to{transform:rotate(360deg)}}</style>
    </body></html>`)
  );
}

function errorHtml(message: string): string {
  return (
    'data:text/html;charset=utf-8,' +
    encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
      background:#0d1016;color:#e7e9ee;font-family:'Segoe UI',system-ui,sans-serif;padding:32px;box-sizing:border-box;">
      <div style="text-align:center;max-width:480px">
        <div style="font-size:16px;font-weight:600;margin-bottom:8px;">Impossible de démarrer l'application</div>
        <div style="font-size:13px;color:#9ca4b4">${message}</div>
      </div>
    </body></html>`)
  );
}

function registerPrintHandler() {
  ipcMain.handle('print:receipt', async (_e, html: string) => {
    const printWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    try {
      await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      await new Promise<void>((resolve, reject) => {
        printWin.webContents.print({ silent: false, printBackground: true }, (success, reason) => {
          if (success) resolve();
          else reject(new Error(reason));
        });
      });
    } finally {
      printWin.destroy();
    }
  });
}

function registerBackupHandlers(win: () => BrowserWindow | null) {
  ipcMain.handle('dialog:pickSavePath', async (_e, actorId: number, defaultName: string) => {
    requireSettingsRole(actorId);
    const w = win();
    if (!w) return null;
    const { canceled, filePath } = await dialog.showSaveDialog(w, {
      defaultPath: defaultName,
      filters: [{ name: 'Base de données', extensions: ['db'] }],
    });
    return canceled ? null : filePath;
  });

  ipcMain.handle('dialog:pickOpenPath', async (_e, actorId: number, extensions: string[]) => {
    requireSettingsRole(actorId);
    const w = win();
    if (!w) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(w, {
      properties: ['openFile'],
      filters: [{ name: 'Fichiers', extensions }],
    });
    return canceled || filePaths.length === 0 ? null : filePaths[0];
  });

  // Restoring a live sql.js DB requires a clean reload (the in-memory DB
  // can't be hot-swapped safely mid-session), so this validates the file
  // looks like a real SQLite database, copies it over the live DB file, then
  // relaunches the app to boot fresh from the restored data.
  ipcMain.handle('backup:restore', (_e, actorId: number, sourcePath: string) => {
    requireSettingsRole(actorId);
    const header = Buffer.alloc(16);
    const fd = fs.openSync(sourcePath, 'r');
    try {
      fs.readSync(fd, header, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (header.toString('utf8', 0, 15) !== 'SQLite format 3') {
      throw new Error("Le fichier sélectionné n'est pas une base de données SQLite valide.");
    }
    fs.copyFileSync(sourcePath, dbPath());
    app.relaunch();
    app.exit(0);
  });
}

app.whenReady().then(async () => {
  registerImageProtocol();

  const win = new BrowserWindow(WINDOW_OPTS);
  const needsExtraction = !isDev && !fs.existsSync(dbPath());
  if (needsExtraction) win.loadURL(loadingHtml("Préparation des données de l'application…"));

  try {
    await bootstrapDatabase();
  } catch (err: any) {
    console.error('Bootstrap failed:', err);
    win.loadURL(errorHtml(err?.message ?? 'Erreur inconnue.'));
    return;
  }

  registerIpcHandlers();
  registerPrintHandler();
  registerBackupHandlers(() => (BrowserWindow.getAllWindows()[0] ?? null));

  loadMainApp(win);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception (app stays alive, in-memory DB unaffected):', err);
});
