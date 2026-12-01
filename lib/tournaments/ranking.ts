export function denseRanks<T>(rows: T[], score: (row: T) => number) {
  const values = [...new Set(rows.map(score))];
  return rows.map((row) => ({ row, rank: values.indexOf(score(row)) + 1 }));
}

export function topDenseRanks<T>(rows: T[], score: (row: T) => number, positions = 3) {
  return denseRanks(rows, score)
    .filter(({ rank }) => rank <= positions)
    .map(({ row }) => row);
}
