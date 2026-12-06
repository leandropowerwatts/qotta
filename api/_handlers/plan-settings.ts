import { clampPeriodMonths, getStore, onlyDigits } from '../_lib/store.js';
import { json, readBody, str, unauthorized, verifyAdmin } from '../_lib/http.js';
import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import type { PlanSettings } from '../_lib/store.js';

/**
 * Configurações dos planos (valores, chave Pix, WhatsApp do admin e
 * período de cobrança em meses).
 *  GET /api/plan-settings — público: o cadastro do fornecedor precisa
 *  mostrar o valor de cada plano pago e a chave Pix. O plano Gratuito
 *  não tem valor.
 *  POST /api/plan-settings { code, basicPriceCents, completePriceCents,
 *  pixKey, adminWhatsapp, basicPeriodMonths, completePeriodMonths } —
 *  só o administrador altera. Período: 1–12 meses (padrão 1 = mensal).
 * As configurações ficam no banco (linha 'plan-settings' em
 * qotta_settings), nunca só em memória.
 */
export function publicPlanSettings(s?: PlanSettings): PlanSettings {
  return {
    basicPriceCents: s?.basicPriceCents || 0,
    completePriceCents: s?.completePriceCents || 0,
    pixKey: s?.pixKey || '',
    adminWhatsapp: s?.adminWhatsapp || '',
    basicPeriodMonths: clampPeriodMonths(s?.basicPeriodMonths ?? 1),
    completePeriodMonths: clampPeriodMonths(s?.completePeriodMonths ?? 1),
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const store = getStore();
  const data = await store.load();
  if (req.method === 'GET') {
    return json(res, 200, { ok: true, settings: publicPlanSettings(data.settings.planSettings) });
  }
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use GET ou POST' });
  const body = await readBody(req);
  const code = str(body.code);
  const admin = verifyAdmin(data.settings, code);
  if (!admin.ok) {
    await store.save(data);
    return unauthorized(res, 'Código de administrador inválido.');
  }
  const settings: PlanSettings = {
    basicPriceCents: Math.max(0, Math.round(Number(body.basicPriceCents) || 0)),
    completePriceCents: Math.max(0, Math.round(Number(body.completePriceCents) || 0)),
    pixKey: str(body.pixKey),
    adminWhatsapp: onlyDigits(str(body.adminWhatsapp)),
    basicPeriodMonths: clampPeriodMonths(body.basicPeriodMonths ?? 1),
    completePeriodMonths: clampPeriodMonths(body.completePeriodMonths ?? 1),
  };
  data.settings.planSettings = settings;
  await store.save(data);
  return json(res, 200, { ok: true, settings });
}
