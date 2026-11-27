// demo_assets/direct_remote_chrome.mjs

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

/**
 * Automated Remote Chrome Walkthrough, 1080p30 CDP Screencast Recorder & 3:2 Gallery Generator
 * for App Decision Report (Codegeist 2026).
 *
 * Connects to an authenticated Chrome instance on `http://127.0.0.1:9222` via CDP,
 * streams unobstructed 1920x1080 browser viewport frames at constant 30fps into
 * `demo_assets/raw_capture.mp4` via `ffmpeg` (`image2pipe`), synchronizes all 5 scenes
 * against `demo_assets/scene_timings.json`, and saves 5 Devpost gallery PNGs
 * (`1500x1000`, 3:2 aspect ratio) into `demo_assets/gallery/`.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DEMO_DIR = __dirname;
const GALLERY_DIR = path.join(DEMO_DIR, 'gallery');
const RAW_VIDEO_PATH = path.join(DEMO_DIR, 'raw_capture.mp4');
const TIMINGS_PATH = path.join(DEMO_DIR, 'scene_timings.json');

const CDP_ENDPOINT = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9222';
const REMOTE_PROFILE_PORT_FILE = path.join(REPO_ROOT, 'chrome_remote_profile', 'DevToolsActivePort');
const SITE_BASE_URL = process.env.ATLASSIAN_SITE_URL || 'https://one-atlas-ltjk.atlassian.net';
const TARGET_PROJECT_KEY = process.env.JIRA_PROJECT_KEY || 'ADP';
const TARGET_BOARD_URL =
  process.env.JIRA_BOARD_URL ||
  `${SITE_BASE_URL}/jira/software/projects/${TARGET_PROJECT_KEY}/boards/179?filter=&groupBy=none`;
const TARGET_WIKI_SPACE_URL =
  process.env.CONFLUENCE_SPACE_URL || `${SITE_BASE_URL}/wiki/spaces/ADD/overview`;
const TARGET_FORGE_APP_URL =
  process.env.FORGE_APP_URL ||
  `${SITE_BASE_URL}/jira/software/projects/${TARGET_PROJECT_KEY}/apps/fd0a5068-656c-4c96-bc32-adc588c51533/930eea0a-8c0b-4b23-bc5e-5d6e9edd097e`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

async function waitUntilSceneBoundary(sceneStartMs, targetDurationMs) {
  const elapsed = Date.now() - sceneStartMs;
  const remaining = targetDurationMs - elapsed;
  if (remaining > 0) {
    await sleep(remaining);
  }
}

function loadSceneDurationsMs() {
  const defaults = [29500, 56000, 47000, 45000, 40000];
  if (!fs.existsSync(TIMINGS_PATH)) {
    return defaults;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(TIMINGS_PATH, 'utf8'));
    if (Array.isArray(parsed.scenes) && parsed.scenes.length >= 5) {
      return parsed.scenes.map((scene) => Number(scene.durationMs) || 35000);
    }
    return defaults;
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Invalid JSON in scene_timings.json';
    console.warn(`[WARN] Falling back to default scene timings (${reason}).`);
    return defaults;
  }
}

async function connectToRemoteChrome() {
  const candidates = [CDP_ENDPOINT, 'http://localhost:9222', 'http://127.0.0.1:9223'];
  if (fs.existsSync(REMOTE_PROFILE_PORT_FILE)) {
    const rawLines = fs
      .readFileSync(REMOTE_PROFILE_PORT_FILE, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (rawLines.length >= 2) {
      candidates.push(`ws://127.0.0.1:${rawLines[0]}${rawLines[1]}`);
    }
  }

  let lastError = null;
  for (const endpoint of candidates) {
    try {
      const connected = await chromium.connectOverCDP(endpoint, { timeout: 8000 });
      console.log(`[CDP] Connected to Remote Chrome via ${endpoint}`);
      return connected;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error(`Unable to connect to Chrome CDP at ${CDP_ENDPOINT}`);
}

/**
 * Constant-30fps CDP Screencast -> FFmpeg MP4 recorder.
 * Captures unobstructed 1920x1080 browser viewport frames even if other desktop windows overlap.
 */
class CdpVideoRecorder {
  constructor(outputPath) {
    this.outputPath = outputPath;
    this.ffmpegProc = null;
    this.activeCdp = null;
    this.latestFrameBuffer = null;
    this.timer = null;
    this.writing = false;
  }

  async start(context, initialPage) {
    if (fs.existsSync(this.outputPath)) {
      fs.unlinkSync(this.outputPath);
    }

    await initialPage.setViewportSize({ width: 1920, height: 1080 });
    const seedJpeg = await initialPage.screenshot({ type: 'jpeg', quality: 92 });
    this.latestFrameBuffer = seedJpeg;

    const vf =
      'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#091E42,format=yuv420p';

    this.ffmpegProc = spawn(
      'ffmpeg',
      [
        '-y',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-framerate',
        '30',
        '-i',
        '-',
        '-vf',
        vf,
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '18',
        '-movflags',
        '+faststart',
        this.outputPath,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] }
    );

    await this.switchSourcePage(context, initialPage);

    const recordingStartEpochMs = Date.now();
    let emittedFrames = 0;

    this.timer = setInterval(() => {
      if (
        !this.latestFrameBuffer ||
        !this.ffmpegProc ||
        !this.ffmpegProc.stdin.writable ||
        this.writing
      ) {
        return;
      }
      const targetFrames = Math.floor(((Date.now() - recordingStartEpochMs) / 1000) * 30);
      if (emittedFrames >= targetFrames) {
        return;
      }
      const burstCount = Math.min(4, targetFrames - emittedFrames);
      const payload =
        burstCount === 1
          ? this.latestFrameBuffer
          : Buffer.concat(Array(burstCount).fill(this.latestFrameBuffer));
      emittedFrames += burstCount;
      this.writing = true;
      this.ffmpegProc.stdin.write(payload, () => {
        this.writing = false;
      });
    }, 15);
  }

  async switchSourcePage(context, targetPage) {
    await targetPage.setViewportSize({ width: 1920, height: 1080 });
    if (this.activeCdp) {
      try {
        await this.activeCdp.send('Page.stopScreencast');
        await this.activeCdp.detach();
      } catch (detachErr) {
        const msg = detachErr instanceof Error ? detachErr.message : 'detached';
        console.log(`[INFO] Detached previous screencast session (${msg})`);
      }
    }

    const cdp = await context.newCDPSession(targetPage);
    cdp.on('Page.screencastFrame', async (event) => {
      this.latestFrameBuffer = Buffer.from(event.data, 'base64');
      try {
        await cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId });
      } catch (ackErr) {
        const msg = ackErr instanceof Error ? ackErr.message : 'ack skipped';
        if (!msg.includes('Target closed')) {
          console.warn(`[INFO] Screencast frame ack skipped: ${msg}`);
        }
      }
    });

    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: 1920,
      maxHeight: 1080,
      everyNthFrame: 1,
    });
    this.activeCdp = cdp;
  }

  async stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.activeCdp) {
      try {
        await this.activeCdp.send('Page.stopScreencast');
        await this.activeCdp.detach();
      } catch (stopErr) {
        const msg = stopErr instanceof Error ? stopErr.message : 'already closed';
        console.log(`[INFO] Screencast session closed (${msg})`);
      }
      this.activeCdp = null;
    }

    if (!this.ffmpegProc) {
      return;
    }

    await new Promise((resolve) => {
      const proc = this.ffmpegProc;
      const safetyTimer = setTimeout(() => {
        proc.kill('SIGKILL');
        resolve(undefined);
      }, 10000);

      proc.once('exit', () => {
        clearTimeout(safetyTimer);
        resolve(undefined);
      });

      try {
        proc.stdin.end();
      } catch (endErr) {
        const msg = endErr instanceof Error ? endErr.message : 'stdin closed';
        console.warn(`[WARN] Closing ffmpeg stdin (${msg})`);
        proc.kill('SIGINT');
      }
    });
  }
}

async function captureDevpostGalleryShot(page, fileName) {
  fs.mkdirSync(GALLERY_DIR, { recursive: true });
  const tempRaw = path.join(GALLERY_DIR, `_raw_${fileName}`);
  const finalOut = path.join(GALLERY_DIR, fileName);

  await page.screenshot({ path: tempRaw, fullPage: false });

  const scaleFilter =
    'scale=1500:1000:force_original_aspect_ratio=decrease,pad=1500:1000:(ow-iw)/2:(oh-ih)/2:color=#091E42';
  const result = spawnSync(
    'ffmpeg',
    ['-y', '-i', tempRaw, '-vf', scaleFilter, '-frames:v', '1', finalOut],
    { encoding: 'utf8' }
  );

  if (fs.existsSync(tempRaw)) {
    fs.unlinkSync(tempRaw);
  }

  if (result.status !== 0) {
    throw new Error(`Failed to format 1500x1000 gallery image ${fileName}: ${result.stderr}`);
  }
  console.log(`[GALLERY] Saved 1500x1000 screenshot -> demo_assets/gallery/${fileName}`);
}

async function findForgeSurfaceFrame(page) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    for (const frame of page.frames()) {
      try {
        const count = await frame
          .getByText('Governance Inspection Context', { exact: false })
          .count();
        if (count > 0) {
          return frame;
        }
      } catch (frameErr) {
        const detail = frameErr instanceof Error ? frameErr.message : 'frame transient';
        if (attempt === 24) {
          console.warn(`[INFO] Frame probe skipped: ${detail}`);
        }
      }
    }
    await sleep(800);
  }
  return page.mainFrame();
}

async function clickIfVisible(locator, timeoutMs = 4500) {
  try {
    const first = locator.first();
    await first.waitFor({ state: 'visible', timeout: timeoutMs });
    await first.click({ delay: 75 });
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message.split('\n')[0] : 'not visible';
    console.log(`[INFO] Optional interaction skipped (${msg})`);
    return false;
  }
}

function buildShiftLeftShowcaseHtml() {
  const manifestText = fs.readFileSync(path.join(REPO_ROOT, 'manifest.yml'), 'utf8');
  const skillText = fs.readFileSync(path.join(REPO_ROOT, 'skill.md'), 'utf8');

  const escapeHtml = (str) =>
    str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>App Decision Report — Shift-Left Atlassian MCP &amp; skill.md</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0d1117;
      color: #e6edf3;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
      padding: 28px 36px;
      height: 100vh;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 10px;
      padding: 16px 24px;
    }
    .title { font-size: 22px; font-weight: 700; color: #58a6ff; }
    .badge {
      background: #238636;
      color: #ffffff;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      flex: 1;
      min-height: 0;
    }
    .pane {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .pane-header {
      background: #21262d;
      padding: 10px 16px;
      font-size: 14px;
      font-weight: 600;
      color: #f0f6fc;
      border-bottom: 1px solid #30363d;
    }
    pre {
      padding: 16px;
      font-size: 13px;
      line-height: 1.5;
      overflow: auto;
      color: #c9d1d9;
      white-space: pre-wrap;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="title">Pillar 5 — Shift-Left IDE Governance Bridge (rovo:mcp + skill.md)</div>
      <div style="font-size:14px;color:#8b949e;margin-top:4px;">
        Exposes run_decision_audit, check_claim_contradictions, and create_remediation_ticket to VS Code, Cursor, Claude Code &amp; Antigravity
      </div>
    </div>
    <div class="badge">Runs on Atlassian • $0 Paid LLM Cost</div>
  </div>
  <div class="grid">
    <div class="pane">
      <div class="pane-header">manifest.yml — Native rovo:agent, action &amp; rovo:mcp Declaration</div>
      <pre id="manifest-pane">${escapeHtml(manifestText)}</pre>
    </div>
    <div class="pane">
      <div class="pane-header">skill.md — Open-Source Companion Agent Skill Specification</div>
      <pre id="skill-pane">${escapeHtml(skillText)}</pre>
    </div>
  </div>
</body>
</html>`;
}

async function runWalkthrough() {
  console.log('================================================================');
  console.log(' APP DECISION REPORT — REMOTE CHROME CDP DEMO & GALLERY PIPELINE');
  console.log('================================================================');

  let browser;
  try {
    browser = await connectToRemoteChrome();
  } catch (connErr) {
    const detail = connErr instanceof Error ? connErr.message : String(connErr);
    console.error(`[FAIL_LOUD] Could not connect to Remote Chrome at ${CDP_ENDPOINT}: ${detail}`);
    process.exit(1);
  }

  const [d1, d2, d3, d4, d5] = loadSceneDurationsMs();
  const context = browser.contexts()[0];
  if (!context) {
    console.error('[FAIL_LOUD] Connected to Chrome CDP, but no browser context was found.');
    process.exit(1);
  }

  const page =
    context.pages().find((p) => p.url().startsWith('http')) || (await context.newPage());
  await page.bringToFront();

  const recorder = new CdpVideoRecorder(RAW_VIDEO_PATH);
  console.log('[RECORD] Starting unobstructed 1920x1080 @ 30fps CDP Screencast capture...');
  await recorder.start(context, page);

  try {
    // =========================================================================
    // SCENE 1 (0:00 - 0:29): Jira Board ADP (ADP-1, ADP-2) & Confluence Space ADD
    // =========================================================================
    const s1Start = Date.now();
    console.log('[SCENE 1] Showing Jira Board ADP (open blockers ADP-1 & ADP-2)...');
    await page.goto(TARGET_BOARD_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(6000);
    await captureDevpostGalleryShot(page, '01_jira_confluence_context.png');

    await clickIfVisible(page.getByText(`${TARGET_PROJECT_KEY}-1`, { exact: false }), 3500);
    await sleep(4500);
    await page.keyboard.press('Escape');
    await sleep(1000);

    console.log('[SCENE 1] Showing Confluence Space App Decision Docs...');
    await page.goto(TARGET_WIKI_SPACE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(5000);
    await clickIfVisible(page.getByText(/Release|Readiness|Architecture|Spec/i), 3500);
    await waitUntilSceneBoundary(s1Start, d1);

    // =========================================================================
    // SCENE 2 (0:29 - 1:25): Open App Decision Report & Run Deterministic Audit
    // =========================================================================
    const s2Start = Date.now();
    console.log('[SCENE 2] Opening App Decision Report & running deterministic audit...');
    await page.goto(TARGET_FORGE_APP_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await sleep(6500);

    const forgeFrame = await findForgeSurfaceFrame(page);
    await sleep(2500);

    // Ensure Jira Project ADP is selected via #jira-project-select combobox if needed
    const needsProjSelect = await forgeFrame
      .getByText('Select a Jira Project...', { exact: false })
      .count();
    if (needsProjSelect > 0) {
      const projCb = forgeFrame.locator('#jira-project-select').first();
      if ((await projCb.count()) > 0) {
        await projCb.click({ force: true });
        await sleep(400);
        await page.keyboard.type(TARGET_PROJECT_KEY, { delay: 35 });
        await sleep(500);
        await page.keyboard.press('Enter');
        await sleep(600);
      }
    }

    // Select Confluence Space "App Decision Docs" via #confluence-space-select combobox
    const spaceCb = forgeFrame
      .locator('#confluence-space-select')
      .or(forgeFrame.getByRole('combobox').nth(2))
      .first();
    await spaceCb.click({ force: true });
    await sleep(500);
    await page.keyboard.type('App Decision Docs', { delay: 35 });
    await sleep(600);
    await page.keyboard.press('Enter');
    await sleep(900);

    const runAuditBtn = forgeFrame.getByRole('button', {
      name: /Run Deterministic Governance Audit/i,
    });
    await runAuditBtn.waitFor({ state: 'visible', timeout: 8000 });
    await runAuditBtn.click();

    // Wait for live Jira v3 + Confluence v2 inspection & BLOCKED_BY_EVIDENCE verdict
    await forgeFrame
      .getByText(/Overall Governance Verdict/i)
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .catch(() => undefined);
    await sleep(2500);
    await page.mouse.wheel(0, 340);
    await sleep(1200);
    await captureDevpostGalleryShot(page, '02_blocked_verdict_scorecard.png');

    await page.mouse.wheel(0, 260);
    await sleep(4500);
    await page.mouse.wheel(0, -260);
    await waitUntilSceneBoundary(s2Start, d2);

    // =========================================================================
    // SCENE 3 (1:25 - 2:12): Contradictions, Multi-Persona Advisory & Remediation
    // =========================================================================
    const s3Start = Date.now();
    console.log('[SCENE 3] Opening Contradictions, Multi-Persona Advisory & Remediation Loop...');
    await page.mouse.wheel(0, 320);
    await sleep(800);

    await clickIfVisible(forgeFrame.getByRole('tab', { name: /Contradictions/i }), 5000);
    await sleep(9500);
    await captureDevpostGalleryShot(page, '03_contradictions_advisory_remediation.png');

    await clickIfVisible(forgeFrame.getByRole('tab', { name: /Multi-Persona Advisory/i }), 5000);
    await sleep(11000);

    await clickIfVisible(forgeFrame.getByRole('tab', { name: /Remediation Loop/i }), 5000);
    await sleep(11000);
    await page.mouse.wheel(0, -320);
    await waitUntilSceneBoundary(s3Start, d3);

    // =========================================================================
    // SCENE 4 (2:12 - 2:57): Custom Framework Builder, Audit History & Ask Rovo
    // =========================================================================
    const s4Start = Date.now();
    console.log('[SCENE 4] Opening Custom Framework Builder, Audit History & Ask Rovo...');
    await clickIfVisible(
      forgeFrame.getByRole('button', { name: /Custom Framework Builder/i }),
      5000
    );
    await sleep(8500);
    await clickIfVisible(forgeFrame.getByRole('button', { name: /^Cancel$/i }), 4000);
    await sleep(1500);

    await page.mouse.wheel(0, 280);
    await clickIfVisible(forgeFrame.getByRole('tab', { name: /Audit History/i }), 5000);
    await sleep(7500);

    const openedRovo = await clickIfVisible(
      page.getByRole('button', { name: /Ask Rovo/i }),
      5000
    );
    if (openedRovo) {
      await sleep(3000);
      const rovoInput = page
        .getByPlaceholder(/Ask, @mention/i)
        .or(page.getByRole('textbox').last())
        .first();
      const focusedRovo = await clickIfVisible(rovoInput, 4000);
      if (focusedRovo) {
        await page.keyboard.type('@App Decision', { delay: 40 });
        await sleep(1200);
        await page.keyboard.press('Enter');
        await sleep(500);
        await page.keyboard.type(
          'Give a release readiness decision for Jira project ADP and Confluence space App Decision Docs',
          { delay: 25 }
        );
        await page.keyboard.press('Enter');
        await sleep(9000);
      }
    }

    await captureDevpostGalleryShot(page, '04_custom_builder_history_rovo.png');
    await waitUntilSceneBoundary(s4Start, d4);

    // =========================================================================
    // SCENE 5 (2:57 - 3:37): Shift-Left IDE Governance (manifest.yml + skill.md)
    // =========================================================================
    const s5Start = Date.now();
    console.log('[SCENE 5] Switching screencast to Shift-Left MCP & skill.md view...');
    const showcaseTab = await context.newPage();
    await showcaseTab.setContent(buildShiftLeftShowcaseHtml(), { waitUntil: 'domcontentloaded' });
    await showcaseTab.bringToFront();
    await recorder.switchSourcePage(context, showcaseTab);

    await sleep(5000);
    await captureDevpostGalleryShot(showcaseTab, '05_shift_left_mcp_skill.png');

    await showcaseTab.evaluate(() => {
      const mPane = document.getElementById('manifest-pane');
      const sPane = document.getElementById('skill-pane');
      if (mPane) mPane.scrollTo({ top: 420, behavior: 'smooth' });
      if (sPane) sPane.scrollTo({ top: 380, behavior: 'smooth' });
    });
    await sleep(10000);
    await showcaseTab.evaluate(() => {
      const mPane = document.getElementById('manifest-pane');
      const sPane = document.getElementById('skill-pane');
      if (mPane) mPane.scrollTo({ top: 840, behavior: 'smooth' });
      if (sPane) sPane.scrollTo({ top: 760, behavior: 'smooth' });
    });

    await waitUntilSceneBoundary(s5Start, d5);
    await recorder.switchSourcePage(context, page);
    await showcaseTab.close();
  } finally {
    console.log('[RECORD] Finalizing MP4 stream...');
    await recorder.stop();
  }

  console.log('================================================================');
  console.log(`[COMPLETE] Raw capture saved: ${RAW_VIDEO_PATH}`);
  console.log(`[COMPLETE] 5 gallery images saved in: ${GALLERY_DIR}`);
  console.log('================================================================');
  process.exit(0);
}

runWalkthrough().catch((fatalErr) => {
  const message = fatalErr instanceof Error ? fatalErr.stack || fatalErr.message : String(fatalErr);
  console.error(`[FAIL_LOUD] Walkthrough execution aborted:\n${message}`);
  process.exit(1);
});
