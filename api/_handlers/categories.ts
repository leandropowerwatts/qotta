import { categoryVisible, getStore, uid } from '../_lib/store.js';
import {
  badRequest, json, readBody, str, unauthorized, verifyAdmin,
} from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { CategoryIcon } from '../_lib/store.js';

const ICONS: CategoryIcon[] = ['zap', 'car', 'wrench', 'shirt', 'home', 'box'];

/**
 * Categorias.
 *  GET /api/categories — lista pública (cliente e fornecedor veem na hora):
 *    só as categorias VISÍVEIS. O Admin vê todas (via /api/admin-data) e
 *    pode mostrar/esconder cada uma.
 *  POST /api/categories { action: 'create', code, name, icon } — admin cria
 *    (nasce visível).
 *  POST /api/categories { action: 'update', code, id, name, icon } — admin edita.
 *  POST /api/categories { action: 'set-visibility', code, id, visible } —
 *    admin mostra/esconde a categoria (a oculta continua no banco, com
 *    pedidos e fornecedores, e volta quando o admin reativar).
 *  POST /api/categories { action: 'delete', code, id } — admin exclui,
 *    só se não houver fornecedores nem pedidos na categoria.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  const store = getStore();
  const data = await store.load();

  if (req.method === 'GET') {
    // Lista pública: só categorias visíveis. Cada categoria traz
    // quantos fornecedores ATIVOS ela tem — o cliente precisa saber
    // quando uma categoria ainda não tem ninguém para responder (o
    // pedido ficaria aguardando em silêncio).
    const categories = data.categories
      .filter((c) => categoryVisible(c))
      .map((c) => ({
        ...c,
        activeSuppliers: data.suppliers.filter(
          (s) => s.categoryId === c.id && s.status === 'ativo',
        ).length,
      }));
    return json(res, 200, { ok: true, categories });
  }
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Método não suportado' });

  const body = await readBody(req);
  const action = str(body.action);
  const code = str(body.code);
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    if (admin.lockedUntil) return json(res, 429, { ok: false, error: 'Muitas tentativas. Tente novamente em 10 minutos.' });
    return unauthorized(res, 'Somente o administrador.');
  }

  if (action === 'create') {
    const name = str(body.name);
    const icon = (ICONS.includes(body.icon as CategoryIcon) ? body.icon : 'box') as CategoryIcon;
    if (!name) return badRequest(res, 'Informe o nome da categoria.');
    if (data.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return badRequest(res, 'Já existe uma categoria com esse nome.');
    }
    const category = { id: uid(), name, icon, visible: true, createdAt: new Date().toISOString() };
    data.categories.push(category);
    await store.save(data);
    return json(res, 200, { ok: true, category });
  }

  if (action === 'set-visibility') {
    const id = str(body.id);
    const visible = body.visible === true || body.visible === 'true';
    const category = data.categories.find((c) => c.id === id);
    if (!category) return json(res, 404, { ok: false, error: 'Categoria não encontrada.' });
    category.visible = visible;
    await store.save(data);
    return json(res, 200, { ok: true, category });
  }

  if (action === 'update') {
    const id = str(body.id);
    const name = str(body.name);
    const icon = (ICONS.includes(body.icon as CategoryIcon) ? body.icon : 'box') as CategoryIcon;
    const category = data.categories.find((c) => c.id === id);
    if (!category) return json(res, 404, { ok: false, error: 'Categoria não encontrada.' });
    if (!name) return badRequest(res, 'Informe o nome da categoria.');
    category.name = name;
    category.icon = icon;
    await store.save(data);
    return json(res, 200, { ok: true, category });
  }

  if (action === 'delete') {
    const id = str(body.id);
    const category = data.categories.find((c) => c.id === id);
    if (!category) return json(res, 404, { ok: false, error: 'Categoria não encontrada.' });
    if (data.suppliers.some((s) => s.categoryId === id)) {
      return badRequest(res, 'Não dá para excluir: há fornecedores nesta categoria.');
    }
    if (data.requests.some((r) => r.categoryId === id)) {
      return badRequest(res, 'Não dá para excluir: há pedidos nesta categoria.');
    }
    // Remoção explícita por id: save() nunca apaga linhas.
    await store.deleteCategory(id);
    return json(res, 200, { ok: true });
  }

  return badRequest(res, 'Ação inválida.');
}
