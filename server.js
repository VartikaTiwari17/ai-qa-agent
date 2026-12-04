import express from "express";
import { runQA } from "./agent.js";
import { buildReport } from "./report.js";

const app = express();
app.use(express.json());
app.use("/reports", express.static("reports"));
app.use("/test-site", express.static("test-site"));

app.get("/", (_, res) => res.send(`<!doctype html><body style="font-family:system-ui;max-width:600px;margin:60px auto">
<h2>AI Website QA Agent</h2>
<input id="u" placeholder="https://example.com" style="width:70%;padding:8px">
<button onclick="run()" style="padding:8px 16px">Run QA</button>
<p id="s"></p>
<script>
async function run(){
  s.innerText="Running... browser window dekho (1-3 min)";
  const r=await fetch("/run",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:u.value})});
  const d=await r.json();
  s.innerHTML=d.error?d.error:'Done! <a href="'+d.report+'" target="_blank">Open report</a>';
}
</script></body>`));

app.post("/run", async (req, res) => {
  let url = (req.body.url || "").trim();
  if (!url) return res.json({ error: "URL daalo" });
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  if (/localhost|127\.0\.0\.1/i.test(url) && /\/reports/.test(url))
    return res.json({ error: "Report URL ko test mat karo. Kisi real website ka URL daalo." });
  try {
    const result = await runQA(url, 4, console.log);
    buildReport(result);
    res.json({ report: "/reports/report.html" });
  } catch (e) {
    console.error(e);
    res.json({ error: e.message });
  }
});

app.listen(3000, () => console.log("http://localhost:3000"));