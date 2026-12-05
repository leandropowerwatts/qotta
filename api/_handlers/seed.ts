import { getStore } from '../_lib/store.js';
import { json, readBody } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

/**
 * POST /api/seed — roda o seed inicial uma única vez (e o reparo de
 * fornecedores seed órfãos): categorias + fornecedores ativos Power
 * Watts e Gislaine (escopo Brasil). Idempotente: se já rodou e não há
 * nada para reparar, devolve { ok: true, created: false } sem duplicar
 * nada. Chamado automaticamente na primeira abertura do app.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  await readBody(req);
  const store = getStore();
  const { created } = await store.seed();
  json(res, 200, { ok: true, created });
}
