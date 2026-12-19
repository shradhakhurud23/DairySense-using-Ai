import "dotenv/config";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import OpenAI from "openai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) {
  console.error("OPENAI_API_KEY is missing. Add your key to .env before starting DairySense AI.");
  process.exit(1);
}

const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid port number.");
}

const openai = new OpenAI({ apiKey });
const client = new Client({ name: "dairysense-web-assistant", version: "1.0.0" });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("./mcp-server.js", import.meta.url))],
  stderr: "inherit",
});
const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const contentTypes = {
  "/": "text/html; charset=utf-8",
  "/app.js": "text/javascript; charset=utf-8",
  "/styles.css": "text/css; charset=utf-8",
};
const systemMessage = {
  role: "system",
  content: [
    "You are DairySense AI, an operations assistant for Godavari Milk And Milk Products.",
    "Use the available MCP tools for questions about collection, quality, distribution, and stock.",
    "State date ranges and units when relevant, and explain comparisons in plain language.",
    "Treat quality results as unusual changes, not regulatory violations; do not invent acceptance limits.",
    "If data is missing or a tool fails, say so plainly. The supplied records may be sample data.",
  ].join(" "),
};

function getUserFacingError(error) {
  if (error.status === 401) {
    return "OpenAI rejected the API key. Replace OPENAI_API_KEY in .env with a valid, active key, then restart DairySense.";
  }
  if (error.status === 403) {
    return "OpenAI denied access. Check that your API project can use the configured model.";
  }
  if (error.status === 404) {
    return "The configured OpenAI model was not found. Check OPENAI_MODEL in .env.";
  }
  if (error.status === 429) {
    return "OpenAI rate limit or usage quota reached. Check your API usage and billing, then try again.";
  }
  if (error.status >= 500) {
    return "OpenAI is temporarily unavailable. Try again in a moment.";
  }
  return "The assistant could not complete that request. Check the server terminal and try again.";
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 32_000) throw new Error("Request is too large.");
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

async function answerQuestion(history, tools) {
  const messages = [
    systemMessage,
    ...history.map(({ role, content }) => ({ role, content })),
  ];

  for (let round = 0; round <= 6; round += 1) {
    const response = await openai.chat.completions.create({
      model,
      messages,
      tools,
      tool_choice: "auto",
    });
    const assistantMessage = response.choices[0]?.message;
    if (!assistantMessage) throw new Error("OpenAI returned an empty assistant response.");
    messages.push(assistantMessage);

    if (!assistantMessage.tool_calls?.length) {
      return assistantMessage.content || "I couldn't produce a response.";
    }
    if (round === 6) throw new Error("Stopped after too many consecutive MCP tool requests.");

    for (const toolCall of assistantMessage.tool_calls) {
      let result;
      try {
        result = await client.callTool({
          name: toolCall.function.name,
          arguments: JSON.parse(toolCall.function.arguments || "{}"),
        });
      } catch (error) {
        result = { isError: true, content: [{ type: "text", text: error.message }] };
      }
      const content = result.content?.map((item) => item.text ?? "").join("\n") || "MCP tool returned no content.";
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: result.isError ? `MCP tool error: ${content}` : content,
      });
    }
  }
  throw new Error("Could not complete the request.");
}

const server = createServer(async (request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");

  try {
    if (request.method === "GET" && request.url === "/api/health") {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }

    if (request.method === "GET" && contentTypes[request.url]) {
      const filePath = path.join(publicDirectory, request.url === "/" ? "index.html" : request.url.slice(1));
      const content = await readFile(filePath);
      response.writeHead(200, { "Content-Type": contentTypes[request.url] });
      response.end(content);
      return;
    }

    if (request.method === "POST" && request.url === "/api/chat") {
      const body = await readJson(request);
      if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 20) {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Send between 1 and 20 recent chat messages." }));
        return;
      }
      const history = body.messages;
      if (history.some((message) =>
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        message.content.length > 4000,
      )) {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Each message needs a user/assistant role and text under 4,000 characters." }));
        return;
      }

      const answer = await answerQuestion(history, openAiTools);
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ answer }));
      return;
    }

    response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "Not found." }));
  } catch (error) {
    console.error(`DairySense request error: ${error.message}`);
    const status = error.message === "Request is too large." || error.message === "Request body must be valid JSON." ? 400 : 500;
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: status === 400 ? error.message : getUserFacingError(error) }));
  }
});

await client.connect(transport);
const { tools: mcpTools } = await client.listTools();
const openAiTools = mcpTools.map((tool) => ({
  type: "function",
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  },
}));

server.listen(port, "127.0.0.1", () => {
  console.log(`DairySense AI is running at http://localhost:${port}`);
});

async function shutdown() {
  server.close();
  await client.close();
}

process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
