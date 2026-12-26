# SYNTRIX Windows desktop client

The Windows client is a small Electron shell around the centrally hosted SYNTRIX web application. It does not install OCR, language packs, document-processing services or local AI models on the PC.

On first launch, enter the administrator-provided server URL. The URL is stored in the current Windows user profile. The client then opens the server application and uses the server's existing authentication gateway.

Build on Windows with Node.js 20 or later:

```powershell
npm install
npm run build:win
```

The build produces an NSIS setup executable and a portable executable in `dist/`. These clients require a reachable SYNTRIX server. The installer is not code-signed; Windows SmartScreen may show an unknown-publisher warning until a trusted signing certificate is configured.
