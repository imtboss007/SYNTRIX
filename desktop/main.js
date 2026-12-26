const { app, BrowserWindow, shell } = require("electron");
const path = require("node:path");
let windowRef;
function createWindow() {
  windowRef = new BrowserWindow({
    width: 1480, height: 960, minWidth: 900, minHeight: 640,
    title: "SYNTRIX — From documents to decisions",
    backgroundColor: "#f3f6fb",
    show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true }
  });
  windowRef.once("ready-to-show", () => windowRef.show());
  windowRef.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) shell.openExternal(url);
    return { action: "deny" };
  });
  windowRef.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("http:") || url.startsWith("https:")) {
      event.preventDefault(); shell.openExternal(url);
    }
  });
  windowRef.loadFile(path.join(__dirname, "app", "index.html"));
  windowRef.on("closed", () => { windowRef = null; });
}
app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
