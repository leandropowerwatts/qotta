/**
 * Diagnóstico 2: importa a mesma cadeia do catch-all (_lib/store ->
 * src/server/store) e chama store.load(). Se responder JSON 200, a
 * cadeia de imports e o banco funcionam e o problema é específico do
 * arquivo [...path].ts. Se responder JSON 500, a mensagem diz o erro
 * exato (ex.: módulo do Postgres ausente ou banco fora do ar). Se
 * der FUNCTION_INVOCATION_FAILED, a cadeia falha na carga do módulo.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(_req: any, res: any): Promise<void> {
  try {
    const { getStore } = await import('./_lib/store.js');
    const store = getStore();
    const data = await store.load();
    res.status(200).json({
      ok: true,
      diag: 'store-ok',
      categories: data.categories.length,
      suppliers: data.suppliers.length,
      seeded: data.seeded,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro interno';
    const safe = msg.replace(/:\/\/[^/\s]*@/g, '://***@').slice(0, 300);
    res.status(500).json({ ok: false, error: `diag2: ${safe}` });
  }
}
