# AI Website QA Agent

An AI-powered visual website testing agent. Give it a URL: it crawls pages, tests functionality, captures screenshots at 3 screen sizes, detects issues with AI, and generates a QA report.

## Features
- Crawls pages and inspects links, buttons, forms and images
- Tests broken links/images, button clicks and form submission (detects JS errors)
- Screenshots at mobile (375), tablet (768) and desktop (1440)
- Detects overlapping, clipped and off-screen elements (outlined in red in screenshots)
- AI analysis (Gemini vision): issue title, severity (Critical/High/Medium/Low), explanation, suggested fix
- HTML + JSON report with total/passed/failed checks and screenshots
- `test-site/` is an intentionally buggy demo site

## Tech Stack
Node.js, Express, Playwright, Google Gemini API

## Setup
1. `npm install`
2. `npx playwright install chromium`
3. Create `.env` (see `.env.example`): `GEMINI_API_KEY=your_key`
4. `npm start`, then open http://localhost:3000
5. Enter a URL (e.g. `http://localhost:3000/test-site/index.html`) and click Run QA

## How it works
Rule-based Playwright checks give reliable pass/fail results. The AI model analyses screenshots plus failed checks to find visual issues, merge duplicates, assign severity and suggest fixes.

## Sample Reports
See `sample-reports/`.

## Limitations
Login-protected pages, deep SPA flows, and occasional AI mislabeling are not fully handled. Every issue is backed by a rule-based check and screenshot evidence.