# PocketHQ — mobile client

PocketHQ is a single-screen React Native app that talks to a small agent backend over a simple
REST + SSE API. It's the phone surface for an assistant persona named **Jarvis**: you send a
message, the backend runs a durable "turn", and the app streams the reply token-by-token. Turns
keep running on the server even if you background the app — when you come back, the client
reattaches to the in-flight turn (or reconciles its result) so nothing is lost.

This repo is an architecture illustration: the app is faithful and buildable, and it expects a
public backend that implements the same API contract (see `src/api/types.ts` and
`backend/server.py` in the backend repo). The backend defaults to **port 8000**.

## What's inside

- **`src/api/client.ts`** — thin REST `ApiClient` with `Bearer` auth; a `401` throws
  `UnauthorizedError`, which bounces the app to the Settings/connect screen.
- **`src/api/stream.ts`** — SSE streaming over `POST /api/turn`, plus durable-turn **reattach**
  via `GET /api/turn/{op}/stream`. Both share one frame-wiring path.
- **`src/api/types.ts`** — the API types. These mirror the backend's shapes exactly.
- **`src/state/AppContext.tsx`** — global state via React Context: sessions, cost, escalations,
  soft re-auth on 401, and in-flight turn persistence.
- **`src/screens/`** — `ChatScreen` (hosts the transcript, the reattach-on-foreground logic, and
  Settings as a modal), `SessionsPanel` (a left-slide Modal "drawer"), and `SettingsScreen`.
- **`src/push/index.ts`** — FCM registration, token refresh, and deep-linking a notification's
  `session_id` straight into the matching session.
- **`src/storage/settings.ts`** — Keystore/Keychain-backed encrypted storage of base URL, token,
  and the in-flight turn pointer.
- **`src/components/`** — `MessageBubble`, `Composer`, `AppHeader`, `PipelineStatus`,
  `GatesBanner`, `Thinking`, `EmptyState`, markdown styles, theme, and small utils.

## Prerequisites

- **Node** ≥ 22.11 and npm
- **React Native CLI** prerequisites — follow the official
  [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide.
- **Android**: Android Studio + SDK, an emulator (or a device with USB debugging).
- **iOS** (macOS only): Xcode + CocoaPods (`bundle install` then `bundle exec pod install`).

## Run it

```sh
# 1. Install JS deps
npm install

# 2. Start Metro (leave this running)
npm start

# 3a. In another terminal — Android (emulator or device)
npm run android

# 3b. …or iOS (macOS)
bundle install            # first time only, installs CocoaPods
bundle exec pod install   # from ios/ — installs native pods
npm run ios
```

## Point it at your backend

On first launch the app shows a **Connect** screen. Enter:

- **Base URL** — defaults to `http://10.0.2.2:8000`.
  `10.0.2.2` is the Android emulator's alias for **your host machine's `localhost`**, so this
  reaches a backend running on the host at port 8000. Adjust for your setup:
  - **iOS simulator**: use `http://localhost:8000`.
  - **Physical phone**: the emulator alias won't resolve. Point it at an address your phone can
    reach — your machine's LAN IP (e.g. `http://192.168.1.50:8000`) or a private mesh node such
    as `https://<your-node>.ts.net/<path>`.
- **Access token** — the bearer token your backend expects. It's stored **encrypted on-device**
  and sent as `Authorization: Bearer <token>` on every `/api/*` call.

You can change either value anytime from **Settings** (gear icon in the sessions panel). A `401`
performs a soft re-auth: it returns you to the connect screen with the saved token pre-filled, so
reconnecting is one tap.

## Push notifications (optional)

Push uses Firebase Cloud Messaging and is entirely optional — the app works without it. A
**placeholder** `android/app/google-services.json` is committed so the project builds out of the
box, but it is not tied to a real project. To actually receive push:

1. Create a Firebase project and add an Android app with package name **`com.pockethq.app`**.
2. Download that app's `google-services.json` and replace the placeholder at
   `android/app/google-services.json`.
3. (iOS) Add an iOS app with bundle id `com.pockethq.app` and drop its `GoogleService-Info.plist`
   into the iOS project. Real plist files are git-ignored — never commit live keys.

## Build a release APK + sideload

```sh
cd android
./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

By default the release build is signed with the debug key so the APK is installable immediately.
To sign with your own upload key, create a keystore with `keytool`, then set these in
`~/.gradle/gradle.properties` (kept out of git):

```properties
POCKETHQ_RELEASE_STORE_FILE=my-release-key.keystore
POCKETHQ_RELEASE_STORE_PASSWORD=••••
POCKETHQ_RELEASE_KEY_ALIAS=my-key-alias
POCKETHQ_RELEASE_KEY_PASSWORD=••••
```

Sideload onto a connected device:

```sh
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

## Tests

```sh
npm test     # jest
npm run lint # eslint
```
