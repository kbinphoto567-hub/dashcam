# Building the Blackbox Dual Android APK

This project records **Front and Rear cameras simultaneously** into separate MP4 files using Android **CameraX ConcurrentCamera**, with **NO INTERNET permission** and **NO GPS/Location permission**.

## Option 1: Build APK automatically in the cloud (no Android Studio needed)
1. Unzip this folder and push its contents to a new GitHub repository.
2. Open the **Actions** tab on GitHub and click **Build Android APK → Run workflow**.
3. When it finishes (~2 minutes), download **BlackboxDual-debug-apk** and install `app-debug.apk` on your Android phone.

## Option 2: Build locally with Android Studio
1. Open this unzipped folder in **Android Studio Ladybug (2024.2+)**.
2. Wait for Gradle Sync to complete.
3. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. Copy `app/build/outputs/apk/debug/app-debug.apk` to your phone and install.

## Saved File Locations (on phone)
- Video loops: `Android/data/com.blackbox.dual/files/Movies/BlackboxDual/FRONT_*.mp4` and `REAR_*.mp4`
- Emergency locked clips: `.../BlackboxDual/LOCKED/`
- Full HD photos: `.../BlackboxDual/PHOTOS/FRONT_PHOTO_*.jpg` and `REAR_PHOTO_*.jpg`
