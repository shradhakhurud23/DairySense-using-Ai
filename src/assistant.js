import "dotenv/config";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import OpenAI from "openai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) {
  console.error("OPENAI_API_KEY is missing. Copy .env.example to .env and add your API key.");
  process.exitCode = 1;
} else {
  const openai = new OpenAI({ apiKey });
  const serverPath = fileURLToPath(new URL("./mcp-server.js", import.meta.url));
  const client = new Client({ name: "dairysense-assistant", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    stderr: "inherit",
  });
  const readline = createInterface({ input: stdin, output: stdout });

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const openAiTools = tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }));

const messages = [{
  role: "system",
  content: [
    "You are DairySense AI, an intelligent dairy operations assistant for Godavari Milk And Milk Products.",
    "Your data is retrieved from a PostgreSQL database through MCP tools.",
    "Always use the available MCP tools to answer questions about milk collection, quality, distribution and inventory.",
    "Never invent data, numbers, dates or collection centre names.",
    "Explain results in simple language suitable for dairy managers.",
    "When comparing collection centres, explain which centre has unusual changes and why.",
    "For milk quality, analyze fat, SNF and acidity changes separately.",
    "For stock, explain shortages and surpluses in litres.",
    "For collection and distribution, show the total collected, distributed and difference.",
    "Clearly mention when the database contains insufficient records.",
    "The current database contains fictional sample records, not actual company operational records."
  ].join(" ")
}];


    console.log("DairySense AI is ready. Ask a dairy operations question, or type exit to quit.");
    while (true) {
      let question;
      try {
        question = (await readline.question("\nYou: ")).trim();
      } catch (error) {
        if (readline.closed) break;
        throw error;
      }
      if (!question) continue;
      if (["exit", "quit"].includes(question.toLowerCase())) break;
      messages.push({ role: "user", content: question });

      let response;
      let toolRounds = 0;
      do {
        response = await openai.chat.completions.create({
          model,
          messages,
          tools: openAiTools,
          tool_choice: "auto",
        });
        const assistantMessage = response.choices[0]?.message;
        if (!assistantMessage) throw new Error("OpenAI returned an empty assistant response.");
        messages.push(assistantMessage);

        if (!assistantMessage.tool_calls?.length) {
          console.log(`\nDairySense: ${assistantMessage.content || "I couldn't produce a response."}`);
          break;
        }

        toolRounds += 1;
        if (toolRounds > 6) throw new Error("Stopped after too many consecutive MCP tool requests.");
        for (const toolCall of assistantMessage.tool_calls) {
          let result;
          try {
            const args = JSON.parse(toolCall.function.arguments || "{}");
            result = await client.callTool({ name: toolCall.function.name, arguments: args });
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
      } while (response.choices[0]?.message?.tool_calls?.length);
    }
  } catch (error) {
    console.error(`DairySense AI error: ${error.message}`);
    process.exitCode = 1;
  } finally {
    readline.close();
    await client.close().catch((error) => {
      console.error(`Could not close the MCP connection cleanly: ${error.message}`);
    });
  }
}
