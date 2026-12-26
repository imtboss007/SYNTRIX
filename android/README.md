# SYNTRIX Android standalone client

The APK embeds the shared offline web application into Android app assets. It opens locally and does not require a SYNTRIX server URL, login or remote backend.

Build the shared app from the repository root:
```bash
cd client
npm install
npm run build
cd ..
mkdir -p android/app/src/main/assets/app
cp -R client/dist/. android/app/src/main/assets/app/
cd android
gradle assembleDebug
```

The app uses Android's document picker for source files and writes generated reports to Downloads/SYNTRIX. OCR language data and runtime are optional downloads. The debug APK is for testing, not Play Store release.
