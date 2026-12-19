# DairySense AI

DairySense AI answers dairy operations questions using an OpenAI API key and a local Model Context Protocol (MCP) server. The MCP server reads CSV data and exposes analytics tools for collection anomalies, quality changes, collection versus distribution, peak collection days, and stock variance.

## Requirements

- Node.js 18 or newer
- An OpenAI API key

## Run the local web app

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Copy `.env.example` to `.env` and add your API key:

   ```text
   OPENAI_API_KEY=your_api_key
   OPENAI_MODEL=gpt-4o-mini
   ```

3. Start the web server:

   ```powershell
   npm start
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

The web server binds only to this computer (`127.0.0.1`) and starts the MCP server automatically. Keep the terminal open while using the app; press Ctrl+C to stop it. Keep `.env` private; it is excluded from Git. Your API key stays on the server and is never sent to the browser.

To use the terminal chat instead, run `npm run chat`.

If the page says OpenAI rejected the API key, replace it in `.env` with a valid, active key and restart `npm start`. Never paste your API key into chat or share it.

## MCP tools

- `find_low_collection_centres`: compares the latest collection against recent recorded days.
- `find_unusual_quality_changes`: finds material changes in fat, SNF, and acidity. A change is not by itself a regulatory failure.
- `compare_collection_and_distribution`: totals collected and distributed liters, optionally within a date range.
- `get_highest_collection_days`: ranks daily collection totals.
- `find_stock_variances`: compares expected and actual closing stock.

To run the MCP server by itself from an MCP-compatible client, use `npm run mcp`. Configure the client to launch `node` with the absolute path to `src/mcp-server.js`; this server uses stdio transport and needs no API key. The OpenAI API key is used by the included assistant, not by the data server.

## Data

Replace the example CSV files in `data/` with your own records, keeping the column headers:

- `collection.csv`: `date,centre,quantity_liters`
- `quality.csv`: `date,centre,fat_percent,snf_percent,acidity`
- `distribution.csv`: `date,quantity_liters`
- `inventory.csv`: `date,expected_closing_liters,actual_closing_liters`

Dates must use `YYYY-MM-DD`; quantities are in liters. The assistant sends your question and relevant analytics results to the OpenAI API. Avoid putting sensitive personal information in the CSVs.

## Tests

```powershell
npm test
```
