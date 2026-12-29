import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
export default async function setup() {
  mkdirSync("test-results", { recursive: true });
  const upstream = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const input = JSON.parse(raw);
      if (!input.stream) {
        res.setHeader("Content-Type", "application/json");
        const content = JSON.stringify(
          input.messages[0].content.includes("PDF study guide")
            ? {
                notes: [
                  {
                    number: 1,
                    topic: "Geometry",
                    title: "Triangle basics",
                    summary: "Triangles have three sides.",
                    points: ["Count the sides."],
                    question: "How many sides does a triangle have?",
                    answer: "Three.",
                    quote: "triangle has three sides",
                  },
                ],
              }
            : {
                fairHtml: "<h2>Shapes</h2>",
                citations: [
                  { source: 1, quote: "triangle has three sides" },
                  { source: 1, quote: "fake reference" },
                ],
              },
        );
        res.end(JSON.stringify({ choices: [{ message: { content } }] }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const payload = JSON.stringify({
        fairHtml: "<h2>Contrast</h2><p>Compare two layouts.</p>",
        citations: [
          { source: 1, quote: "Look at the poster" },
          { source: 1, quote: "Invented statement" },
        ],
      });
      for (const content of [payload.slice(0, 34), payload.slice(34)])
        res.write(
          "data: " +
            JSON.stringify({ choices: [{ delta: { content } }] }) +
            "\n\n",
        );
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((resolve) =>
    upstream.listen(0, "127.0.0.1", resolve),
  );
  const addr = upstream.address();
  if (!addr || typeof addr === "string")
    throw new Error("Missing mock address");
  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3493",
    ],
    {
      env: {
        ...process.env,
        FOLIO_DEMO: "1",
        FOLIO_TEST: "1",
        OPENCODE_API_KEY: "test-fixture",
        OPENCODE_BASE_URL: "http://127.0.0.1:" + addr.port,
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      server.kill();
      reject(new Error("Server startup timeout"));
    }, 20000);
    server.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("Test server exited"));
    });
  });
  return async () => {
    upstream.close();
    server.kill();
  };
}
