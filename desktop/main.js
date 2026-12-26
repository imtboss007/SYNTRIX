const { app, BrowserWindow, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const settingsPath = () => path.join(app.getPath("userData"), "settings.json");
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), "utf8")); }
  catch { return {}; }
}
function saveServerUrl(value) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Use an HTTP or HTTPS server URL.");
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify({ serverUrl: url.origin }, null, 2), { mode: 0o600 });
  return url.origin;
}
let win;
function openServer(url) {
  win.loadURL(url);
}
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 650,
    title: "SYNTRIX",
    backgroundColor: "#f4f6fa",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!/^https?:\/\//i.test(url) && !url.startsWith("file://")) event.preventDefault();
  });
  const saved = readSettings().serverUrl;
  if (saved) openServer(saved);
  else win.loadFile(path.join(__dirname, "launcher.html"));
}
ipcMain.handle("syntrix:get-server-url", () => readSettings().serverUrl || "");
ipcMain.handle("syntrix:set-server-url", (_event, value) => saveServerUrl(String(value || "").trim()));
app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
