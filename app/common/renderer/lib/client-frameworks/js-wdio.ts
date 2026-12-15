import refractorJs from 'refractor/javascript';

import {ALL_STRATEGIES} from '../../constants/locator-strategies.js';
import type {LocatorStrategy} from '../../constants/locator-strategies.js';
import type {FlutterFinder, PointerActions} from '../../types/client-framework.js';
import CommonClientFramework from './common.js';

// wdio allows to specify strategy as a locator prefix
const STRATEGIES: LocatorStrategy[] = [
  // W3C
  ALL_STRATEGIES.CSS,
  ALL_STRATEGIES.LINK_TEXT,
  ALL_STRATEGIES.PARTIAL_LINK_TEXT,
  ALL_STRATEGIES.TAG_NAME,
  ALL_STRATEGIES.XPATH,
  // Custom
  ALL_STRATEGIES.ID,
  ALL_STRATEGIES.NAME,
  ALL_STRATEGIES.CLASS_NAME,
  ALL_STRATEGIES.ACCESSIBILITY_ID,
  ALL_STRATEGIES.IOS_PREDICATE,
  ALL_STRATEGIES.IOS_CLASS_CHAIN,
  ALL_STRATEGIES.ANDROID_UIAUTOMATOR,
  // ALL_STRATEGIES.ANDROID_PREDICATE,
  // ALL_STRATEGIES.ANDROID_CLASS_CHAIN,
  // ALL_STRATEGIES.TEXT,
  ALL_STRATEGIES.ANDROID_VIEWTAG,
  ALL_STRATEGIES.ANDROID_DATAMATCHER,
  ALL_STRATEGIES.ANDROID_VIEWMATCHER,
  // ALL_STRATEGIES.WIN_UIAUTOMATION,
];

export default class JsWdIoFramework extends CommonClientFramework {
  static readableName = 'JS/TS - WebdriverIO';
  static refractorLang = 'js';
  static refractorLib = refractorJs;

  wrapWithBoilerplate(code: string): string {
    return `// This sample code supports WebdriverIO client >=9.7.0
// (npm i --save webdriverio)
// Then paste this into a .js or .ts file and run with Node
// (modern Node can run TypeScript files directly if types are strippable):
// node <file>.js
// or: node <file>.ts

import {remote} from 'webdriverio';
import {execSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {appendFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

// Writes progress messages and input prompts to a separate log file too, alongside the console -
// tail it in another terminal (\`tail -f test-script-progress.log\`) to follow along without
// Appium/WebdriverIO's own much noisier logging burying them.
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROGRESS_LOG_PATH = join(SCRIPT_DIR, 'test-script-progress.log');
function log(message) {
  console.log(message);
  const timestamp = new Date().toISOString();
  appendFileSync(PROGRESS_LOG_PATH, \`[\${timestamp}] \${message}\\n\`);
}

// Saves the current page source to a file whenever retryFlutterAction times out, so the actual
// field values/screen state at the moment of failure can be inspected afterwards without needing
// to reproduce the failure on the device again.
async function dumpPageSourceOnFailure(driver, label) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const path = join(SCRIPT_DIR, \`test-script-failure-\${timestamp}.xml\`);
  try {
    const src = await driver.getPageSource();
    writeFileSync(path, src);
    log(\`Saved page source on failure: \${path} (\${label})\`);
  } catch (e) {
    log(\`Failed to save page source on failure too: \${e.message}\`);
  }
}

// Waits for the page source to stop changing between consecutive reads, instead of a fixed sleep -
// there's no driver command to wait for Flutter's frame scheduler to go idle, so two identical
// reads in a row are used as a stand-in signal that rendering has settled. Deliberately doesn't
// sleep between polls (some apps treat a period with zero driver activity as "idle" and can react
// to it, e.g. surfacing an unrelated interstitial) - it just calls getPageSource() back to back,
// so the only gap between polls is that call's own round-trip time.
async function waitForPageSourceStable(driver, {timeoutMs = 3000} = {}) {
  const deadline = Date.now() + timeoutMs;
  let previous = await driver.getPageSource();
  while (Date.now() < deadline) {
    const current = await driver.getPageSource();
    if (current === previous) {
      return;
    }
    previous = current;
  }
}

// Only app-independent helpers belong in this boilerplate (the generated code itself only calls
// log, dumpPageSourceOnFailure, retryFlutterAction and promptForInput). Operations specific to one
// app - dismissing its coach marks, finding its back icon or consent button by position, etc. -
// belong in that project's own test helper module.

async function tapAtFraction(driver, xFrac, yFrac) {
  const rect = await driver.getWindowRect();
  await driver.action('pointer')
    .move({ duration: 0, x: Math.round(rect.width * xFrac), y: Math.round(rect.height * yFrac) })
    .down({ button: 0 })
    .pause(50)
    .up({ button: 0 })
    .perform();
}

// Elements that don't fit on screen (a list item below the fold, a form field further down a
// scrollable form) can be missing from getPageSource() entirely, or fail to actually receive
// enterText even when a locator for them resolves - scroll them into view first.
async function scrollScreenDown(driver) {
  const rect = await driver.getWindowRect();
  await driver.action('pointer')
    .move({ duration: 0, x: Math.round(rect.width * 0.5), y: Math.round(rect.height * 0.75) })
    .down({ button: 0 })
    .pause(50)
    .move({ duration: 300, x: Math.round(rect.width * 0.5), y: Math.round(rect.height * 0.3) })
    .up({ button: 0 })
    .perform();
  await new Promise((resolve) => setTimeout(resolve, 500));
}

// Waits out a real-world delay (e.g. an SMS/voice verification call) while logging remaining time
// periodically, rather than sleeping silently. Pass 'driver' to poll getPageSource() instead of
// sleeping between log ticks - some apps treat a period with zero driver activity as "idle" and
// react to it (see waitForPageSourceStable above); omit it to sleep normally.
async function waitWithProgress(durationMs, message, intervalMs = 10000, driver = null) {
  const deadline = Date.now() + durationMs;
  while (Date.now() < deadline) {
    const remainingSec = Math.ceil((deadline - Date.now()) / 1000);
    log(\`\${message} (about \${remainingSec}s remaining)\`);
    const tickDeadline = Math.min(Date.now() + intervalMs, deadline);
    if (driver) {
      while (Date.now() < tickDeadline) {
        await driver.getPageSource();
      }
    } else {
      await new Promise((resolve) => setTimeout(resolve, tickDeadline - Date.now()));
    }
  }
  log(\`\${message} - done\`);
}

// Taps, then verifies the expected next screen/element actually appeared - if not, retries the tap
// (up to maxAttempts times) instead of just waiting longer. Necessary whenever a tap can silently
// fail to have any effect (a stray interstitial covered it, the app was mid-transition, etc.) -
// simply extending the verification timeout doesn't help there, since nothing is going to change
// until the tap is repeated.
async function tapUntilVerified(driver, tapFn, verifyAction, verifyIsDone, verifyErrorMessage, {maxAttempts = 5, verifyTimeoutMs = 5000} = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await tapFn();
    try {
      await retryFlutterAction(driver, verifyAction, verifyIsDone, verifyErrorMessage, {timeoutMs: verifyTimeoutMs, intervalMs: 300});
      return;
    } catch (e) {
      log(\`\${verifyErrorMessage} - not reached after tapping. Retrying (attempt \${attempt}).\`);
    }
  }
  throw new Error(\`Still not reached after \${maxAttempts} attempts: \${verifyErrorMessage}\`);
}

// Prompts on stdin for a value that must differ on every run (e.g. a patient card number the
// app-under-test rejects as a duplicate) - see any 'enterText' step below with a comment
// referencing this.
async function promptForInput(question) {
  log(\`[waiting for input] \${question}\`);
  const rl = createInterface({input: process.stdin, output: process.stdout});
  try {
    return await rl.question(\`\${question} \`);
  } finally {
    rl.close();
  }
}

// Retries a Flutter-driver action (tap/enterText/checkExistence/checkText all resolve their
// target locator live against appium_handler.dart's page source) until 'isDone(foundBy)' returns
// true or 'timeoutMs' elapses, refreshing the page source before each attempt.
//
// Two things make this necessary rather than a single attempt:
// - appium_handler.dart only refreshes its cached page source when 'getPageSource' is called, and
//   a generated script is a brand new session that's never called it at all - without a refresh
//   here, the cache is empty and every locator-based action fails to resolve, immediately and
//   every time.
// - Even with a fresh page source, the target widget frequently doesn't exist *yet* right after a
//   previous action - e.g. search results that only appear once the app finishes processing a
//   text change. A single immediate attempt races that; retrying gives it time to show up.
async function retryFlutterAction(driver, action, isDone, errorMessage, {timeoutMs = 5000, intervalMs = 300} = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await driver.getPageSource();
    const result = await driver.performActions([
      {type: 'pointer', id: 'finger1', parameters: {pointerType: 'touch'}, actions: [action]},
    ]);
    let {foundBy} = JSON.parse(result.response.message);
    // A widget appium_handler.dart deliberately couldn't resolve a locator for (e.g. a raw
    // coordinate tap as a last resort) should read as "not found" here, not as the literal
    // 4-character string "null" a naive null field would otherwise serialize as.
    if (foundBy === 'null') {
      foundBy = null;
    }
    if (isDone(foundBy)) {
      return result;
    }
    if (Date.now() >= deadline) {
      await dumpPageSourceOnFailure(driver, errorMessage);
      throw new Error(errorMessage);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

async function main () {
  const caps = ${JSON.stringify(this.caps, null, 2)}
  const driver = await remote({
    protocol: ${this.quote(this.serverUrlParts.protocol)},
    hostname: ${this.quote(this.serverUrlParts.host)},
    port: ${this.serverUrlParts.port},
    path: ${this.quote(this.serverUrlParts.path)},
    capabilities: caps
  });
${this.indent(code, 2)}
  await driver.deleteSession();
}

main().catch((e) => log(e.stack || e.message || e));`;
  }

  addComment(comment: string): string {
    return `// ${comment}`;
  }

  codeFor_findAndAssign(strategy: LocatorStrategy, locator: string, localVar: string, isArray?: boolean): string {
    if (!STRATEGIES.includes(strategy)) {
      return this.handleUnsupportedLocatorStrategy(strategy, locator);
    }
    if (isArray) {
      return `const ${localVar} = await driver.$$(${JSON.stringify(`${strategy}:${locator}`)});`;
    } else {
      return `const ${localVar} = await driver.$(${JSON.stringify(`${strategy}:${locator}`)});`;
    }
  }

  codeFor_elementClick(varName: string, varIndex: number | undefined): string {
    return `await ${this.getVarName(varName, varIndex)}.click();`;
  }

  codeFor_elementClear(varName: string, varIndex: number | undefined): string {
    return `await ${this.getVarName(varName, varIndex)}.clearValue();`;
  }

  codeFor_elementSendKeys(varName: string, varIndex: number | undefined, text: string): string {
    return `await ${this.getVarName(varName, varIndex)}.addValue(${JSON.stringify(text)});`;
  }

  /**
   * Builds a 'retryFlutterAction(...)' call (see the boilerplate above) carrying a resolved
   * Flutter locator ('flutterFinder': {foundBy, value}) instead of a raw coordinate - the same
   * '{type, foundBy, value, ...}' action shape Appium Inspector's own screenshot-driven
   * tap/enterText/checkText/checkExistence actions send (see 'inspector-driver.js#executeMethod').
   * 'appium_handler.dart' resolves the locator live against the *current* page source (see its
   * '_findNodeByLocator'), so unlike a raw coordinate tap this keeps working if the app's layout
   * shifts between recording and replay - the reliability Dart's 'find.byXxx(...)' gets from
   * being in-process, without needing to be.
   *
   * @param type 'tap' or 'enterText'
   * @param extraFields additional fields to merge into the action (e.g. 'text' for
   *   'enterText')
   */
  codeFor_flutterPerformAction(
    type: string,
    flutterFinder: FlutterFinder,
    extraFields: Record<string, unknown> = {},
  ): string {
    const action = {type, foundBy: flutterFinder.foundBy, value: flutterFinder.value, ...extraFields};
    const errorMessage = `Could not resolve the widget to ${type} (foundBy=${flutterFinder.foundBy}, value=${flutterFinder.value})`;
    return `await retryFlutterAction(driver, ${JSON.stringify(action)}, (foundBy) => Boolean(foundBy), ${JSON.stringify(errorMessage)});`;
  }

  /**
   * Scales recorded pixel coordinates to whatever device the *generated* script actually runs
   * against, using their ratio to the screen size at recording time (this framework instance's
   * 'windowSize' - the live device size when the code was generated, see 'Recorder.jsx'). A raw
   * pixel coordinate is otherwise meaningless across devices with a different resolution - one
   * recorded on a phone can land anywhere (or off-screen) on a tablet. Falls back to the literal
   * recorded pixels, with a comment, if no window size was known when this code was generated.
   *
   * @param points x/y pairs to scale, in recorded-pixel space
   * @returns 'rectDecl' is a statement
   *   declaring the local variable the expressions in 'points' reference (empty string when
   *   falling back to literal pixels, since nothing needs declaring in that case)
   */
  codeForScaledCoordinates(points: Array<[number, number]>): {rectDecl: string; points: Array<[string, string]>} {
    if (!this.windowSize?.width || !this.windowSize?.height) {
      return {
        rectDecl: `${this.addComment(
          'Recording device screen size unknown - using the literal recorded pixel coordinates, which will only land correctly on a device with the same resolution',
        )}\n`,
        points: points.map(([x, y]) => [`${x}`, `${y}`]),
      };
    }
    const rectVar = this.getNewLocalVar();
    const {width, height} = this.windowSize;
    return {
      rectDecl: `const ${rectVar} = await driver.getWindowRect();\n`,
      points: points.map(([x, y]) => [
        `Math.round(${rectVar}.width * ${(x / width).toFixed(4)})`,
        `Math.round(${rectVar}.height * ${(y / height).toFixed(4)})`,
      ]),
    };
  }

  codeFor_tap(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    pointerActions: PointerActions,
    flutterFinder?: FlutterFinder,
  ): string {
    if (flutterFinder) {
      return this.codeFor_flutterPerformAction('tap', flutterFinder);
    }
    const {x, y} = this.getTapCoordinatesFromPointerActions(pointerActions);
    const {rectDecl, points} = this.codeForScaledCoordinates([[x, y]]);
    const [[xExpr, yExpr]] = points;
    // Same reason as the 'await driver.getPageSource()' in 'codeFor_flutterPerformAction' - a raw
    // coordinate tap still hit-tests against appium_handler.dart's cached page source
    // ('_getNodeFromOffset'), which is otherwise empty for the first action in a fresh session.
    return `${rectDecl}await driver.getPageSource();
await driver.action('pointer')
  .move({ duration: 0, x: ${xExpr}, y: ${yExpr} })
  .down({ button: 0 })
  .pause(50)
  .up({ button: 0 })
  .perform();
`;
  }

  /**
   * Bypasses appium_handler.dart's hit-test-based tap entirely (see the Dart-side 'tapDirect'
   * case in '_performActions'/'_driveByDirectCallback') by invoking the resolved widget's own
   * 'onTap' callback directly - immune to whatever is currently painted on top of it (a
   * coach-mark highlight, a dialog barrier), unlike 'tap' above and every other tap path, which
   * all synthesize a real pointer gesture at a screen coordinate and get hit-tested against
   * whatever's on top there. Requires a resolved Flutter locator - there's no coordinate
   * fallback, since a raw coordinate is exactly what risks resolving to the overlay sitting on
   * top instead of the intended widget, defeating the point.
   */
  codeFor_tapDirect(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    pointerActionsIgnore: unknown,
    flutterFinder?: FlutterFinder,
  ): string {
    if (!flutterFinder) {
      return this.addComment(
        'Could not resolve a widget to tap directly at this position - tapDirect requires a resolved locator, since a raw coordinate is exactly what risks landing on an overlay instead of the intended widget',
      );
    }
    return this.codeFor_flutterPerformAction('tapDirect', flutterFinder);
  }

  /**
   * Unlike 'tap' above, there's no coordinate-based fallback here - flutter_driver's 'enterText'
   * ignores whatever finder came with it and just types into whichever widget currently has
   * keyboard focus (see appium_handler.dart's '_focusForTextEntry'), so a resolved locator to
   * focus that widget first is mandatory. No separate 'submitted' step is needed afterwards (as
   * Dart's generated code needs) - appium_handler.dart's 'enter_text' handling already sends the
   * keyboard's 'done' action unconditionally.
   */
  codeFor_enterText(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    pointerActions: PointerActions,
    flutterFinder?: FlutterFinder,
  ): string {
    if (!flutterFinder) {
      return this.addComment('Could not resolve a widget to enter text into at this position');
    }
    const recordedText = this.getEnterTextFromPointerActions(pointerActions);
    // Marked (via the Enter Text modal's checkbox) as needing a fresh value on every run - e.g. a
    // patient card number the app-under-test rejects as a duplicate - so prompt for it instead of
    // replaying the exact string typed while recording. A fresh variable name (shares the same
    // 'elN' counter as findAndAssign) avoids redeclaring the same 'const' if recorded more than
    // once, a SyntaxError under Node.
    if (flutterFinder.prompted) {
      const textVar = this.getNewLocalVar();
      const action = {type: 'enterText', foundBy: flutterFinder.foundBy, value: flutterFinder.value};
      const errorMessage = `Could not resolve the widget to enterText (foundBy=${flutterFinder.foundBy}, value=${flutterFinder.value})`;
      return `const ${textVar} = await promptForInput(${JSON.stringify(`Enter text (recorded value was ${JSON.stringify(recordedText)}):`)});
await retryFlutterAction(driver, {...${JSON.stringify(action)}, text: ${textVar}}, (foundBy) => Boolean(foundBy), ${JSON.stringify(errorMessage)});`;
    }
    return this.codeFor_flutterPerformAction('enterText', flutterFinder, {text: recordedText});
  }

  /**
   * Renders an existence assertion for a recorded 'checkExistence' action. Unlike Dart (which
   * can just ask flutter_test's own in-process 'find'/'expect'), this has to go back over the
   * wire and parse appium_handler.dart's response the same way Appium Inspector's own
   * 'verifyElementExistsAtCoordinates' does (see 'parseFlutterFinderFromResponse' in
   * 'actions/SessionInspector.js') - a resolved '{foundBy, value}' in the reply means the widget
   * was found, and '{}' (the 'not found' response) means it wasn't.
   *
   * Delegates to 'retryFlutterAction' (see the boilerplate above) rather than checking once
   * inline, since a check run immediately after a driving action can race the app's own async
   * re-render - the element genuinely isn't there yet, but will be moments later.
   */
  codeFor_checkExistence(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    pointerActionsIgnore: unknown,
    flutterFinder?: FlutterFinder,
  ): string {
    if (!flutterFinder) {
      return this.addComment('Could not resolve a widget to verify the existence of at this position');
    }
    const action = {type: 'checkExistence', foundBy: flutterFinder.foundBy, value: flutterFinder.value};
    const expectation = flutterFinder.shouldExist ? 'to exist' : 'to not exist';
    const errorMessage = `Expected element ${expectation} (foundBy=${flutterFinder.foundBy}, value=${flutterFinder.value})`;
    const isDone = flutterFinder.shouldExist ? '(foundBy) => Boolean(foundBy)' : '(foundBy) => !foundBy';
    return `await retryFlutterAction(driver, ${JSON.stringify(action)}, ${isDone}, ${JSON.stringify(errorMessage)});`;
  }

  /**
   * The recorded 'flutterFinder' for 'checkText' is always a 'byText' locator built from the
   * expected text itself (see 'checkTextAtCoordinates'), so this is just 'codeFor_checkExistence'
   * under another name - same as the Dart frameworks.
   */
  codeFor_checkText(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    pointerActions: PointerActions,
    flutterFinder?: FlutterFinder,
  ): string {
    return this.codeFor_checkExistence(varNameIgnore, varIndexIgnore, pointerActions, flutterFinder);
  }

  /**
   * A recorded 'run shell command' step (see the context menu's 'runShellCommand' action) has no
   * Appium/device counterpart at all - it's purely a marker for code generation, letting a
   * generated script shell out (e.g. to a backend admin CLI) at the exact point it was recorded,
   * since this script runs as a normal Node.js process on the host rather than in-app like Dart's
   * integration_test/patrol (which can't do this at all - see 'dart-common.ts's override).
   *
   * Unlike every other 'codeFor_*' here, this isn't tied to any element, so 'recordShellCommand'
   * (in actions/SessionInspector.js) doesn't prepend the usual variableName/variableIndex pair to
   * its recorded params - 'command' is the only (first) argument.
   */
  codeFor_shellCommand(command: string): string {
    return `execSync(${JSON.stringify(command)}, {stdio: 'inherit'});`;
  }

  codeFor_swipe(varNameIgnore: unknown, varIndexIgnore: unknown, pointerActions: PointerActions): string {
    const {x1, y1, x2, y2} = this.getSwipeCoordinatesFromPointerActions(pointerActions);
    const {rectDecl, points} = this.codeForScaledCoordinates([
      [x1, y1],
      [x2, y2],
    ]);
    const [[x1Expr, y1Expr], [x2Expr, y2Expr]] = points;
    return `${rectDecl}await driver.action('pointer')
  .move({ duration: 0, x: ${x1Expr}, y: ${y1Expr} })
  .down({ button: 0 })
  .move({ duration: 1000, x: ${x2Expr}, y: ${y2Expr} })
  .up({ button: 0 })
  .perform();
`;
  }

  // Top-Level Commands

  codeFor_executeScriptNoArgs(scriptCmd: string): string {
    return `await driver.executeScript(${JSON.stringify(scriptCmd)});`;
  }

  codeFor_executeScriptWithArgs(scriptCmd: string, jsonArg: unknown[]): string {
    return `await driver.executeScript(${JSON.stringify(scriptCmd)}, ${JSON.stringify(jsonArg)});`;
  }

  codeFor_updateSettings(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    settingsJson: Record<string, unknown>,
  ): string {
    return `await driver.updateSettings(${JSON.stringify(settingsJson)});`;
  }

  codeFor_getSettings(): string {
    return `let settings = await driver.getSettings();`;
  }

  // Session

  codeFor_status(): string {
    return `let status = await driver.status();`;
  }

  codeFor_getSession(): string {
    return `let sessionDetails = await driver.getSession();`;
  }

  codeFor_getAppiumCommands(): string {
    return `let appiumCommands = await driver.getAppiumCommands();`;
  }

  codeFor_getAppiumExtensions(): string {
    return `let appiumExtensions = await driver.getAppiumExtensions();`;
  }

  codeFor_getAppiumSessionCapabilities(): string {
    return `let sessionCaps = await driver.getAppiumSessionCapabilities();`;
  }

  codeFor_getTimeouts(): string {
    return `let timeouts = await driver.getTimeouts();`;
  }

  codeFor_setTimeouts(/*varNameIgnore, varIndexIgnore, timeoutsJson*/): string {
    return '/* TODO implement setTimeouts */';
  }

  codeFor_getLogTypes(): string {
    return `let logTypes = await driver.getLogTypes();`;
  }

  codeFor_getLogs(varNameIgnore: unknown, varIndexIgnore: unknown, logType: string): string {
    return `let logs = await driver.getLogs(${this.quote(logType)});`;
  }

  // Context

  codeFor_getAppiumContext(): string {
    return `let context = await driver.getAppiumContext();`;
  }

  codeFor_getAppiumContexts(): string {
    return `let contexts = await driver.getAppiumContexts();`;
  }

  codeFor_switchAppiumContext(varNameIgnore: unknown, varIndexIgnore: unknown, name: string): string {
    return `await driver.switchAppiumContext(${this.quote(name)});`;
  }

  // Device Interaction

  codeFor_getWindowRect(): string {
    return `let windowRect = await driver.getWindowRect();`;
  }

  codeFor_takeScreenshot(): string {
    return `let screenshot = await driver.takeScreenshot();`;
  }

  codeFor_isKeyboardShown(): string {
    return `let isKeyboardShown = await driver.isKeyboardShown();`;
  }

  codeFor_getOrientation(): string {
    return `let orientation = await driver.getOrientation();`;
  }

  codeFor_setOrientation(varNameIgnore: unknown, varIndexIgnore: unknown, orientation: string): string {
    return `await driver.setOrientation(${this.quote(orientation)});`;
  }

  codeFor_getGeoLocation(): string {
    return `let location = await driver.getGeoLocation();`;
  }

  codeFor_setGeoLocation(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    latitude: number,
    longitude: number,
    altitude: number,
  ): string {
    return `await driver.setGeoLocation({latitude: ${latitude}, longitude: ${longitude}, altitude: ${altitude}});`;
  }

  codeFor_rotateDevice(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    x: number,
    y: number,
    radius: number,
    rotation: number,
    touchCount: number,
    duration: number,
  ): string {
    return `await driver.rotateDevice(${x}, ${y}, ${radius}, ${rotation}, ${touchCount}, ${duration});`;
  }

  // App Management

  codeFor_installApp(varNameIgnore: unknown, varIndexIgnore: unknown, app: string): string {
    return `await driver.installApp(${this.quote(app)});`;
  }

  codeFor_isAppInstalled(varNameIgnore: unknown, varIndexIgnore: unknown, app: string): string {
    return `let isAppInstalled = await driver.isAppInstalled(${this.quote(app)});`;
  }

  codeFor_activateApp(varNameIgnore: unknown, varIndexIgnore: unknown, app: string): string {
    return `await driver.activateApp(${this.quote(app)});`;
  }

  codeFor_terminateApp(varNameIgnore: unknown, varIndexIgnore: unknown, app: string): string {
    return `await driver.terminateApp(${this.quote(app)});`;
  }

  codeFor_removeApp(varNameIgnore: unknown, varIndexIgnore: unknown, app: string): string {
    return `await driver.removeApp(${this.quote(app)})`;
  }

  codeFor_queryAppState(varNameIgnore: unknown, varIndexIgnore: unknown, app: string): string {
    return `let appState = await driver.queryAppState(${this.quote(app)});`;
  }

  // File Transfer

  codeFor_pushFile(
    varNameIgnore: unknown,
    varIndexIgnore: unknown,
    pathToInstallTo: string,
    fileContentString: string,
  ): string {
    return `await driver.pushFile(${this.quote(pathToInstallTo)}, ${this.quote(fileContentString)});`;
  }

  codeFor_pullFile(varNameIgnore: unknown, varIndexIgnore: unknown, pathToPullFrom: string): string {
    return `let fileBase64 = await driver.pullFile(${this.quote(pathToPullFrom)});`;
  }

  codeFor_pullFolder(varNameIgnore: unknown, varIndexIgnore: unknown, folderToPullFrom: string): string {
    return `let folderBase64 = await driver.pullFolder(${this.quote(folderToPullFrom)});`;
  }

  // Web

  codeFor_navigateTo(varNameIgnore: unknown, varIndexIgnore: unknown, url: string): string {
    return `await driver.navigateTo(${this.quote(url)});`;
  }

  codeFor_getUrl(): string {
    return `let currentUrl = await driver.getUrl();`;
  }

  codeFor_back(): string {
    return `await driver.back();`;
  }

  codeFor_forward(): string {
    return `await driver.forward();`;
  }

  codeFor_refresh(): string {
    return `await driver.refresh();`;
  }

  codeFor_getTitle(): string {
    return `let title = await driver.getTitle();`;
  }

  codeFor_getWindowHandle(): string {
    return `let windowHandle = await driver.getWindowHandle();`;
  }

  codeFor_closeWindow(): string {
    return `await driver.closeWindow();`;
  }

  codeFor_switchToWindow(varNameIgnore: unknown, varIndexIgnore: unknown, handle: string): string {
    return `await driver.switchToWindow(${this.quote(handle)});`;
  }

  codeFor_getWindowHandles(): string {
    return `let windowHandles = await driver.getWindowHandles();`;
  }

  codeFor_createWindow(varNameIgnore: unknown, varIndexIgnore: unknown, type: string): string {
    return `let newWindow = await driver.createWindow(${this.quote(type)});`;
  }
}
