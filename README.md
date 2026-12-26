# Bloom 🌸

Bloom is a focused, safety-first 18+ anonymous chat application for text, voice, video, and private friendships. It uses unique Bloom IDs instead of phone, email, or social sign-in.

## Architecture

- **`APP/`**: Expo + React Native mobile application
  - Anonymous registration, gender-aware avatars, matching, people discovery, friends, chat, privacy, and settings
  - Warm botanical identity using coral, violet, cream, and deep plum
  - Persistent messaging and native WebRTC voice/video calls
- **`BACKEND/`**: Node.js + Express + TypeScript API
  - Token auth, matching, points, friends, blocks, reports, subscriptions, SQLite persistence, WebSocket signaling, and temporary TURN credentials

## Quick start

Start the API first with `cd BACKEND && npm install && npm run dev`, then start the app with `cd APP && npm install && npm start`.

For calls across restrictive networks, configure a public TURN server using `TURN_URL` and `TURN_SHARED_SECRET` in `BACKEND/.env.example`; STUN-only connections can fail behind some NATs or firewalls.

Run `npm run typecheck` in both projects and `npm run test:e2e` in `BACKEND` to validate the complete data flow. A production API container is provided through `docker-compose.yml`.

## Profile and launch preferences

User/Creator mode, theme, explicit age confirmation, selected pictures and profile edits are persisted by the existing API. The idempotent `profile_choices_v1` SQLite migration adds `app_mode`, `age_confirmed`, `picture_selected` and `name_confirmed` to existing databases on startup. Registration defaults do not count as confirmed profile choices. Existing accounts retain their gender, profile values and creator approval; legacy age and picture choices need explicit confirmation because the old schema did not record it.

Onboarding retains accepted legal documents and gender, then checks location followed by notification access. Reminders are limited to one permission sequence per launch. Incomplete profiles receive an age-first reminder and at most one later profile reminder per opening; confirmed ages and completed profiles suppress the corresponding prompts. Returning from the background starts a new opening cycle. Granting OS location permission preserves the existing location-sharing preference.

`expo-notifications` is now a native dependency, so rebuild Android/iOS clients before testing notification permissions. Android's notification permission is declared in both Expo config and the checked-in manifest. Browser permission support depends on a secure context and browser capabilities. In-app notifications continue to use the existing API. Remote push delivery still needs provider credentials, token registration and delivery integration.

Creator mode never grants creator approval. Existing live identity verification, admin approval and wallet rules remain authoritative; applications and withdrawal requests additionally require confirmed adult age. Paytm payouts and automated financial KYC are not connected, and subscription purchases remain dependent on verified store billing. The creator requirement screens report these integration limits rather than simulating approvals or purchases.

Validation: run `npm test` and `npm run typecheck` in `APP`, `npx expo export --platform all --output-dir qa/all` for all three JavaScript bundles, and `npm run test:e2e` in `BACKEND`. Neither application nor backend currently defines a lint command. Native permission dialogs, camera/library behavior, Settings return and push delivery should be exercised on rebuilt Android and iOS devices before release.

## USB phone testing

Settings → Reset anonymous profile requires explicit confirmation, deletes the authenticated account and its related server data in one transaction, clears the saved session and onboarding preferences, and exits the Android activity. The next opening starts fresh onboarding. Failed server deletion keeps the local session for retry. Existing sockets are revoked and affected contacts are refreshed. Other members retain their accounts and coin balances. Store subscriptions must be cancelled separately. `BACKEND/scripts/reset-e2e.mjs` exercises deletion against an isolated database; `APP/__tests__/profile-reset.mjs` checks session cleanup and failure handling without resetting a device account.

`Run-Bloom-USB-Test.cmd` installs and opens the standalone `APP/Bloom-USB-Test.apk` on one authorized USB device, starts the updated local API when needed, and forwards the phone's port 5000 through ADB. Use `--build` to rebuild the arm64 APK, or `--serial DEVICE_SERIAL` when multiple devices are attached. This launcher uses Node directly and does not require changing PowerShell execution policy. Keep the computer and USB connection active while testing.

The `usbTest` build uses the separate package `com.indiery1235.bloomchatmobile.usbtest` and the label **Bloom Test**. It bundles JavaScript and assets, so Metro is not required. Its network configuration permits HTTP only for localhost; the production release configuration stays unchanged. Test API data persists in the ignored `APP/qa/device-api` directory. Existing Bloom app data is not shared or replaced. Real matching and calls require another online client on the same test API; payment and verification providers still require their normal integrations.

Call invitations and in-call SDP renegotiation both enforce the independent 60-second audio and 120-second video thresholds. An authorized Video call grants both participants Video negotiation for that call only, preserving Premium-initiated calls. User Mode hides Creator Mail and related controls; its enrollment entry switches to Creator Mode without granting verification or earnings approval. Self location stays exact; consented Premium viewers receive exact pins, and other viewers receive nearby displaced pins without offset-specific UI labels.
