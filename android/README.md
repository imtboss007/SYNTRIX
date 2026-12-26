# SYNTRIX Android client

This is a lightweight Android WebView client for the centrally hosted SYNTRIX application. It does not bundle OCR, language models, document storage or the backend.

On first launch, enter the administrator-provided server URL. The app stores that URL locally and opens SYNTRIX in the WebView. HTTPS is recommended for public deployments. The app supports browser file selection for document uploads and Android DownloadManager for report downloads.

Build a debug APK with Android SDK, JDK 17 and Gradle 8.9:

```bash
gradle assembleDebug
```

Output: `app/build/outputs/apk/debug/app-debug.apk`.

The debug APK is suitable for installation/testing but is not a signed Play Store release. A production release requires a separately managed signing key.

The Android WebView client also supports the server's HTTP Basic Authentication prompt and saves exported reports through Android's download manager.

Build validation is automated for pull requests and main-branch client changes.
