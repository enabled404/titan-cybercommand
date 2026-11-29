import { spawn } from "node:child_process";
import http from "node:http";

const CHROME_PATH = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = Number(process.env.CHROME_DEBUG_PORT || 9222);
const TARGET_URL = (process.env.TARGET_URL || "https://titan-cybercommand.vercel.app").replace(/\/+$/, "");

async function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    }).on("error", reject);
  });
}

async function verifyHttpHeadersAndSnapshot() {
  const homeRes = await fetch(`${TARGET_URL}/`, { signal: AbortSignal.timeout(15000) });
  if (!homeRes.ok) throw new Error(`GET / returned HTTP ${homeRes.status}`);
  const requiredHeaders = [
    "content-security-policy",
    "strict-transport-security",
    "cross-origin-opener-policy",
    "cross-origin-resource-policy",
    "x-content-type-options",
    "x-frame-options",
  ];
  for (const key of requiredHeaders) {
    if (!homeRes.headers.get(key)) {
      throw new Error(`Missing required security header on /: ${key}`);
    }
  }
  console.log("SECURITY HEADERS VERIFIED:", requiredHeaders.join(", "));

  const snapRes = await fetch(`${TARGET_URL}/api/snapshot`, { signal: AbortSignal.timeout(15000) });
  if (!snapRes.ok) throw new Error(`GET /api/snapshot returned HTTP ${snapRes.status}`);
  if (snapRes.headers.get("cross-origin-resource-policy") !== "cross-origin") {
    throw new Error(`Expected CORP cross-origin on /api/snapshot, got ${snapRes.headers.get("cross-origin-resource-policy")}`);
  }
  const snapshot = await snapRes.json();
  const liveIncidentId = snapshot?.incidents?.[0]?.id;
  if (!liveIncidentId) throw new Error("Snapshot returned no live incidents");
  console.log(`SNAPSHOT LIVE: ${snapshot.incidents.length} incidents, ${snapshot.botnetC2s?.length ?? 0} C2 nodes (sample: ${liveIncidentId})`);
  return { liveIncidentId };
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    return new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(e);
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(msg.error);
          else resolve(msg.result);
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method) || [];
          for (const h of handlers) h(msg.params);
        }
      };
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }

  async send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function run() {
  console.log("=== TITAN CYBER COMMAND LIVE VERIFICATION ===");
  const { liveIncidentId } = await verifyHttpHeadersAndSnapshot();

  console.log(`Starting headless Chrome on port ${PORT}...`);
  const chromeProc = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${PORT}`,
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--window-size=1440,900",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let cdp = null;

  try {
    let version = null;
    for (let i = 0; i < 30; i++) {
      try {
        version = await fetchJson(`http://127.0.0.1:${PORT}/json/version`);
        if (version) break;
      } catch {
        await wait(200);
      }
    }

    if (!version) throw new Error("Could not connect to Chrome debugging endpoint");
    console.log(`Chrome ready: ${version["User-Agent"]}`);

    const targets = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    if (!pageTarget) throw new Error("No page target found");

    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    console.log("Connected to Chrome DevTools Protocol");

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Console.enable");

    const runtimeErrors = [];
    cdp.on("Runtime.exceptionThrown", (p) => {
      runtimeErrors.push(p.exceptionDetails?.text || "Uncaught exception");
    });

    console.log(`Navigating to ${TARGET_URL}/?demo=1...`);
    await cdp.send("Page.navigate", { url: `${TARGET_URL}/?demo=1` });

    // Wait for full hydration & idle map initialization
    await wait(5000);

    const title = await cdp.eval("document.title");
    console.log(`PAGE TITLE: "${title}"`);

    const canvasCount = await cdp.eval("document.querySelectorAll('canvas').length");
    console.log(`RENDER CANVASES FOUND: ${canvasCount}`);
    if (canvasCount < 1) throw new Error("Expected at least 1 WebGL/2D canvas");

    // Verify Main Elements & Zero Header Overflow
    const elements = await cdp.eval(`(() => {
      const header = document.querySelector('header');
      return {
        topBar: !!header,
        headerOverflowPx: header ? Math.max(0, header.scrollWidth - header.clientWidth) : -1,
        omnibox: !!document.querySelector('#main-omnibox-input, input[placeholder*="Search"]'),
        sidebar: !!document.querySelector('#map-sidebar, [aria-label="Story"], aside'),
        theaterBar: !!document.querySelector('nav[aria-label="Global theater camera presets"]'),
        solarLayer: !!window.__map?.getLayer('solar-terminator-line'),
        combatTelemetryPill: !!document.evaluate("//button[contains(., 'COMBAT TELEMETRY')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue,
      };
    })()`);
    console.log("CRITICAL HUD COMPONENTS:", JSON.stringify(elements, null, 2));
    if (elements.headerOverflowPx > 1) {
      throw new Error(`Header overflows horizontally by ${elements.headerOverflowPx}px at 1440px`);
    }
    if (!elements.theaterBar || !elements.solarLayer) {
      throw new Error("Expected TheaterBar and astronomical solar terminator layer on globe");
    }

    // Test Solar Terminator toggle ('d')
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "d", code: "KeyD" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "d", code: "KeyD" });
    await wait(300);
    const solarOff = await cdp.eval("window.__map?.getLayoutProperty('solar-terminator-line', 'visibility')");
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "d", code: "KeyD" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "d", code: "KeyD" });
    await wait(300);
    const solarOn = await cdp.eval("window.__map?.getLayoutProperty('solar-terminator-line', 'visibility')");
    console.log(`SOLAR TERMINATOR TOGGLE: off=${solarOff}, on=${solarOn}`);
    if (solarOff !== "none" || solarOn !== "visible") {
      throw new Error(`Solar terminator toggle failed: off=${solarOff}, on=${solarOn}`);
    }

    // Test Hotkey 't' (Combat Telemetry Feed)
    console.log("Testing Hotkey 't' (Combat Telemetry)...");
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "t", code: "KeyT" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "t", code: "KeyT" });
    await wait(600);

    const combatTerminalOpen = await cdp.eval(`
      !!document.evaluate("//span[contains(., 'Live Combat Intercept Feed')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
    `);
    console.log(`COMBAT TELEMETRY DRAWER OPEN: ${combatTerminalOpen}`);
    if (!combatTerminalOpen) throw new Error("Combat Telemetry drawer failed to open");

    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "t", code: "KeyT" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "t", code: "KeyT" });
    await wait(400);

    // Test Threat Matrix ('x') and C2 Beacon Inspector flow
    console.log("Testing Global Cyber Threat Matrix ('x') & C2 Inspector...");
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "x", code: "KeyX" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "x", code: "KeyX" });
    await wait(600);

    const matrixStats = await cdp.eval(`(() => {
      const dlg = document.querySelector('dialog[open]');
      if (!dlg) return null;
      const tabs = Array.from(dlg.querySelectorAll('[role="tab"]'));
      const c2Tab = tabs.find((t) => (t.textContent || '').includes('C2 Nodes'));
      c2Tab?.click();
      return { title: dlg.querySelector('h2')?.textContent?.trim(), tabCount: tabs.length };
    })()`);
    console.log("THREAT MATRIX:", JSON.stringify(matrixStats));
    if (!matrixStats || matrixStats.tabCount < 5) {
      throw new Error(`Expected 5 Threat Matrix tabs, got ${JSON.stringify(matrixStats)}`);
    }
    await wait(400);

    const c2Opened = await cdp.eval(`(() => {
      const dlg = document.querySelector('dialog[open]');
      const inspectBtn = Array.from(dlg?.querySelectorAll('button') || []).find((b) => (b.textContent || '').includes('INSPECT'));
      inspectBtn?.click();
      return !!inspectBtn;
    })()`);
    await wait(600);
    const c2Inspector = await cdp.eval(`(() => {
      const aside = document.querySelector('aside[aria-label^="C2 beacon"]');
      return {
        opened: !!aside,
        hasSuricata: !!aside?.textContent?.includes('alert tcp $HOME_NET'),
        hasStix: !!aside?.textContent?.includes('STIX 2.1'),
      };
    })()`);
    console.log("C2 BEACON INSPECTOR:", JSON.stringify({ clicked: c2Opened, ...c2Inspector }));
    if (!c2Inspector.opened || !c2Inspector.hasSuricata || !c2Inspector.hasStix) {
      throw new Error("C2 Beacon Inspector missing Suricata or STIX 2.1 export");
    }
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
    await wait(400);

    // Test WarGames Button in Top Bar
    console.log("Opening WarGames via top bar button...");
    await cdp.eval(`(() => {
      const btn = document.querySelector('button[title*="WarGames"], button[aria-label*="WarGames"]') ||
        document.evaluate("//button[contains(., 'WARGAMES')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      if (btn) btn.click();
    })()`);
    await wait(600);

    const wargamesModalOpen = await cdp.eval(`
      !!document.querySelector('#wargames-modal-title') ||
      !!document.evaluate("//h2[contains(., 'WarGames')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
    `);
    console.log(`WARGAMES MODAL OPEN: ${wargamesModalOpen}`);
    if (!wargamesModalOpen) throw new Error("WarGames modal failed to open");

    await cdp.eval(`(() => {
      const closeBtn = document.querySelector('dialog[open] button[aria-label*="Close"], dialog[open] button[title*="Close"]');
      if (closeBtn) closeBtn.click();
    })()`);
    await wait(400);

    // Test Recon Scanner Button in Top Bar
    console.log("Opening Recon Scanner via top bar button...");
    await cdp.eval(`(() => {
      const btn = document.querySelector('button[title*="Recon"], button[aria-label*="Recon"]') ||
        document.evaluate("//button[contains(., 'RECON')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      if (btn) btn.click();
    })()`);
    await wait(600);

    const reconModalOpen = await cdp.eval(`
      !!document.querySelector('#recon-modal-title') ||
      !!document.evaluate("//h2[contains(., 'Recon')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
    `);
    console.log(`RECON SCANNER MODAL OPEN: ${reconModalOpen}`);
    if (!reconModalOpen) throw new Error("Target Recon modal failed to open");

    await cdp.eval(`(() => {
      const closeBtn = document.querySelector('dialog[open] button[aria-label*="Close"], dialog[open] button[title*="Close"]');
      if (closeBtn) closeBtn.click();
    })()`);
    await wait(400);

    // Test Omnibox Focus and Input
    console.log("Testing Omnibox Focus and Search...");
    await cdp.eval(`document.querySelector('#main-omnibox-input')?.focus()`);
    await wait(250);
    await cdp.send("Input.insertText", { text: "1.1.1.1" });
    await wait(350);

    const omniboxVal = await cdp.eval("document.querySelector('#main-omnibox-input')?.value");
    const hasVtIpRow = await cdp.eval(`
      !!document.evaluate("//div[@id='omnibox-results']//button[contains(., 'VirusTotal')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
    `);
    console.log(`OMNIBOX SEARCH VALUE: "${omniboxVal}" (VT IP row: ${hasVtIpRow})`);
    if (!hasVtIpRow) throw new Error("Expected VirusTotal OSINT row for public IPv4 in Omnibox");

    // Verify Live Incident Dossier Navigation
    console.log(`Testing direct incident navigation to /incident/${liveIncidentId}...`);
    await cdp.send("Page.navigate", { url: `${TARGET_URL}/incident/${encodeURIComponent(liveIncidentId)}` });
    await wait(3500);

    const incidentTitle = await cdp.eval("document.title");
    console.log(`INCIDENT PAGE TITLE: "${incidentTitle}"`);

    const hasStixExport = await cdp.eval(`
      !!document.evaluate("//button[contains(., 'STIX 2.1')]", document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
    `);
    console.log(`STIX 2.1 THREAT INTEL EXPORT PRESENT: ${hasStixExport}`);
    if (!hasStixExport) throw new Error("STIX 2.1 Threat Intel export button missing on live incident page!");

    // Verify Secondary Routes
    for (const route of ["/brief", "/check", "/agents", "/cve"]) {
      console.log(`Testing ${route} route...`);
      await cdp.send("Page.navigate", { url: `${TARGET_URL}${route}` });
      await wait(2500);
      const routeTitle = await cdp.eval("document.title");
      console.log(`${route.toUpperCase()} PAGE TITLE: "${routeTitle}"`);
      if (!routeTitle) throw new Error(`Missing title on ${route}`);
    }

    if (runtimeErrors.length > 0) {
      throw new Error(`Uncaught runtime exceptions detected: ${runtimeErrors.join(" | ")}`);
    }

    console.log("=== ALL TEST CHECKS PASSED: 100% PRODUCTION VERIFIED ===");
  } finally {
    if (cdp) cdp.close();
    chromeProc.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
