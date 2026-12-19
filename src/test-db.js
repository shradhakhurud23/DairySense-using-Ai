
import pool from "./db.js";

async function testConnection() {
    try {
        const result = await pool.query(
            "SELECT current_database() AS database"
        );

        console.log("PostgreSQL connected successfully!");
        console.log("Database:", result.rows[0].database);

    } catch (error) {
        console.error("Database connection failed:", error.message);
    } finally {
        await pool.end();
    }
}

testConnection();
