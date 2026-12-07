# Android Node runtime spike

This app runs the upstream SillyTavern 1.19.0 `server.js` in an Android app. The
release pipeline locks Node.js 24.22.1, extracts the packaged SillyTavern source
and dependencies into app-private storage, and starts Node automatically.
TavTale centers its frost-white double T on an indigo tile against Pocket Tavern’s dark startup background, with
“由 25小厨 提供技术支持。” above the navigation bar. Android's system launch
screen uses the same mark and background.
Once the local server reports the bundled version, a full-screen WebView opens
the original Tavern UI at `http://127.0.0.1:8123/`. Recreating the Activity
reconnects it to the same embedded server. User data stays in
`files/chef25-data/`. The APK includes Pocket Tavern as a global SillyTavern extension.
Startup installs it from the APK before Node runs, even when an older extracted
runtime is reused. An existing manual installation is preserved. A user-local
copy takes precedence over the bundled global copy. Enable or disable Pocket
Tavern from SillyTavern’s extension manager.

Current emulator results, evidence hashes, build findings, and limits are in
[`docs/android-node-runtime.md`](../../docs/android-node-runtime.md).

The runtime requires:

- `rsvg-convert` from librsvg to generate the checked-in app icon assets;
- an arm64 Node.js 24.22.1 `libnode.so` from the pinned nodejs-mobile release;
- small ICU (`--with-intl=small-icu --with-icu-locales=root,en`) because
SillyTavern uses Unicode property regular expressions;
- a prepared SillyTavern checkout containing `node_modules`;
- Gradle 9.3.1 and the Android SDK/NDK used by `app/build.gradle`.

From the workspace root, run `./dev.sh mobile android` (menu option 5) to
prepare the pinned runtime and SillyTavern, build the debug APK, and install
and launch it if an Android device or emulator is connected.

To run the build steps individually from this directory:

```sh
node ../../scripts/fetch-node-mobile.mjs android
node ../../scripts/prepare-sillytavern.mjs android
./build-apk.sh debug
```

The release workflow uses `build-apk.sh release` with a protected Android
keystore. Node stdout and stderr are written to the app-private
`files/node-output.log`.

Install while preserving app data and run the UI test:

```sh
adb -s emulator-5554 install -r \
  app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5554 shell am start \
  -n com.chef25.mobile.nodespike/.MainActivity \
  --es CHEF25_UI_TEST_MESSAGE 'Android-Auto-API-SSE-20261104' \
  --es CHEF25_UI_TEST_API_URL 'http://10.0.2.2:8124/v1' \
  --es CHEF25_UI_TEST_MODEL 'chef25-local-fake'
```

The debug Activity waits for the SillyTavern controls. When a test message is supplied, it can configure the Custom Chat Completion API and send the message through the page UI. The automation is compiled only from `app/src/debug/`. The release Activity opens the Tavern normally for every launch.
