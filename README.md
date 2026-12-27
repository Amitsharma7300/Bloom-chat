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

The avatar picker offers thirteen male and ten female illustrated characters with varied skin tones, faces and hairstyles, including three additional male portraits based on user-provided reference photos. The existing two options for each gender retain their IDs and images. Profile picture selection remains optional, uploads still work, and the existing Other avatar remains available. The picker scrolls on smaller screens, and new accounts receive a random portrait from their gender's collection. `APP/assets/images/avatar-generation.json` records the built-in Imagegen prompts for the nineteen added assets. Run the app tests and backend profile E2E tests to verify every choice renders and saves correctly.

Automatic profile completion reminders stop at 80% completion. Opening Profile always shows the profile page; editing opens only from an explicit action on that page. Saved, confirmed ages are not requested again by the age reminder.

Other members' profiles distinguish outgoing requests (`Request Sent`, with a separate unsend action), incoming requests (`Accept Request`) and approved friends (`Chat`). The profile reloads relationship status on live updates, reconnect and app resume, and waits for the server check before enabling its friend action. Explore shortcuts and mutual dating matches also offer acceptance for incoming requests. The server rejects a reverse request while one is already pending and treats repeated acceptance as the same successful action, without duplicate acceptance notifications.

User/Creator mode, theme, explicit age confirmation, selected pictures and profile edits are persisted by the existing API. The idempotent `profile_choices_v1` SQLite migration adds `app_mode`, `age_confirmed`, `picture_selected` and `name_confirmed` to existing databases on startup. Registration defaults do not count as confirmed profile choices. Existing accounts retain their gender, profile values and creator approval; legacy age and picture choices need explicit confirmation because the old schema did not record it.

Onboarding retains accepted legal documents and gender, then checks location followed by notification access. On native dashboard entry, Bloom automatically requests foreground location after onboarding dismisses, once per launch when the OS allows asking. Granted access is reused, denied access allows continuing, and blocked access offers Settings. Browsers retain the Allow button for their permission request. Reminders are limited to one permission sequence per launch. Incomplete profiles receive an age-first reminder and at most one later profile reminder per opening; confirmed ages and completed profiles suppress the corresponding prompts. Returning from the background starts a new opening cycle. Granting OS location permission preserves the existing location-sharing preference.

`expo-notifications` is a native dependency, so rebuild Android/iOS clients before testing notification permissions. Android's notification permission is declared in both Expo config and the checked-in manifest. Browser permission support depends on a secure context and browser capabilities. In-app notifications continue to use the existing API.

## Notifications when the app is closed

Mail allows one free send per sender/recipient pair, shared across General and Creator Mail. Every later send to that member, including replies, costs 10 Coins. Subject and body together are limited to 200 whitespace-separated words; both composers display the word count and server quote, and paid sending asks for confirmation. A transaction deducts Coins, records the sending fee, saves the mail, and queues its notification together. Unique send IDs prevent duplicate sends/charges after uncertain network responses. Mail deletion does not reset free usage, existing stored mails seed usage during migration, and profile reset removes the corresponding history. Free app points and Premium do not bypass the Coin charge. Run `npm run test:mail` in `BACKEND` for pricing, limits, retries, concurrency, deletion, restart and account-reset checks.

Native clients register their Expo push token after permission onboarding, retry registration on resume and every minute while active, and update registration when the native token changes. Tokens belong to the authenticated anonymous profile; reset deletes them and their queued deliveries. All registered devices receive alerts, independently of WebSocket connectivity. Tapping a notification after a cold start waits for the session and permission flow, then opens requests, chat, mail, likes, wallet or Creator. Alerts from an old profile are ignored.

The server queues push alongside in-app notifications for friend requests and acceptance, chat messages/photos (without message text or one-view content), regular/creator mail, likes and mutual matches, points/coins received, verified purchases, creator review decisions and withdrawal updates. Repeated pending friend requests and unchanged likes do not send duplicate alerts. Incoming call notifications expire after 35 seconds; taps recheck the server's active invitation before showing the incoming call controls. Accepted/cancelled calls and blocked users are filtered from queued delivery. These are standard push alerts, not native full-screen telephone/CallKit integration.

Required deployment configuration:

1. Set `EXPO_PUBLIC_EAS_PROJECT_ID` to the real Expo/EAS project UUID at build time (see `APP/.env.example`). Configure Android FCM v1 and iOS APNs credentials for that same project in EAS. The checkout does not contain those credentials.
2. Download the Android Firebase client `google-services.json` matching the actual application ID. For the checked-in Android project, place it in `APP/android/app/google-services.json`; Gradle applies Google Services when the file exists. For Expo prebuild, set `GOOGLE_SERVICES_JSON` to its path. The USB test variant needs its own matching Firebase Android client for `com.indiery1235.bloomchatmobile.usbtest`. Never put a Firebase service-account private key in the app.
3. Set backend `PUSH_ENABLED=true`. If Expo push security is enabled, set the server-only `EXPO_ACCESS_TOKEN`. Docker Compose forwards both settings. Deploy the updated API and rebuild/install the native client, then launch once and allow notifications so its token is registered.
4. Test using two accounts on physical devices: close the recipient app normally, send a friend request/message/mail, confirm the system alert, then tap it. Android Force stop disables delivery until the app is opened again; permission, device/network and OS restrictions still apply. Browser Web Push/service workers are not implemented by this native push integration.

The SQLite delivery queue survives API restarts. A worker sends up to 100 messages per batch, retries transport/provider failures with backoff, checks Expo receipts after 15 minutes, removes unregistered devices, and expires pending alerts after 24 hours (35 seconds for calls). Provider acceptance is not a guarantee of device delivery. Configuration/payload failures are logged without tokens. Run `npm run test:push` in `BACKEND` for an isolated local fake-provider test covering offline requests, queue persistence, multiple devices, receipts, retries, calls, blocking, token ownership and reset. Real FCM/APNs delivery requires the configuration and device check above.

Creator mode never grants creator approval. Existing live identity verification, admin approval and wallet rules remain authoritative; applications and withdrawal requests additionally require confirmed adult age. Paytm payouts and automated financial KYC are not connected, and subscription purchases remain dependent on verified store billing. The creator requirement screens report these integration limits rather than simulating approvals or purchases.

Validation: run `npm test` and `npm run typecheck` in `APP`, `npx expo export --platform all --output-dir qa/all` for all three JavaScript bundles, and `npm run test:e2e` in `BACKEND`. Neither application nor backend currently defines a lint command. Native permission dialogs, camera/library behavior, Settings return and push delivery should be exercised on rebuilt Android and iOS devices before release.

## USB phone testing

Settings → Reset anonymous profile requires explicit confirmation, deletes the authenticated account and its related server data in one transaction, clears the saved session and onboarding preferences, and exits the Android activity. The next opening starts fresh onboarding. Failed server deletion keeps the local session for retry. Existing sockets are revoked and affected contacts are refreshed. Other members retain their accounts and coin balances. Store subscriptions must be cancelled separately. `BACKEND/scripts/reset-e2e.mjs` exercises deletion against an isolated database; `APP/__tests__/profile-reset.mjs` checks session cleanup and failure handling without resetting a device account.

`Run-Bloom-USB-Test.cmd` installs and opens the standalone `APP/Bloom-USB-Test.apk` on one authorized USB device, starts the updated local API when needed, and forwards the phone's port 5000 through ADB. Use `--build` to rebuild the arm64 APK, or `--serial DEVICE_SERIAL` when multiple devices are attached. This launcher uses Node directly and does not require changing PowerShell execution policy. Keep the computer and USB connection active while testing.

The `usbTest` build uses the separate package `com.indiery1235.bloomchatmobile.usbtest` and the label **Bloom Test**. It bundles JavaScript and assets, so Metro is not required. Its network configuration permits HTTP only for localhost; the production release configuration stays unchanged. Test API data persists in the ignored `APP/qa/device-api` directory. Existing Bloom app data is not shared or replaced. Real matching and calls require another online client on the same test API; payment and verification providers still require their normal integrations.

Call invitations and in-call SDP renegotiation both enforce the independent 60-second audio and 120-second video thresholds. An authorized Video call grants both participants Video negotiation for that call only, preserving Premium-initiated calls. User Mode hides Creator Mail and related controls; its enrollment entry switches to Creator Mode without granting verification or earnings approval. Self location stays exact; consented Premium viewers receive exact pins, and other viewers receive nearby displaced pins without offset-specific UI labels.
