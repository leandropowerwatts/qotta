/**
 * Diagnóstico: devolve o que a função recebe (url e query), para
 * descobrir como a Vercel passa os segmentos do catch-all [...path].
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function handler(req: any, res: any): void {
  res.status(200).json({
    ok: true,
    diag: 'echo',
    url: req.url || null,
    query: req.query || null,
  });
}
