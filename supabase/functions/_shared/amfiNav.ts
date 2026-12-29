export function latestNavDateFromRows(rows: ReadonlyArray<{ latest_nav_date: string }>): string {
  return rows.reduce(
    (latest, row) => (row.latest_nav_date > latest ? row.latest_nav_date : latest),
    '',
  );
}
