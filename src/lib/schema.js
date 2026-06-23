const pool = require('../db/pool');

const columnCache = new Map();

async function getTableColumns(tableName) {
  if (!columnCache.has(tableName)) {
    columnCache.set(
      tableName,
      pool
        .query(
          `SELECT column_name
           FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = $1
           ORDER BY ordinal_position`,
          [tableName]
        )
        .then(({ rows }) => new Set(rows.map((row) => row.column_name)))
        .catch(() => new Set())
    );
  }

  return columnCache.get(tableName);
}

module.exports = {
  getTableColumns,
};