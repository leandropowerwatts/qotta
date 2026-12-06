// Gera os ícones PNG do PWA a partir dos arquivos .b64 versionados.
// Motivo: o deploy (Vercel) usa o código do GitHub, e o envio via
// conector só aceita arquivos UTF-8 — binários (PNG) não passam.
// Os .b64 são o logo real do Qotta em texto (scripts/icons/); este
// script decodifica e grava os PNGs em public/ ANTES do Vite copiar
// public/ -> dist/. Roda no `npm run build` (antes de tsc/vite).
// Sem dependências.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'scripts', 'icons');
const dstDir = join(root, 'public');

for (const name of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
  const src = join(srcDir, `${name}.b64`);
  const dst = join(dstDir, name);
  if (!existsSync(src)) {
    console.warn(`[icons] ${name}.b64 não encontrado — pulando`);
    continue;
  }
  const buf = Buffer.from(readFileSync(src, 'utf8').trim(), 'base64');
  // Sanidade: assinatura PNG.
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`[icons] ${name}.b64 não é um PNG válido`);
  }
  writeFileSync(dst, buf);
  console.log(`[icons] ${name} gerado (${buf.length} bytes)`);
}
