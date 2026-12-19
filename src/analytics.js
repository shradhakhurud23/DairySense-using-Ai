const QUALITY_METRICS = ["fat_percent", "snf_percent", "acidity"];

function number(value, fieldName) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid numeric value for ${fieldName}: ${value}`);
  return parsed;
}

function dateRange(records, startDate, endDate) {
  return records.filter((record) =>
    (!startDate || record.date >= startDate) && (!endDate || record.date <= endDate),
  );
}

export function findLowCollectionCentres(records, { lookbackDays = 7, thresholdPercent = 20 } = {}) {
  if (!Number.isInteger(lookbackDays) || lookbackDays < 1) throw new Error("lookbackDays must be a positive integer.");
  if (!Number.isFinite(thresholdPercent) || thresholdPercent < 0) throw new Error("thresholdPercent must be non-negative.");
  if (records.length === 0) return { latestDate: null, baselineDays: 0, centres: [] };

  const latestDate = records.reduce((latest, record) => record.date > latest ? record.date : latest, records[0].date);
  const baselineDates = [...new Set(records.map((record) => record.date).filter((date) => date < latestDate))]
    .sort()
    .slice(-lookbackDays);
  const latestRecords = records.filter((record) => record.date === latestDate);
  const centres = latestRecords.flatMap((record) => {
    const baseline = records.filter((prior) => prior.centre === record.centre && baselineDates.includes(prior.date));
    if (baseline.length === 0) return [];
    const average = baseline.reduce((sum, prior) => sum + number(prior.quantity_liters, "quantity_liters"), 0) / baseline.length;
    const actual = number(record.quantity_liters, "quantity_liters");
    const dropPercent = average === 0 ? 0 : ((average - actual) / average) * 100;
    return dropPercent >= thresholdPercent
      ? [{ centre: record.centre, date: latestDate, actualLiters: actual, usualAverageLiters: Number(average.toFixed(2)), dropPercent: Number(dropPercent.toFixed(2)) }]
      : [];
  }).sort((a, b) => b.dropPercent - a.dropPercent);

  return { latestDate, baselineDays: baselineDates.length, thresholdPercent, centres };
}

export function findQualityChanges(records, { lookbackDays = 7, thresholdPercent = 10 } = {}) {
  if (!Number.isInteger(lookbackDays) || lookbackDays < 1) throw new Error("lookbackDays must be a positive integer.");
  if (!Number.isFinite(thresholdPercent) || thresholdPercent < 0) throw new Error("thresholdPercent must be non-negative.");
  if (records.length === 0) return { latestDate: null, baselineDays: 0, changes: [] };

  const latestDate = records.reduce((latest, record) => record.date > latest ? record.date : latest, records[0].date);
  const baselineDates = [...new Set(records.map((record) => record.date).filter((date) => date < latestDate))]
    .sort()
    .slice(-lookbackDays);
  const latestRecords = records.filter((record) => record.date === latestDate);
  const changes = latestRecords.flatMap((record) => {
    const baseline = records.filter((prior) => prior.centre === record.centre && baselineDates.includes(prior.date));
    return QUALITY_METRICS.flatMap((metric) => {
      const values = baseline.map((prior) => Number(prior[metric])).filter(Number.isFinite);
      const actual = Number(record[metric]);
      if (values.length === 0 || !Number.isFinite(actual)) return [];
      const average = values.reduce((sum, value) => sum + value, 0) / values.length;
      const changePercent = average === 0 ? 0 : ((actual - average) / Math.abs(average)) * 100;
      return Math.abs(changePercent) >= thresholdPercent
        ? [{
            centre: record.centre,
            date: latestDate,
            metric,
            actual: Number(actual.toFixed(3)),
            usualAverage: Number(average.toFixed(3)),
            changePercent: Number(changePercent.toFixed(2)),
          }]
        : [];
    });
  }).sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent));

  return { latestDate, baselineDays: baselineDates.length, thresholdPercent, changes };
}

export function compareCollectionAndDistribution(collection, distribution, { startDate, endDate } = {}) {
  const collectedLiters = dateRange(collection, startDate, endDate)
    .reduce((sum, record) => sum + number(record.quantity_liters, "quantity_liters"), 0);
  const distributedLiters = dateRange(distribution, startDate, endDate)
    .reduce((sum, record) => sum + number(record.quantity_liters, "quantity_liters"), 0);

  return {
    startDate: startDate ?? null,
    endDate: endDate ?? null,
    collectedLiters,
    distributedLiters,
    differenceLiters: collectedLiters - distributedLiters,
  };
}

export function getHighestCollectionDays(records, { limit = 5, startDate, endDate } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("limit must be an integer between 1 and 100.");
  const totals = new Map();
  for (const record of dateRange(records, startDate, endDate)) {
    totals.set(record.date, (totals.get(record.date) ?? 0) + number(record.quantity_liters, "quantity_liters"));
  }
  const days = [...totals].map(([date, quantityLiters]) => ({ date, quantityLiters }))
    .sort((a, b) => b.quantityLiters - a.quantityLiters || a.date.localeCompare(b.date))
    .slice(0, limit);
  return { days };
}

export function findStockVariances(records, { startDate, endDate } = {}) {
  return {
    records: dateRange(records, startDate, endDate).map((record) => {
      const expectedLiters = number(record.expected_closing_liters, "expected_closing_liters");
      const actualLiters = number(record.actual_closing_liters, "actual_closing_liters");
      return {
        date: record.date,
        expectedLiters,
        actualLiters,
        varianceLiters: actualLiters - expectedLiters,
      };
    }).sort((a, b) => Math.abs(b.varianceLiters) - Math.abs(a.varianceLiters)),
  };
}
