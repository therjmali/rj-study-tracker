export type ItemId =
  | 'analytics' | 'achievements'
  | 'displayMode' | 'appSkin' | 'perfMode' | 'accent' | 'textLayout' | 'zoom'
  | 'studentMode' | 'goals' | 'exams' | 'srs' | 'streakRules'
  | 'pomodoroTool' | 'pomodoroPrefs'
  | 'reminders'
  | 'aiDevice'
  | 'aiPortalEngine' | 'aiPortalContext' | 'aiPortalSessions'
  | 'appIcon'
  | 'notifications'
  | 'autoBackup'
  | 'cloudSync' | 'profile' | 'dataHub'
  | 'appUpdate'
  | 'shortcuts' | 'help';

export interface ItemMeta {
  id: ItemId;
  icon: string;
  title: string;
  description: string;
  keywords: string[];
}

export type GroupId = 'account' | 'study' | 'app' | 'data';

export interface CategoryMeta {
  id: string;
  group: GroupId;
  icon: string;
  title: string;
  subtitle: string;
  items: ItemMeta[];
}

/** Parent headings that organise the category cards (category → setting is the child level) */
export const SETTINGS_GROUPS: { id: GroupId; label: string }[] = [
  { id: 'account', label: 'Account' },
  { id: 'study', label: 'Study' },
  { id: 'app', label: 'App & look' },
  { id: 'data', label: 'Data & support' },
];

export const SETTINGS_CATEGORIES: CategoryMeta[] = [
  {
    id: 'account', group: 'account', icon: '👤', title: 'Profile & Cloud', subtitle: 'Your profile, password, log out, devices and sync',
    items: [
      { id: 'profile', icon: '✏️', title: 'Edit Profile', description: 'Change your name, photo and cover, update your password, or log out', keywords: ['profile', 'name', 'photo', 'avatar', 'picture', 'cover', 'email', 'password', 'account', 'logout', 'log out', 'sign out', 'signout', 'edit', 'personal', 'information', 'delete account'] },
      { id: 'cloudSync', icon: '☁️', title: 'Account & Devices', description: 'Sign in, sync now, see every device, restore points and conflicts', keywords: ['cloud', 'sync', 'account', 'login', 'sign in', 'sign up', 'password', 'device', 'devices', 'multi device', 'restore point', 'backup', 'online', 'server', 'merge', 'conflict', 'email'] },
    ],
  },
  {
    id: 'insights', group: 'study', icon: '📊', title: 'Progress & Rewards', subtitle: 'Your stats, streaks, badges and XP',
    items: [
      { id: 'analytics', icon: '📈', title: 'Study Analytics', description: 'Lifetime stats, difficulty breakdown, calendar and subject progress', keywords: ['stats', 'statistics', 'progress', 'breakdown', 'chart', 'heatmap', 'lifetime', 'time'] },
      { id: 'achievements', icon: '🏆', title: 'Achievements & Rewards', description: 'Badges, XP, levels, coins and the reward store', keywords: ['badge', 'xp', 'level', 'milestone', 'gamification', 'coins', 'store', 'streak'] },
    ],
  },
  {
    id: 'appearance', group: 'app', icon: '🎨', title: 'Themes & Wallpapers', subtitle: '44+ AntiGem themes, 18 scenic worlds, custom photo, JSON studio & text layout',
    items: [
      { id: 'perfMode', icon: '⚡', title: 'Performance', description: 'Smooth mode for zero lag — Auto, Smooth or Full effects', keywords: ['performance', 'lag', 'smooth', 'fast', 'slow', 'blur', 'battery', 'fps', 'jank', 'speed'] },
      { id: 'displayMode', icon: '🌗', title: 'Color Theme Mode', description: 'Auto (System), Light or Dark display mode', keywords: ['theme', 'dark', 'light', 'auto', 'system', 'mode', 'amoled', 'night'] },
      { id: 'appSkin', icon: '🌈', title: 'Themes, Wallpapers & Custom Studio', description: '44+ built-in themes, 18 scenic wallpapers, custom photo Fade/Soften, auto-rotate & JSON studio', keywords: ['skin', 'theme', 'wallpaper', 'scenic', 'picture', 'photo', 'blur', 'fade', 'aurora', 'nord', 'dracula', 'porcelain', 'discord', 'starry night', 'nebula', 'mountain mist', 'custom theme', 'json', 'auto', 'rotate', 'open', 'launch', 'palette'] },
      { id: 'accent', icon: '🎨', title: 'Quick Accent Presets', description: 'Instant curated accent presets', keywords: ['color', 'colour', 'accent', 'palette', 'tint', 'highlight'] },
      { id: 'zoom', icon: '🔍', title: 'Zoom', description: 'Zoom the whole app in or out, with a live preview', keywords: ['zoom', 'scale', 'magnify', 'bigger', 'smaller', 'larger', 'enlarge', 'shrink', 'size', 'tablet', 'landscape', 'display', 'percent', 'fit', 'whole app', 'everything', 'preview', 'pinch', 'in', 'out'] },
      { id: 'textLayout', icon: '🔤', title: 'Text Size & Layout', description: 'Unit, module and topic font sizes, presets and row density', keywords: ['text', 'font', 'size', 'bigger', 'smaller', 'large', 'small', 'universal', 'density', 'compact', 'spacious', 'spacing', 'readable', 'unit', 'module', 'topic', 'layout'] },
    ],
  },
  {
    id: 'study', group: 'study', icon: '🎓', title: 'Study Setup', subtitle: 'Your exam, goals, exam dates and revision plan',
    items: [
      { id: 'studentMode', icon: '🩺', title: 'Student Mode & Exam Labels', description: 'Nursing or Agriculture mode and the exam names shown in the app', keywords: ['mode', 'nursing', 'agriculture', 'student', 'agro', 'nurse', 'norcet', 'exam', 'label', 'branding'] },
      { id: 'goals', icon: '🎯', title: 'Study Goals & Targets', description: 'Daily, weekly and monthly hours and topic targets', keywords: ['goal', 'target', 'daily', 'weekly', 'monthly', 'hours', 'topics', 'plan'] },
      { id: 'exams', icon: '⏳', title: 'Exam Countdown', description: 'Add exam dates and track the days left', keywords: ['exam', 'countdown', 'date', 'deadline', 'days left', 'test'] },
      { id: 'streakRules', icon: '🔥', title: 'Streak Rules', description: 'Minimum study time for a streak day and weekly rest days', keywords: ['streak', 'rest', 'day off', 'minimum', 'minutes', 'freeze', 'weekend', 'sunday'] },
      { id: 'srs', icon: '🧠', title: 'Spaced Repetition', description: 'Revision intervals for easy, medium and hard topics', keywords: ['srs', 'spaced', 'repetition', 'interval', 'review', 'revision', 'memory', 'schedule'] },
    ],
  },
  {
    id: 'focus', group: 'study', icon: '⏱️', title: 'Focus & Productivity', subtitle: 'Focus Timer and session preferences',
    items: [
      { id: 'pomodoroTool', icon: '⏱️', title: 'Focus Timer', description: 'Countdown (with auto breaks) or Stopwatch — start a session right here', keywords: ['pomodoro', 'countdown', 'auto breaks', 'timer', 'focus', 'session', 'stopwatch', 'start', 'productivity'] },
      { id: 'pomodoroPrefs', icon: '⚙️', title: 'Countdown & Break Preferences', description: 'Default length, auto-break lengths, auto-start and sound', keywords: ['pomodoro', 'timer', 'break', 'duration', 'minutes', 'sound', 'beep', 'auto start', 'focus'] },
    ],
  },
  {
    id: 'notifications', group: 'app', icon: '🔔', title: 'Reminders & Notifications', subtitle: 'Pop-up reminders, daily study alerts and timer alerts',
    items: [
      { id: 'reminders', icon: '⏰', title: 'Pop Reminders', description: 'Create, edit and schedule reminders and sticky notes', keywords: ['reminder', 'notification', 'alert', 'pop', 'bell', 'sticky', 'note', 'notify', 'schedule'] },
      { id: 'notifications', icon: '🔔', title: 'Notifications', description: 'Daily study reminders and timer / stopwatch alerts with quick actions', keywords: ['notification', 'reminder', 'alert', 'timer', 'pomodoro', 'stopwatch', 'daily', 'time', 'push'] },
    ],
  },
  {
    id: 'aiPortal', group: 'app', icon: '🤖', title: 'AI Tutor', subtitle: 'Default engine, study data privacy, redaction, consent & sessions',
    items: [
      { id: 'aiPortalEngine', icon: '✨', title: 'Default AI Engine', description: 'Choose AI in App, Claude, or Gemini as your default AI Tutor engine', keywords: ['ai', 'tutor', 'portal', 'engine', 'default', 'claude', 'gemini', 'in app', 'switch', 'provider'] },
      { id: 'aiPortalContext', icon: '📎', title: 'Study Data Context & Privacy', description: 'Digest tier (Smart, Compact, Full JSON) and optional redaction toggles', keywords: ['ai', 'tutor', 'context', 'digest', 'smart', 'compact', 'full', 'json', 'privacy', 'redaction', 'name', 'notes', 'mood', 'time logs', 'deadlines', 'attach', 'secrets'] },
      { id: 'aiPortalSessions', icon: '🛡️', title: 'AI Consent & Sessions', description: 'Reset third-party consent or sign out of Claude / Gemini individually', keywords: ['ai', 'tutor', 'consent', 'reset', 'sign out', 'logout', 'claude', 'gemini', 'session', 'cookies', 'clear'] },
    ],
  },
  {
    id: 'ai', group: 'app', icon: '✨', title: 'AI Keys, Icon & Device', subtitle: 'API keys, custom app icon, storage and offline status',
    items: [
      { id: 'appIcon', icon: '🖼️', title: 'App Icon & Launch Screen', description: 'Pick a home-screen icon design or use your own picture', keywords: ['icon', 'logo', 'app icon', 'upload', 'image', 'launcher', 'home screen', 'custom', 'splash', 'launch screen', 'picture', 'gallery', 'theme'] },
      { id: 'aiDevice', icon: '🔑', title: 'AI Tutor & Device Storage', description: 'Add your own AI key, check storage protection and offline mode', keywords: ['ai', 'api', 'key', 'gemini', 'claude', 'openai', 'tutor', 'chat', 'mcq', 'storage', 'offline', 'persistent', 'device', 'model'] },
    ],
  },
  {
    id: 'data', group: 'data', icon: '💾', title: 'Data & Backup', subtitle: 'Backups, automatic backup, restore, trash and reset',
    items: [
      { id: 'autoBackup', icon: '💾', title: 'Automatic Backups', description: 'Daily backup on first open, custom times, chosen folder', keywords: ['backup', 'auto', 'download', 'folder', 'daily', 'schedule', 'export', 'storage'] },
      { id: 'dataHub', icon: '🗄️', title: 'Backup, Data & Trash', description: 'Download and verify everything, restore or reset, and recover deleted subjects — all in one place', keywords: ['data', 'download', 'export', 'backup', 'cloud copy', 'verify', 'self test', 'inventory', 'a-z', 'az', 'all data', 'all settings', 'checksum', 'integrity', 'compare', 'sync status', 'size', 'storage', 'import', 'restore', 'json', 'reset', 'clear', 'history', 'delete', 'merge', 'upload', 'file', 'recover', 'trash', 'bin', 'deleted', 'remove', 'empty'] },
    ],
  },
  {
    id: 'help', group: 'data', icon: '❓', title: 'Updates & Help', subtitle: 'App updates, guides and keyboard shortcuts',
    items: [
      { id: 'appUpdate', icon: '⬆️', title: 'Check for updates', description: 'See what is new, download and install the latest version in one tap', keywords: ['update', 'upgrade', 'version', 'install', 'apk', 'release', 'new'] },
      { id: 'shortcuts', icon: '⌨️', title: 'Keyboard Shortcuts', description: 'Shortcuts for search, undo, redo and closing dialogs', keywords: ['keyboard', 'shortcut', 'hotkey', 'ctrl', 'undo', 'redo', 'key'] },
      { id: 'help', icon: '📖', title: 'Help & Onboarding Guide', description: 'A tour of every feature in the app', keywords: ['help', 'guide', 'tutorial', 'onboarding', 'faq', 'tour', 'how to', 'support'] },
    ],
  },
];
