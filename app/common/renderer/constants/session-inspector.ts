import type {ValueOf} from '../types/utility.js';

export const MJPEG_STREAM_CHECK_INTERVAL = 1000;
export const SESSION_EXPIRY_PROMPT_TIMEOUT = 60 * 60 * 1000; // Give user 1 hour to reply
export const REFRESH_DELAY_MILLIS = 500;
// How often to re-fetch the screenshot/source on their own, so the Inspector eventually catches
// up with app state changes that weren't driven by an Inspector-initiated action (e.g. a timer
// in the app-under-test). Deliberately not "live" - just frequent enough that the Inspector
// doesn't stay stuck showing a stale screen indefinitely. Only applies outside MJPEG mode, which
// already streams continuously.
export const AUTO_REFRESH_INTERVAL = 3000;

// Fired on 'window' after every applyClientMethod call to ask <SessionInspector> to recompute the
// screenshot's scale ratio/container width. Deliberately a custom event, not a real 'resize' -
// dispatching an actual 'resize' event here used to also reach antd's Dropdown/rc-trigger popup
// handling (which auto-closes contextMenu-triggered popups on window resize), silently closing
// the Flutter right-click context menu and any open Enter/Check Text modal on every periodic
// auto-refresh tick.
export const SCREENSHOT_SCALE_REFRESH_EVENT = 'appium-inspector:screenshot-scale-refresh';

export const APP_MODE = {
  NATIVE: 'native',
  WEB_HYBRID: 'web_hybrid',
} as const;

export type AppMode = ValueOf<typeof APP_MODE>;

export const NATIVE_APP = 'NATIVE_APP';
// The context name appium-flutter-driver's own context switch (see 'context.ts') resumes Flutter
// widget-tree automation with, the counterpart to NATIVE_APP above.
export const FLUTTER_CONTEXT = 'FLUTTER';

export const UNKNOWN_ERROR = 'unknown error';
export const SESSION_EXPIRED = 'Session Expired';

export const INSPECTOR_TABS = {
  SOURCE: 'source',
  COMMANDS: 'commands',
  GESTURES: 'gestures',
  RECORDER: 'recorder',
  SESSION_INFO: 'sessionInfo',
} as const;

export type InspectorTab = ValueOf<typeof INSPECTOR_TABS>;

export const CLIENT_FRAMEWORKS = {
  DOTNET_NUNIT: 'dotNetNUnit',
  JS_WDIO: 'jsWdIo',
  JS_OXYGEN: 'jsOxygen',
  JAVA_JUNIT4: 'java', // historical
  JAVA_JUNIT5: 'javaJUnit5',
  PYTHON: 'python',
  ROBOT: 'robot',
  RUBY: 'ruby',
  DART_INTEGRATION_TEST: 'dartIntegrationTest',
  DART_PATROL: 'dartPatrol',
} as const;

export type ClientFramework = ValueOf<typeof CLIENT_FRAMEWORKS>;
