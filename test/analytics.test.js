import test from "node:test";
import assert from "node:assert/strict";
import {
  compareCollectionAndDistribution,
  findLowCollectionCentres,
  findQualityChanges,
  findStockVariances,
  getHighestCollectionDays,
} from "../src/analytics.js";

test("flags a centre when latest collection falls below its recent average", () => {
  const records = [
    { date: "2026-12-01", centre: "A", quantity_liters: "100" },
    { date: "2026-12-02", centre: "A", quantity_liters: "100" },
    { date: "2026-12-03", centre: "A", quantity_liters: "60" },
  ];

  assert.deepEqual(findLowCollectionCentres(records, { lookbackDays: 2, thresholdPercent: 20 }).centres, [
    { centre: "A", date: "2026-12-03", actualLiters: 60, usualAverageLiters: 100, dropPercent: 40 },
  ]);
});

test("reports material quality changes against previous recorded days", () => {
  const records = [
    { date: "2026-12-01", centre: "A", fat_percent: "4", snf_percent: "8.5", acidity: "0.14" },
    { date: "2026-12-02", centre: "A", fat_percent: "2", snf_percent: "8.5", acidity: "0.14" },
  ];

  const result = findQualityChanges(records, { lookbackDays: 1, thresholdPercent: 10 });
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].metric, "fat_percent");
  assert.equal(result.changes[0].changePercent, -50);
});

test("aggregates collection, distribution, daily peaks, and stock variance", () => {
  const collection = [
    { date: "2026-12-01", centre: "A", quantity_liters: "100" },
    { date: "2026-12-01", centre: "B", quantity_liters: "50" },
    { date: "2026-12-02", centre: "A", quantity_liters: "200" },
  ];
  assert.deepEqual(
    compareCollectionAndDistribution(collection, [{ date: "2026-12-01", quantity_liters: "120" }]),
    { startDate: null, endDate: null, collectedLiters: 350, distributedLiters: 120, differenceLiters: 230 },
  );
  assert.deepEqual(getHighestCollectionDays(collection, { limit: 1 }).days, [
    { date: "2026-12-02", quantityLiters: 200 },
  ]);
  assert.deepEqual(
    findStockVariances([{ date: "2026-12-01", expected_closing_liters: "80", actual_closing_liters: "70" }]).records,
    [{ date: "2026-12-01", expectedLiters: 80, actualLiters: 70, varianceLiters: -10 }],
  );
});
