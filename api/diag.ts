/**
 * Diagnóstico: função mínima, sem nenhum import, para testar se
 * funções serverless carregam neste projeto. Se /api/diag responder
 * JSON, a plataforma funciona e o problema está no bundle do
 * catch-all; se também falhar, nenhuma função consegue rodar aqui.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function handler(_req: any, res: any): void {
  res.status(200).json({ ok: true, diag: 'pong', time: new Date().toISOString() });
}
