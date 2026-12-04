import fs from "fs";

export function buildReport(r) {
  const color = { Critical: "#b91c1c", High: "#ea580c", Medium: "#ca8a04", Low: "#2563eb" };
  const img = (f) => (f && fs.existsSync(f) ? `<img src="data:image/png;base64,${fs.readFileSync(f).toString("base64")}" style="max-width:100%;border:1px solid #ddd">` : "");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>QA Report</title>
<style>body{font-family:system-ui;max-width:1000px;margin:auto;padding:20px}
.card{display:inline-block;padding:16px 28px;margin:6px;border-radius:8px;color:#fff;font-size:20px}
.issue{border-left:6px solid;padding:10px 16px;margin:16px 0;background:#f8f8f8}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px;font-size:13px}
.pass{color:green}.fail{color:red}</style></head><body>
<h1>AI QA Report</h1><p>${r.url} — ${new Date().toLocaleString()}</p>
<div class="card" style="background:#334155">Total: ${r.summary.total}</div>
<div class="card" style="background:#16a34a">Passed: ${r.summary.passed}</div>
<div class="card" style="background:#dc2626">Failed: ${r.summary.failed}</div>
<h2>Issues (${r.issues.length})</h2>
${r.issues.map((i) => `<div class="issue" style="border-color:${color[i.severity] || "#999"}">
<b style="color:${color[i.severity]}">[${i.severity}]</b> <b>${i.title}</b> <small>(${i.category})</small>
<p>${i.description}</p><p><b>Suggested fix:</b> ${i.suggested_fix}</p>${img(i.evidence_screenshot)}</div>`).join("")}
<h2>All Checks</h2><table><tr><th>Check</th><th>Status</th><th>Detail</th></tr>
${r.checks.map((c) => `<tr><td>${c.name}</td><td class="${c.passed ? "pass" : "fail"}">${c.passed ? "PASS" : "FAIL"}</td><td>${c.detail}</td></tr>`).join("")}</table>
<h2>Screenshots</h2>${r.screenshots.map((s) => `<h4>${s.viewport} — ${s.page}</h4>${img(s.file)}`).join("")}
</body></html>`;
  fs.writeFileSync("reports/report.html", html);
  return "reports/report.html";
}