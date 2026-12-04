import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";

console.log("Key loaded:", process.env.ANTHROPIC_API_KEY ? "YES (" + process.env.ANTHROPIC_API_KEY.slice(0, 10) + "...)" : "NO");

const client = new Anthropic();
try {
  const m = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 20,
    messages: [{ role: "user", content: "say hi" }],
  });
  console.log("SUCCESS:", m.content[0].text);
} catch (e) {
  console.log("ERROR:", e.status, e.message);
}