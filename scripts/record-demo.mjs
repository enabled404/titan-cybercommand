import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import puppeteer from "puppeteer-core";

const CHROME_PATH = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FFMPEG_PATH = process.env.FFMPEG_PATH || "ffmpeg";
const FRAMES_DIR = path.resolve("./temp-frames");
const OUT_DIR = path.resolve("./docs");
const PUBLIC_DOCS = path.resolve("./public/docs");
const TARGET_URL = process.env.DEMO_URL || "http://localhost:3000/?demo=1";

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function record() {
  console.log("=== TITAN CYBER COMMAND 30-SECOND MASTER SHOWCASE RECORDER ===");
  console.log(`Target URL: ${TARGET_URL}`);

  // Clean previous frames and old recordings
  console.log("Cleaning up prior frames and recordings...");
  [OUT_DIR, PUBLIC_DOCS].forEach((dir) => {
    if (fs.existsSync(dir)) {
      ["demo.mp4", "demo.webm", "demo.gif", "demo_raw.mp4"].forEach((f) => {
        const p = path.join(dir, f);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      });
    }
  });

  if (fs.existsSync(FRAMES_DIR)) {
    fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(FRAMES_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_DOCS, { recursive: true });

  console.log("Launching headless Chrome with WebGL enabled...");
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu-vsync",
      "--window-size=1600,1000",
      "--hide-scrollbars",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
    ],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  console.log(`Navigating to ${TARGET_URL}...`);
  await page.goto(TARGET_URL, { waitUntil: "networkidle2", timeout: 45000 });

  // Allow globe, Black Marble tiles, and ballistic canvas to initialize
  await page.waitForSelector(".maplibregl-canvas", { timeout: 20000 }).catch(() => {});
  await sleep(4000);

  let frameCount = 0;
  const captureFrame = async () => {
    frameCount++;
    const num = String(frameCount).padStart(5, "0");
    const filePath = path.join(FRAMES_DIR, `frame_${num}.png`);
    await page.screenshot({ path: filePath, type: "png" });
    return filePath;
  };

  // ==========================================
  // SCENE 1: Global 3D Ballistic Swarm, Solar Terminator, Orbital & Subsea HUD (90 frames ~ 5.6s)
  // ==========================================
  console.log("Recording Scene 1: Global Command Overview, Solar Terminator & Ballistics (90 frames)...");
  for (let i = 0; i < 90; i++) {
    const framePath = await captureFrame();
    if (i === 42) {
      const outShot = path.join(OUT_DIR, "screenshot.png");
      const pubShot = path.join(PUBLIC_DOCS, "screenshot.png");
      fs.copyFileSync(framePath, outShot);
      fs.copyFileSync(framePath, pubShot);
      console.log(`Captured fresh master screenshot poster -> ${outShot}`);
    }
    await sleep(40);
  }

  // ==========================================
  // SCENE 2: Theater Preset Jump & Botnet C2 Beacon Inspector (95 frames ~ 5.9s)
  // ==========================================
  console.log("Recording Scene 2: Global Theater Jump & Botnet C2 Beacon Inspector (95 frames)...");
  try {
    // Jump via TheaterBar preset to EUROPE
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('nav[aria-label="Global theater camera presets"] button')).find(
        (b) => (b.textContent || "").trim() === "EUROPE"
      );
      btn?.click();
    });

    for (let i = 0; i < 38; i++) {
      await captureFrame();
      await sleep(40);
    }

    // Switch sidebar tab to C2 and click first live C2 beacon to open C2 Inspector (Suricata + Firewall + STIX)
    await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
      const c2Tab = tabs.find((t) => /^\s*C2/i.test(t.textContent || ""));
      c2Tab?.click();
    });
    await sleep(400);

    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("aside button, #map-sidebar button")).find((b) =>
        (b.textContent || "").trim() === "TRACK"
      );
      btn?.click();
    });

    for (let i = 0; i < 57; i++) {
      await captureFrame();
      await sleep(40);
    }

    // Dismiss C2 inspector
    await page.keyboard.press("Escape");
    await sleep(350);
  } catch (err) {
    console.log("Scene 2 note:", err.message);
  }

  // ==========================================
  // SCENE 3: Global Cyber Threat Matrix & Live Sensor IoCs (95 frames ~ 5.9s)
  // ==========================================
  console.log("Recording Scene 3: Global Cyber Threat Matrix & SANS/OpenPhish IoCs (95 frames)...");
  try {
    await page.keyboard.press("x");
    await sleep(600);

    for (let i = 0; i < 45; i++) {
      await captureFrame();
      await sleep(40);
    }

    // Switch to Live IoCs & Sectors tab inside Threat Matrix
    await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('dialog[open] [role="tab"]'));
      const iocTab = tabs.find((t) => /Live IoCs/i.test(t.textContent || ""));
      iocTab?.click();
    });
    await sleep(300);

    for (let i = 0; i < 50; i++) {
      await captureFrame();
      await sleep(40);
    }

    await page.keyboard.press("Escape");
    await sleep(350);
  } catch (err) {
    console.log("Scene 3 note:", err.message);
  }

  // ==========================================
  // SCENE 4: Target Recon Passive OSINT Probing (85 frames ~ 5.3s)
  // ==========================================
  console.log("Recording Scene 4: Target Recon OSINT Scanner (85 frames)...");
  try {
    await page.keyboard.press("r");
    await sleep(550);

    // Probe cloudflare.com or tesla.com preset
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("dialog[open] button"));
      const preset =
        buttons.find((b) => (b.textContent || "").includes("cloudflare.com")) ||
        buttons.find((b) => (b.textContent || "").includes("tesla.com"));
      preset?.click();
    });

    for (let i = 0; i < 85; i++) {
      await captureFrame();
      await sleep(45);
    }

    await page.keyboard.press("Escape");
    await sleep(350);
  } catch (err) {
    console.log("Scene 4 note:", err.message);
  }

  // ==========================================
  // SCENE 5: WarGames Cascade, Countermeasure Defense & Cinematic Patrol (95 frames ~ 5.9s)
  // ==========================================
  console.log("Recording Scene 5: WarGames Cascade, Defense & Cinematic Patrol (95 frames)...");
  try {
    await page.keyboard.press("w");
    await sleep(550);

    // Initiate Cascade
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("dialog[open] button"));
      const initBtn = buttons.find((b) => (b.textContent || "").includes("INITIATE WARGAME CASCADE"));
      initBtn?.click();
    });

    for (let i = 0; i < 28; i++) {
      await captureFrame();
      await sleep(40);
    }

    // Close modal to reveal live global cascade HUD
    await page.keyboard.press("Escape");
    await sleep(300);

    for (let i = 0; i < 16; i++) {
      await captureFrame();
      await sleep(40);
    }

    // Deploy automated countermeasure
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const deployBtn = buttons.find((b) => (b.textContent || "").includes("DEPLOY COUNTERMEASURE"));
      deployBtn?.click();
    });

    for (let i = 0; i < 26; i++) {
      await captureFrame();
      await sleep(40);
    }

    // Stop wargame simulation and close with brief Cinematic Patrol orbit
    await page.evaluate(() => {
      const stopBtn = document.querySelector('button[aria-label="Stop simulation"]');
      stopBtn?.click();
    });
    await sleep(250);

    await page.keyboard.press("p");
    await sleep(300);

    for (let i = 0; i < 25; i++) {
      await captureFrame();
      await sleep(40);
    }

    await page.keyboard.press("Escape");
  } catch (err) {
    console.log("Scene 5 note:", err.message);
  }

  await browser.close();
  console.log(`Captured total of ${frameCount} high-resolution frames (~${(frameCount / 16).toFixed(1)} seconds at 16fps).`);

  // ==========================================
  // ENCODING WITH FFMPEG (MP4, WebM, and GIF)
  // ==========================================
  console.log("Encoding video streams with ffmpeg...");

  const rawMp4 = path.join(OUT_DIR, "demo_raw.mp4");
  const mp4Path = path.join(OUT_DIR, "demo.mp4");
  const webmPath = path.join(OUT_DIR, "demo.webm");
  const gifPath = path.join(OUT_DIR, "demo.gif");

  const durationSec = (frameCount / 16).toFixed(2);

  // 1. Generate video stream (H.264 High Profile, faststart)
  execSync(
    `"${FFMPEG_PATH}" -y -framerate 16 -i "${FRAMES_DIR}/frame_%05d.png" -c:v libx264 -profile:v high -level:v 4.2 -pix_fmt yuv420p -crf 19 -movflags +faststart "${rawMp4}"`,
    { stdio: "inherit" }
  );

  // 2. Synthesize tactical cyber audio drone track and mix into final MP4
  execSync(
    `"${FFMPEG_PATH}" -y -i "${rawMp4}" -f lavfi -i "sine=frequency=55:duration=${durationSec}" -filter_complex "[1:a]volume=0.18,lowpass=f=120[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 128k "${mp4Path}"`,
    { stdio: "inherit" }
  );
  if (fs.existsSync(rawMp4)) fs.unlinkSync(rawMp4);

  // 3. Generate WebM (VP9)
  execSync(
    `"${FFMPEG_PATH}" -y -framerate 16 -i "${FRAMES_DIR}/frame_%05d.png" -c:v libvpx-vp9 -b:v 0 -crf 28 "${webmPath}"`,
    { stdio: "inherit" }
  );

  // 4. Generate high-quality optimized GIF for GitHub README preview
  execSync(
    `"${FFMPEG_PATH}" -y -i "${mp4Path}" -vf "fps=10,scale=760:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=112[p];[s1][p]paletteuse=dither=bayer" "${gifPath}"`,
    { stdio: "inherit" }
  );

  // 5. Copy new artifacts to public/docs/ as well
  fs.copyFileSync(mp4Path, path.join(PUBLIC_DOCS, "demo.mp4"));
  fs.copyFileSync(webmPath, path.join(PUBLIC_DOCS, "demo.webm"));
  fs.copyFileSync(gifPath, path.join(PUBLIC_DOCS, "demo.gif"));

  // Clean up frames directory
  fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
  console.log("=== 30-SECOND MASTER DEMO GENERATION COMPLETE ===");
  console.log(`MP4: ${mp4Path} (${fs.statSync(mp4Path).size} bytes)`);
  console.log(`WebM: ${webmPath} (${fs.statSync(webmPath).size} bytes)`);
  console.log(`GIF: ${gifPath} (${fs.statSync(gifPath).size} bytes)`);
}

record().catch((e) => {
  console.error("Recording error:", e);
  process.exit(1);
});
