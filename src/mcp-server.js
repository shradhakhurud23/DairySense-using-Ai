
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import pool from "./db.js";

const server = new McpServer({
    name: "dairysense-analytics",
    version: "2.0.0"
});

const dateOptions = {
    startDate: z.string().date().optional(),
    endDate: z.string().date().optional()
};

function dateFilter(range, column, startIndex = 1) {
    const conditions = [];
    const values = [];

    if (range.startDate) {
        values.push(range.startDate);
        conditions.push(`${column} >= $${startIndex + values.length - 1}::date`);
    }

    if (range.endDate) {
        values.push(range.endDate);
        conditions.push(`${column} <= $${startIndex + values.length - 1}::date`);
    }

    return {
        sql: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
        values
    };
}

// 1. Find centres with unusually low milk collection
server.tool(
    "find_low_collection_centres",
    "Finds centres whose latest milk collection is unusually low compared with their previous recorded collection days.",
    {
        lookbackDays: z.number().int().min(1).max(90).default(7),
        thresholdPercent: z.number().min(0).max(100).default(20)
    },
    async ({ lookbackDays, thresholdPercent }) => {
        const result = await pool.query(`
            SELECT collection_date, centre_name, quantity_litres
            FROM milk_collection
            ORDER BY centre_name, collection_date
        `);

        const groups = {};

        for (const row of result.rows) {
            const name = row.centre_name;
            if (!groups[name]) groups[name] = [];
            groups[name].push(row);
        }

        const anomalies = [];

        for (const [centre, records] of Object.entries(groups)) {
            if (records.length < 2) continue;

            const latest = records[records.length - 1];
            const previous = records.slice(
                Math.max(0, records.length - 1 - lookbackDays),
                records.length - 1
            );

            if (!previous.length) continue;

            const average = previous.reduce(
                (sum, row) => sum + Number(row.quantity_litres), 0
            ) / previous.length;

            const current = Number(latest.quantity_litres);

            if (average > 0) {
                const decrease = ((average - current) / average) * 100;

                if (decrease >= thresholdPercent) {
                    anomalies.push({
                        centre,
                        latestDate: latest.collection_date,
                        latestCollectionLitres: current,
                        previousAverageLitres: Number(average.toFixed(2)),
                        decreasePercent: Number(decrease.toFixed(2))
                    });
                }
            }
        }

        return {
            content: [{
                type: "text",
                text: JSON.stringify(anomalies, null, 2)
            }]
        };
    }
);

// 2. Find unusual milk quality changes
server.tool(
    "find_unusual_quality_changes",
    "Compares the latest fat, SNF and acidity readings at each centre with previous recorded readings.",
    {
        lookbackDays: z.number().int().min(1).max(90).default(7),
        thresholdPercent: z.number().min(0).max(100).default(10)
    },
    async ({ lookbackDays, thresholdPercent }) => {
        const result = await pool.query(`
            SELECT test_date, centre_name,
                   fat_percentage, snf_percentage, acidity,
                   quality_status
            FROM milk_quality
            ORDER BY centre_name, test_date
        `);

        const groups = {};

        for (const row of result.rows) {
            if (!groups[row.centre_name]) {
                groups[row.centre_name] = [];
            }
            groups[row.centre_name].push(row);
        }

        const anomalies = [];

        for (const [centre, records] of Object.entries(groups)) {
            if (records.length < 2) continue;

            const latest = records[records.length - 1];
            const previous = records.slice(
                Math.max(0, records.length - 1 - lookbackDays),
                records.length - 1
            );

            const changes = {};

            for (const metric of [
                "fat_percentage",
                "snf_percentage",
                "acidity"
            ]) {
                const values = previous
                    .map(row => Number(row[metric]))
                    .filter(Number.isFinite);

                const current = Number(latest[metric]);

                if (!values.length || !Number.isFinite(current)) continue;

                const average = values.reduce((a, b) => a + b, 0) / values.length;

                if (average === 0) continue;

                const change = ((current - average) / Math.abs(average)) * 100;

                if (Math.abs(change) >= thresholdPercent) {
                    changes[metric] = {
                        previousAverage: Number(average.toFixed(2)),
                        latestValue: current,
                        changePercent: Number(change.toFixed(2))
                    };
                }
            }

            if (Object.keys(changes).length > 0) {
                anomalies.push({
                    centre,
                    latestDate: latest.test_date,
                    qualityStatus: latest.quality_status,
                    unusualChanges: changes
                });
            }
        }

        return {
            content: [{
                type: "text",
                text: JSON.stringify(anomalies, null, 2)
            }]
        };
    }
);

// 3. Compare milk collection and distribution
server.tool(
    "compare_collection_and_distribution",
    "Calculates total milk collected, distributed and the difference in liters.",
    dateOptions,
    async (range) => {
        const collectionFilter = dateFilter(range, "collection_date");
        const distributionFilter = dateFilter(range, "distribution_date");

        const [collection, distribution] = await Promise.all([
            pool.query(`
                SELECT COALESCE(SUM(quantity_litres), 0) AS total
                FROM milk_collection
                ${collectionFilter.sql}
            `, collectionFilter.values),

            pool.query(`
                SELECT COALESCE(SUM(quantity_litres), 0) AS total
                FROM milk_distribution
                ${distributionFilter.sql}
            `, distributionFilter.values)
        ]);

        const collected = Number(collection.rows[0].total);
        const distributed = Number(distribution.rows[0].total);

        return {
            content: [{
                type: "text",
                text: JSON.stringify({
                    totalCollectedLitres: collected,
                    totalDistributedLitres: distributed,
                    differenceLitres: Number((collected - distributed).toFixed(2)),
                    explanation: collected >= distributed
                        ? "Collection is greater than or equal to distribution."
                        : "Distribution exceeds collection."
                }, null, 2)
            }]
        };
    }
);

// 4. Find days with highest milk collection
server.tool(
    "get_highest_collection_days",
    "Ranks days by total milk collected across all collection centres.",
    {
        limit: z.number().int().min(1).max(100).default(5),
        ...dateOptions
    },
    async ({ limit, ...range }) => {
        const filter = dateFilter(range, "collection_date");

        const result = await pool.query(`
            SELECT
                collection_date,
                SUM(quantity_litres) AS total_collection_litres
            FROM milk_collection
            ${filter.sql}
            GROUP BY collection_date
            ORDER BY total_collection_litres DESC
            LIMIT $${filter.values.length + 1}
        `, [...filter.values, limit]);

        return {
            content: [{
                type: "text",
                text: JSON.stringify(result.rows, null, 2)
            }]
        };
    }
);

// 5. Find stock differences
server.tool(
    "find_stock_variances",
    "Compares expected and actual closing milk stock for each day.",
    dateOptions,
    async (range) => {
        const filter = dateFilter(range, "inventory_date");

        const result = await pool.query(`
            SELECT
                inventory_date,
                expected_stock,
                actual_stock,
                expected_stock - actual_stock AS shortage_litres,
                actual_stock - expected_stock AS variance_litres
            FROM inventory
            ${filter.sql}
            ORDER BY inventory_date
        `, filter.values);

        return {
            content: [{
                type: "text",
                text: JSON.stringify(result.rows, null, 2)
            }]
        };
    }
);

// Start MCP server
const transport = new StdioServerTransport();
await server.connect(transport);
