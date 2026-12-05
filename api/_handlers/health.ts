import { getStore } from '../_lib/store.js';
import { json } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

export default async function handler(_req: ApiRequest, res: ApiResponse) {
  const store = getStore();
  const data = await store.load();
  json(res, 200, {
    ok: true,
    categories: data.categories.length,
    clients: data.clients.length,
    suppliers: data.suppliers.length,
    activeSuppliers: data.suppliers.filter((s) => s.status === 'ativo').length,
    pendingSuppliers: data.suppliers.filter((s) => s.status === 'pendente').length,
    requests: data.requests.length,
    quotes: data.quotes.length,
    seeded: data.seeded,
    adminCodeSet: Boolean(data.settings.adminCodeHash),
    storage: process.env.POSTGRES_URL || process.env.DATABASE_URL
      ? 'postgres'
      : process.env.QOTTA_DATA_FILE
        ? 'file'
        : 'memory (DEV APENAS)',
  });
}
