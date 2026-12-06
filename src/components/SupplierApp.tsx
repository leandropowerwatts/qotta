import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api, brl, fmtDate, fmtPhone, onlyDigits, waLink,
} from '../lib/api';
import type { Category, PlanSettings, QuoteRequest, Supplier } from '../lib/api';
import {
  clearSupplier, fileToDataUrl, getSeenRequests, getSupplier, markRequestsSeen,
  notifyNew, setSupplier,
} from '../lib/local';

type Plan = 'free' | 'basic' | 'complete';
const PLAN_LABELS: Record<Plan, string> = { free: 'Gratuito', basic: 'Básico', complete: 'Completo' };

/** Data ISO → "05/01/2026". */
function fmtPaidDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return '';
  }
}

/** O prazo do plano pago venceu? Sem validade registrada (plano pago
 *  aprovado antes desse controle existir) também conta como vencido.
 *  O vencimento NÃO tira o plano: o fornecedor continua com o plano
 *  pago até o admin confirmar o pagamento ou mudar o plano. */
function isPlanOverdue(s: Supplier): boolean {
  if (s.plan !== 'basic' && s.plan !== 'complete') return false;
  if (!s.paidUntil) return true;
  const until = new Date(s.paidUntil);
  if (Number.isNaN(until.getTime())) return true;
  return new Date() > until;
}

/**
 * Painel de pagamento do plano (Pix) — usado depois do cadastro
 * (plano pago), na tela de cadastro pendente e na RENOVAÇÃO, quando o
 * prazo do plano pago venceu. Mostra o valor, a chave Pix com botão
 * de copiar, o envio do comprovante por foto e o botão que abre o
 * WhatsApp do administrador com a mensagem pronta.
 * `mode='renovacao'`: o fornecedor já é ativo e está renovando — o
 * vencimento NÃO tira o plano dele: ele continua com o plano pago
 * até o admin confirmar o pagamento ou mudar o plano para Gratuito.
 */
function PixPaymentPanel({ supplierId, accessCode, supplierName, plan, settings, paymentStatus, mode = 'cadastro', periodMonths, onSent }: {
  supplierId: string;
  accessCode: string;
  supplierName: string;
  plan: 'basic' | 'complete';
  settings: PlanSettings | null;
  paymentStatus?: string;
  mode?: 'cadastro' | 'renovacao';
  periodMonths?: number;
  onSent: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Na renovação o comprovante é sempre novo: mesmo que o fornecedor
  // já tenha enviado um no cadastro, aqui começa como "não enviado".
  const [sent, setSent] = useState(mode === 'renovacao' ? false : paymentStatus === 'comprovante-enviado');
  const [copied, setCopied] = useState(false);
  const price = plan === 'basic' ? (settings?.basicPriceCents || 0) : (settings?.completePriceCents || 0);
  const pixKey = settings?.pixKey || '';
  const adminWa = settings?.adminWhatsapp || '';
  const period = periodMonths && periodMonths >= 1 && periodMonths <= 12 ? periodMonths : 1;
  const periodText = period === 1 ? '1 mês' : `${period} meses`;

  async function copyPixKey() {
    if (!pixKey) return;
    try {
      await navigator.clipboard.writeText(pixKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Não consegui copiar — copie a chave manualmente.');
    }
  }

  async function sendReceipt(file: File) {
    setError('');
    setBusy(true);
    try {
      const photo = await fileToDataUrl(file);
      await api.uploadReceipt(supplierId, accessCode, photo);
      setSent(true);
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui enviar o comprovante.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ borderColor: 'var(--gold-dark)' }}>
      <h3>{mode === 'renovacao' ? `💳 Renovar o plano ${PLAN_LABELS[plan]}` : `💳 Pagamento do plano ${PLAN_LABELS[plan]}`}</h3>
      <p>
        Valor: <b>{price > 0 ? brl(price) : 'valor a definir pelo administrador'}</b>
        {price > 0 && ` (a cada ${periodText})`}
      </p>
      {price > 0 && pixKey ? (
        <>
          <p className="muted">Faça o Pix para a chave abaixo e depois envie o comprovante (foto ou pelo WhatsApp do administrador).</p>
          <label className="field">
            <span>Chave Pix</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="text" value={pixKey} readOnly style={{ flex: 1 }} />
              <button className="btn btn--sm" type="button" onClick={() => void copyPixKey()}>
                {copied ? '✅ Copiado!' : '📋 Copiar'}
              </button>
            </div>
          </label>
        </>
      ) : (
        <div className="alert alert--warn">O administrador ainda não configurou o valor ou a chave Pix. Finalize o cadastro e aguarde o contato dele.</div>
      )}
      {error && <div className="alert alert--err">{error}</div>}
      {sent ? (
        <div className="alert alert--ok">
          {mode === 'renovacao'
            ? `✅ Comprovante enviado! O administrador vai conferir o pagamento e renovar seu plano por mais ${periodText}.`
            : '✅ Comprovante enviado! O administrador vai conferir o pagamento e aprovar seu cadastro. Se quiser, pode enviar novamente abaixo.'}
        </div>
      ) : (
        <div className="alert alert--warn">
          {mode === 'renovacao'
            ? '⏳ Pagamento aguardando comprovante — seu plano continua ativo enquanto o administrador confere.'
            : '⏳ Pagamento aguardando comprovante — seu cadastro só é aprovado depois da confirmação do pagamento.'}
        </div>
      )}
      <label className="photo-btn">
        {busy ? 'Enviando…' : sent ? '📎 Enviar outro comprovante (foto)' : '📎 Anexar comprovante (foto)'}
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void sendReceipt(f);
          }}
        />
      </label>
      {adminWa && (
        <div style={{ marginTop: 10 }}>
          <a
            className="btn btn--ghost"
            href={waLink(adminWa, mode === 'renovacao'
              ? `Olá! Sou ${supplierName}. Quero renovar meu plano ${PLAN_LABELS[plan]} no Qotta${price > 0 ? ` (${brl(price)} a cada ${periodText})` : ''} e fiz o Pix. Estou enviando o comprovante.`
              : `Olá! Sou ${supplierName}. Me cadastrei no Qotta no plano ${PLAN_LABELS[plan]}${price > 0 ? ` (${brl(price)})` : ''} e fiz o Pix. Estou enviando o comprovante.`)}
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none', textAlign: 'center' }}
          >
            💬 Enviar comprovante pelo WhatsApp
          </a>
        </div>
      )}
    </div>
  );
}

interface Props {
  categories: Category[];
  onAlert: (message: string, sub: string, target: 'fornecedor') => void;
  setBadge: (n: number) => void;
}

export default function SupplierApp({ categories, onAlert, setBadge }: Props) {
  const [supplier, setSupplierState] = useState<Supplier | null>(null);
  const [tab, setTab] = useState<'login' | 'cadastro'>('login');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const [feed, setFeed] = useState<QuoteRequest[]>([]);
  // Aba do feed: pedidos em aberto (sem orçamento do fornecedor) ou
  // respondidos (com orçamento). Padrão: em aberto.
  const [feedTab, setFeedTab] = useState<'open' | 'answered'>('open');
  const firstPoll = useRef(true);

  // Cadastro
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [chosenPlan, setChosenPlan] = useState<Plan>('free');
  const [planSettings, setPlanSettings] = useState<PlanSettings | null>(null);
  const [registered, setRegistered] = useState<{ id: string; name: string; plan: Plan; accessCode: string } | null>(null);

  // Configurações dos planos (valores e Pix) para mostrar no cadastro.
  useEffect(() => {
    void api.getPlanSettings().then((r) => setPlanSettings(r.settings)).catch(() => {});
  }, []);

  // Orçamento (um formulário por pedido aberto)
  const [openQuote, setOpenQuote] = useState<string | null>(null);
  const [price, setPrice] = useState('');
  const [leadTime, setLeadTime] = useState('');
  const [payment, setPayment] = useState('Pix');
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState<string | undefined>(undefined);

  // Dispensa de pedido (só some da lista deste fornecedor)
  const [dismissing, setDismissing] = useState<string | null>(null);

  // Sessão sendo validada no servidor (só começa true quando há
  // uma sessão salva no aparelho). Enquanto restaura, mostra
  // "carregando" em vez da tela de login — antes a tela de login
  // aparecia por alguns segundos mesmo com a sessão ainda válida.
  const [restoring, setRestoring] = useState(() => !!getSupplier());

  // Restaura sessão do fornecedor logado.
  useEffect(() => {
    const saved = getSupplier();
    if (!saved) {
      setRestoring(false);
      return;
    }
    const timeout = window.setTimeout(() => setRestoring(false), 8000);
    void api.supplierEnter(saved.accessCode).then((res) => {
      setSupplierState(res.supplier);
    }).catch(() => clearSupplier()).finally(() => {
      window.clearTimeout(timeout);
      setRestoring(false);
    });
  }, []);

  const loadFeed = useCallback(async (id: string) => {
    try {
      const data = await api.supplierFeed(id);
      // O plano e a validade podem ter mudado no admin depois do login:
      // mantém os dados do fornecedor atualizados com o que a API devolve.
      if (data.supplier?.plan) {
        setSupplierState((prev) => (prev ? {
          ...prev,
          plan: data.supplier.plan,
          paidUntil: data.supplier.paidUntil !== undefined ? data.supplier.paidUntil : prev.paidUntil,
        } : prev));
      }
      const ids = data.requests.map((r) => r.id);
      if (firstPoll.current) {
        firstPoll.current = false;
        markRequestsSeen(ids);
        setFeed(data.requests);
        return;
      }
      const seen = getSeenRequests();
      const fresh = ids.filter((x) => !seen.has(x));
      if (fresh.length > 0) {
        markRequestsSeen(fresh);
        notifyNew('Você tem um novo pedido de orçamento');
        onAlert('Você tem um novo pedido de orçamento', 'Um cliente pediu orçamento na sua categoria. Toque para ver.', 'fornecedor');
        setBadge(fresh.length);
      }
      setFeed(data.requests);
    } catch {
      /* polling silencioso */
    }
  }, [onAlert, setBadge]);

  useEffect(() => {
    if (!supplier || supplier.status !== 'ativo') return;
    firstPoll.current = true;
    void loadFeed(supplier.id);
    const t = setInterval(() => void loadFeed(supplier.id), 20_000);
    return () => clearInterval(t);
  }, [supplier, loadFeed]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.supplierEnter(code.trim().toUpperCase());
      setSupplierState(res.supplier);
      setSupplier({ id: res.supplier.id, name: res.supplier.name, accessCode: res.supplier.accessCode || code.trim().toUpperCase() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código não encontrado.');
    } finally {
      setBusy(false);
    }
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setOk('');
    setBusy(true);
    try {
      const res = await api.registerSupplier({
        name, whatsapp: onlyDigits(whatsapp), categoryId, city, state: state.toUpperCase(), plan: chosenPlan,
      });
      setRegistered({ id: res.supplier.id, name, plan: chosenPlan, accessCode: res.accessCode });
      setOk(`Cadastro enviado! Anote seu código provisório: ${res.accessCode}. Assim que o administrador aprovar, você recebe um código definitivo pelo WhatsApp e passa a receber pedidos.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui enviar o cadastro.');
    } finally {
      setBusy(false);
    }
  }

  function openQuoteForm(r: QuoteRequest) {
    setOpenQuote(r.id);
    const mine = r.myQuote;
    setPrice(mine ? (mine.priceCents / 100).toFixed(2).replace('.', ',') : '');
    setLeadTime(mine ? String(mine.leadTimeDays) : '');
    setPayment(mine?.payment || 'Pix');
    setMessage(mine?.message || '');
    setPhoto(mine?.photo);
  }

  async function sendQuote(e: React.FormEvent, requestId: string) {
    e.preventDefault();
    if (!supplier) return;
    setError('');
    setBusy(true);
    try {
      const cents = Math.round(parseFloat(price.replace(',', '.')) * 100);
      await api.sendQuote({
        supplierId: supplier.id,
        requestId,
        priceCents: cents,
        leadTimeDays: Number(leadTime),
        payment,
        message: message || undefined,
        photo,
      });
      setOk('Orçamento enviado! O cliente já pode ver sua proposta.');
      setOpenQuote(null);
      await loadFeed(supplier.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui enviar o orçamento.');
    } finally {
      setBusy(false);
    }
  }

  async function dismissRequest(requestId: string) {
    if (!supplier) return;
    if (!window.confirm('Dispensar este pedido? Ele some só da sua lista — continua para os outros fornecedores e para o cliente.')) return;
    setError('');
    setDismissing(requestId);
    try {
      await api.dismissRequest(supplier.id, requestId);
      setFeed((f) => f.filter((r) => r.id !== requestId));
      setOk('Pedido dispensado — ele continua para os outros fornecedores.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui dispensar o pedido.');
    } finally {
      setDismissing(null);
    }
  }

  function logout() {
    clearSupplier();
    setSupplierState(null);
    setFeed([]);
    setBadge(0);
  }

  /* ---------------- Restaurando a sessão ---------------- */
  if (restoring && !supplier) {
    return (
      <div className="page">
        <div className="card"><p className="muted">Carregando sua área de fornecedor…</p></div>
      </div>
    );
  }

  /* ---------------- Sem login ---------------- */
  if (!supplier) {
    return (
      <div className="page">
        <div className="tabs">
          <button type="button" className={tab === 'login' ? 'active' : ''} onClick={() => setTab('login')}>
            Já sou fornecedor
          </button>
          <button type="button" className={tab === 'cadastro' ? 'active' : ''} onClick={() => setTab('cadastro')}>
            Quero me cadastrar
          </button>
        </div>
        {error && <div className="alert alert--err">{error}</div>}
        {ok && <div className="alert alert--ok">{ok}</div>}

        {tab === 'login' && (
          <form className="card" onSubmit={login}>
            <h2>Entrar como fornecedor</h2>
            <p className="muted">Digite o código de acesso que você recebeu do administrador pelo WhatsApp.</p>
            <label className="field">
              <span>Código de acesso</span>
              <input
                type="text"
                placeholder="XXXX-XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
          </form>
        )}

        {tab === 'cadastro' && (
          <form className="card" onSubmit={register}>
            <h2>Cadastrar minha empresa</h2>
            <p className="muted">Depois do cadastro, o administrador aprova e você recebe o código de acesso pelo WhatsApp.</p>
            <label className="field">
              <span>Nome da empresa</span>
              <input type="text" placeholder="Ex.: Power Watts" value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="field">
              <span>WhatsApp da empresa (com DDD)</span>
              <input type="tel" placeholder="(00) 00000-0000" value={fmtPhone(whatsapp)} onChange={(e) => setWhatsapp(onlyDigits(e.target.value))} required />
            </label>
            <label className="field">
              <span>Categoria</span>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
                <option value="">Escolha uma categoria…</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <div className="row">
              <label className="field">
                <span>Cidade</span>
                <input type="text" placeholder="Votorantim" value={city} onChange={(e) => setCity(e.target.value)} required />
              </label>
              <label className="field">
                <span>Estado</span>
                <input type="text" placeholder="SP" maxLength={2} value={state} onChange={(e) => setState(e.target.value.toUpperCase())} required />
              </label>
            </div>
            <p className="small" style={{ margin: '4px 0 2px' }}>Plano:</p>
            <div className="chip-row">
              {(['free', 'basic', 'complete'] as Plan[]).map((p) => {
                const price = p === 'free' ? 0 : p === 'basic' ? (planSettings?.basicPriceCents || 0) : (planSettings?.completePriceCents || 0);
                return (
                  <button
                    key={p}
                    type="button"
                    className={`chip chip--scope${chosenPlan === p ? ' active' : ''}`}
                    onClick={() => setChosenPlan(p)}
                  >
                    {PLAN_LABELS[p]} • {p === 'free' ? 'Grátis' : price > 0 ? brl(price) : 'a definir'}
                  </button>
                );
              })}
            </div>
            <p className="small muted">
              {chosenPlan === 'free'
                ? 'Gratuito: você vê e responde orçamentos só da sua cidade, dentro do app.'
                : chosenPlan === 'basic'
                  ? 'Básico: você vê orçamentos da sua cidade e do seu estado, com o WhatsApp do cliente.'
                  : 'Completo: você vê orçamentos da sua cidade, do seu estado e do Brasil inteiro, com o WhatsApp do cliente.'}
            </p>
            <button className="btn btn--gold" type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Enviar cadastro'}</button>
          </form>
        )}

        {tab === 'cadastro' && registered && registered.plan !== 'free' && (
          <PixPaymentPanel
            supplierId={registered.id}
            accessCode={registered.accessCode}
            supplierName={registered.name}
            plan={registered.plan}
            settings={planSettings}
            paymentStatus="aguardando"
            onSent={() => {}}
          />
        )}
      </div>
    );
  }

  /* ---------------- Cadastro pendente / recusado ---------------- */
  if (supplier.status !== 'ativo') {
    const savedAccess = getSupplier()?.accessCode || '';
    return (
      <div className="page">
        <div className="card">
          <h2>{supplier.name}</h2>
          {supplier.status === 'pendente' && (
            <div className="alert alert--warn">
              ⏳ Cadastro em análise. Assim que o administrador aprovar, você recebe o código definitivo pelo WhatsApp e passa a receber pedidos.
            </div>
          )}
          {supplier.status === 'recusado' && (
            <div className="alert alert--err">
              ❌ Cadastro recusado pelo administrador. Fale com o administrador do Qotta para entender o motivo.
            </div>
          )}
          <button className="btn btn--ghost" type="button" onClick={logout}>Sair</button>
        </div>

        {supplier.status === 'pendente' && (supplier.plan === 'basic' || supplier.plan === 'complete') && (
          <PixPaymentPanel
            supplierId={supplier.id}
            accessCode={savedAccess}
            supplierName={supplier.name}
            plan={supplier.plan}
            settings={planSettings}
            paymentStatus={supplier.paymentStatus}
            onSent={() => {
              if (savedAccess) {
                void api.supplierEnter(savedAccess).then((res) => setSupplierState(res.supplier)).catch(() => {});
              }
            }}
          />
        )}
      </div>
    );
  }

  /* ---------------- Feed de pedidos ---------------- */
  // Aviso de vencimento do plano pago (bem visível, no topo): o
  // fornecedor continua com o plano até o admin confirmar o pagamento
  // ou mudar o plano para Gratuito — nada é tirado automaticamente.
  const planOverdue = supplier ? isPlanOverdue(supplier) : false;

  // Abas do feed: em aberto = sem orçamento do fornecedor; respondidos
  // = com orçamento. Dispensados já saem do feed e não entram em
  // nenhuma aba. A ordenação dentro de cada aba é a mesma do feed
  // (dentro do escopo primeiro, depois mesmo estado, depois outros
  // estados; mais recentes primeiro dentro de cada grupo).
  const openFeed = feed.filter((r) => !r.myQuote);
  const answeredFeed = feed.filter((r) => !!r.myQuote);
  const visibleFeed = feedTab === 'open' ? openFeed : answeredFeed;

  return (
    <div className="page">
      <div className="card">
        <h2>{supplier.name}</h2>
        <div className="alert alert--ok" style={{ marginBottom: 8 }}>
          ✅ Cadastro aprovado — sua empresa está ativa e recebendo pedidos.
        </div>
        <p className="muted">
          {supplier.city}/{supplier.state} • Escopo: {supplier.scope === 'brasil' ? 'Brasil todo' : supplier.scope === 'estado' ? 'seu estado' : 'sua cidade'}
          <br />
          Plano: {supplier.plan === 'complete'
            ? '💎 Completo — você vê orçamentos da sua cidade, do seu estado e do Brasil inteiro, e vê o WhatsApp do cliente para enviar o orçamento direto no WhatsApp.'
            : supplier.plan === 'basic'
              ? '⭐ Básico — você vê orçamentos da sua cidade e do seu estado, e vê o WhatsApp do cliente para enviar o orçamento direto no WhatsApp.'
              : '🆓 Gratuito — você vê e responde orçamentos só da sua cidade, aqui no app. O WhatsApp do cliente só aparece nos planos pagos.'}
        </p>
        <button className="linklike" type="button" onClick={logout}>Sair</button>
      </div>

      {planOverdue && (supplier.plan === 'basic' || supplier.plan === 'complete') && (
        <>
          <div className="card" style={{ borderColor: '#dc2626' }}>
            <div className="alert alert--err" style={{ fontSize: 16, fontWeight: 700 }}>
              ⚠️ Seu plano está vencido, faça o pagamento
            </div>
            <p>
              Seu plano {PLAN_LABELS[supplier.plan]} venceu
              {supplier.paidUntil ? ` em ${fmtPaidDate(supplier.paidUntil)}` : ''}.
              Para manter as vantagens do plano pago, faça o Pix do valor abaixo e envie o comprovante.
            </p>
            <p className="small muted">
              Enquanto isso, nada muda: você continua com o plano pago até o administrador confirmar seu pagamento ou mudar seu plano.
            </p>
          </div>
          <PixPaymentPanel
            supplierId={supplier.id}
            accessCode={getSupplier()?.accessCode || ''}
            supplierName={supplier.name}
            plan={supplier.plan}
            settings={planSettings}
            paymentStatus={supplier.paymentStatus}
            mode="renovacao"
            periodMonths={supplier.plan === 'basic' ? planSettings?.basicPeriodMonths : planSettings?.completePeriodMonths}
            onSent={() => {
              const saved = getSupplier();
              if (saved) void api.supplierEnter(saved.accessCode).then((res) => setSupplierState(res.supplier)).catch(() => {});
            }}
          />
        </>
      )}

      {error && <div className="alert alert--err">{error}</div>}
      {ok && <div className="alert alert--ok">{ok}</div>}

      {feed.length === 0 ? (
        <div className="card"><p className="muted">Nenhum pedido na sua categoria por enquanto. Assim que um cliente pedir, aparece aqui — com som e voz.</p></div>
      ) : (
        <>
          <div className="tabs">
            <button type="button" className={feedTab === 'open' ? 'active' : ''} onClick={() => setFeedTab('open')}>
              📥 Em aberto ({openFeed.length})
            </button>
            <button type="button" className={feedTab === 'answered' ? 'active' : ''} onClick={() => setFeedTab('answered')}>
              ✅ Respondidos ({answeredFeed.length})
            </button>
          </div>
          {visibleFeed.length === 0 && (
            <div className="card"><p className="muted">
              {feedTab === 'open'
                ? 'Nenhum pedido em aberto — todos os pedidos da sua lista já foram respondidos.'
                : 'Você ainda não respondeu nenhum pedido. Os pedidos que você orçar aparecem aqui.'}
            </p></div>
          )}

      {visibleFeed.map((r) => {
        // Fonte da verdade é a API (canContactWhatsApp vem no feed);
        // o plano do fornecedor logado é o fallback.
        const canContact = r.canContactWhatsApp ?? (supplier.plan === 'basic' || supplier.plan === 'complete');
        return (
        <div className="card" key={r.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <h3>{r.categoryName || 'Pedido'}</h3>
            {r.inScope
              ? <span className="badge badge--green">📍 Na sua região</span>
              : <span className="badge badge--amber">🌎 Fora da sua região</span>}
          </div>
          <p className="small muted">
            {fmtDate(r.createdAt)} • {r.clientName}
            {canContact && r.clientWhatsapp ? ` • ${fmtPhone(r.clientWhatsapp)}` : ''}
          </p>
          {!r.inScope && (
            <div className="alert alert--warn">
              Pedido fora da sua região — você também pode responder. O cliente sabe que você é de outra região e decide se compra (envio pela internet).
            </div>
          )}
          {r.photo && <img className="photo-preview" src={r.photo} alt="Foto do pedido" />}
          <p>{r.description}</p>
          <p className="small muted">
            Escopo do cliente: {r.scope === 'brasil' ? 'Brasil todo' : r.scope === 'estado' ? `estado ${r.state}` : `${r.city}/${r.state}`}
            {(r.quotesCount ?? 0) > 0 && ` • ${r.quotesCount} orçamento(s) enviado(s)`}
          </p>

          {canContact && r.clientWhatsapp ? (
            <div style={{ marginTop: 8 }}>
              <a
                className="btn btn--ghost"
                href={waLink(r.clientWhatsapp, `Olá ${r.clientName}! Aqui é da ${supplier.name}. Vi seu pedido de orçamento no Qotta e vou te enviar minha proposta.`)}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none', textAlign: 'center' }}
              >
                💬 Chamar no WhatsApp
              </a>
            </div>
          ) : (
            <p className="small muted">🔒 O WhatsApp do cliente é exclusivo dos planos pagos (Básico e Completo) — responda o orçamento aqui no app.</p>
          )}

          {r.myQuote && openQuote !== r.id && (
            <div className="alert alert--ok">
              ✅ Você já orçou: <b>{brl(r.myQuote.priceCents)}</b> • {r.myQuote.leadTimeDays} dias • {r.myQuote.payment}
            </div>
          )}

          {openQuote === r.id ? (
            <form onSubmit={(e) => void sendQuote(e, r.id)}>
              <label className="field">
                <span>Preço (R$)</span>
                <input type="text" inputMode="decimal" placeholder="0,00" value={price} onChange={(e) => setPrice(e.target.value)} required />
              </label>
              <div className="row">
                <label className="field">
                  <span>Prazo (dias)</span>
                  <input type="number" min={0} placeholder="5" value={leadTime} onChange={(e) => setLeadTime(e.target.value)} required />
                </label>
                <label className="field">
                  <span>Pagamento</span>
                  <select value={payment} onChange={(e) => setPayment(e.target.value)}>
                    <option>Pix</option>
                    <option>Cartão</option>
                    <option>Boleto</option>
                    <option>Dinheiro</option>
                    <option>A combinar</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Mensagem ao cliente (opcional)</span>
                <textarea rows={2} placeholder="Ex.: peça pronta para envio, garantia de 90 dias…" value={message} onChange={(e) => setMessage(e.target.value)} />
              </label>
              <label className="photo-btn">
                {photo ? '📷 Trocar a foto do produto' : '📷 Foto do produto (opcional)'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void fileToDataUrl(f).then(setPhoto).catch(() => setError('Não consegui ler a foto.'));
                  }}
                />
              </label>
              {photo && <img className="photo-preview" src={photo} alt="Foto do orçamento" />}
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="btn" type="submit" disabled={busy} style={{ flex: 1 }}>
                  {busy ? 'Enviando…' : r.myQuote ? 'Atualizar orçamento' : 'Enviar orçamento'}
                </button>
                <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOpenQuote(null)}>Cancelar</button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn--gold" type="button" onClick={() => openQuoteForm(r)} style={{ flex: 1 }}>
                {r.myQuote ? '✏️ Atualizar meu orçamento' : '💰 Enviar orçamento'}
              </button>
              <button className="btn btn--ghost btn--sm" type="button" onClick={() => void dismissRequest(r.id)} disabled={dismissing === r.id}>
                {dismissing === r.id ? 'Dispensando…' : '🗑️ Dispensar'}
              </button>
            </div>
          )}
        </div>
        );
      })}
        </>
      )}
    </div>
  );
}
