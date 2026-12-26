const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("syntrixDesktop", {
  getServerUrl: () => ipcRenderer.invoke("syntrix:get-server-url"),
  setServerUrl: (url) => ipcRenderer.invoke("syntrix:set-server-url", url)
});
