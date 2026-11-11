export function tableData<T extends { search: string; status?: string }>(rows: T[], query: string, status: string, page: number) {
  const pageSize = 20;
  const term = query.trim().toLocaleLowerCase();
  const filtered = rows.filter((row) => (!term || row.search.toLocaleLowerCase().includes(term)) && (!status || row.status === status));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.max(1, Math.min(page, pages));
  return { rows: filtered.slice((current - 1) * pageSize, current * pageSize), total: filtered.length, pages, current };
}
