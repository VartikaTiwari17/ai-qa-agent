import { chromium } from "playwright";
import { GoogleGenAI } from "@google/genai";
import fs from "fs";
import "dotenv/config";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];

fs.mkdirSync("screenshots", { recursive: true });
fs.mkdirSync("reports", { recursive: true });

// Runs inside the browser: finds overlapping / clipped / off-screen elements and outlines them in red
function detectLayoutIssues() {
  const sel = "h1,h2,h3,h4,p,a,button,img,input,select,textarea,label,li,td";
  const desc = (el) =>
    `<${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}> ${(el.innerText || el.alt || el.name || "").trim().slice(0, 25)}`;
  const els = [...document.querySelectorAll(sel)]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 4 && r.height > 4 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
    })
    .slice(0, 250);

  const flagged = new Set();
  const overlaps = [], clipped = [], offscreen = [];

  for (let i = 0; i < els.length; i++) {
    for (let j = i + 1; j < els.length; j++) {
      const a = els[i], b = els[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w <= 2 || h <= 2) continue;
      const minArea = Math.min(ra.width * ra.height, rb.width * rb.height);
      if ((w * h) / minArea > 0.25) {
        overlaps.push(`${desc(a)} overlaps ${desc(b)}`);
        flagged.add(a); flagged.add(b);
      }
    }
  }
  for (const el of els) {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    if ((s.overflow === "hidden" || s.overflowX === "hidden") && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
      clipped.push(desc(el)); flagged.add(el);
    }
    if (r.right > window.innerWidth + 2) { offscreen.push(desc(el)); flagged.add(el); }
  }
  flagged.forEach((el) => (el.style.outline = "3px solid red"));
  window.__qaFlagged = [...flagged];
  return { overlaps: overlaps.slice(0, 5), clipped: clipped.slice(0, 5), offscreen: offscreen.slice(0, 5) };
}

export async function runQA(startUrl, maxPages = 5, onLog = console.log) {
  const origin = new URL(startUrl).origin;
  const browser = await chromium.launch({ headless: false, slowMo: 300 });
  const results = { url: startUrl, checks: [], issues: [], screenshots: [] };
  const visited = new Set();
  const queue = [startUrl];
  const add = (name, passed, detail = "", evidence = null) =>
    results.checks.push({ name, passed, detail, evidence });

  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => pageErrors.push(e.message));

  while (queue.length && visited.size < maxPages) {
    const url = queue.shift();
    if (visited.has(url)) continue;
    visited.add(url);
    onLog(`Visiting ${url}`);

    try {
      const resp = await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
      add(`Page loads: ${url}`, resp.status() < 400, `HTTP ${resp.status()}`);
      if (resp.status() >= 400) continue;
    } catch (e) {
      add(`Page loads: ${url}`, false, e.message.slice(0, 100));
      continue;
    }

    // ---- Inspect elements ----
    const info = await page.evaluate(() => ({
      links: [...document.querySelectorAll("a[href]")].map((a) => ({ href: a.href, text: a.innerText.trim() })),
      buttons: document.querySelectorAll("button, [role=button], input[type=submit]").length,
      forms: [...document.querySelectorAll("form")].map((f, i) => ({
        index: i,
        inputs: [...f.querySelectorAll("input,textarea,select")].map((x) => ({ name: x.name || x.id, type: x.type })),
      })),
      images: [...document.images].map((img) => ({
        src: img.src, broken: !img.complete || img.naturalWidth === 0, alt: img.alt,
      })),
      title: document.title,
      h1: document.querySelectorAll("h1").length,
    }));
    onLog(`Found ${info.links.length} links, ${info.buttons} buttons, ${info.forms.length} forms, ${info.images.length} images`);

    add(`Title present: ${url}`, !!info.title);
    add(`Single H1: ${url}`, info.h1 === 1, `H1 count = ${info.h1}`);

    // ---- Images ----
    for (const img of info.images) {
      add(`Image loads: ${img.src.slice(0, 80)}`, !img.broken, img.broken ? "Broken image" : "");
      if (!img.broken && !img.alt) add(`Image alt text: ${img.src.slice(0, 80)}`, false, "Missing alt attribute");
    }

    // ---- Links ----
    const unique = [...new Map(info.links.map((l) => [l.href, l])).values()]
      .filter((l) => l.href.startsWith("http")).slice(0, 25);
    for (const l of unique) {
      try {
        const r = await context.request.get(l.href, { timeout: 10000 });
        const st = r.status();
        const prot = st === 401 || st === 403;
        add(`Link OK: ${l.href.slice(0, 80)}`, st < 400 || prot, `HTTP ${st}${prot ? " (protected page, expected)" : ""}`);
      } catch (e) {
        add(`Link OK: ${l.href.slice(0, 80)}`, false, "Unreachable: " + e.message.slice(0, 60));
      }
      if (l.href.startsWith(origin) && !visited.has(l.href) && !l.href.includes("#")) queue.push(l.href);
    }

    // ---- Buttons: visible/enabled ----
    const btns = await page.$$("button, input[type=submit]");
    for (const [i, b] of btns.slice(0, 10).entries()) {
      const vis = await b.isVisible();
      const en = await b.isEnabled();
      const label = ((await b.innerText().catch(() => "")) || `button#${i}`).trim().slice(0, 30);
      add(`Button visible & enabled: ${label}`, vis && en, `visible=${vis}, enabled=${en}`);
    }

    // ---- Buttons: click test (buttons outside forms) ----
    const standalone = page.locator("button:not(form button), [role=button]");
    const n = Math.min(await standalone.count(), 5);
    for (let i = 0; i < n; i++) {
      const b = standalone.nth(i);
      const label = ((await b.innerText().catch(() => "")) || `button#${i}`).trim().slice(0, 30);
      if (!(await b.isEnabled()) || !(await b.isVisible())) continue;
      const before = pageErrors.length;
      try {
        await b.click({ timeout: 3000 });
        await page.waitForTimeout(500);
        const errs = pageErrors.slice(before);
        add(`Button click works: ${label}`, errs.length === 0, errs.length ? "JS error on click: " + errs[0].slice(0, 100) : "Clicked, no errors");
      } catch (e) {
        add(`Button click works: ${label}`, false, e.message.slice(0, 100));
      }
    }
    if (n) await page.goto(url, { waitUntil: "networkidle" }).catch(() => {});

    // ---- Forms: fill & submit ----
    for (const f of info.forms.slice(0, 2)) {
      const form = page.locator("form").nth(f.index);
      const before = pageErrors.length;
      try {
        for (const inp of f.inputs) {
          if (!inp.name) continue;
          const el = form.locator(`[name="${inp.name}"], [id="${inp.name}"]`).first();
          if (!(await el.isVisible().catch(() => false))) continue;
          if (inp.type === "email") await el.fill("test@example.com");
          else if (inp.type === "number") await el.fill("1");
          else if (inp.type === "url") await el.fill("https://example.com");
          else if (["text", "search", "tel", "textarea", "password"].includes(inp.type)) await el.fill("Test QA");
        }
        await form.locator("[type=submit], button").first().click({ timeout: 3000 });
        await page.waitForTimeout(1500);
        const errs = pageErrors.slice(before);
        const msg = await page.evaluate(() => {
          const el = document.querySelector("#flash,.flash,.alert,.error,.success,[role=alert],#status");
          return el ? el.innerText : "";
        });
        add(
          `Form submission works (form ${f.index})`,
          errs.length === 0,
          errs.length ? "JS error on submit: " + errs[0].slice(0, 100) : `Submitted. Response: ${msg.trim().slice(0, 60) || page.url()}`
        );
      } catch (e) {
        add(`Form submission works (form ${f.index})`, false, e.message.slice(0, 100));
      }
      await page.goto(url, { waitUntil: "networkidle" }).catch(() => {});
    }

    // ---- Multi-viewport screenshots + layout checks ----
    const slug = new URL(url).pathname.replace(/\W+/g, "_") || "home";
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto(url, { waitUntil: "networkidle" }).catch(() => {});
      const layout = await page.evaluate(detectLayoutIssues);
      const file = `screenshots/${slug}_${vp.name}.png`;
      await page.screenshot({ path: file, fullPage: false }); // flagged elements are outlined in red = evidence
      await page.evaluate(() => (window.__qaFlagged || []).forEach((el) => (el.style.outline = "")));

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      add(`No horizontal overflow (${vp.name}) ${url}`, !overflow, overflow ? "Page wider than viewport" : "", file);
      add(`No overlapping elements (${vp.name}) ${url}`, layout.overlaps.length === 0, layout.overlaps.join(" | "), file);
      add(
        `No clipped/off-screen content (${vp.name}) ${url}`,
        !layout.clipped.length && !layout.offscreen.length,
        [...layout.clipped.map((c) => "clipped: " + c), ...layout.offscreen.map((o) => "off-screen: " + o)].join(" | "),
        file
      );
      results.screenshots.push({ page: url, viewport: vp.name, file });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }

  if (consoleErrors.length) add("No JS console errors", false, [...new Set(consoleErrors)].slice(0, 3).join(" | "));
  if (pageErrors.length) add("No uncaught JS exceptions", false, [...new Set(pageErrors)].slice(0, 3).join(" | "));

  // ---- AI visual analysis ----
  onLog("Running AI visual analysis...");
  results.issues = await analyzeWithAI(results);

  await browser.close();
  results.summary = {
    total: results.checks.length,
    passed: results.checks.filter((c) => c.passed).length,
    failed: results.checks.filter((c) => !c.passed).length,
  };
  fs.writeFileSync("reports/report.json", JSON.stringify(results, null, 2));
  return results;
}

async function analyzeWithAI(results) {
  const allFailed = results.checks.filter((c) => !c.passed);
  const failed = [...allFailed.filter((c) => c.evidence), ...allFailed.filter((c) => !c.evidence)].slice(0, 30);
  const evidenceFiles = new Set(failed.map((c) => c.evidence).filter(Boolean));
  const shots = [
    ...new Set([
      ...results.screenshots.filter((s) => evidenceFiles.has(s.file)),
      ...results.screenshots.filter((s) => s.viewport === "desktop"),
    ]),
  ].slice(0, 6);

  try {
    const parts = shots.flatMap((s) => [
      { text: `Screenshot file: ${s.file} (${s.viewport}) of ${s.page}. Elements outlined in RED were flagged by automated layout checks.` },
      { inlineData: { mimeType: "image/png", data: fs.readFileSync(s.file).toString("base64") } },
    ]);
    parts.push({
      text: `You are a senior QA engineer. Analyze the screenshots for visual issues (overlapping elements, misalignment, clipped or cut-off text, broken layout, poor contrast, missing images, content going off-screen on mobile) and combine them with these failed automated checks:\n${JSON.stringify(failed)}\n\nMerge duplicates into distinct issues (max 8). Return ONLY a JSON array. Each item: {"title","severity":"Critical|High|Medium|Low","category":"Visual|Functional|Accessibility|Performance","description","suggested_fix","evidence_screenshot":"<one of the screenshot file paths above, or null>"}`,
    });

    const resp = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [{ role: "user", parts }],
      config: { responseMimeType: "application/json" },
    });
    return JSON.parse(resp.text.replace(/```json|```/g, "").trim());
  } catch (e) {
    console.error("AI ERROR:", e.status, e.message);
    return failed.map((c) => ({
      title: c.name,
      severity: "Medium",
      category: "Functional",
      description: `${c.detail} (AI analysis unavailable: ${e.message})`,
      suggested_fix: "Re-run with a valid API key.",
      evidence_screenshot: c.evidence || null,
    }));
  }
}