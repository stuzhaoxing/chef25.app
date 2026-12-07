# iOS Node runtime spike

This app runs the upstream SillyTavern 1.19.0 `server.js` inside an iOS app
through `NodeMobile.xcframework`. The release pipeline locks Node.js 24.22.1.
The system launch screen and the runtime share `LaunchScreen.storyboard`, which
shows the frost-white TavTale double T on an indigo tile and the Chef25 credit on the Pocket dark theme’s
background (`#0E0F12`) until the Tavern page finishes loading.
At launch the app starts Node.js on a background thread and polls
`http://127.0.0.1:8123/version`. Once the local server is ready,
`WKWebView` opens the Tavern with the bundled Pocket Tavern interface. User data lives in
`Documents/chef25-data/`. The [mobile README](../../README.md) describes
the account reset options available in the Tavern.

In Pocket Tavern's phone layout, the header and tab bar backgrounds extend into
the iPhone safe areas. Their controls respect the system insets, and status bar
icons follow the active theme. The original SillyTavern layout uses an inset viewport.

The committed source is a test harness, not a production client. Current
simulator and iPhone results, evidence hashes, and known limits are recorded in
[`docs/ios-node-runtime.md`](../../docs/ios-node-runtime.md).

Requirements:

- Xcode with the requested iPhoneOS or Simulator SDK
- `rsvg-convert` from librsvg to generate the checked-in app icon assets
- a prepared SillyTavern checkout containing `node_modules`
- the pinned Node.js 24 `NodeMobile.xcframework`
- a development signing identity and provisioning profile for a device build

The Action generates a native Xcode project with XcodeGen and archives it for
TestFlight. For a local simulator build:

```sh
node ../../scripts/fetch-node-mobile.mjs ios
node ../../scripts/prepare-sillytavern.mjs ios
xcodegen generate
xcodebuild -project Chef25Mobile.xcodeproj -scheme Chef25 \
  -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

The previous manual device helper remains available for diagnostics, but the
public build path uses `project.yml`. Build and sign for an iPhone:

```sh
ST_SOURCE=/path/to/SillyTavern \
NODE_MOBILE_FRAMEWORK=/path/to/NodeMobile.framework \
IOS_TARGET=device \
OUT_DIR=/path/to/output \
SIGNING_IDENTITY="$IOS_SIGNING_IDENTITY" \
PROVISIONING_PROFILE=/path/to/profile.mobileprovision \
./build-simulator.sh
```

Install and launch:

```sh
xcrun devicectl device install app --device "$IOS_CORE_DEVICE_ID" \
  /path/to/output/Chef25NodeSpike.app
xcrun devicectl device process launch --device "$IOS_CORE_DEVICE_ID" \
  --terminate-existing --console com.chef25.mobile.node-spike
```

Set `CHEF25_UI_TEST_MESSAGE` to submit a test message after the Tavern loads.
The optional `CHEF25_UI_TEST_API_URL` and `CHEF25_UI_TEST_MODEL` configure the
test API and model.
