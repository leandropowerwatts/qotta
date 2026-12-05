# Qotta — Orçamento Digital

Marketplace neutro de orçamentos: o cliente manda uma foto + descrição do
que precisa e recebe orçamentos de vários fornecedores. Sem ligar pra
ninguém, sem saber de qual empresa o app é — um pedido, várias empresas
orçando.

Hoje começa com resistências elétricas e loja de motos, mas o admin cria
novas categorias na hora (autopeças, carros, motos, etc.) e elas aparecem
imediatamente para clientes e fornecedores.

**Stack:** Vite 5 + React 18 + TypeScript, funções serverless na Vercel
(`api/`), armazenamento em Postgres (Vercel Postgres) com fallback em
memória para desenvolvimento local.

## Como rodar local

```bash
npm install
npm run dev        # front em http://localhost:5173
```

Para as APIs funcionarem localmente, rode `vercel dev` (ele sobe o front
e as funções serverless juntas) ou aponte o proxy do `vite.config.ts`
para a URL de produção.

Na primeira abertura o app chama `POST /api/seed`, que cria as
categorias iniciais ("Resistência Elétrica" e "Loja de motos") e os
fornecedores ativos Power Watts e Gislaine (escopo Brasil).

Para persistir os dados localmente sem Postgres, defina:

```bash
QOTTA_DATA_FILE=./qotta-data.json vercel dev
```

## Como fazer deploy na Vercel

1. Suba este repositório para o GitHub.
2. Na Vercel: **Add New → Project** → importe o repositório.
3. O build padrão já funciona (`npm run build`, saída `dist/`).
4. **Importante — provisione o banco:** na Vercel, crie um banco
   **Vercel Postgres** (Storage → Create Database → Postgres) e conecte
   ao projeto. A variável `POSTGRES_URL` (ou `DATABASE_URL`) é criada
   automaticamente. Sem ela, o app funciona, mas **os dados ficam só em
   memória e se perdem a cada reinício** (veja o aviso abaixo).
5. Deploy. Depois, abra o app e defina o código do administrador na aba
   **Admin** (primeiro uso).

## Variáveis de ambiente

| Variável | Obrigatória? | Para quê |
| --- | --- | --- |
| `POSTGRES_URL` ou `DATABASE_URL` | Sim, em produção | Banco Postgres (Vercel Postgres). Sem ela, os dados ficam em memória e se perdem ao reiniciar. |
| `QOTTA_DATA_FILE` | Não | Caminho de um JSON local para persistir os dados em `vercel dev` / desenvolvimento local. |

Veja também `.env.example`.

## ⚠️ Aviso honesto sobre persistência

Sem `POSTGRES_URL`/`DATABASE_URL`, o armazenamento é **em memória
(`MemoryStore`)**: na Vercel, cada invocação serverless pode ter sua
própria memória, os dados **não são compartilhados entre invocações e
se perdem ao reiniciar**. Nunca use em produção sem o Postgres. O
endpoint `GET /api/health` mostra qual backend está ativo (`storage`).

## Imagens da marca

A logo e a arte da tela inicial estão embutidas como data URIs base64 em
`src/assets/brandImages.ts` (`LOGO_QOTTA` e `HERO_QOTTA`) — o código em
produção usa **só** esse módulo. Motivo: o upload para o GitHub é feito
por um conector que só aceita arquivos de texto UTF-8, então binários
(JPG/PNG) não podem ser enviados por ele. Cópias dos JPGs ficam em
`public/` apenas como referência local.

## Fluxos

- **Cliente:** entra com o WhatsApp (na primeira vez informa o nome);
  cria o pedido com foto (redimensionada no aparelho para no máx.
  1200px), categoria, escopo (Brasil todo / meu estado / minha cidade)
  e descrição livre. Em "Meus pedidos" vê os orçamentos ordenados por
  preço. Quando nenhum fornecedor da cidade/estado tem o produto, o
  orçamento de outra região aparece com aviso claro — e o cliente decide
  se compra (envio pela internet).
- **Fornecedor:** entra com o código de acesso ou se cadastra (nome,
  WhatsApp, categoria, cidade, estado — escopo restrito a cidade/estado).
  No feed, primeiro os pedidos da sua região, depois os de fora (que
  ele também pode responder). Envia/atualiza orçamento com preço, prazo
  em dias, pagamento, mensagem e foto opcional.
- **Admin:** no primeiro uso define o próprio código (guardado só como
  hash SHA-256 com salt; 8 falhas em 15 min → bloqueio de 10 min).
  Aprova cadastros com um botão — ativa, gera o código
  `XXXX-XXXX-XXXX` e abre o WhatsApp do fornecedor com a mensagem de
  aprovação já escrita (se não abrir, aparece um cartão com o código e
  o botão "Enviar código pelo WhatsApp"). Também reenvia códigos,
  remove fornecedores e cria/edita/exclui categorias.

## Alertas (estilo iFood)

Cliente e fornecedor logados fazem polling a cada 20 s. Quando surge um
**novo orçamento** (cliente) ou um **novo pedido** (fornecedor): toca um
jingle sintetizado via WebAudio (diferente do clique), fala via
`speechSynthesis` em pt-BR ("Você tem um novo orçamento" / "Você tem
um novo pedido de orçamento"), um banner animado desce do topo com o
botão "Ver agora" e um selo vermelho pulsante aparece na aba até abrir.
Itens já notificados ficam guardados no aparelho (`localStorage`) para
não alertar duas vezes; itens pré-existentes não disparam na primeira
abertura. Todo toque em botão toca um clique curto e suave (WebAudio).

## Endpoints

| Método | Rota | Descrição |
| --- | --- | --- |
| GET/POST | `/api/categories` | Listar / criar, editar, excluir (admin) |
| POST | `/api/client-enter` | Login do cliente por telefone |
| GET | `/api/my-requests?phone=` | Pedidos do cliente + orçamentos por preço, com `inScope` |
| POST | `/api/requests` | Criar pedido |
| POST | `/api/suppliers/register` | Cadastrar fornecedor (pendente) |
| POST | `/api/supplier-enter` | Login do fornecedor pelo código |
| GET | `/api/supplier-feed?supplierId=` | Pedidos da categoria do fornecedor (região primeiro) |
| POST | `/api/quotes` | Enviar/atualizar orçamento |
| POST | `/api/admin` | `status` / `set-code` / `verify` |
| GET | `/api/admin-data?code=` | Fornecedores + categorias (admin) |
| POST | `/api/admin/approve` | Aprovar + gerar código |
| POST | `/api/admin/reject` | Recusar |
| POST | `/api/admin/remove` | Remover |
| POST | `/api/admin/resend` | Devolver o código para reenvio |
| POST | `/api/seed` | Seed inicial (uma única vez) |
| GET | `/api/health` | Saúde + contagens + backend de dados |

## Segurança

- Código do admin: SHA-256 com salt, nunca guardado em texto; throttle
  de 8 falhas em 15 min → bloqueio de 10 min.
- Código de acesso do fornecedor **nunca** é exposto em resposta
  pública — só o admin e o próprio fornecedor logado o veem.
- Fotos: data URL base64, limite de ~2 MB por foto.
