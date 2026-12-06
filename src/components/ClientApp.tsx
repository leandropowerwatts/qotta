import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api, brl, fmtDate, fmtPhone, onlyDigits, waLink,
} from '../lib/api';
import type { Category, QuoteRequest, Scope } from '../lib/api';
import {
  clearClient, fileToDataUrl, getClient, getSeenQuotes, markQuotesSeen,
  notifyNew, setClient,
} from '../lib/local';

interface Props {
  categories: Category[];
  onAlert: (message: string, sub: string, target: 'cliente') => void;
  setBadge: (n: number) => void;
}

const SCOPE_LABEL: Record<Scope, string> = {
  brasil: 'Brasil todo',
  estado: 'Meu estado',
  cidade: 'Minha cidade',
};

export default function ClientApp({ categories, onAlert, setBadge }: Props) {
  const [client, setClientState] = useState(getClient());
  const [phone, setPhone] = useState(client?.phone || '');
  const [name, setName] = useState('');
  const [needsName, setNeedsName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const [sub, setSub] = useState<'novo' | 'meus'>('novo');
  const [requests, setRequests] = useState<QuoteRequest[]>([]);
  const firstPoll = useRef(true);

  // Novo pedido
  const [categoryId, setCategoryId] = useState('');
  const [scope, setScope] = useState<Scope>('brasil');
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<string | undefined>(undefined);
  const [photoBusy, setPhotoBusy] = useState(false);

  // Exclusão de orçamento recebido (some só da lista do cliente)
  const [deletingQuote, setDeletingQuote] = useState<string | null>(null);
  // Exclusão de pedido sem resposta (remove o pedido por completo)
  const [deletingRequest, setDeletingRequest] = useState<string | null>(null);

  /** Quantos fornecedores ativos há na categoria (0 = ninguém para responder ainda). */
  const activeSuppliersOf = (id: string) =>
    categories.find((c) => c.id === id)?.activeSuppliers ?? 0;
  const selectedCategory = categories.find((c) => c.id === categoryId);

  const loadRequests = useCallback(async () => {
    if (!client) return;
    try {
      const data = await api.myRequests(client.phone);
      const allQuoteIds = data.requests.flatMap((r) => (r.quotes || []).map((q) => q.id));
      if (firstPoll.current) {
        // Itens pré-existentes não disparam alerta na primeira abertura.
        firstPoll.current = false;
        markQuotesSeen(allQuoteIds);
        setRequests(data.requests);
        return;
      }
      const seen = getSeenQuotes();
      const fresh = allQuoteIds.filter((id) => !seen.has(id));
      if (fresh.length > 0) {
        markQuotesSeen(fresh);
        notifyNew('Você tem um novo orçamento');
        onAlert('Você tem um novo orçamento', 'Um fornecedor respondeu ao seu pedido. Toque para ver.', 'cliente');
        setBadge(fresh.length);
      }
      setRequests(data.requests);
    } catch {
      /* polling silencioso — tenta de novo em 20s */
    }
  }, [client, onAlert, setBadge]);

  async function deleteQuote(requestId: string, quoteId: string) {
    if (!client) return;
    if (!window.confirm('Excluir este orçamento da sua lista?')) return;
    setDeletingQuote(quoteId);
    try {
      await api.deleteQuote(client.phone, quoteId);
      setRequests((rs) => rs.map((r) => (r.id === requestId
        ? { ...r, quotes: (r.quotes || []).filter((q) => q.id !== quoteId) }
        : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui excluir o orçamento.');
    } finally {
      setDeletingQuote(null);
    }
  }

  async function deleteRequest(requestId: string) {
    if (!client) return;
    if (!window.confirm('Excluir este pedido? Ele some da sua lista e os fornecedores não vão mais vê-lo.')) return;
    setDeletingRequest(requestId);
    try {
      await api.deleteRequest(client.phone, requestId);
      setRequests((rs) => rs.filter((r) => r.id !== requestId));
      setOk('Pedido excluído.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui excluir o pedido.');
    } finally {
      setDeletingRequest(null);
    }
  }

  useEffect(() => {
    if (!client) return;
    firstPoll.current = true;
    void loadRequests();
    const t = setInterval(() => void loadRequests(), 20_000);
    return () => clearInterval(t);
  }, [client, loadRequests]);

  async function enter(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.clientEnter(onlyDigits(phone), needsName ? name : undefined);
      if (res.needsName) {
        setNeedsName(true);
        setBusy(false);
        return;
      }
      if (res.client) {
        setClient(res.client);
        setClientState(res.client);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui entrar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    try {
      setPhoto(await fileToDataUrl(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui ler a foto.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function createRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!client) return;
    setError('');
    setOk('');
    setBusy(true);
    try {
      const res = await api.createRequest({
        clientId: client.id,
        clientName: client.name,
        clientWhatsapp: client.phone,
        categoryId,
        scope,
        state: scope === 'brasil' ? undefined : state.toUpperCase(),
        city: scope === 'cidade' ? city : undefined,
        description,
        photo,
      });
      if (res.activeSuppliers === 0) {
        setOk('Pedido enviado! Atenção: ainda não há fornecedores ativos nessa categoria — seu pedido fica aguardando e aparece para o primeiro fornecedor que se cadastrar nela. Assim que alguém responder, você vê o orçamento em "Meus pedidos".');
      } else {
        setOk('Pedido enviado! Os fornecedores vão responder e você vê os orçamentos em "Meus pedidos".');
      }
      setDescription('');
      setPhoto(undefined);
      setCategoryId('');
      setScope('brasil');
      setState('');
      setCity('');
      await loadRequests();
      setSub('meus');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui enviar o pedido.');
    } finally {
      setBusy(false);
    }
  }

  function openMyRequests() {
    setSub('meus');
    setBadge(0);
  }

  /* ---------------- Login ---------------- */
  if (!client) {
    return (
      <div className="page">
        <div className="card">
          <h2>Entrar como cliente</h2>
          <p className="muted">Use seu WhatsApp para pedir orçamentos e acompanhar as respostas.</p>
          {error && <div className="alert alert--err">{error}</div>}
          <form onSubmit={enter}>
            <label className="field">
              <span>WhatsApp (com DDD)</span>
              <input
                type="tel"
                inputMode="tel"
                placeholder="(00) 00000-0000"
                value={fmtPhone(phone)}
                onChange={(e) => setPhone(onlyDigits(e.target.value))}
                required
              />
            </label>
            {needsName && (
              <label className="field">
                <span>Seu nome</span>
                <input
                  type="text"
                  placeholder="Como você se chama?"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>
            )}
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Entrando…' : needsName ? 'Criar minha conta' : 'Entrar'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  /* ---------------- Área logada ---------------- */
  return (
    <div className="page">
      <div className="card">
        <h2>Olá, {client.name} 👋</h2>
        <p className="muted">WhatsApp: {fmtPhone(client.phone)}</p>
        <button
          className="linklike"
          type="button"
          onClick={() => { clearClient(); setClientState(null); }}
        >
          Sair / trocar de número
        </button>
      </div>

      <div className="tabs">
        <button type="button" className={sub === 'novo' ? 'active' : ''} onClick={() => setSub('novo')}>
          ➕ Novo pedido
        </button>
        <button type="button" className={sub === 'meus' ? 'active' : ''} onClick={openMyRequests}>
          📋 Meus pedidos
        </button>
      </div>

      {error && <div className="alert alert--err">{error}</div>}
      {ok && <div className="alert alert--ok">{ok}</div>}

      {sub === 'novo' && (
        <form className="card" onSubmit={createRequest}>
          <h2>Pedir orçamento</h2>
          <p className="muted">Mande a foto e conte o que você precisa. Vários fornecedores respondem e você escolhe o melhor.</p>

          <div className="photo-row">
            <label className="photo-btn">
              📷 Tirar foto
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }}
              />
            </label>
            <label className="photo-btn">
              🖼️ Escolher da galeria
              <input
                type="file"
                accept="image/*"
                onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }}
              />
            </label>
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>
            {photoBusy ? 'Carregando foto…' : photo ? 'Foto pronta — toque num botão para trocar.' : 'A foto ajuda muito o fornecedor a acertar o preço. Sem a peça na hora? Baixe uma foto da internet e escolha da galeria.'}
          </p>
          {photo && <img className="photo-preview" src={photo} alt="Foto do pedido" />}

          <div className="field" style={{ marginTop: 14 }}>
            <span>O que você precisa?</span>
            <div className="chip-row">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`chip${categoryId === c.id ? ' active' : ''}`}
                  onClick={() => setCategoryId(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
            {categories.length === 0 && <p className="muted">Carregando categorias…</p>}
            {selectedCategory && (selectedCategory.activeSuppliers ?? 0) === 0 && (
              <div className="alert alert--warn" style={{ marginTop: 10 }}>
                ⚠️ Ainda não há fornecedores ativos em {selectedCategory.name}. Você pode
                enviar mesmo assim — seu pedido fica aguardando e aparece para o primeiro
                fornecedor que se cadastrar nessa categoria.
              </div>
            )}
          </div>

          <div className="field">
            <span>Onde você quer procurar?</span>
            <div className="chip-row">
              {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`chip chip--scope${scope === s ? ' active' : ''}`}
                  onClick={() => setScope(s)}
                >
                  {SCOPE_LABEL[s]}
                </button>
              ))}
            </div>
          </div>

          {scope !== 'brasil' && (
            <div className="row">
              <label className="field">
                <span>Estado</span>
                <input type="text" placeholder="SP" maxLength={2} value={state} onChange={(e) => setState(e.target.value.toUpperCase())} required />
              </label>
              {scope === 'cidade' && (
                <label className="field">
                  <span>Cidade</span>
                  <input type="text" placeholder="Votorantim" value={city} onChange={(e) => setCity(e.target.value)} required />
                </label>
              )}
            </div>
          )}

          <label className="field">
            <span>Descreva o que você precisa</span>
            <textarea
              rows={4}
              placeholder="Ex.: resistência tubular para autoclave, para aquecer água, uso em consultório odontológico. Código do fabricante, se tiver: …"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </label>

          <button className="btn btn--gold" type="submit" disabled={busy || !categoryId}>
            {busy ? 'Enviando…' : '📨 Enviar pedido de orçamento'}
          </button>
        </form>
      )}

      {sub === 'meus' && (
        <div>
          {requests.length === 0 && (
            <div className="card">
              <p className="muted">Você ainda não fez nenhum pedido. Toque em "Novo pedido" para começar.</p>
            </div>
          )}
          {requests.map((r) => (
            <div className="card" key={r.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <h3>{r.categoryName || 'Pedido'}</h3>
                <span className="badge badge--gold">{SCOPE_LABEL[r.scope]}{r.city ? ` • ${r.city}/${r.state}` : r.state ? ` • ${r.state}` : ''}</span>
              </div>
              <p className="small muted">{fmtDate(r.createdAt)}</p>
              {r.photo && <img className="photo-preview" src={r.photo} alt="Foto do pedido" />}
              <p>{r.description}</p>
              {(r.quotes || []).length === 0 && (
                <>
                  {activeSuppliersOf(r.categoryId) === 0 ? (
                    <div className="alert alert--warn">
                      ⚠️ Ainda não há fornecedores ativos nessa categoria. Seu pedido fica
                      aguardando — assim que um fornecedor se cadastrar, ele recebe seu
                      pedido e responde aqui.
                    </div>
                  ) : (
                    <div className="alert alert--info">Aguardando orçamentos… os fornecedores vão responder aqui.</div>
                  )}
                  <div className="quote-actions">
                    <button className="btn btn--ghost btn--sm" type="button" onClick={() => void deleteRequest(r.id)} disabled={deletingRequest === r.id}>
                      {deletingRequest === r.id ? 'Excluindo…' : '🗑️ Excluir pedido'}
                    </button>
                  </div>
                </>
              )}
              {(r.quotes || []).map((q, i) => (
                <div key={q.id} className={`quote-card${i === 0 ? ' quote-card--best' : ''}${q.inScope === false ? ' quote-card--out' : ''}`}>
                  <div className="quote-head">
                    <span className="avatar">{q.supplierName.charAt(0).toUpperCase()}</span>
                    <div>
                      <b>{q.supplierName}</b>
                      <div className="small muted">
                        {q.supplierCity && `📍 ${q.supplierCity}${q.supplierState ? `/${q.supplierState}` : ''} • `}
                        {i === 0 && '⭐ Menor preço • '}
                        Prazo: {q.leadTimeDays} {q.leadTimeDays === 1 ? 'dia' : 'dias'} • {q.payment}
                      </div>
                    </div>
                  </div>
                  {q.inScope === false && (
                    <div className="alert alert--warn" style={{ marginBottom: 8 }}>
                      ⚠️ Não encontramos na sua cidade, mas encontramos
                      {q.supplierCity ? ` em ${q.supplierCity}${q.supplierState ? `/${q.supplierState}` : ''}` : ' em outra cidade'}.
                      Este fornecedor é de outra região — o envio é pela internet.
                      Veja o preço e a peça e decida se vale a pena comprar.
                    </div>
                  )}
                  <div className="quote-price">{brl(q.priceCents)}</div>
                  {q.message && <p className="small">{q.message}</p>}
                  {q.photo && <img className="photo-preview" src={q.photo} alt="Foto do orçamento" />}
                  <div className="quote-meta">
                    {q.inScope === false
                      ? <span className="badge badge--amber">🌎 Fora da sua região</span>
                      : <span className="badge badge--green">✅ Dentro do seu escopo</span>}
                  </div>
                  <div className="quote-actions">
                    {q.supplierWhatsapp ? (
                      <a className="btn btn--sm" href={waLink(q.supplierWhatsapp, `Olá! Vi seu orçamento de ${brl(q.priceCents)} no Qotta e quero fechar. Meu pedido: ${r.description}`)} target="_blank" rel="noreferrer">
                        💬 Chamar no WhatsApp
                      </a>
                    ) : (
                      <p className="small muted">Este fornecedor não informou WhatsApp — aguarde o contato dele.</p>
                    )}
                    <button className="btn btn--ghost btn--sm" type="button" onClick={() => void deleteQuote(r.id, q.id)} disabled={deletingQuote === q.id}>
                      {deletingQuote === q.id ? 'Excluindo…' : '🗑️ Excluir orçamento'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
