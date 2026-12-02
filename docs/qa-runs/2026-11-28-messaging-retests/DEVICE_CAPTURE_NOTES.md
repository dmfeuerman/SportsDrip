# Device capture notes — November 28, 2026

- Device Hub window title: dylan’s iPhone (2) — iOS 27.2.1.
- Visible app home identified the application as On The House; Locker Settings displayed profile dylan / @dyl1.
- The visible screenshot was inspected in the live Device Hub session but could not be saved reliably into this evidence folder. Capture calls intermittently returned ScreenCaptureKit invalid-parameter/audio-video-capture errors; another capture showed a severely shrunken view. UI actions were not attempted once the stream became unreliable.
- `adb` was unavailable. Maestro was installed but its version/startup call failed trying to set permissions under `/Users/dylanfeuerman/.maestro/deps/applesimutils` (protected path). `xcrun xctrace list devices` failed because Instruments could not create a cache under the protected user Library.
- The repo app configuration declares bundle ID `com.dmfeuerman.mobile` and version `1.0.0`; these are source settings, not proof of installed build. `.firebaserc` declares default project `housemoney-e9991`; this does not prove which backend the installed app uses.
- No password is retained in the notes or screenshots. No connection setting changed.

- On retry, Device Hub showed the sign-in screen. QA Ann email was visible in the email field. One sign-in attempt returned the app message “Invalid email or password.” No second attempt was made; no account reset/reseed was performed. Password is omitted from evidence and report.
