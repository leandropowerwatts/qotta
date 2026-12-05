import { getStore, newAccessCode } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';

function approveMessage(supplierName: string, code: string): string {
  return (
    `Olá! Aqui é da Qotta — Orçamento Digital. 🎉\n\n` +
    `Boa notícia: o cadastro da ${supplierName} foi APROVADO! ✅\n\n` +
    `Seu código de acesso é: ${code}\n\n` +
    `Para entrar na área do fornecedor, abra o app Qotta, toque em "Fornecedor" e digite esse código. ` +
    `Lá você recebe os pedidos de orçamento dos clientes e responde com preço, prazo e forma de pagamento.\n\n` +
    `Guarde esse código com cuidado — ele é a sua chave de acesso.`
  );
}

/**
 * POST /api/admin/approve { code, supplierId } — admin aprova um cadastro.
 * Ativa o fornecedor e GERA um novo código de acesso XXXX-XXXX-XXXX.
 * Devolve o código e a mensagem de aprovação pronta para o WhatsApp;
 * o front abre o wa.me do fornecedor com a mensagem já escrita.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const supplierId = str(body.supplierId);
  const store = getStore();
  const data = await store.load();
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  if (!supplier) return json(res, 404, { ok: false, error: 'Fornecedor não encontrado.' });
  supplier.status = 'ativo';
  supplier.accessCode = newAccessCode();
  await store.save(data);
  return json(res, 200, {
    ok: true,
    supplier: { id: supplier.id, name: supplier.name, status: supplier.status },
    accessCode: supplier.accessCode,
    message: approveMessage(supplier.name, supplier.accessCode),
  });
}
