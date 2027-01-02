# Changelog

## 33.0.0 — Focus Studio, Cross-App Quiz Master Bridge, Batch Resources & Polish

**🧠 SRS, Backup & Responsive Fixes (`RevisionPanel.tsx`, `tailwind.config.ts`, `TopHeader.tsx`, `backupRestore.ts`, `BackupTab.tsx`)**
- Fixed `RevisionPanel.handleSRSReview` resetting topic SRS levels to `0` on every review — now reads the topic's current `srsLevel`, `difficulty`, and active `srsConfig` via `getNextDueDate(...)` and displays the scheduled interval (`✓ Scheduled in X (Lv.N)`).
- Added explicit `xs: '400px'` Tailwind breakpoint and adjusted `TopHeader` level badge to `min-[480px]:flex` so narrow phone headers never clip or overlap titles.
- Preserved device-local appearance, clock style, wallpaper, widget, and notification preferences by default across both `restoreExact` and `BackupTab` restores (with optional opt-in toggles).

**✨ UI, Telemetry & Dial Polish (`ConnectionStatusPill.tsx`, `StudyDock.tsx`, `TargetsTicker.tsx`, `HeroClock.tsx`)**
- Added live online/offline `NET`/`OFF` telemetry dot and badge inside `ConnectionStatusPill` across mobile portrait and landscape layouts.
- Aligned mobile `StudyDock` to bottom-right (`bottom-[76px] right-2.5 sm:bottom-24 sm:right-6`) with a 1-tap corner tuck/expand toggle (`rj-dock-compact-v1`) so cards remain unobstructed.
- Added smooth horizontal CSS gradient edge fade (`maskImage`) on `TargetsTicker` and updated the analog dial brand watermark to `RJ TRACKER`.

**🎧 Focus Studio & Study Upgrades (`FocusTimer.tsx`, `focusAudio.ts`, `wakeLock.ts`, `ResourceManager.tsx`, `FlashcardDeck.tsx`)**
- Added zero-network procedural WebAudio focus soundscapes (`Deep Focus`, `Soft Rain`, `Library`, `Night Breeze`, `Silent`) and device-local screen stay-awake wake-lock (`FLAG_KEEP_SCREEN_ON` + Web WakeLock API) inside both `FocusTimer` and `PomodoroSettingsPanel`.
- Surfaced linked topic resource checklists directly inside the running `FocusTimer` sheet.
- Added Multi-Line Batch Resource Importer (`parseBatchResourceLines`) + 1-tap Auto-Reclassify (`reclassifyUnlockedResources`) in `ResourceManager`, plus persistent saved decks (`rj-topic-flashcards-v1`) in `FlashcardDeck`.

**🔗 Cross-App Bridge (`crossApp.ts`, `TopicDetailSheet.tsx`, `MainActivity.java`, `android-prepare.sh`)**
- Added 1-tap `"Practice in Quiz Master"` & direct test-link launching via `rjquiz://practice?...` from `TopicDetailSheet` and `ResourceManager`.
- Added `rjtracker://log-quiz?...` Android deep-link receiver in `MainActivity.java` and `App.tsx` with idempotent logging so Quiz Master Pro sessions sync back into RJ Tracker automatically.

## 32.0.0 — Strictly Device-Local Themes, Clock Style & Display Preferences

**☁️ Essential-Only Cloud Sync (`sections.ts`, `payloadCodec.mjs`, `syncEngine.ts`)**
- Kept clock style (`nursetrack-clock-mode`), AntiGem themes/wallpapers/auto-rotate (`rj_antigem_theme_v1`, `rj_app_skin_v1`, `rj_skin_auto_rotate_v1`), home-screen widget visuals (`nursetrack-widget-config-v1`), ticker layout toggles (`nursetrack-ticker-prefs`), device notification schedules (`rj-notify-v1`), onboarding state (`nursetrack-onboarded-v7`), and local `nursing-settings-v2` appearance/sound preferences (`theme`, `themeMode`, `glassTone`, `fontScale`, `highContrast`, `pomodoroAmbient`, `textSizes`, `density`, `universalFontSizes`, `lastBackupDate`, `pomodoroSettings.soundEnabled`) strictly per-device so changing look/feel on one phone or tablet never alters another device.
- Kept all essential study data syncing seamlessly across devices (syllabus, daily logs, sessions, to-dos, calendar notes, reminders, study targets/goals, SRS config, custom quotes, XP/store/coins, history, trash, and avatar).

## 31.0.0 — Android Release Build & Manifest ConfigChanges Fix

**🤖 Android Release Compilation & Manifest Fix (`MainActivity.java`, `android-prepare.sh`)**
- Fixed `MainActivity.onSaveInstanceState(Bundle)` override visibility (`public` matching `BridgeActivity`) so session-locked theme persistence compiles cleanly in Android release builds (`assembleRelease`).
- Fixed `android:configChanges` in `scripts/android-prepare.sh` to use Android's standard `smallestScreenSize` attribute (replacing `smallestScreenWidthDp`) so AAPT resource linking passes cleanly while preserving session state across orientation, screen-size, density, font-scale, and system theme changes.
- Added automated static checks in `tests/v27ResourcesAndStatus.test.mjs` verifying `public void onSaveInstanceState` and valid `smallestScreenSize` manifest attributes locally.

## 30.0.0 — Resource Category Icon + Name Preview During Edit

**🔗 Resource Editing & Category Selector (`ResourceCategoryIcon.tsx`, `ResourceManager.tsx`)**
- Exported `ResourceCategoryGlyph` cleanly so category selector pills in Add & Edit resource forms show both the live SVG **icon** and **category name** side by side (`Video`, `Audio`, `PDF (Notes)`, `Test`, `Other`) while keeping resource filter tabs & link rows minimalist.
- Added an active category preview banner at the top of the resource **Edit** card (`resource-edit-form`) displaying `<ResourceCategoryIcon />`, category name, hint, and `Auto` / `Manual` indicator while editing any link.

## 29.0.0 — Larger Landscape HeroClock Status Tiles, Live Embers in Low-Perf & Session-Locked Themes

**⌚ Balanced Landscape HeroClock & Bigger Status Tiles (`HeroClock.tsx`, `index.css`)**
- Upgraded the phone-landscape and tablet HeroClock layout to a balanced 2-column grid (`.rj-hero-layout`), eliminating empty side voids and expanding the **Streak**, **Today**, and **Progress** buttons across the full right half with larger values, clearer typography, and crisp subtitle cues (`Live flame`, `Calendar log`, `Syllabus`).
- Kept the **Streak 🔥** flame (`.rj-hero-fire`) and 4 staggered rising ember flames (`.rj-hero-embers`) visibly glowing and compositor-animated across devices without hiding under `perf-lite`.

**🎨 Session-Stable Theme Protection (`antigemThemeStore.ts`, `MainActivity.java`, `android-prepare.sh`)**
- Locked boot-time theme auto-rotation cleanly to the active app session via `sessionStorage` + Android `onSaveInstanceState` (`getSessionBootTheme` / `setSessionBootTheme`) and full `android:configChanges` flags so pressing Home or restoring from background never shifts the theme mid-session; a fresh theme only rotates when starting the app after closing the previous session.

## 28.0.0 — Watch-Left / Telemetry-Right HeroClock, Direct Tap-to-Flip, Live Streak Embers & Widget-Style Redirects

**⌚ HeroClock Layout & Direct Tap-to-Flip (`HeroClock.tsx`, `DashboardHeader.tsx`, `Dashboard.tsx`, `StatCardsGrid.tsx`)**
- Moved the **Watch** to the **left** and the **3 Status Buttons** (**Streak**, **Today**, **Progress**) to the **right** — stacked vertically in portrait and arranged horizontally in landscape/tablet without shrinking the Watch.
- Restored direct **tap-to-flip** (`Digital` → `Flip` → `Analog`) on the Watch with zero popup window and zero `"tap to change"` text.
- Upgraded the HeroClock **Streak** button with floating live `.streak-embers` fire particles matching the Home Streak card, and wired widget-style click redirects:
  - **Streak 🔥** → scrolls straight to and highlights the Home Streak card (`#rj-home-streak-card`).
  - **Today** → navigates straight to **Stats → Calendar Today** (`focus: 'day-detail'`).
  - **Progress** → navigates straight to **Syllabus**.

## 27.0.0 — Smart Resource Categories, Live Category Icons, Ultra-Premium Status & HeroClock Telemetry

**🔗 Resource Categories & Title Auto-Recognition (`resourceCategories.ts`, `ResourceManager.tsx`, `ResourceCategoryIcon.tsx`, `GlobalSearch.tsx`, `syllabusFilter.ts`)**
- Added 5 clean study resource categories: **Video**, **Audio**, **PDF (Notes)**, **Test**, and **Other** with minimalist text-only category picker & filter pills.
- Replaced the left-end Telegram icon slot (`w-9 h-9`, taking zero extra space) with refined, theme-harmonized transparent SVG icons with GPU-composited live micro-animations (Clapperboard for Video, live equalizer bars for Audio, Spiral Notepad & Pencil for PDF Notes, Assessment Badge for Test, and Book Stack for Other).
- Added weighted title + URL auto-recognition (`autoDetectResourceCategory`) so `t.me/...` and pasted links automatically classify by title live while preserving manual category overrides and auto-upgrading legacy links.
- Added a compact tap-to-toggle **Done / Pending** status button and progress summary (`done/total`) on every resource link.

**✨ Ultra-Premium Status UI (`TopicStatusBadge.tsx`, `CompactParts.tsx`, `TopicRow.tsx`, `UnitDetailView.tsx`, `UnitListView.tsx`)**
- Replaced raw status emojis across Topic Status cards and syllabus rows with live orbital progress spinners (`Studying`), luminous double-ring check crests with subtle highlight sheen (`Done` / `Completed`), and clean neutral rings (`To do`).

**⌚ HeroClock Left-Side Telemetry & Style Popup (`HeroClock.tsx`, `DashboardHeader.tsx`, `Dashboard.tsx`, `index.css`)**
- Added 3 interactive status tiles on the left side of the Watch (**Streak** with live flickering fire 🔥, **Today** study time, and **Progress** %): stacked vertically in portrait and switching automatically to a 3-column horizontal strip in phone landscape & tablets without shrinking the Watch.
- Tapping the Watch now opens a clean **Clock Style** popup (`Digital`, `Flip`, `Analog`) with all `"tap to change"` hint text removed.

## 26.0.0 — Category Settings Navigation, Search Redirect Precision, Auto-Start Timer & Studying Auto-Date

**⚙️ Single-Level Category Settings & Working Search Redirect (`SettingsHub.tsx`, `domHighlight.ts`)**
- Redesigned **Profile & Settings** around a clean top-level category list (icon badge, title, description, chevron `>`) that drills cleanly into a dedicated Category Detail view with a Back button—eliminating cramped multi-level accordions.
- Fixed Settings Search and Global Search redirection so tapping any result opens its category page, expands the target card, re-centers cleanly after mobile keyboard dismissal, pulses a focus ring, and highlights matched terms.

**⏱️ Focus & Stopwatch Auto Start-Time Detection + Topic Studying Auto-Date (`useGlobalTimer.ts`, `App.tsx`, `FocusTimer.tsx`, `StudyTimerPanel.tsx`, `TopicDetailSheet.tsx`, `AddStudyTimeForm.tsx`, `BulkUnitEditor.tsx`, `ReorderPanel.tsx`)**
- Focus Countdown and Stopwatch now record and display auto-detected session start times (`Started at …` live banner during active & paused sessions, plus `time` stamped directly onto topic `timeEntries`), and logging manual calendar time derives the start clock accurately.
- Marking any topic **Studying** (`in_process`) — or completing a live timer session on an unstarted topic — now automatically stamps today's start date (`DD/MM/YYYY`) and updates the syllabus status row.

**📅 Calendar Selection Contrast & Unobstructed Hero Clock (`ProgressCalendar.tsx`, `CalendarMonth.tsx`, `DayDetailPanel.tsx`, `HeroClock.tsx`)**
- Removed `"Today"` / `"TODAY · ACTIVE"` / `"SELECTED"` text pill clutter and fixed duplicated weekday/date headers in Day Inspector.
- Styled the selected date tile and mini-calendar date box with a distinct contrasting cobalt-indigo palette clearly differentiated from study heatmap tiles, and removed the floating `tap to change` overlay from `HeroClock` so the date remains completely clear.

## 25.2.0 — Landscape Split Calendar, Big Date Boxes, Rounded Calendar Hours & DD/MM/YYYY Consistency

**📅 Responsive Landscape Calendar & Unmistakable Active Selection (`ProgressCalendar.tsx`, `DayDetailPanel.tsx`, `CalendarMonth.tsx`, `index.css`)**
- **Tablet & Mobile Landscape Split Design:** Wide landscape viewports automatically switch Progress Calendar into a balanced 2-column split view (spacious calendar grid on the left, sticky editorial Day Inspector on the right), while preserving portrait orientation's single-column stacked layout.
- **Big Current Date Boxes & Rounded Study Durations:** Enlarged calendar day tiles and current-month numerals, with clean rounded-hour badges (`3h`, `4h`, `<30m` exact) inside grid cells (`formatCalendarRoundedHours`) while keeping exact `h m` durations in weekly rows, summary tiles, and day logs.
- **Clear Selected vs. Today State:** Active selection (defaulting to Today and updating on any manual tap) now uses a solid high-contrast `primary` fill with halo ring, active bar, `TODAY` micro-tag, and an editorial Day Hero header inside `DayDetailPanel`.

**🇮🇳 Universal `DD/MM/YYYY` Date Format (`utils.ts`, `packages/components/ui/input.tsx`, `ProgressCalendar.tsx`, `DailyStudyHub.tsx`, `AllSessionsManager.tsx`, `ProgressCard.tsx`, `ReminderPopup.tsx`)**
- Fixed the amputated `Best day` label (`13 / 12 /` missing year) so it always displays full `DD/MM/YYYY` (`13/12/2026`), formatted `formatDate()` cleanly without breakable spaces, normalized remaining day-first `en-GB` readouts, and rendered `<Input type="date" />` pickers cleanly in `DD/MM/YYYY` format across locales.

## 25.1.0 — Data Integrity, Calendar Parity, Timezone Safety & Chart Clarity

**📅 Progress Calendar Precision & Unambiguous Labels (`ProgressCalendar.tsx`, `utils.ts`)**
- **No more silent 59-minute truncation:** Calendar day cells now display compact `h m` durations (`1h30`, `1h45`, `2h`) via `formatCompactCalendarMinutes` instead of flooring hours with `Math.floor(mins / 60)`.
- **Weekly vs. Monthly reconciliation:** Weekly summary rows (`W1`–`W5`) count strictly current-month days (and active range filter bounds) so week rows reconcile directly with the month `Study` total tile.
- **Clear filter link & subject labels:** Renamed the calendar period link badge/toggle from `Synced` (`Analytics Sync`) to `Filter linked` (`Calendar Period Link`) so it never conflicts with the header Cloud Sync indicator, and fixed empty/full subject count formatting.

**🕒 Timezone-Safe Date Math, Readable Charts & Safe-Area Polish (`CalendarAnalysis.tsx`, `ChartsView.tsx`, `Dashboard.tsx`, `App.tsx`, `ChartsGraphs.tsx`, `index.css`)**
- **Zero UTC midnight off-by-one drift:** Replaced raw `new Date('YYYY-MM-DD').getTime()` comparisons across `CalendarAnalysis`, `ProgressCalendar`, `ChartsView`, `Dashboard`, and exam countdown math with calendar-exact `diffCalendarDays` and local-noon dates.
- **Cleaner Chart Legends & Labels:** Widened `SubjectComparisonBarChart` Y-axis labels to prevent short-name clipping, formatted Hours tooltips with `formatStudyHours`, and added a matching color-coded legend beneath the Difficulty Donut chart.
- **Bottom-Nav Safe-Area Clearance:** Updated `.udv-float-nav` bottom positioning to clear `env(safe-area-inset-bottom)` reliably on gesture-nav Android devices.

**🧪 Tests:** Added `tests/auditIntegrity.test.mjs` covering `formatCompactCalendarMinutes`, `diffCalendarDays`, calendar weekly reconciliation, UTC date-math guards, chart legends, and safe-area regressions.

## 25.0.0 — Live 1×1 Home-Screen Photo App Icon Widget

**🖼️ Badge-Free 1×1 Home-Screen Photo App Icon (`WidgetPhotoProvider.java`, `rj_widget_photo_icon.xml`, `rj_photo_widget_info.xml`, `AppIconPanel.tsx`, `MainActivity.java`)**
- **Instant Home-Screen Placement on Gallery Upload:** Uploading a custom photo in **Settings → App Icon & Appearance** (`Save & Use Icon` or tapping `My Photo`) now automatically updates the header, recent-apps task card, splash screen, timer notifications, and launches the native Android prompt to place a **badge-free 1×1 Photo App Icon** directly on your Home screen.
- **Live Auto-Updates Without Re-Pinning:** Any future gallery photo change or icon style switch updates every placed 1×1 Home-Screen Photo App Icon immediately in place (`WidgetPhotoProvider.updateAllAsync`), with crisp rounded-squircle framing and zero corner shortcut badge.
- **🧪 Tests:** extended `tests/duration-and-notif.test.mjs` and `scripts/check-widget-layouts.mjs` checks verifying `rj_widget_photo_icon.xml` RemoteViews safety, manifest provider registration, and native bridge hooks.

## 23.9.0 — Marquee/Swipe Long Title Motion & Streamlined Duration Input

**✨ Full Long-Title Visibility (`OverflowText.tsx`, `textMotion.ts`, `TextLayoutSettings.tsx`)**
- **Never cut off long topic, session, or header titles:** added GPU-accelerated `<OverflowText>` across the Daily Study Log (`StudyTimeSection`), Top Header, Global Search, Study Timer banner, Unit Time sheet, and Add Study Time topic picker.
- **Auto Slide & Manual Swipe:** overflowing single-line titles smoothly glide right-to-left (and pause/scrub interactively when swiped horizontally by touch).
- **Synchronized Settings:** added **Long title & name motion** (`Auto Slide`, `Manual Swipe`, `Static` + `Slow` / `Balanced` / `Fast` speed and live preview) under **Settings → Text Size, Motion & Layout**.

**⏱️ Streamlined Duration Input (`DurationPicker.tsx`, `SessionEditSheet.tsx`)**
- Removed the redundant `✏️ Custom` chip row and the duplicate `= ... min` line underneath the numeric duration input; tap the center duration clock directly to type minutes, while the bottom confirmation CTA reflects the exact formatted total live (including `Update … Session` in `SessionEditSheet`).

**🧪 Tests:** updated `tests/duration-and-notif.test.mjs` and `tests/smoke/duration-icon.test.tsx` covering `textMotion` snapshot stability, removal of `Custom` / `= ... min` clutter, and instant duration typing flow.

## 23.8.0 — Redesigned Single-Logo Timer Notification, Custom Gallery App Icon & Instant Minute Input

**🔔 Ultra-Premium Live Timer Notification & Single User Icon (`NativeNotifier.java`, `rj_notif_collapsed.xml`, `rj_notif_expanded.xml`, `MainActivity.java`)**
- **Eliminated duplicate logos:** removed the redundant inner `rj_icon` next to the timer clock so only the single app icon appears on timer notifications across HyperOS/MIUI and Stock Android, while tinting the notification header silhouette and accent dynamically from your chosen icon preset (`rj_glyph_*_mono` + `icon_bg`).
- **Editorial Live-Activity redesign:** spacious tabular `34sp` hero clock, pill status chip (`RUNNING` / `PAUSED`), rounded frosted topic card, smooth emerald-to-blue gradient countdown progress capsule, clean tactile action pills (`Pause` / `Stop & Save` / `Notes`), minimalist 3-column telemetry strip (`Started` / `Duration` / `Mode`), and compact quick shortcuts (`Report` · `History` · `Settings`).

**🖼️ Custom Gallery App Icon — First-Class Everywhere (`appIcon.ts`, `AppIconPanel.tsx`, `TopHeader.tsx`, `WidgetLivePreview.tsx`, `MainActivity.java`)**
- **Gallery slot inside the Icon Gallery grid:** uploading your own photo now saves a reusable **My Photo** tile right inside the main App Icon grid (with active selection ring and checkmark) alongside the built-in designs and a dedicated **+ Gallery** tile.
- **Broad photo support & instant everywhere:** supports photos up to 12 MB (`accept="image/*"` with `<img>` decoding fallback), updates the header logo, recent-apps task card, launch color, and Widget Studio live preview automatically, and adds an optional **Add photo icon to Home screen** shortcut pin on Android 8+.

**⏱️ Instant Minute Entry — Zero `Set` Button (`DurationPicker.tsx`, `FocusTimer.tsx`, `useGlobalTimer.ts`)**
- **Live auto-sync as you type:** removed the `Set` button across Topic Study Time, Revision Time, Unit Time, Add Study Time, Session Editor, and Focus Countdown — typing `30` or `90` updates the duration and `+ Add … study time` button live on every keystroke.
- **Automatic human-friendly readout:** automatically converts minutes live as you type (`30` → `30 min`, `60` → `1 h`, `70` → `1 h 10 min`, `90` → `1 h 30 min`).

**🧪 Tests:** added `tests/duration-and-notif.test.mjs` and `tests/smoke/duration-icon.test.tsx` verifying live minute conversion without a `Set` button, gallery icon selection & header display, notification RemoteViews view-allowlist safety, and zero duplicate notification icon bindings.

## 23.7.0 — Unit Mastery Engine, R1–R4 Revision Tracking, Smart Redirect & Smoother Motion

**🔁 Unified Unit Study + R1–R4 Revision Mastery (`unitStats.ts`, `UnitMasteryBar.tsx`)**
- **Divided Study + Revision pipeline across every unit view:** replaced isolated single-pass bars with a shared, dual-track progress engine across the **Unit Hero Dashboard** (`UnitDetailView`), **Subject Unit Cards** (`UnitSection`), **Flat Unit Cards** (`UnitListView`), and **Subject Overview Matrix** (`SubjectOverview`).
- **Live R1–R4 unit percentages & instant filters:** every unit now tracks `R1` through `R4` completion and in-progress percentages alongside first-pass `Done / Active / Left` segments. Inside `UnitDetailView`, tap any `R1–R4` stage capsule to filter topics still needing that revision round or use one-tap **Mark Remaining Rk** (with Undo support), while topic rows display inline `R1✓` / `R2…` badges and matrix squares render 4-round revision micro-bars.

**📅 Minimalist Start → End Date Span & Duration (`unitStats.ts`)**
- **Canonical calendar spans:** every unit now computes its earliest start date, latest study date, and inclusive total day span across topic completions, timed entries, unit logs, and `R1–R4` revision sessions — displayed cleanly as `06/10/2026 (1d)` or `03/10 → 06/10 (4d)` across unit cards, matrix rows, and the unit hero header.

**🧭 Non-Destructive Search Redirect & Consistent Back-to-Unit Navigation (`UnitDetailView.tsx`, `SyllabusTracker.tsx`, `App.tsx`, `GlobalSearch.tsx`, `SubjectCard.tsx`)**
- **Show all topics on search redirect:** opening a unit or matched topic from Global Search or inline Subject Search no longer traps you inside a filtered 1-topic list — all unit topics remain visible, the matching folder/submodule opens automatically, matched terms glow via `<HighlightText />`, and the view smoothly centers and highlights the target topic (with an optional one-tap **Filter only** pill).
- **Consistent Back-to-Unit across the entire app:** pressing Back or closing `TopicDetailSheet` opened from **Search**, **Stats Calendar / Daily Progress**, **Dashboard**, **Revision Panel**, **Timer/Widgets**, **Subject Matrix**, or **Unit List** now redirects reliably to **that topic's parent Unit page** focused on that topic instead of dropping back to the top-level screen.

**⚡ Smoothness & Motion Polish (`index.css`, `UnitMasteryBar.tsx`)**
- GPU-composited `translate3d` entrance keyframes and crisp `width` transitions keep unit scrolling, card expansion, and progress bar updates buttery smooth across all 44 themes.

**🧪 Tests:** added `tests/unitStats.test.mjs` covering `computeUnitDateSpan`, `formatUnitDateSpan`, `computeUnitMasteryStats` (`R1–R4` progression & segments), non-destructive search highlight behavior, and universal back-to-unit navigation contracts.

## 23.6.0 — Bulletproof Cloud Sync, Consistent Quotas & Direct Share to Claude / Gemini

**☁️ Bulletproof self-healing cloud sync & accurate quota display (`payloadCodec.mjs`, `remote.ts`, `syncEngine.ts`, `SyncCenter.tsx`)**
- **Root-cause fix for `corrupt_compressed_section: checksum mismatch`:** compressed section uploads now compute their `cyrb53` hash on the exact UTF-8 round-tripped JSON string so unpaired UTF-16 surrogates from sliced text or emojis never cause checksum drift between upload and decode.
- **Automatic self-healing for existing broken cloud rows:** when `decodeSectionEnvelope` sees a valid gzip + CRC32 + byte-length JSON section whose legacy hash drifted, it repairs the decode in memory instead of bricking sync and immediately queues that section for canonical re-upload. Genuinely corrupt/truncated remote rows are isolated into `corruptKeys` so normal sync and **Upload this device** never fail.
- **No more 12 MB vs 64 MB quota inconsistency:** server quotas (`maxSectionBytes`, `maxAccountBytes`, `maxSections`, `supportsChunks`) are now persisted in `SyncMeta`, updated in state even if a sync error occurs, and accurately reflect Supabase's configured limit (plus a clear banner if the older `12 MB / 4 MB` base schema is active).
- **Accurate compressed storage bars & persistent gzip badges:** **Cloud storage health** and per-section meters now measure actual compressed cloud bytes (`estimatedCloudBytes` / live `cloudBytes`) alongside raw device size instead of showing false red >100% bars on gzipped sections, and `compressedKeys` stays preserved across quiet fast-path polls.
- **Large-section reliability:** `.in()` chunk queries now batch cleanly in groups of 40, and gateway HTTP `413` responses shrink chunk targets automatically instead of failing.

**🤖 Personalized Full-Context AI Tutor + Direct Share to Claude & Gemini Apps (`AIChat.tsx`, `ShareToAiSheet.tsx`, `MainActivity.java`)**
- **Streamlined header & direct AI file share:** removed the embedded WebView switcher/browser sessions for Claude & Gemini and replaced it with a 1-tap **Share to AI** sheet that shares your redacted study digest (`.md` or `.json`) + starter prompt straight into the official **Claude** or **Gemini** app via Android `FileProvider` `ACTION_SEND` (with installed badges, system share sheet, quick-prompt selector, and one-tap **Copy prompt + data** / **Save file**).
- **Richer full-context In-App AI Tutor:** Smart Digest now includes topic & study-log notes by default (always redacted cleanly), 14-day pace/velocity, SRS due topic queue, recently completed topics, and best recent study day; the analytical tutor system prompt actively tailors recommendations using all attached context while enforcing strict zero-hallucination rules.

**📱 Full-screen distraction-free Android experience (`MainActivity.java`)**
- Continues hiding the system status bar (time, network, battery) with transient swipe-to-peek and cutout-safe layout so only RJ Tracker Pro fills the screen.

**🧪 Tests:** expanded `cloud-codec.test.mjs`, `sync-scale.test.tsx`, `aiPortal.test.mjs`, and `ai-portal.test.tsx` to cover surrogate compression round-trips, legacy mismatch auto-repair, corrupt remote recovery, persistent 64 MB quotas across quiet polls, full-context AI Tutor prompt grounding, and native FileProvider sharing to Claude & Gemini.

## 23.5.0 — AI Portal: Claude · Gemini · AI in App

**✨ One switcher for three AI engines (`src/components/AIChat.tsx`, `src/platform/aiPortal/`)**
- **AI Portal switcher:** compact pill right next to the API-key button (`Claude · Gemini · AI in App`) with status badges (`Key connected` / `Key missing` / `Signed in` / `Not signed in` / `Status unknown`), haptic tick, reduced-motion support, and kept-alive engine surfaces so switching engines (or tabs) never drops an active chat.
- **AI in App auto-context:** automatically attaches your live, redacted study digest to every request (with Anthropic ephemeral prompt caching support), adds a clickable **My study data** chip above the composer with tier selector, token estimate, freshness timer, raw preview, and per-chat toggle. Preserves the existing five-partner API-key manager, analytical-engine prompt, thinking, and ask-twice verification flow.
- **Quick-prompt chips across all engines:** *Plan my week · Weak topics · Revision schedule · NORCET readiness · Explain today's topics · Motivate me with my streak* (sends directly in AI in App; copies with toast in Claude/Gemini).

**📱 Native Android WebView portal (`android-res/java/AiPortalManager.java`, `MainActivity.java`)**
- **Isolated per-provider WebViews** created lazily, kept alive across switches, paused/resumed with the activity, evicted on low-memory pressure, and protected with strict security hardening (no `addJavascriptInterface`, mixed content blocked, file access disabled, safe browsing on, SSL errors cancelled, HTTPS domain allowlist, Chrome-like UA, SSO popup support).
- **One-shot smart attach:** tapping **Attach my data** generates a local-date-named file (`RJ-Tracker-Context-YYYY-MM-DD.md/.json`) in cache and arms `WebChromeClient.onShowFileChooser` for 60 seconds (one use, cancellable, auto-cleaned on start & after use).
- **Official-app share & browser fallbacks:** `ACTION_SEND` via `FileProvider` targeting `com.anthropic.claude` / `com.google.android.apps.bard` (with `<queries>` visibility and system-chooser fallback), Web Share / download + clipboard flow on PWA/web, offline card with retry backoff, and Google embedded sign-in block/loop banner (**Open in Chrome** + **Use app & share data**).
- **Per-provider sign-out:** expires only that provider's cookies and `WebStorage` origins so RJ Tracker Pro's own session stays untouched. Sign-in status checks cookie names only (never values).
- **Distraction-free Android status bar (`MainActivity.java`):** hides the phone's top status bar (clock, network, battery) with transient swipe-to-peek and cutout-safe edge-to-edge padding so only the app fills the screen.

**🔒 Redaction, consent & Settings → AI Tutor**
- **Single-source context builder:** reuses the app's canonical streak, unified study-minute, unit-progress, and R1–R4 revision calculations across **Smart Digest** (≤ 60 KB `.md`), **Compact** (≤ 15 KB `.md`), and **Full data** (`.json`, attachments excluded).
- **Mandatory redaction engine:** always strips passwords, auth/session tokens, Supabase keys, all AI API keys (including live runtime keys), emails, device IDs, and base64/file attachments.
- **Device-only consent & synced preferences:** first-use third-party consent sheet with preview (never backed up or synced), plus a searchable **AI Tutor** settings group (default engine, context tier, optional toggles, reset consent, per-provider sign-out).

**🧪 Tests:** added `aiPortal.test.mjs` (context tiers, byte caps, local dates, secret redaction fixtures, allowlist, settings migration, caching headers) and `ai-portal.test.tsx` (switcher persistence, consent gate, data chip preview/toggle, attach arm/expire lifecycle, quick prompts).

## 23.4.0 — Smooth & Stable: far less background work, a header that never overlaps, a loading screen you can see

**⚡ The lag: background sync no longer freezes the screen**
- **Root cause (`syncEngine.ts`, `sections.ts`, `merge3.ts`):** every background check (after each edit, every 45 s, on every return to the app) parsed ~3 MB of your data, built several multi-MB strings to compare it, and hashed it about six times — on the main thread. On a phone that is hundreds of milliseconds of frozen taps and scrolling, plus several temporary multi-MB copies in memory (a likely cause of the crashes).
- **Quiet fast path:** if the cloud has nothing new and this device has no unsynced edit, the check now does almost nothing (verified by a test: no big section is parsed or rewritten, nothing uploaded).
- **Remembered fingerprints:** a section is parsed and hashed only when its stored text actually changed; the “anything to upload?” check after every edit is now a plain text comparison.
- **Allocation-free comparison:** `deepEqual` compares structure directly instead of building two huge strings. Fuzz-tested against the old behaviour on 40,000 random pairs (identical results).
- **Lean full sync:** each section is hashed at most once per sync, and the second full re-read of all data after the network round-trip is gone.
- **Self-heal check is no longer a full parse (`subjectStore.ts`):** the “is the tracker still there?” safety check added in 23.3.2 ran before every sync and every pending-change check and parsed the whole ~3 MB tracker each time; unchanged text is now accepted without re-parsing.
- **Calm start-up:** the first sync waits for the first idle moment after the screen is up; the automatic backup waits 60 s after launch, runs only when idle, and never while the app is in the background.

**✨ Status & polish**
- **Header never overlaps again (`ConnectionStatusPill.tsx`, `TopHeader.tsx`):** on a phone the “SYNCING” pill was drawn on top of the app name. The status is now a compact 36 px circle below 430 px (colour + animated ring / check carry the state; the label appears where there is room) and the header buttons size down slightly on narrow screens.
- **No more flicker:** routine background checks (the 45 s poll, returning to the app) no longer flash “Syncing” for a few milliseconds; the state shows only if a check takes noticeable time.
- **Loading looks like loading:** the Home placeholder was ~2 % contrast, so a loading screen looked blank/broken. It is now clearly visible, and the Home screen starts loading the moment the app opens (in parallel with the splash and data load) instead of afterwards.

**🧪 Tests:** `sync-perf.test.mjs` (4), `header-layout.test.mjs` (3) and two new idle-sync end-to-end tests.

## 23.3.2 — Critical Data-Safety Fixes (Never Wipe Study Data, Auto-Heal Missing `nursing-tracker-v6`)

**🛡️ Prevents two-device empty overwrites & silently missing syllabus keys**
- **Protected core study sections (`mergeSections.ts`, `syncEngine.ts`):** `nursing-tracker-v6` and `nursing-dbsessions-v1` can no longer be silently deleted wholesale during a background merge when another device omits them, sends an empty startup default (`subjects: []`), or sends an undecoded codec envelope — the populated copy always survives and logs a conflict. Individual deleted topics/subjects/sessions inside the section still sync normally.
- **Empty-wipe guard on manual transfers (`syncEngine.ts`):** Blocks **"Upload this device"** from wiping a populated cloud copy when this device has `0` subjects, and blocks **"Download the cloud copy"** from wiping populated local data when the cloud copy has `0` subjects.
- **Automatic shard self-healing (`subjectStore.ts`, `syncEngine.ts`):** Adds `rebuildMonolithicFromShards()` and calls it on mount, during `flushPendingWrites()`, before `syncNow()`, and inside `Cloud storage health` so if `nursing-tracker-v6` is ever missing while `rj-subject-v1:*` shards hold subjects, it is rebuilt immediately (never showing `3.0 KB` alongside live subjects again).
- **Version indicator (`SyncCenter.tsx`):** Shows `App version` under **Connection** so both devices can be verified side-by-side.

**🧪 Tests:** added regression tests for shard self-healing (`storage-recovery.test.mjs`), protected study-section merges (`sync-merge.test.mjs`), and empty-wipe guards (`sync-scale.test.tsx`).

## 23.3.1 — Fix `57014` Statement Timeout on Multi-MB Syncs (10× Smaller Pushes & Faster Postgres)

**⚡ Fixes "The cloud database took too long to answer"**
- **Always compress sections over 750 KB (`payloadCodec.mjs`):** Previously, raising the server limit to 16 MB also raised the client's plain-JSON threshold to 14 MB, sending a ~5.85 MB syllabus uncompressed in one RPC and hitting Supabase Free-tier's 8 s `statement_timeout`. Now any section over `750 KB` automatically compresses with `fflate` gzip (~8–12× smaller, staying ~400–600 KB on the wire and in Postgres), while smaller sections remain plain JSON. Incompressible sections skip gzip when it wouldn't help and still fit safely on the server.
- **One chunk per RPC (`syncEngine.ts`):** When a payload splits into multiple `.__c.<i>` chunks, each chunk now uploads in its own ~1 MB RPC instead of bundling all chunks into one multi-MB request, with automatic rollback if any chunk is rejected.
- **Faster Postgres RPCs (`supabase/migrations/20261221_sync_fast_and_lean.sql`, `schema.sql`):** Removes duplicate `val::text` serialization inside `sync_push`, reuses cached `sum(bytes)` in `_sync_add_revision` instead of re-serializing the full snapshot to text, and sets a 30 s `statement_timeout` on `sync_pull`, `sync_push`, and `sync_restore`.
- **Auto-expanded diagnostics (`SyncCenter.tsx`):** Automatically opens **Cloud storage health** when a timeout or size error occurs so the heaviest sections and image optimizer are immediately visible.

**🧪 Tests:** added regression tests for `MAX_PLAIN_JSON_BYTES` compression on 16 MB servers (`cloud-codec.test.mjs`) and one-chunk-per-RPC uploads (`sync-scale.test.tsx`).

## 23.3.0 — Cloud Sync Scale, `section_too_large` Immunity, Media Optimizer & Diagnostics

**☁️ Eliminates `section_too_large` & scales cloud sync seamlessly**
- **Automatic transparent compression & 2-phase chunking (`payloadCodec.mjs`, `remote.ts`, `syncEngine.ts`):** Sections within the server's safe plain-JSON limit stay plain JSON for full backward compatibility. Sections that exceed the limit (or are rejected with `section_too_large` / HTTP `413`) automatically compress via `fflate` gzip (`gzip-b64-v1`, typically 8–12× smaller — turning a 4.5 MB `nursing-tracker-v6` into ~400 KB) and, if even compressed data exceeds the safe chunk threshold, upload in safe 2-phase chunks (`<key>.__c.<i>`) before updating the manifest. Checksum-verified decoding runs transparently on pull, `409` conflict retry, revision restore, and cloud backup export, and sections automatically self-heal back to plain JSON once safely under limit.
- **Device-only attachment payloads never bloat sync (`payloadCodec.mjs`, `syncEngine.ts`, `TopicAttachments.tsx`):** Inline `data:` URLs inside `topic.attachments` are kept strictly on the device (metadata still syncs so other devices show `"Stored on another device"` cleanly instead of broken links), preventing multi-MB PDFs/images from ever breaking `nursing-tracker-v6`.
- **Upgraded Supabase schema & idempotent migration (`supabase/migrations/20261220_sync_scale_and_safety.sql`, `supabase/schema.sql`):** Raises limits (`max_section` 4 MB → 16 MB, `max_account` 12 MB → 64 MB, `max_count` 40 → 200), fixes the quota double-counting bug when updating existing sections, adds cached `bytes` columns on `sync_sections` and `sync_revisions` for instant polls and revision lists, caps per-account revision history at 48 MB (keeping at least the 3 newest snapshots), and returns live `limits` + `bytes`/`limit` rejection metadata. Works immediately even before the SQL migration is run.

**🛡️ 360° sync engine & storage reliability fixes**
- **Non-looping partial rejection handling (`syncEngine.ts`, `sections.ts`):** Accepted sections still commit their server `version` and hashes even if another section is rejected, while a fingerprint circuit breaker stops 45 s background polls from repeatedly uploading unchanged oversized sections.
- **Race, timeout & conflict fixes (`http.ts`, `syncEngine.ts`, `subjectStore.ts`, `cloudExport.ts`, `CloudGate.tsx`, `CloudDataManager.tsx`):** Checks abort/timeout before `status === 0` so timeouts are never misreported as offline; maps HTTP `413` (`payload_too_large`), Postgres `57014` (`statement timeout`, retryable), and `54000` (`section_too_large`); deletes removed sections properly during `409` conflict retries; guards `restoreRevision` and `wipeCloudCopy` against concurrent syncs; adds a `v6Hash` check in `subjectStore.ts` to detect same-length/same-timestamp cloud merges; flushes pending writes before `compareDeviceWithCloud`; keeps `pendingKeys` honest during settle syncs; fixes `"Decide later"` in `CloudGate.tsx`; and updates `CloudDataManager.tsx` to sum all synced sections and notify/rehydrate on clear.
- **Lighter media uploads (`files.ts`, `upload.ts`, `AddSubjectSheet.tsx`, `CreateFolderSheet.tsx`, `ExamCountdown.tsx`, `ReminderForm.tsx`, `QuotesManager.tsx`):** Compresses synced media uploads cleanly (especially data-URL fallbacks when no service worker controller is active), aligns `AddSubjectSheet` validation message (`5 MB`), and adds 5 MB guards to reminder and quote uploads.

**✨ Cloud Sync Center diagnostics & one-tap recovery (`SyncCenter.tsx`, `StatusStrip.tsx`, `mediaOptimizer.ts`)**
- **Cloud storage health meter:** Expandable per-section breakdown with live quota bars, `gzip` indicator, heaviest subjects list, and accurate Supabase security details (`TLS/HTTPS · Supabase Auth · per-user Row-Level Security`).
- **Actionable rejection recovery card:** Shows exact section size vs limit, embedded image/attachment breakdown, one-tap **Optimize images & sync** (takes a safety copy first; shrinks only oversized `>120 KB` inline images), and **Compress & sync now**. Clearer status summary in `StatusStrip` (no longer truncating `(section_too_large)`).

**🧪 Tests:** new `cloud-codec.test.mjs` (9 tests) and `sync-scale.test.tsx` (6 real-engine tests against a strict 4 MB/12 MB/40-section Postgres-like server).

## 23.2.0 — Silent Background Sync (no more restarts), Faster Server & Safer Sign-in

**🔄 Cloud data now arrives in the background — the app never restarts**
- **Live refresh instead of reload (`changeBus.ts`, `syncEngine.ts`, `useLocalStorage.ts`, `subjectStore.ts`, `CloudGate.tsx`):** When the internet returns and the cloud copy has new data, it is merged and swapped into the running app in place. The old code reloaded the whole page whenever anything changed, which threw you out of the unit, chat or sheet you were in and made the app start from scratch. Now the screen, open sheets, scroll position and signed-in session all stay exactly as they are; only the new data appears. A quiet “☁️ Updated from your other device” confirmation shows at most once every 20 s, and only for study data.
- **Nothing you type is lost (`syncEngine.ts`):** an edit made in the very instant the merge lands — even one React had queued but not yet drawn — is merged into the new data and uploaded by a follow-up sync. Swapping cloud data in is never treated as your own edit, so nothing is re-saved or echoed back.
- **Every screen follows (`useRehydrated.ts`):** to-dos, excluded subjects, calendar notes and preferences, clock style, ticker choices, profile photo/cover, themes & skins, widget customisation and reminder/nightly times all update live. Restore points and “download cloud copy” are instant too — no more “reloading…”.
- **Self-healing retry (`syncEngine.ts`):** if the server is slow or briefly unreachable, the sync retries quietly after 4 s → 10 s → 30 s → 60 s instead of waiting for the next 45 s poll.

**⚡ Faster server (`supabase/migrations/20261219_sync_push_fast_path.sql`, `schema.sql`)**
- After every successful upload the server rebuilt your entire data (~3.5 MB, ≈ 590 ms of database time) only to keep its small metadata. It now reads the metadata directly (≈ 1 ms). Same API, so older app versions keep working. Already applied to the live project.

**🛡️ Safer**
- **Reconnecting can no longer sign you out (`authStore.ts`):** the “is this device still in my device list?” check signs out only on a clean answer, never when the lookup itself failed or timed out right after the connection returned.
- **Restoring a safety copy no longer deletes unrelated sections (`syncEngine.ts`):** it used to clear every section that was not part of the copy.

**🧪 Tests:** new `live-rehydrate.test.mjs` (8) and `live-sync.test.tsx` (3, real engine + real storage hook, including the typed-during-merge race).

## 23.1.0 — AntiGem 44-Theme Interactive Suite, 18 Scenic Wallpapers & Custom Studio

**🎨 Complete AntiGem Theme & Wallpaper Engine**
- **44 Built-In Themes & 3-Way Color Mode (`antigemThemes.mjs`, `antigemThemeStore.ts`, `useTheme.ts`):** Ported all 44 AntiGem palettes (15 Light + 29 Dark including Porcelain, Discord, Nord, Dracula, Midnight Aurora, Mountain Mist, Starry Night, Nebula, Ocean Dusk, Firefly Forest, Neon Skyline, Winter Night, and more), Auto (System) / Light / Dark switcher with independent Light & Dark selections, auto WCAG 2.1 contrast enforcement across all card/diff/state/glass tokens, native status & navigation bar coloring (`RJNative.setBars`), and automatic migration of existing `nursing-settings-v2` and `rj_app_skin_v1` choices.
- **18 Interactive Scenic Wallpapers & Custom Photo Engine (`scenicArt.ts`, `wallpaperStore.ts`, `WallpaperBackdrop.tsx`):** Added Canvas 2D procedural scenic worlds with gentle ambient motion & parallax that pause automatically in Smooth (`perf-lite`) mode, while scrolling (`rj-scrolling`), in background tabs, or under reduced-motion preference, alongside IndexedDB compressed `My picture` wallpapers with contrast-enforced Fade slider and Soften blur switch.
- **Searchable Gallery, Floating Quick Switcher & Custom JSON Studio (`ThemeGallery.tsx`, `ThemeCard.tsx`, `ThemeQuickPanel.tsx`, `TopHeader.tsx`):** Live miniature theme preview cards, search & category filters (`All`, `Scenic`, `Custom`), floating `ThemeQuickPanel` reachable straight from the top header theme button, auto-change on launch option, visual Custom Theme creator/remixer with real-time WCAG readability check, and AntiGem JSON import/export.

## 23.0.1 — Restore Classic Tablet Bottom-Center Action Bar & Unified Single-Column Layout

**📱 Tablet Layout Parity**
- **Bottom-Center Navigation Bar on All Screens (`BottomNav.tsx`, `App.tsx`):** Removed the desktop/tablet left sidebar and `lg:hidden` gate so tablets keep the exact full-width layout and centered bottom floating navigation bar (`Home`, `Syllabus`, `Stats`, `Review`, `Profile`).
- **Bottom-Right Floating Study Dock (`StudyDock.tsx`, `InstallBanner.tsx`):** Kept the Study Dock positioned cleanly in the bottom-right corner above the bottom-center navigation bar on tablets (`sm:bottom-24 sm:right-6`), with zero overlap across portrait and landscape tablet viewports.
- **Full-Width Card Flow (`Dashboard.tsx`, `SyllabusTracker.tsx`):** Restored the classic stacked single-column layout for Home cards (`ExamShelf`, `DeadlinePlanner`, `TodaysFocus`, `AIStudyPlan`, `WhatToStudyNext`) and Syllabus folders/subjects on tablets while retaining all `v23.0.0` performance, contrast, accessibility, and recovery upgrades.

## 23.0.0 — Performance, Data-Safety, Contrast & Release Engineering Hardening

**🚀 Performance & Storage Architecture**
- **Sharded Per-Subject Storage (`subjectStore.ts`):** Incremental per-subject slices (`rj-subject-v1:<id>` + `rj-tracker-meta-v1`) serialize only modified subjects on topic edits and lazily materialize `nursing-tracker-v6` on idle/flush, reducing write stalls on large syllabi.
- **Lazy Vendor & Modal Splitting (`vite.config.ts`, `SyllabusTracker.tsx`, `ChartsGraphs.tsx`, `ProfilePage.tsx`):** Dynamically loaded `@supabase/supabase-js` only for signed-in sessions, split vendor chunks (`react-vendor`, `motion`, `charts`, `markdown-editor`, `markdown`, `supabase`, `icons`), lazy-loaded heavy modals/analytics/charts, and skipped idle background prefetch on constrained/low-memory devices (`rj-perf-lite`).
- **Progressive List Rendering (`UnitSection.tsx`, `UnitDetailView.tsx`, `RevisionPanel.tsx`):** Rendered long flat topic & review lists in 30-item incremental batches via `IntersectionObserver` and applied `cv-auto` off-screen containment to dashboard, stats, and syllabus cards.

**🛡️ Data Safety, Sync & Privacy**
- **IndexedDB Recovery Guard (`storage.ts`, `crashRecovery.ts`, `ErrorBoundary.tsx`):** Prevented partial/failed IndexedDB reads from overwriting healthy `localStorage` data, surfacing an explicit recovery lock & snapshot restoration flow (`pickRecoverySnapshot` preferring newest pre-today snapshot).
- **Revision History Retention (`supabase/schema.sql`):** Updated `_sync_add_revision` to retain the 5 latest revisions alongside the newest revision per UTC day across the trailing 14 days.
- **Device-Only Attachments & Strict Secrets (`attachments.ts`, `TopicAttachments.tsx`, `SyncCenter.tsx`, `aiProviders.mjs`, `csp.mjs`):** Marked uploaded attachments as device-only across attachment and sync panels, kept Gemini API keys exclusively in the `x-goog-api-key` header, and tightened `img-src` CSP (`'self' data: blob:`).

**🎨 Accessibility, Layout & Contrast**
- **WCAG Text Contrast & Typography (`index.css`, `useTheme.ts`, `Dashboard`, `Syllabus`, `Charts`, `RevisionPanel`):** Upgraded light, dark, AMOLED, Ancient, Glass, and Bitchord token contrast, synced `.dark` root class across all dark skins, raised miniature text floors, removed nested interactive elements inside cards/links, and added missing button `aria-label`s.
- **Unified Navigation & Floating Dock (`StudyDock.tsx`, `SideNav.tsx`, `Dashboard.tsx`, `goalTargets.ts`, `brandConfig.ts`):** Consolidated floating action buttons into `StudyDock`, queued onboarding/install/milestone overlays cleanly behind tours, wired responsive desktop/tablet `<SideNav>`, unified the `150` monthly topic target across Home & Stats, and standardized branding to `RJ Tracker` / `RJ Tracker Pro`.

**⚙️ CI/CD & Repository Cleanup**
- **Signed Release Verification (`android.yml`, `deploy.yml`, `ci.yml`):** Enforced signing secret verification (`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`), added `ci.yml` (`lint`, `typecheck`, `test`, `test:smoke`, `check:widgets`, CSP build), updated `release-notes.mjs`, and removed unused files (`server/`, Docker configs, legacy components).

## 22.15.0 — Global Word Search Highlighting, Right-Corner Swipable Toasts, Progress Range Graphs & Unified Widget Typography

**🔍 App-Wide Search, Yellow Word Highlights & Sub-Section Auto-Scroll**
- **Entire App & Settings Search (`GlobalSearch`, `SettingsHub`, `settingsSearchCatalog.ts`, `domHighlight.ts`):** Added scope filter pills (`All`, `Topics`, `Notes`, `Units`, `Settings`, `Logs`) to Global Search, unified settings search metadata across app and settings (including icon designs & launch screen), and upgraded matched-word highlights everywhere to high-contrast yellow markers (`#FDE047` light / warm gold dark).
- **Auto-Scroll & Sub-Section Expansion (`TopicDetailSheet`, `UnitDetailView`, `SettingsHub`):** Tapping any search match automatically expands the target unit/module/note/setting accordion, scrolls smoothly dead-center onto the matched word inside that screen or sub-section, and illuminates every occurrence in yellow.

**🔔 Right-Corner Toast Close & Left/Right Swipe Dismissal**
- **Sonner & Custom Notification Banners (`sonner.tsx`, `NotificationContainer.tsx`, `index.css`):** Shifted the toast close `[×]` button from the top-left corner to the top-right corner with clean spacing across both apps and enabled smooth left & right horizontal swipe-to-dismiss on popup notifications and status toasts.

**📊 Progress & Goals Shelf Graph Option Across All Ranges**
- **Interactive Range Graph (`ProgressCard.tsx`):** Added an explicit **Graph** toggle alongside the Share button inside the Progress & Goals Shelf (`Today`, `Yesterday`, `1 week`, `30 days`, `Custom`, `Complete`), supporting both **Bar** and **Trend Line/Area** charts plus **Study Time / Topics** switching for every range including single-day breakdowns.

**🔤 Unified Home-Screen Widget Typography**
- **Identical Cross-App Widget Fonts (`rj_widget_*.xml`, `WidgetRenderer.java`, `WidgetLivePreview.tsx`):** Unified `android:fontFamily="sans-serif-medium"` / `"sans-serif"`, tabular numerals (`android:fontFeatureSettings="tnum"`), and sans-serif preview typography across widgets to match `RJ QUIZ PRO`.

## 22.14.0 — The launch screen now follows your icon automatically

**✨ Changed**
- **Pick a home-screen design or set your own picture and the launch screen changes with it** — nothing else to do.
  - The app's loading splash now takes the icon's own colour, shows the icon itself, and switches to dark text on light colours.
  - The in-app loading screen shows your icon instead of a generic one.
  - **Android 13+:** the system splash (the very first screen, drawn before the app starts) switches to the matching style from the next cold start. A built-in design gets its exact look; a gallery picture gets the colour closest to the picture's edge.
- Icons you saved with an earlier version get their launch-screen colour measured automatically on the first start.
- The settings card is now **App Icon & Launch Screen** (it still said “Custom App Icon — upload your own icon”, which suggested a picture could replace the home-screen icon).

**ℹ️ Good to know**
- A picture from your gallery is used **inside the app** (header, loading screens, notifications, widgets, recent apps). Android cannot turn a picture chosen later into the home-screen icon — only designs built into the app can be — and the very first Android screen cannot show a picture either (it is fixed when the app is built).
- Android 12 and older keep the default first screen; everything the app draws itself still follows your icon.

**🔧 Under the hood**
- New `setSplashStyle` bridge → `SplashScreen.setSplashScreenTheme()`; the build now also generates colour-only launch styles for every design colour plus a few neutrals, and a keep-list so Android's resource shrinker cannot remove styles that are looked up by name.
- New tests cover the style naming contract between the app, the build and the Java side, the colour-matching rules, and the boot-splash palette script.

## 22.13.0 — Change the real app icon: a gallery of 14 home-screen icons, no reinstall

**✨ New**
- **Home-screen icon gallery (Settings → App icon).** Pick Classic, Midnight, Forest, Ocean, Royal, Rose, Gold, Paper, Pulse, Vital, Nurse, Steth, Library or Tracker and the **actual app icon on your home screen and in the app drawer changes** — no new APK, no extra shortcut. It works the way Niagram and ReVanced's branding patches do: every design is built into the app as its own launcher entry and the app switches which one is active. Designs are Android adaptive icons (they follow your launcher's shape) and include a monochrome layer for Android 13+ themed icons.
- The chosen design is also used **inside the app** — header, browser tab / installed-app icon, recent-apps card, timer notification and widgets' “App logo” — so everything always matches. The launch screen takes the icon's colours too.
- Your own picture is still available (“Or use your own picture”) for use inside the app.

**ℹ️ Good to know**
- Android only allows an installed app's launcher icon to be one of the icons shipped inside it, so a brand-new picture can never become the launcher icon without a new build; that is why the gallery exists.
- After a change your launcher may need a few seconds to refresh. Some launchers drop the icon from the home screen when the app's launcher entry changes (this update included): if that happens, add RJ Tracker again from the app drawer once.

**🔧 Under the hood**
- New build step (`scripts/launcher-icons.mjs`) generates the adaptive icons and launcher entries from one file, `src/platform/launcherIcons.json`, which the in-app picker also reads. The build fails if the manifest does not end up with exactly one enabled launcher entry. New tests guard against removing a shipped design, which would leave the app without a launcher icon.

## 22.12.0 — One universal app icon: no extra home-screen shortcut

**✨ Changed**
- **Changing the app icon now updates ONE universal icon.** Your picture is applied at once to the app header, browser tab / installed-app (PWA) icon, the recent-apps card, the running-timer notification and the widgets' “App logo” header. The app **no longer creates a second home-screen shortcut** with a different picture next to the real app icon: the “Add custom icon to home screen” button and the automatic “Add to home screen” prompt after saving are gone.
- Widgets whose header is set to **App logo** now show your picture (previously always the built-in logo), and refresh the moment you change or restore the icon.
- The picture is re-sent to Android on every start; it is now rewritten (and the notification / widgets refreshed) only when it really changed.

**🧹 Clean-up**
- The extra shortcut created by earlier versions is **retired once** after updating: it turns into a greyed-out icon with a message — long-press it and choose **Remove** to be left with the single app icon.

**ℹ️ Android limit**
- Android fixes the app-drawer (launcher) icon when the APK is installed, and no app can replace it with a picture chosen later. That one icon only changes with a new app version; everything the app itself draws follows your picture.

## 22.11.0 — Widgets that fit any size: no cut text, progress bar always visible, Subject widget fills its space

**🛠️ Fixes**
- **Text cut with “…” on smaller widgets** (“RJ TRA…”, “TODAY'S S…”, “0 / 3 T…”, “31% Sylla…”) and a **progress bar that disappeared** when a widget was resized down. Widgets now measure the real text on your phone (its font, your font-size setting) and pick what fits: shorter wording (“0 / 3 Topics” → “0 / 3”, “TODAY'S STUDY” → “TODAY”, a shorter footer), the title steps aside before anything is cut, and the **progress bar is kept at every size** — text shrinks and loses its optional parts first.
- **Subject widget left big empty areas** around a single subject. One subject now gets a large card (big logo, full name on two lines, stats and last topic); several subjects use compact rows (logo + name + bar) that fill the whole widget; very narrow widgets move the percentage into the info line so the name keeps its room; “+N more” only appears when there is space.
- Main widget: spare height now goes into a larger headline number instead of empty gaps; labels line up on one baseline.
- Widget bitmaps are pixel-exact, so a different screen-density setting can no longer stretch or overflow them; layouts also keep a small safety margin for launchers that round widget sizes.
- Exam and Focus widgets use the same fitting (countdown chip, date, pace line, status and button wording shorten instead of being cut). “1 topics / day” → “1 topic / day”.

**✅ Quality gate**
- The emulator job (**Actions → Widget snapshots**) now renders 1,100+ variants — every widget × sizes from 1 to 4 rows and 2 to 4 columns × normal/large system font × three screen densities — and **fails on any cut text, element outside the widget, missing progress bar or large empty area**. Its exit code is now reported correctly (it was being masked) and it runs only the app's own tests.

## 22.10.0 — Widget Studio 2.0: Blank Main Widget Fixed, Live “Real Widget” Preview, Per-Widget Styling & Custom Subject Logos

**🛠️ Fixes (root causes, not patches)**
- **Main widget showed a white box with a spinner:** `rj_widget_study.xml` (and the Exam & Focus layouts) used `<Space>`, which Android's `RemoteViews` refuses to inflate — so the launcher never drew the widget. All four layouts were rebuilt with allowed views only, and a **build-time guard** (`scripts/check-widget-layouts.mjs`, part of `npm test` and the APK pipeline) now fails the build if a disallowed view or a missing id/drawable ever sneaks in again.
- **“Non-sense” corners and a different look than the preview:** the background was drawn at a guessed aspect ratio (`MIN_WIDTH × MIN_HEIGHT`) and then stretched to the real widget size, with a second dark rounded background hiding underneath. Backgrounds are now rendered at the widget's **real pixel size** (portrait `MIN_WIDTH × MAX_HEIGHT`, landscape `MAX_WIDTH × MIN_HEIGHT`, Android 12+ size list), with anti-aliased corners, and the stray root background is gone.
- **Subject logo showed a 🎥 emoji instead of the real logo:** the web view can *display* a remote logo but not read it back (CSP/CORS), and only app-selected subjects were encoded at all. Logos are now prepared for **every subject a widget can show**; images the web view cannot read are downloaded and cached by Android itself.
- **Preview dimmed the text when “opacity” was lowered** (the real widget never did) — fixed by making the preview the real widget (see below).
- **Stale “Today” after midnight:** widgets now refresh themselves just after midnight, after clock/time-zone changes and right after an app update, and zero yesterday's “today” figures even if the app has not been opened.
- **Never blank again:** if the full widget cannot be delivered, Android falls back to a lighter one, then to a plain text widget — and **Widget health** (Studio) shows exactly which mode each widget is in and why.

**✨ New**
- **Live preview = the real widget.** Studio now asks Android to render the very same `RemoteViews` the home screen uses and shows that image (size chips 4×1 … 4×4, light/dark/scenic backdrops). Web/PWA keeps an approximate preview.
- **Per-widget styling:** Main, Subject, Exam and Focus each have their own settings, plus **“Use this style on all widgets”** and **Reset**. Existing shared settings are migrated automatically.
- **More options, all wired end-to-end:** 12 theme skins (new Midnight, Rose, Mint), text colour (auto/light/dark for photo or see-through backgrounds), fine text size 80–140 %, corner radius 0–40 dp, opacity 0–100 %, border width, gradient direction, photo background with dimming, accent colour picker, header icon/title, content toggles, tap action (Today / Home / Timer / Exams), Subject rows & sort order, per-subject time & last topic, Exam picker + weeks/days countdown, Focus button label.
- **Subject widget logos:** per subject choose **Subject logo**, **Emoji**, **Initials** or **Upload your own picture** (widget-only), plus logo shape (rounded/circle/square) and size.
- **Real pin confirmation:** the button now says “Waiting for you to confirm…” and flips to “Added ✓” only when the launcher actually adds the widget.
- **Responsive layouts:** each widget adapts from 1 row to 4 rows (labels, bars, footers and rows appear only when they fit); Android 12+ widget picker shows a static preview.

## 22.9.0 — Ultra-Premium Adaptive Widgets: Zero Overlap, Studio Themes, Sizes, Profile Photo & Subject Logos

**📱 Complete Widget Engine & Studio Overhaul**
- **Zero Text Overlap on Any Launcher / Size:** Replaced conflicting `RelativeLayout` bottom alignment in `rj_widget_study.xml` and `rj_widget_exam.xml` with responsive non-overlapping `LinearLayout` flows + `WidgetRenderer.java` height-aware density scaling (`onAppWidgetOptionsChanged`) so text and progress bars never collide on HyperOS/MIUI or resized grids.
- **Full In-App Widget Customization Studio (`WidgetManagerModal`, `widgetConfig.ts`):** Customize **9 theme skins** (`Auto`, `Obsidian`, `Light`, `AMOLED`, `Ocean`, `Forest`, `Royal`, `Sunset`, `Parchment`), **size** (`Compact`, `Standard`, `Large`), **background mode** (`Theme`, `Solid Color`, `Gradient`, or custom **Wallpaper Photo**), **opacity (`25–100%`)**, **corner radius**, **border**, **custom accent**, custom header label, and toggle switches.
- **Main Widget Profile Photo & Total Spend Time:** Replaced the top-left app logo in the main widget (`StudyWidgetProvider`) with a circular **User Profile Photo** (or crisp emoji/initials avatar, toggleable to App Logo), and prominently integrated **All-Time Total Spend Time** (`⏱ Total ...`) alongside today's study progress and streak.
- **Subject Logos Replace Short Names (`SubjectWidgetProvider`, `SubjectWidgetPicker`):** Replaced left-side text short names (`FON`) with high-resolution **Subject Logo** badges (custom image or glowing subject emoji emblem, deduplicating repeated leading title emoji) + per-subject **Total Spend Time** & total summary pill.
- **Zero-Lag / Zero-Crash / Zero-Flicker Pipeline:** Moved widget serialization and bitmap rendering off the main thread onto a single coalesced background executor with payload deduplication, `goAsync()` broadcasts, and a 4 MB `LruCache` with strict Binder size bounds.

## 22.8.0 — Study Time & Home-Screen Widget → Stats Today's Daily Panel Redirect

**⚡ Direct Navigation to Today's Study Log**
- **First Android Widget (`StudyWidgetProvider` — Today's Study):** attached `rj_action: "open-stats-today"` so tapping the home-screen widget opens **Stats → Progress Calendar** with **Today (`DEC 8`)** selected and scrolls directly to the daily **Study Time & Breakdown** panel below the calendar.
- **In-app Study Time cards (`StatCardsGrid`, `ProgressCard`, `DailyStudyHub`, `ProgressCalendar`):** tapping **Study Time** on Home or inside **Daily Study Hub** jumps directly to **Stats → Today's Day Detail Panel (`#rj-day-detail-panel`)** below the calendar while preserving expandable subject breakdown via the card chevron.

## 22.7.0 — Daily Dashboard Widget → Progress Calendar Redirect

**📅 Direct Calendar Navigation**
- **Daily Dashboard & Today's Goals redirect:** tapping **Today's Goals Status** or the **Calendar** badge in **Today's Study Sessions** on the Home dashboard navigates straight to **Stats → Progress Calendar** and scrolls the monthly calendar into view.

## 22.6.0 — App-Wide Adaptive Skins & Auto-Rotate on Launch

**🌈 App Skins (`Classic, Aurora, Royal, Emerald, Sunset, Ocean, Mono`)**
- **Full-app & study-window skins:** ported all 7 contrast-verified skins (`Aurora`, `Royal`, `Emerald`, `Sunset`, `Ocean`, `Mono` serif paper, and `Classic`) into **Settings → Appearance & Display → App Skin & Auto-Change**, painting the entire app, Syllabus, Topic windows, Revision screens, and Focus timer while automatically adapting between Light and Dark/OLED palettes with your active Display Mode.
- **Auto-change skin on open toggle:** added an ON/OFF toggle that automatically picks a fresh vibrant skin on every app launch without repeating the same skin twice, synced cleanly across devices.

## 22.5.0 — Zero-Lag 60/120Hz Smoothness Engine & WebView Crash Recovery

**⚡ Dynamic Smoothness & Zero-Jank Scroll Engine**
- **Active fling GPU shedder (`rj-scrolling`):** suspends expensive `backdrop-filter` blur & hover transitions only while touch/wheel scrolling is active, then restores BitChord Liquid Glass cleanly on rest — removing compositor stutter without sacrificing frosted visual depth.
- **Zero-thrash Liquid Glass & Bottom Dock:** eliminated per-card GPU FBO promotion (`isolation` / `translateZ`), fixed fullscreen `body::before` mobile layer bloat, native scroll-fighting `scroll-behavior: smooth`, duplicate View-level `LAYER_TYPE_HARDWARE` double-buffering, and Framer Motion shared-layout FLIP locks on tab switches.
- **App-wide MotionConfig & Continuous Watchdog:** automatically dials down Framer Motion transitions in Smooth mode, monitors real scroll frames (`severeJank` & two-window stutter), main-thread `longtask` spikes, and JS heap pressure.

**🛡️ Android WebView Stability & OOM Crash Prevention**
- **Graceful renderer recovery:** handles Android `WebViewListener.onRenderProcessGone` without crashing the process and automatically reboots into Smooth graphics safe mode when recovering from a low-VRAM eviction.
- **Physical RAM & `onTrimMemory` integration:** reads real device RAM (`ActivityManager.MemoryInfo`), `isLowRamDevice()`, and responds to Android low-memory trim signals by clearing RAM texture caches and shedding heavy blur layers before OOM occurs.

## 22.4.0 — BitChord Liquid Glass Theme

**🎨 BitChord Liquid Glass Design System**
- **New BitChord Light (`#FFFFFF` / `#F7F7F9`) & BitChord OLED Dark (`#000000` / `#0D0D0F`) display modes**, paired with **BitChord Red (`#FA2D48`) & Apple Blue (`#0A84FF`)** signature accents and auto-applied on update while keeping all classic themes (Parchment, Ink, Papyrus, Liquid Glass, Vyxel) selectable in **Settings → Appearance**.
- **Liquid Glass surfaces & chrome:** upgraded frosted `TopFadeBlur` sticky header, floating capsule bottom dock with lifted spring selection pill, `135°` specular rim highlights, ambient multi-stop Aurora backdrop, and iOS green (`#34C759`) capsule toggle switches.

## 22.3.0 — Audit follow-up: no lost edits at sync, one study-day rule everywhere, mood clean-up

**☁️ Sync**
- **An edit from the last second can no longer be lost when cloud data arrives.** The sync read your data from disk without first writing out an edit still waiting in the app's short save delay, then reloaded the app about a second after applying cloud data. It now writes pending edits first (before the merge and again before applying), and reloads immediately; the "changes from another device were applied" message appears right after the refresh.
- If the refresh safety-net ever trips, saving now stays paused until you refresh (it used to resume and could overwrite the merged data).
- The real sync engine is now tested end to end against a fake cloud: your 2-days-offline case, a second device, a conflict in the middle of a sync, a corrupted section, and an edit waiting in the save delay.

**📊 One "did I study today?" rule**
- **Consistency scores** (Daily Tracker, Performance Metrics) used the last 30 *saved logs* instead of the last 30 *days* (three old logs showed 100%). Both now use the last 30 calendar days.
- **Profile → Study Calendar** drew the last 42 logs; it now shows the last 42 real days.
- **Manually added topic or unit time counts as a study day** in Personal Records (a big day with only timed entries could never be your best day), the milestone toast and the consistency scores.
- The PDF report's streak now matches the Home banner.

**🙂 Mood**
- Quick Log: a mood can now be **cleared** (it never could) and can no longer be written onto another day (reproduced against v22.1.0 in a test).
- **Data → Restore → "Automatic Okay moods"**: older versions marked unrated days as "Okay". The days that look automatic (mood Okay, no note) are listed and cleared only when you confirm, with Undo. A cleared mood no longer comes back from the on-device copy.

**🕛 Dates**
- The Dashboard's "Today / This week / This month" label no longer shows yesterday if the app stays open past midnight.
- Backup, report and PDF file names use today's local date (they used the UTC date, so a file made before 5:30 AM IST was dated yesterday).
- Add Study Time: the duplicate-session check used a stale copy of its save function.

**🧹 Code health:** removed 198 unused imports in 55 files (lint warnings 431 → 189). Behaviour is unchanged.

## 22.2.0 — Unit time like topic time, no more doubled hours, lossless offline sync

**⏱️ Unit time = topic time**
- **Every hour logged on a unit was counted twice** (once as the unit's time, once as a "Unit study session"). The shared study-time engine only ignored the duplicate copy for topics. It now ignores it for units too, so **existing doubled hours are corrected automatically** (e.g. 6h 30m → 4h 30m in the reported case). The unit's own entries are now its only record.
- **The unit ⏱️ window is the topic card**: Manual · Stopwatch · Countdown, the list of added time with edit and delete on every entry, Override total and Reset all — changes apply instantly. The old "Log Study Time" sheet is gone (it also used the UTC date, so "today" could be yesterday before 5:30 AM in India).
- A unit's timer saves **one unit entry** (no extra session). Deleting or resetting unit time also removes the leftover duplicate sessions.
- **Tapping a unit row in Stats / the day card now opens the unit's time window** (it did nothing). Unit rows are one per unit per day and tagged "Unit".

**🙂 Mood**
- The app **invented an "Okay" mood** for every day that had a log, and on start-up that invented value replaced the real mood. Moods are now only ever what you chose, and your value beats the on-device copy.
- **Quick Log kept the mood across days**, so a mood picked once was written onto later days. It now starts from that day's own mood and writes a mood only if you change it.
- (Days that already received an automatic "Okay" keep it — it cannot be told apart from a chosen one; clear it from the day card if you like.)

**☁️ Offline → online sync no longer drops work** (verified with a two-device simulator, 4,000 random histories: offline days, second devices, retries, deletions)
- The merge is now one tested function used by every sync path (it was two copies of the same code).
- **Study-time entries are merged as lists** (whatever either device added is kept — even entries on the same date), and a topic's total follows the merged entries, so two devices can no longer overwrite each other's minutes.
- The cloud only wins a disagreement for **settings** on a device that is joining an account; study data always keeps what this device recorded (before, a device that lost its sync bookkeeping let the cloud overwrite offline edits).
- A section deleted on one side but edited on the other keeps the edit; an unreadable local section never deletes the cloud copy.
- **Safety copies:** before a sync rewrites anything holding never-synced work, the device keeps a copy (Cloud sync → Recovery → Safety copies → Restore merges it back).
- **Start-up overlay fixed:** the on-device database copy used to win over newer data every time the app opened — reverting edits that came from the cloud, bringing back deleted sessions and replacing notes. Your current data is now the authority; the copy only refills a list that was lost.

**🐞 More fixes**
- Local-date bugs (UTC date used as "today"): reminder de-duplication, daily snapshots and the widget manager's exam countdown were a day off between midnight and 5:30 AM IST.

**✅ Tests:** unit-time and merge suites (incl. the 4,000-history simulator) and 3 new real-app tests: unit window, Stats tap-through, unit stopwatch.

## 22.1.0 — Stability & consistency audit

Found with a new real-app test suite (the whole app boots in a simulated browser with realistic data and every main flow is clicked through), then fixed:

**📊 One number everywhere**
- **Charts tab:** one subject showed 1h 45m, 1h 25m, 1h 24m and 1h 48m in different cards — Subject Progress, Time Distribution, Subject Breakdown, My Report and the Home stat cards now all read the shared study-time engine (topic + revision + unit + non-duplicate sessions).
- **Topics done** now counts finished revision rounds in the month calendar cells (a day with a topic and its R1 showed "1 ✓" instead of "2 ✓"), Weekly Recap, My Report, best-day, reports, daily-log sync and the AI Tutor's context. Active days / consistency use the same rule as the streak.
- **Session Manager** labels the timer's copy of topic time ("in topic time") and no longer adds it to its totals (it showed 1h 10m where the day was 30m of sessions).
- Fixed charts that did not refresh when a session was added (missing data dependencies in Charts, Dashboard, Compare, Unit view).

**🐞 Bugs fixed**
- **Add Study Time collapsed itself on every day change** (v21.5 promised "open by default"). It now stays open.
- **AI Tutor showed a stale "Sign in required" gate to guests even with their own key — and with the bottom bar hidden there was no way out.** The tutor runs on your own key, so guests can use it; the gate is gone.
- Choosing Edit / Duplicate / Delete on a session closes its action bar.

**🛡 Crash & data safety**
- Old or damaged saved data (null entries, missing dates, minutes saved as text, malformed revision rounds, corrupted JSON) can no longer crash a screen — records are cleaned as they are read, without losing real data.
- **A full or failing device storage no longer loses changes silently:** a warning appears once, with a "export a backup now" hint.

**✅ Tests:** 14 new smoke tests (boot, every tab, cross-screen consistency, topic & revision timers saving, session edit/delete with confirmation, Widgets, Rearrange, AI two-pass pipeline, legacy and corrupted data) — run with `npm run test:smoke`.

## 22.0.0 — Widgets that follow YOUR subjects, Rearrange everywhere, an AI Tutor that thinks twice

**🧩 Home-screen widgets**
- **Fixed the Widgets sheet showing an empty "Subject · 0% · No active unit".** Profile → Widgets was opened without your subjects, exams or navigation, so it could not list anything. It now has them (and its "Today" numbers are today's, not all-time).
- New **Subject widget tab**: pick up to 5 subjects, reorder them, and see a live preview of the exact widget. Your picks are saved and every widget without its own picker follows them (a widget set up with the on-widget picker keeps its own choice).
- **Interactive "resume" rows:** each row shows `done / total · ▶ last topic` and a tap opens the subject at the unit — and the exact topic — where you last worked (last completion, study entry or revision; ✓ completed · ▶ studied · ↻ revised).
- **Subject menu → Widget** (adds the subject, with Undo) and **Folder menu / Edit folder → Widget** (the widget shows that folder's subjects, with Undo).

**↕ Rearrange replaces Move up / Move down**
- A subject's menu now has **Rearrange** (opens the drag-and-drop mode in that subject's folder).
- Folders get **Rearrange** (subjects inside the folder) and **Widget** in both the folder menu and **Edit folder**.

**🤖 AI Tutor**
- **Why answers were inconsistent:** no temperature was set, so every provider ran near its default (~1.0). All answers now run at a low temperature, with accuracy rules (never claim you said something you didn't, no placeholders, correct a wrong mnemonic kindly, reply in your language).
- **Think, then ask twice:** a silent first pass reasons and drafts (native reasoning on Gemini 2.5, Claude and OpenAI reasoning models; a step-by-step scratchpad elsewhere), then an independent second pass verifies and corrects it and streams the final answer, marked "✓ Double-checked". A live "Thinking it through… → Double-checking…" indicator shows each stage. If the checker can't run (rate limit/offline) you still get the draft.
- **Thinking** and **Double-check** switches sit above the input and in AI settings (Double-check uses two requests per message — turn it off for fast answers). New **Stop** button while it answers.
- The **bottom bar is gone on the AI Tutor** (full-screen chat) and a **❌ next to the 🔑 key button** minimises it back to where you came from. Reasoning-model `<think>` text is filtered out.

## 21.5.0 — Manual · Stopwatch · Countdown: one three-way switch everywhere

- **Three horizontal tabs — ✍️ Manual · ⏱️ Stopwatch · ⏳ Countdown** — replace the stacked "manual on top, timer below" layout in **every topic window**, the **Revision window** and **Statistics → Add Study Time** (same component, same behaviour). Manual is first and opens by default; a timer already running for that topic re-opens on its own tab, with a pulsing dot and the live time on the tab. While a timer runs only its own mode stays selectable, so it can't be reset by accident.
- **Added time is open by default** for every topic (entries, edit & delete visible straight away; the chevron still collapses it). A fresh topic shows "Nothing added yet", and the override/reset row only appears once there is time to override.
- **Statistics → Add Study Time is open by default** (it used to be a collapsed dashed button; "▲ Collapse" still hides it).
- Manual tab keeps date, start time and a note next to the Add button; in Add Study Time, Notes and the Log button show on the Manual tab, while Activity · Topic · Subject stay visible for all three tabs (the timer saves with them).
- Housekeeping: removed dead helpers and an unused per-render sessions computation.


## 21.4.0 — Smooth & stable: no more flicker, one timer + duration look everywhere, tap-to-edit sessions

**⚡ Flicker, lag & crashes**
- **Root cause of the Home/Stats flicker found:** `useToday()` re-rendered every dashboard card once per second (it listened to the 1-second clock). It now re-renders only when the date changes.
- The Study Time rows in v21.3.0 were declared inside the render function, so every update recreated and re-animated them — fixed (module-level, memoised rows). Same fix for the Daily Study Hub KPI tiles; `FitText` no longer re-measures and re-creates its observer on every render.
- The Home exam poster no longer walks every topic once per second (only the live countdown ticks); study-time lookups use a cached index (O(1) per day instead of re-walking all data per day).
- Crash containment: Study Time and Add Study Time sit in their own error boundaries (a failure shows a small Retry card, not a blank screen).
- Bottom bar stays opaque in Liquid Glass so page text never ghosts through it.

**⏱ Add Study Time = the topic time window**
- New shared **Duration picker** (− / 0h 30m / +, wrapping chips) and shared **Stopwatch · Countdown timer**, used by Add Study Time, the topic window and the Revision window — identical look and behaviour, Duration first, timer below.
- The timer in Add Study Time saves a real session with the chosen activity (MCQ, Lecture …) to the picked topic / subject, or as a free session.
- The "All sessions" list is gone from Add Study Time (its header total — which wrongly included the timer's mirror copies — went with it).

**✏️ Edit & delete study sessions — any date**
- In **Study Time**, tap a session to reveal **Edit · Duplicate · Delete**. Delete asks first (with Undo); Edit shows what will change and asks to confirm.
- One shared editor: date (move a session to another day), duration picker, activity, subject, start/end, clean notes (no more `[Self-Study]` tag text).

**📊 Accuracy**
- Deleting a topic's time entry no longer resurrects its leftover timer session as "session time".
- Session colour in the Topic · Revision · Session bar is now teal (it looked like revision's amber).

## 21.3.0 — One engine for study time: every screen agrees

**📊 No more different numbers for the same day**
- New single study-time engine (`studySlices`): topic + revision + unit time and non-duplicate sessions. Day cards, the Trend chart, Daily Study Hub, **Study Rhythm** (was 13h 28m vs 12h 56m), Day-by-Day, subject rows, PDF report, floating hub and the Android widget all read from it — a window total is always the sum of its day cards.
- Fixed double counting in the home-screen widget (timer sessions counted twice) and missing minutes in the floating hub (hand-logged sessions ignored).
- Hand-logged sessions (Add Study Time) linked to a topic are now real study time: they show under **Session** and in every total (before, they vanished when that topic already had time that day).
- "Topics" now means the same everywhere: topics **done** that day (a finished revision round counts). The day card shows `🔁 n revision · n studied`, and the Trend tooltip shows revision + studied counts, so 1 vs 5 can no longer look like a contradiction.
- Windowed totals no longer include undated legacy minutes (all-time only).

**🔁 Revision in the Study Time card**
- Revision rows have their own amber colour, an `R1…R4` badge and a ✓ when the round was finished.
- New filters: 🔁 Revision and R1 / R2 / R3 / R4 (only the rounds present that day); tap an active filter again to clear it.
- **Total = Topic + Revision + Session**, with a proportional bar and three tiles.

**➕ Add Study Time**
- Activity type is now a tidy 3-column grid — **MCQ**, Self-Study, Lecture, Other, Custom — nothing scrolls sideways. (Older Video / Seminar / Practice / Revision tags still show on old sessions.)

**🔥 Statistics** now shows the streak flame in its header (same streak engine as Home / Profile).

**⬆ In-app update** — the app asks GitHub for releases without signing in, which only works for a *public* repository. It now says exactly that (instead of "No release yet"), and the APK workflow warns when the repository is private.

## 21.2.0 — Revision is now real study: timer, swipe, and it counts everywhere

**🔁 Revision window = the topic window**
- **Same timer:** the manual "+10m / +30m / +1h" log is replaced by the same Stopwatch / Countdown card as the topic window, logging the selected round (R1–R4). Manual add / edit / delete stays inside the card, collapsed, so wrong entries can still be fixed.
- **Save = Done:** saving a revision session adds the time to that round and marks it Done automatically (a round already Done keeps its original completion date).
- **Swipe left / right** (plus ‹ › buttons and a 3/12 counter) switches topics, using one shared gesture with the topic window — same lock angle, distance, velocity and animation.

**📊 Revision counts like a topic, everywhere**
- Revision minutes join the day's study time (Home, Stats, Progress Calendar, Daily Study Hub, Trends, Study Report, widgets, totals, per-subject totals).
- A completed revision round counts as one topic done on its date — daily/weekly/monthly goals, floating pill, Folder sparklines, Compare, reports, milestones, study-rhythm buckets.
- Revision days keep the streak alive; revisions appear in the calendar day detail and the day-by-day timeline as "Topic · R1".
- Tests added for the revision rules (day minutes, topics, no double counting with timer sessions, streak).

## 21.1.0 — Filters that turn off, bars that scroll, folders that look like folders, a real Rearrange

**🧹 Filters (bug fixes, whole app)**
- **One tap on, one tap off:** tapping an active status filter (✅ 🔄 ⭕ ⭐ 🎯 🔁 🔥 …) now removes it, exactly like the difficulty chips. Same in Review.
- **Clear really clears.** "Clear" used to fire two updates that overwrote each other, so only the difficulty filter went away and a stuck 🎯 Focus (or any status) came straight back. It is now one update that clears status, difficulty and category, and it is a bigger, easier button.

**↔️ Horizontal scrolling that works everywhere**
- **Root cause found with a real touch swipe:** every ▾ button in the Sort · View · Manage bar opened its menu the instant a finger touched it, so a swipe that started on a button never scrolled the bar. Dropdowns now open on tap for touch (mouse and keyboard unchanged), so the bar — and every other toolbar with a dropdown — swipes freely.
- Every sideways-scrolling row in the app (filter chips, toolbars, tab strips, subject chips) now fades on the side that has more, so a half-visible chip reads as “swipe me” instead of “cut off”.
- Removed the bare number at the start of the Syllabus toolbar that looked like a cut-off label.

**📚 Syllabus**
- The top bar now reads **Syllabus**; below it only the completion count with a slim progress bar, the date and Undo / Redo.
- **Folders look like folders:** a coloured tab, a tinted top edge and sheets stacked behind. **Subjects stay flat cards** with a “📘 Subject” marker, so they can no longer be confused.
- Folder cards show **every subject** as a sideways-scrolling row of progress rings — no more “+2”.
- **Press the tab you are on to reload it.** Tap Syllabus again and you are back at the top level (out of any folder, unit or topic, filters cleared, scrolled to the top); the same for Home, Stats and Review. Tapping the “Syllabus” title does the same.

**↕️ Rearrange (rebuilt)**
- Manage ▾ → **Rearrange** opens a true full-screen sheet above the app bars.
- Top level lists **Folders** and **Subjects**; **tap a folder (or Open)** to reorder the subjects inside it, with a breadcrumb back.
- **Press and hold a card, then drag** (the whole card is the handle; scrolling still works until the hold). The lifted card scales up with a deep shadow at 80 % opacity, its old slot becomes a dashed “Drop here” placeholder, and the list **auto-scrolls** near the top and bottom.
- **Saved on every drop** (local state, then cloud sync) with a “Saved” indicator, an **Undo** for the last 20 moves, haptics, keyboard support, and the list switches to Custom order automatically.

**📊 Statistics**
- Study Rhythm is now **one straight row of four tiles** (Morning · Afternoon · Evening · Night), each filling from the bottom with its share of the day, the peak period highlighted with a crown.

## 21.0.0 — Complete UI/UX redesign of Syllabus & Action Toolbar: Unified Command Bar, Rearrange Mode & Clean Layout

**✨ Streamlined Header & Universal Search**
- Removed the redundant, vertical-space-consuming local search bar in the Syllabus view. The global navigation bar's search icon and command palette provide unified, instant access across all screens.
- Redesigned the syllabus title and progress indicators with refined typographic hierarchy (bold title with prominent topic counters and percentage badge).
- Cleanly grouped active date indicator and Undo/Redo controls with ergonomic 44px touch targets.

**⚡ Unified Action Command Bar**
- Purged previous visual clutter: removed the detached "Actions ^" popup button, scattered bottom buttons (+ Subject, Folder, Select, Import, Export), and standalone sorting pills.
- Introduced a single, horizontal, smoothly scrollable toolbar (`SyllabusCommandBar`) equipped with Radix-powered dropdown menus:
  - `Sort ⌄`: Custom, Name (A→Z), Newest, Oldest, High %, Low %
  - `View ⌄`: Instant switch between Subjects view and Units view + Expand/Collapse All
  - `Manage ⌄`: Add Subject, Add Folder, and launch Rearrange mode
  - `Import/Export ⌄`: Consolidated syllabus import and clipboard export
  - `Select`: Direct toggle for multi-topic bulk management

**🔀 Dedicated Rearrange Mode (Drag & Drop)**
- Replaced cumbersome manual buttons with an interactive, full-screen drag-and-drop Rearrange Mode powered by `@dnd-kit`.
- Touch-friendly long-press drag activation (with haptic feedback) prevents accidental moves during scrolling.
- Real-time visual feedback: dragged items elevate with smooth transition physics, elevated shadows, and scaling.
- Supports reordering top-level folders and root subjects, plus instant folder drill-down to peek at contained subjects.
- Atomic state update with one-tap "Save Order" ensuring local and cloud order consistency.

**💎 Polished Status Filter Strip & Touch Ergonomics**
- Preserved and enhanced the animated emoji status & difficulty chips with clear counts and glowing active indicators.
- Ensured all buttons, dropdown triggers, and interactive elements satisfy a minimum 44px touch target standard.

## 20.0.0 — Smooth, fast, planned: deadline planner, safer streaks, fewer stalls

**⚡ Smoother, faster, no flicker**
- **Found and fixed the biggest source of lag on Home and Stats:** a streak of 7+ days ran continuous JavaScript fire particles plus a shimmer that repainted the number (with a glow filter) every frame. It is now pure GPU-friendly CSS, off in Smooth mode and with *reduce motion*. Measured on a throttled phone profile: frames slower than 33 ms while idle on Home dropped from 35 to 10 per 150, and while scrolling Home from 64 to 14 of 120.
- Home sections that are off-screen are no longer rendered or painted until you scroll near them.
- Start-up: the app no longer loads every screen at once while it is still starting. Screens are warmed one at a time when the phone is idle, so the first open is not competing with scrolling. The splash minimum dropped from 1.1 s to 0.35 s.
- The topic sheet is far lighter: the rich-text notes editor (~180 KB) loads only when you open Notes, and is pre-warmed in the background.
- Floating AI button and timer pill fade away while you scroll so they stop covering cards; the page-switch fade no longer starts from fully transparent.

**🗓️ Deadline planner + Today’s plan (new, on Home)**
- For every subject with an exam date: topics left, **topics/day you need vs. topics/day you do**, a status (On track · Behind · Critical) and the date you would finish at your current pace.
- **Today’s plan:** the exact topics to study today (Important and Hard first), sized to what the deadline needs, plus revisions that are due. Tick a topic off and the next one appears.
- **Readiness score** per subject = weighted completion (difficulty and importance) + revision rounds done + how recently you touched it.

**🔥 Streak safety**
- New **Settings → Study Setup → Streak Rules**: choose the minimum minutes for a counted day (any study / 10 / 20 / 30 / 60) and weekly **rest days** that never break the streak. Every screen, widget and the planner use the same rules.

**🏠 Customize Home**
- Hide the sections you do not use, or pick a preset (Full · Exam mode · Daily · Minimal). Hidden sections are not loaded at all.

**↔️ Wide screens (tablets, landscape)**
- Long lists (Review) use two columns instead of stretching a row across the whole screen with a gap in the middle; the header now lines up with the content edges.

**🔤 Readability**
- Text that was 6–9 px is raised app-wide (one place to tune). The exam poster title always has a dark scrim and white text, even over bright artwork. Esc closes Profile & Settings.

**🧪 Quality**
- Automated tests now load the real app logic: streak engine (including every screen agreeing), per-day / per-subject minutes, planner, readiness and streak rules (61 tests). ESLint works again (0 errors) and found a real bug (`Infinity` icon shadowing the global). The Home shelf report’s streak now uses the shared engine too.

## 19.0.0 — Tap any chart, ⚖️ on demand, one streak, numbers that fit

**👆 Tap any chart to see its numbers**
- Every chart in the app is now interactive: tap a bar, point, slice or column and a readout above the chart shows that exact point — **date, study time and topics** (for category charts: the name and its values). The selection stays until you tap another point, and the point is marked on the chart. The whole column is the tap target, not just the thin bar.
- Covers the Study Report trend, Last 7 Days, Study Velocity, the comparison charts (overlay, momentum, cumulative, weekday radar, difficulty radar, efficiency), Statistics pies and subject bars, Done vs Remaining, Topic Distribution, Avg Time per Difficulty and the growth bars.

**⚖️ Growth comparison moves to Home — hidden until you want it**
- *Month Growth* now lives on **Home**, inside **Analytics & Trends** (it left the Stats page).
- All growth cards are **hidden by default**. Tap the **⚖️** button (Home → Analytics & Trends header, or the Stats header) to show or hide them everywhere; the choice is remembered across navigation and restarts.

**🗓️ Stats page**
- **Day-by-Day** now sits below the day card (Today · To-do · Study time · Mood & Notes).
- The date bar shows the full date ("Thursday, 12 Nov") instead of "Thursday, Nove…", with bigger 40 px buttons.

**🔥 One streak everywhere (bug fix)**
- The Profile badge, the "streak ends at midnight" banner, widgets, XP, the AI tutor **and the Compare Periods streak** used narrower streak counters that ignored time logged on topics and units — so they showed **5d** while Home showed **42d**. They now all use the same engine as Home, Stats and the Calendar.
- "Days studied" and "today's minutes" use that engine too; Compare Periods now also counts study sessions, so its totals match the rest of the app.
- The midnight banner no longer appears on a day you already studied and now says "study for even a few minutes".

**🔢 Numbers that always fit**
- Auto-fit text: values such as `17h 50m`, `20/42` or `100%` shrink to fit instead of ending in "…" (Daily Study Hub, Targets, Study Rhythm, Study Report tiles, date bar).
- Daily Study Hub tiles are 2 × 2 on narrow phones; the Subject Breakdown keeps the subject name and time readable.
- Subject chips in Analytics & Trends use the same per-subject formula as Subject Intelligence (no more 58h 42m vs 58h 43m).

**📐 Wider cards**
- Less side padding on phones across Analytics & Trends, Subject Intelligence, Study Report and Stats; tablets keep the roomier layout.

**⚙️ Settings, simplified**
- 12 categories → 9 under four headings (Account · Study · App & look · Data & support): **Profile & Cloud**, **Reminders & Notifications**, **Data & Backup** (automatic backups + restore/trash/reset), **Updates & Help**. Clear parent → child look; search and deep links keep working.

## 18.8.0 — One ⏱️, Growth Comparison, Today-first Calendar

**⏱️ One study-time card (topic sheet)**
- The separate *Study timer* panel and *Log time* card are now a single **⏱️ Study time** card. A two-sided switch puts the **Stopwatch on the left and the Countdown on the right**; below it sit the clock, Start / Pause / Resume, Reset and Save, then manual quick-add (+10m, +30m, +1h, Custom, date, start time) and the full entry list with edit, delete, override and reset — all in the same place.
- It now works in **every status — To do, Studying and Done**. Time logged on a completed topic is kept and counted as revision time, exactly like before; the status card keeps only the R1–R4 revision launcher.
- Live status pill (Ready · Running · Paused · Busy elsewhere). If the timer is running for another topic, one tap on *Save & switch* saves that time and moves the timer here.

**⚖️ Growth comparison**
- New comparison of *this period vs the period right before it*, with the same length: Today vs yesterday, 7 days, this month vs the same days last month, 30 days, or any custom range.
- Shows study time, topics done, active days, average per active day, best day and consistency, each with a green / red change badge, a plain-language verdict, a paired daily bar chart and **growth by subject**.
- Appears in **Analytics & Trends**, the **Daily Trend**, the **Study Report** (Dashboard) and under the **Progress Calendar**. Each remembers its own period.

**Progress Calendar**
- Opens with **today already selected**, so today's detail panel is ready immediately. Tap the selected day again to close it.

## 18.6.0 — Smooth & Spacious: widgets you control, zero-lag mode, cleaner analytics

**Home-screen widgets**
- **Subject widget: you choose the subjects.** Adding the widget (or long-press → reconfigure) opens a picker; tick any subjects, or leave it on *Auto* to follow the subject you are studying. The widget lists as many subjects as its height allows (up to five, each with its own progress bar and active unit) and shows "+N more" when you could resize it taller. Tap a subject to jump straight into it.
- All four widgets now use the Vyxel look (graphite card, violet → teal progress).

**Zero-lag performance**
- New **Settings → Appearance → Performance**: *Auto* (default), *Smooth* or *Full effects*. Smooth removes backdrop blur, big shadows and looping animations — the usual cause of stutter on phones with large syllabi. Auto turns Smooth on by itself for weak devices, data-saver, reduced-motion, or if it measures real scrolling dropping frames.
- Heavy blur blobs and the 3-D flip filter were replaced with static gradients and a flat control; off-screen analytics cards no longer cost layout or paint until you scroll to them.

**Analytics & Trends — wider, calmer, no overlap**
- Time filter is now five equal columns (All Time · Today · Weekly · Monthly · Custom) with a live sub-label each — no sideways scrolling, nothing clipped, the picked week or month stays highlighted. Subject chips wrap into a responsive grid instead of running off the edge.
- Study Report header reorganised (title, range, then chips) so nothing is squeezed into a narrow column; cards use the full width with tighter padding; Weekly Recap and Study Velocity sit side by side on tablets and in landscape.
- "Avg time per difficulty" chart: no grey hover band over the bars, the tooltip floats above, values are printed on the bars, and an empty state explains itself.

**Live Study widget & buttons**
- Tapping anywhere outside the open Live Study widget (or pressing Back/Esc) closes it. The AI button now sits above the timer pill instead of covering it, and hides while that panel is open.
- Header: the PRO badge hides on narrow phones so the app name has room. The unit card's swipe hints moved to the card edges.

## 18.5.0 — Vyxel Theme, AI Partners, In-App Updates

**New look: Vyxel theme**
- Palette, shapes and motion ported from the Vyxel Apps design (violet primary, teal secondary, amber accent, soft 20–32 px silhouettes, springy interruptible motion). New modes **Vyxel** (light) and **Vyxel Dark** plus a **Vyxel** accent, applied once automatically to anyone on Parchment or Ink (Papyrus and Liquid Glass users keep their choice). Switch any time in Settings → Appearance; the quick theme button flips Vyxel ↔ Vyxel Dark.

**In-app updates (Settings → App Updates, and a quiet check every 6 h)**
- Checks this project's GitHub releases, shows what's new, then downloads inside the app with a live progress bar. Before Android's installer opens, the app verifies the file's SHA-256, package name, higher version and signing key. Only the project's own GitHub release links are ever downloaded. Web / installed PWA builds get an "Update & reload" button.

**AI Tutor**
- **Five partners:** Google Gemini, Groq, OpenAI GPT, Anthropic Claude and Cohere. A key manager (🔑 in the chat header and in Settings → AI) lets you add, replace, reveal, paste, test and remove keys, pick main/fast models (with the models your key can actually use), and see each partner's status (No key / Saved / Verified · latency / Key rejected / Rate-limited). Keys never leave the device.
- **Auto-switch:** if the active partner is rate-limited, rejects its key or is down, the next ready partner answers; a dead internet connection is never retried blindly.
- **Analytical engine:** answers are grounded in your real offline data — current unit and topic, syllabus %, exam date and days left, 7-day study log, MCQ count and measured accuracy, plus app-computed pace figures (required vs observed topics/day, verdict) so the AI never has to guess arithmetic. Missing data is reported as NOT_AVAILABLE instead of being invented. A live strip under the chat header shows exactly what the AI sees.
- MCQ practice now logs answers and accuracy on the device (included in backups).
- The chat header no longer says "Powered by Claude" — it shows the partner that actually answered.

**Header & buttons**
- Fixed the squeezed app name and the doubled logo: the status pill is an icon-only circle on phones in calm states (full label only when something needs attention), and when the app logo and profile photo are the same picture the stock mark is shown on the left so the same face never appears twice.
- The floating **+** is replaced by an **AI Tutor** button (corner dot: green ready · amber offline · red add a key). Long-press it for Quick Complete and Focus Timer.

## 18.4.0 — Instant Start, Offline Intelligence & Security Hardening

**Instant, offline-first start**
- The app now paints immediately from local data on every launch — online, offline or on a dead network. The cached account is shown at once and verified with the cloud *after* first paint, so a slow token refresh can never hold the splash screen.
- A flaky network (offline, captive portal, timeout, server hiccup) no longer signs you out of cloud sync. The saved account is kept and re-verified automatically; only a definitive rejection from the server ends the session.
- First install shows a one-time "Ready for offline use" confirmation.

**Automatic connection awareness (works in the background)**
- New connectivity monitor: it knows whether the device is online *and* whether the cloud really answers (browser "online" alone can lie). It re-checks the moment you open the app, return from the background, or the network changes; every 45 s while the app is in use; and with a gentle back-off (3 s → 30 s) while offline or unreachable. Nothing runs while the app is in the background, and guests (no account) generate no network traffic.
- Sync pauses cleanly when offline and starts by itself the moment the connection is back.

**Premium status pill (replaces the NET/Local badges)**
- One adaptive pill shows the real state at a glance: **Local · Offline (saved on this device, N changes will sync) · Back online · Syncing · N to sync · Synced 2 min ago · Cloud unreachable (retrying) · Auto-sync off · Needs attention**. Tap it to open Cloud sync. Screen readers hear state changes; motion respects "reduce motion".
- The status logic is pure and unit-tested (`tests/connectivity.test.mjs`); `npm test` now runs it together with the sync-merge tests in CI.

**Security hardening (from 18.3.1)**
- Android: `allowBackup` disabled with exclude-all data-extraction rules; cleartext HTTP forbidden; the build fails if this is not applied.
- Content-Security-Policy with a `connect-src` allow-list, no `eval`, no remote scripts; verified after every build (`scripts/check-csp.mjs`, emergency switch `VITE_CSP=off`).
- Native bridge file/folder names are sanitised; Markdown allows only attribute-free `<mark>`.
- Supabase: `supabase/hardening-v18.3.1.sql` — invite-only sign-up, size limits, max 20 devices per account.
- Supply chain: removed unused `zod`, patched `postcss-selector-parser`, Dependabot, read-only deploy workflow, `npm audit` in CI. New `SECURITY.md`; README and Supabase guide rewritten.

## 18.3.1 — Security & Reliability Hardening

- **Android: no more data leaks through backups.** The Capacitor template shipped `allowBackup="true"`, which let Google Drive auto-backup, `adb backup` and phone-to-phone transfer copy the WebView profile (sign-in session, AI provider keys, all study data). It is now `false`, with exclude-all `dataExtractionRules` / `fullBackupContent`, and cleartext HTTP is forbidden. The APK build fails if these flags are not applied.
- **Content-Security-Policy with a `connect-src` allow-list** (Supabase + Anthropic/OpenAI/Gemini only), no `eval`, remote scripts blocked, `object-src 'none'`. Verified after every build by `scripts/check-csp.mjs`. Emergency switch: build with `VITE_CSP=off`.
- **Markdown:** raw HTML is limited to attribute-free `<mark>` / `</mark>` (previously any attributes could ride along).
- **Native bridge:** file and folder names sent to `saveFile` / `pruneBackups` are sanitised (no path separators, `..`, control characters or over-long names).
- **Supabase:** new `supabase/hardening-v18.3.1.sql` — invite-only sign-up (public anon key could otherwise be used to create unlimited accounts), column size limits, max 20 devices per account.
- **Supply chain:** removed unused `zod` (high-severity advisory), pinned patched `postcss-selector-parser`, `npm audit` is clean for production dependencies, Dependabot enabled, the Pages deploy workflow is read-only and no longer contains the `source.zip` auto-commit bootstrap.
- **Docs:** README and Supabase guide rewritten to match the Supabase architecture (they still described the removed self-hosted server); new `SECURITY.md` with the threat model and key-rotation steps.

## 18.3.0 — Interactive Subject Mastery & Exam Countdown Widgets, Poster Quick-Resume & Breadcrumb Dropdown

- **Subject Mastery & Live Unit Home Screen Widget (`SubjectWidgetProvider` 4×2):** Added a dedicated native Android AppWidget displaying the active subject's name, short name badge, completion percentage, active unit title, and unit progress. Includes a direct "⚡ Resume Unit ›" launch intent that opens the app straight into that subject's last noted active unit.
- **Exam Countdown & Study Pace Home Screen Widget (`ExamWidgetProvider` 4×1):** Added a sleek native Android AppWidget tracking the student's next target examination, real-time days-remaining countdown pill, and required daily study pace (e.g., ⚡ Target: 3 topics / day). Tapping anywhere navigates straight to the exam schedule in the app.
- **Subject Poster Tap to Resume Active Unit:** Clicking any subject card cover poster or floating "⚡ Resume Unit ›" badge now immediately opens the Unit Detail View of the last active unit (prioritizing the last unit studied in this session/device, or the first incomplete unit) instead of merely expanding the card.
- **Interactive Unit Breadcrumb Dropdown Navigation:** Upgraded the Unit Detail View header breadcrumb (`FON > Unit 1 > INTRODUCTION TO HEALTH AND ILLNESS`). The `Unit 1` chip is now an interactive dropdown menu displaying all units with real-time topic counts, completion percentages, and active indicators, allowing students to effortlessly switch units without backing out to the syllabus list.
- **All-in-One 4-Widget Hub & Native Pinning Manager:** Redesigned `WidgetManagerModal` with a 4-tab interactive switcher (Daily Progress, Subject Mastery, Exam Countdown, Quick Focus). Students can preview every widget with live stats and any subject's data, test launch directly, and pin any widget to their Android launcher with a single tap.
- **Full Intent & Action Routing Pipeline:** Enhanced `MainActivity.java` and `App.tsx` native action handlers (`open-unit`, `open-subject`, `open-exam`) to seamlessly route launcher widget taps to the exact requested subject, unit, or exam schedule.

## 18.2.0 — Android Home Screen Widgets, Native Widget Pinning & Live Study Hub Controls

- **Native Android Home Screen Widgets (`AppWidgetProvider`).** Introduced dedicated Android home screen widgets allowing students to monitor study momentum directly from their phone's home screen launcher without needing to open the app:
  - **Study Progress & Streak Widget (4×2 / 4×1):** Displays real-time today's study duration, completed topics vs daily goal, active streak flame badge, and an animated horizontal syllabus completion progress bar. Tapping anywhere launches directly into the Home Dashboard.
  - **Quick Focus Timer Widget (2×2 Compact):** Clean squircle focus widget displaying the current timer countdown/stopwatch state, active streak count, and a direct "⏱️ Start Study" action button that launches the Focus Timer modal in the app with zero latency.
- **One-Tap Native Home Screen Widget Pinning.** Integrated `AppWidgetManager.requestPinAppWidget` via `RJNative` bridge on Android 8.0+ (Oreo, API 26+). Students can pin either widget directly to their home screen launcher with a single tap from inside the app, with fallback interactive instructions for manual placement.
- **Dedicated Android Home Screen Widgets Hub & Manager.** Added an interactive widget control center (`WidgetManagerModal`) accessible from Profile, Settings, and the Floating Widget Hub. Features live device mockups with real-time stats, instant previewing, one-tap pinning, and a 3-step visual Android launcher placement guide.
- **Real-Time Web-to-Native Data Synchronization.** Created `widgetSync.ts` bridge that automatically serializes today's study minutes, daily target completion, streak count, and timer states to native Android `SharedPreferences` (`rj_widget_prefs`) whenever topics are completed, sessions logged, or timers updated.
- **Floating Study Hub Quick Widget Launcher.** Upgraded `FloatingWidgetHub` with a direct "Widgets" shortcut button to quickly open widget options and configure home screen controls on the fly.

## 18.1.0 — Hierarchical Back Navigation, Landscape Bottom Nav, Live Internet Indicator, Progress JPG Sharing & Squircle Unit Dashboard

- **Hierarchical Android Back-Button Navigation & Double-Back App Exit.** Intercepted the native Android hardware and gesture back button via `OnBackPressedCallback` in `MainActivity.java`. Pressing the back button inside Profile, Unit Detail View, sheets, or any sub-tab (Syllabus, Stats, Review, AI Tutor) now shifts the user back to the Home screen (Dashboard) first instead of prematurely exiting the app. Native app termination is strictly guarded on the Home screen with a 2.5-second double-back confirmation toast ("Press back again to exit") powered by `RJNative.exitApp()`.
- **Landscape & Tablet Auto-Fit with Unified Bottom Navigation.** Eliminated awkward corner side-nav layout shifts on widescreen and tablet displays. Navigation buttons (Home, Syllabus, Stats, Review, Profile) remain docked at the bottom across all device sizes and orientations with smooth swipe gestures preserved. Main containers across Profile (`max-w-4xl`), Unit Detail View (`max-w-5xl`), and Dashboard (`max-w-7xl`) now auto-fit landscape displays seamlessly without letterboxing. Guaranteed strict 100% zoom level default across tablet viewports.
- **Instant Offline Loading & Real-Time Internet Indicator (📶).** Guaranteed immediate, offline-first application loading with zero network hang. Added a live, reactive network connectivity pill in `TopHeader` (📶 Online in emerald green / 📵 Offline in amber) beside the cloud sync indicator, maintaining automatic synchronization compatibility whenever internet connectivity resumes.
- **Progress Card Visual JPG Image Generation & Native Sharing.** Upgraded progress sharing from plain text to high-resolution (1200×700 2x) Canvas JPG snapshot cards. The generated graphic highlights total study time, completion percentage, active streak days, and daily goal status, exported via Android native `saveAndShare` (Filesystem & Share sheet) and the Web Share API.
- **Squircle Pill Cards & Boundary Expansion.** Redesigned `PROGRESS`, `STREAK`, `STUDY TIME`, `IMPORTANT`, and `ExamShelf` into squircle pill cards (`rounded-3xl` with subtle glass gradients and vibrant ambient glow). Removed harsh rigid boundaries across `Analytics & Trends`, `DifficultyBreakdown`, and `SubjectIntelligence` for an expansive, borderless dashboard. Redesigned the Unit Detail View into an ultra-premium command center with high-contrast `UNIT 01` badge, glowing completion ring, and modern status pills.
- **Interactive Floating Study Widget Hub.** Introduced `FloatingWidgetHub` — a dockable, draggable floating widget that provides a live study timer with play/pause controls, today's goal ring, and streak counter floating right over your study workflow.

## 18.0.0 — 60/120fps Silky Scrolling, Merged Progress & Goals Shelf, Collapsible Reports & Security Hardening

- **60/120fps Butter-Smooth Scrolling & Lag Fix.** Completely eliminated GPU blur bottlenecks on Android WebViews by optimizing `liquid-glass.css`, hardware layer composition (`LAYER_TYPE_HARDWARE`), and replacing heavy 28px-40px full-screen blur passes with lightweight mathematically smooth gradients and 14px accelerated acrylic glass. Restored native momentum fling scrolling, resolved touch event capture conflicts in `BottomNav` and carousel swipes, and hardened scroll lock restoration to prevent scroll freezing or compositor crashes.
- **Merged Progress & Today's Goals Command Shelf.** Unified `ProgressCard` and `TodayProgressRing` into a single, cohesive ultra-premium command shelf. Combines comprehensive multi-period historical analysis (Today, Yesterday, 1 week, 30 days, Custom, All Time) with real-time daily target tracking: dual progress rings for topics done and study hours, celebration badges when all daily targets are achieved, KPI deltas vs previous periods, and time distribution by subject.
- **Collapsible / Uncollapsible Daily Reports & Forms.** Added fluid accordion containers with spring transitions and persistence for `StudyReport`, `AllSessionsManager`, and `ComparePeriods`. Users can collapse or expand daily reports, search filters, and session managers on demand with persistent state across app launches.
- **Enterprise Security & Vulnerability Hardening.** Neutralized prototype pollution vectors across the cloud sync server, client data imports, and three-way document merge engine with JSON revivers and prototype key rejection. Enforced hardened HTTP response headers (`X-Frame-Options: DENY`, `Strict-Transport-Security`, `Permissions-Policy`, `X-Content-Type-Options: nosniff`), and sanitized MIME types to prevent script execution through virtual uploads.

## 17.1.0 — Unified Liquid Glass 2.0, Lucide navigation, floating header & dashboard sync invitation

- **Unified Liquid Glass 2.0 design system.** Integrated the shared `liquid-glass.css` material layer, matching Quiz Master Pro with ambient multi-radial backdrop refraction, luminous edge borders (`--qmp-glass-edge`), and frosted card depth.
- **Lucide vector navigation.** Upgraded bottom navigation from OS-dependent emojis to crisp Lucide vector icons (`LayoutDashboard`, `BookOpen`, `BarChart2`, `Brain`, `User`), matching active scale animations, dot indicators, and alert badge styling.
- **Floating liquid-glass header.** Upgraded top header to a floating translucent pill with rounded corners (`rounded-[28px]`), hairline top highlight, responsive sync status badge (Syncing / Saved / Error / Local), level pill, quick theme toggle, and avatar trigger.
- **Dashboard guest sign-in card.** Added non-intrusive dismissible sign-in invitation card (`SignInCard`) for guest users on the home dashboard to easily access cloud synchronization.

## 17.0.0 — Liquid Glass, Progress Card, flip clock, readable-everywhere

- **Liquid Glass theme (optional).** Settings → Appearance → Display mode → *Liquid Glass*: frosted, softly lit surfaces floating over a colourful aurora, with a **Light / Dark / Auto** tone (the moon button in the top bar flips the tone). Blur is limited to the big surfaces so scrolling stays smooth.
- **Progress Card + nightly notification.** A new card on Home shows your progress for **Today, Yesterday, 1 week, 30 days, a Custom range or the Complete journey**: goal ring, study time, topics, active days, comparison with the previous period, a bar chart, where your time went, streak, and a Share button. A **nightly notification (11:00 PM by default, change it in Settings → Notifications)** carries today’s numbers and opens the same card. Tonight’s numbers refresh whenever you use the app; the next 13 nights are scheduled too, so it still arrives if you do not open the app.
- **Profile:** Edit profile and Log out are no longer buttons on the main screen — tap the small ✏️ in the corner of the profile card (Log out lives inside, with a confirmation).
- **Units & topics redesigned.** Each unit has a live progress ring around its number, stat chips and a **one-segment-per-topic bar** (done / in progress / to do); topics are compact two-line rows with a status rail, tidy chips and the star and difficulty stacked on the right. About 25 % less wasted side space on phones.
- **Flip clock.** The Home clock now cycles *digital → flip → analog* (tap it). **Exam countdown** uses mechanical flip digits (switch to *classic* by tapping the label) and gains a **Plan & milestones** panel: topics/day and study-hours/day needed (using your own average minutes per topic), ahead/behind-pace verdict, 100/60/30/14/7/3/1-day milestones, **Add to calendar** (.ics with reminders a week, a day and two hours before) and Share.
- **Readable text everywhere.** Several themes define the text colour for accent-coloured fills as white, but ~40 places used it on pale tinted pills (e.g. the *Filtered view* bar) — it vanished. They now use a new theme-aware `accent-ink`. A pixel-level contrast audit of the Home, Syllabus (including filtered), Stats and Profile screens in all five themes also lifted: pale green/yellow/orange/subject-coloured text on light themes, faint “muted/40” labels, and AMOLED / dark-glass accent text that measured **1.2 : 1** on black (accent colours are now lifted on dark canvases).
- **Stability.** Saved settings or data that miss newer fields (older backups, partial imports) are now filled from the defaults on load — previously they crashed the app on start. The Android WebView keeps foreground renderer priority and no longer shows the overscroll stretch; taps respond without the 300 ms delay or grey flash.

## 16.0.0 — Tablet layout, Zoom, one timer, one data panel

- **Tablets fill the screen.** The Android app was locked to portrait, so on a tablet held sideways Android shrank it into a narrow strip with empty space on both sides. Tablets and foldables now rotate freely (respecting your rotation lock) and use the full-width layout with the side navigation; phones stay in portrait. **Profile & Settings** in the side menu now sits right under the tabs, always visible, and the sync banners no longer slide over the menu.
- **Zoom (Settings → Appearance & Display).** Zoom the whole app — text, buttons, dialogs, sheets and previews — from 70 % to 150 %. Move the slider (or use − / + or a preset) to see a **live preview**, then **Apply**; an **Undo** appears for a few seconds. Saved per device (phone and tablet can differ), included in backups, never uploaded.
- **Two timers, not three.** Pomodoro is now part of **Countdown**: switch on **Auto breaks** for focus → short/long break cycles. The Focus Timer, the topic window, the floating mini-timer and the notification all show just **Countdown** and **Stopwatch**. A timer that was running in Pomodoro mode upgrades automatically; older saved sessions are untouched. Break lengths live in *Countdown & Break Preferences*.
- **Backup, Data & Trash is one panel** with three tabs — **Download**, **Restore**, **Trash** (with a count badge). Searching “trash” or “restore” opens the right tab.
- **Removed Export & Documentation** (the documentation / source-manifest downloads). Backups, verification and restore are unchanged.
- **Settings search sits under the AI Tutor card**, with its suggestion chips, and stays in reach below the title bar while you scroll.
- **Premium status card.** One verdict (*All systems healthy* / *Almost there* / *Needs attention*) over four equal tiles — Cloud, Backup, Storage, App — with no sideways scrolling; each tile jumps to its setting.
- Drag-to-reorder and swipe gestures keep working at every zoom level.

## 15.1.0 — Profile editor, Data Center, exact backups, full-settings sync

- **One profile section:** a single profile card with **Edit profile** and **Log out**. The editor sheet covers name, photo (upload or emoji), cover colour, password change, log out and delete account, with validation and an unsaved-changes guard. Guests get a tailored version.
- **Search on top:** the settings search now lives in a sticky header that stays visible while you scroll; results scroll into view. "logout", "password", "download", "verify" … all find their setting.
- **Live status strip:** cloud sync, last backup, storage protection and app version — each chip jumps to the relevant setting.
- **Data Center (Settings → Backup, Data & Trash):** download everything from this device or the **cloud copy**, run a backup self-test, compare every section with the cloud (in sync / uploading / only on device …), and browse an A–Z inventory of everything stored.
- **Exact backups (format v8):** every stored value is saved byte-for-byte with a SHA-256 per item and an overall checksum. Restore verifies the file first, takes a safety snapshot, writes the exact values, reads every key back, and can also replace the cloud copy. Keys outside the data catalog can never be written by a backup file. The AI key is only included if you opt in.
- **Fixed lossy backups:** string settings such as the dashboard clock style used to be exported as `null`; notification times and several other preferences were missing. All are now included and verified.
- **Every setting syncs:** clock style, calendar options, notification & reminder times and onboarding now follow your account (AI keys stay on the device).
- **First sync of a new device prefers your account's settings** over start-up defaults instead of overwriting them.
- **Logout is bulletproof:** the saved session is always removed, even if the server can't be reached; a reload can no longer sign you back in. Profile name changes are applied instantly and kept if the profile can't be fetched.

## 15.0.1 — Fix: endless "Changes from another device were applied" refresh loop

- **Root cause:** on a fresh sign-in the app creates default values (study sessions, excluded subjects…) while the first sync round-trip is in flight. The sync had read the device data *before* that round-trip, so when it finished it treated the new values as deleted, wiped them and reloaded the app — which created them again, forever.
- The sync now reads device data after the network pull, and never overwrites or deletes anything that changed on the device during the sync; those newer values are uploaded by a follow-up sync (and keep the right merge ancestor).
- Safety net: automatic cloud-refreshes are limited to 2 per 30 s; after that you get a "Refresh" button instead of a loop.
- Copy cleanup: removed leftover references to the old self-hosted sync server.

## 15.0.0 — Supabase accounts & free cloud sync

- Email + password accounts and multi-device sync now run on **Supabase (free tier)** instead of the self-hosted Node server. Same offline-first engine and three-way merge.
- Per-user **Row-Level Security**: sync tables are read-only to clients and written only through version-checked database functions scoped to `auth.uid()`.
- First sign-in keeps an untouched local copy of on-device data and verifies the upload before finishing.
- See `SUPABASE_SETUP.md`.

## 14.1.0 — Notification that opens your topic

- **Tap the running timer → your topic.** Tapping the notification (or the floating timer) opens the window of the topic you are studying, with its live timer card. With no topic linked it opens the Focus Timer. Works from a cold start (waits for your syllabus to load).
- **Topic name first.** The notification title is the topic; below it `Mode • Subject › Unit`, and the subject name in the header. The subject colour is the accent.
- **Always on top, expanded where Android allows.** The card is owned by a foreground service, which Android sorts to the top of the shade (the position expanded by default). The compact form already shows topic, live time, Pause and Save.
- **Live progress bar** for Pomodoro and Countdown (refreshes every 20 s) and a Start time / Remaining / Status details row.
- **Sturdier.** Survives swiping the app away; if the system refuses the service the card falls back to a normal ongoing notification and the service is not retried.
- "Open topic window" button in the Focus Timer sheet.

## 14.0.0 — Cloud accounts & multi-device sync

**A real sign-in system**
- Premium sign-in / create-account screen replaces the old name-only landing page: email + password, show/hide, strength meter, confirm field, remember-me, and an honest “Forgot password?” path via the server CLI.
- Accounts live on **your own sync server** (`server/`): scrypt password hashing, 30-minute access tokens, rotating 90-day refresh tokens, per-IP and per-email rate limits, optional origin allow-list.
- Guest mode is now a first-class choice: “Continue offline on this device” keeps everything local, is remembered across reloads, and can be upgraded to an account later without losing a topic (existing device data is uploaded on the first sync).

**Multi-device sync that cannot silently delete work**
- Background engine: pushes 2.5 s after you stop editing, pulls every 45 s, on reconnect and on app resume. Nothing waits for the network.
- Sections are merged **three-way** against the last synced copy — subjects → units → topics → individual fields, plus sessions, daily logs, todos, reminders, notes, achievements, coins and settings.
- Optimistic concurrency: every push names the document version it merged against; a concurrent edit returns `409` with the current document, and the client merges and retries instead of overwriting.
- Unresolvable field differences are kept and listed in **Cloud sync → Recovery**, never dropped silently.
- First contact with an account that already has data asks once: **Merge both · Use cloud · Use device** — the choice applies to that one sync and is never replayed later.

**Cloud Sync Center**
- Live status, last sync, cloud version, pending changes and payload size.
- Device list with last activity, rename this device, remote sign-out and “sign out every other device”.
- Restore points: the last 20 accepted versions on the server, restorable in one tap.
- Conflicts log, full refresh, download/upload between device and cloud, clear cloud copy, delete account.
- Settings → Cloud & Sync entry, header cloud indicator, and a new `/cloud` overlay route.

**Server (`server/`)**
- Single-file, zero-dependency Node API with atomic JSON storage (`server/data/users/*.json`), HMAC tokens, revision history and health endpoint.
- `Dockerfile`, `docker-compose.yml`, `server/README.md` (Render/Fly/Railway/VPS + nginx + systemd), `reset-password.mjs`.
- `reset-password.mjs` works against a **running** server: accounts are re-read from disk before each request, so the new password and the “sign out every device” revocation apply immediately (and a queued write can no longer resurrect the old hash).
- `server/.env.example` documents every switch (port, data dir, secret, origins, proxy trust, payload caps).
- Tests: 15 API integration tests + 11 three-way merge tests (`npm run test:server`).

**Android APK**
- A build that ships without a configured server no longer dead-ends on sign-in: the screen says so, opens the address field immediately, and keeps “Continue offline on this device” one tap away.
- Signed-out **Cloud sync** now offers both “Create an account” and “I already have an account”, and shows which server it is pointing at.
- Release pages are generated from this changelog (`scripts/release-notes.mjs`), so the download page always explains what actually changed.

**Polish & fixes**
- The service worker never caches `/api` (a stale pull would look like data loss).
- Debounced localStorage writers pause during a cloud merge so a stale React state cannot overwrite merged data before the app reloads.
- Profile photo and cover gradient now follow the account across devices.
- `npm run dev` proxies `/api` to the local sync server; `VITE_CLOUD_URL` + an in-app server field cover web, self-hosting and the APK.

## 13.0.0 — Focus Timer release

**One timer, zero confusion**
- 🍅 Pomodoro Timer and ⏱️ Study Timer (plus the old Topic Timer sheet) are now ONE **Focus Timer** with three clearly named modes: 🍅 Pomodoro · ⏳ Countdown · ⏱️ Stopwatch. Same engine, names, icons and presets in the timer sheet, inside every topic, in the floating mini-timer and in the notification.
- Pomodoro and Countdown remember their own lengths; switching mode mid-session is blocked with a clear message instead of silently corrupting the session.
- The timer is wall-clock based and persisted: it survives closing the app, a crash or an Android memory kill, and a countdown that ends while the app is closed is logged once on the next launch.
- Fixed: sessions were always labelled "[Pomodoro]" with the *end* time as start time; sessions now record the real mode, start and end time and the session note.
- Fixed: a "leave site?" prompt appeared every time the app closed.
- Sessions under 30 s are not logged; Stop & Save logs the exact time studied so far (also for part-finished Pomodoro / Countdown blocks).

**Ultra-premium notification (Android)**
- Custom live card: big system chronometer (keeps counting with the screen off), subject chip, Running/Paused status, Pause/Resume · Stop & Save · Notes, session-details row and View Report · History · Settings shortcuts, plus a compact version that already has Pause and Save.
- New default-importance silent channel so the card is shown in the main section and expanded by default where the launcher allows it.
- Pause/Resume works with the app closed; taps are queued with their timestamp and applied exactly on next launch.
- The notification and end alarm are no longer cancelled when the app is swiped away. Quiet "Session saved" receipt.

**Profile photo, icon, splash**
- Fixed: uploaded profile photos were saved but drawn as raw text (`/__files/…`). Photos are now cropped to a compact square, stored self-contained and recognised everywhere; the remove button works on touch screens.
- Custom app icon is pushed to the Android layer: pinned home-screen icon updates in place, recent-apps icon and notification icon follow.
- New premium splash (native Android launch theme + animated web splash showing your own icon).
- Version label now shows the real release (was a hard-coded "v7.0").
