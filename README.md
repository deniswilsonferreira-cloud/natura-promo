# natura-promo

Sistema **local e reversível** para revendedor Natura: encontra promoções (melhor-esforço),
classifica por **maior % off** e **maior R$ economizado**, e gera mensagens no seu modelo
com cupom **APROVADO** + link da **sua loja**. **Não envia WhatsApp.**

Loja padrão: `https://www.minhaloja.natura.com/consultoria/wanessafrancoo`
Cupom padrão: `APROVADO`

## Requisitos

- Node.js 22+ (`node --version`). Sem dependências externas.

## Uso

```bash
# 1) Varredura melhor-esforço em página pública (respeita robots.txt; para em 403; não inventa)
node natura-promo.mjs scan --store https://www.minhaloja.natura.com/consultoria/wanessafrancoo --save --out-dir out

# 2) Ranking + mensagens a partir de arquivo (CAMINHO CONFIÁVEL)
node natura-promo.mjs rank --in promos.example.csv --coupon APROVADO --store-url https://www.minhaloja.natura.com/consultoria/wanessafrancoo --out-dir out

# 3) scan + rank juntos (scan pode não trazer nada; arquivo complementa)
node natura-promo.mjs all --scan --in promos.example.csv --out-dir out

# 4) Ver modelo de mensagem
node natura-promo.mjs template
```

## Saídas (em `out/`, arquivos novos; nada é apagado)

- `scan.json` (com `--save`)
- `maior-percentual-off.json` — ranking por **maior % off**
- `maior-valor-economizado.json` — ranking por **maior R$ economizado**
- `promocoes-ordenadas.json`
- `messages-maior-percentual-off.txt`, `messages-maior-valor-economizado.txt`
- `wa-links-maior-percentual-off.txt`, `wa-links-maior-valor-economizado.txt` — links `wa.me`, **não enviados**

## Campos de entrada (CSV `;` ou `,` / JSON)

`produto`, `preco_antigo`, `preco_atual`, `link`, `validade`, `estoque`.
Aliases: `de`/`por`, `preco`/`preco_de`/`preco_por`, `name`/`url`, etc.
Preços: `1.234,56`, `1234.56`, `R$ 99,90`.
Exemplo: `promos.example.csv`. **Não inclua dados de clientes** neste repo.

## Modelo de mensagem

```
🛍️ Promoção encontrada!

- Produto: {produto}
- De: R$ {preco_antigo}
- Por: R$ {preco_atual}

Use o cupom APROVADO

Compre aqui: {link_sua_loja}
Produto: {link_produto}
```

Mensagem só é gerada com **dados mínimos reais** (produto + preço antigo + preço atual + link + promoção real).

## ⚠️ Honestidade e conformidade

- **robots.txt:** a Natura retorna `User-agent: * / Disallow: /`. Por isso `scan` **não varre**;
  nada é burlado (sem login/anti-bot/JS-API), e **nada é inventado**. Use **entrada manual/arquivo**
  ou **API oficial/autorizada** se a Natura fornecer.
- **Cupom `APROVADO`:** usado no texto; **não verificado** na sua conta Natura. Você confirmou ativo
  para todos os produtos; **revalide** validade/restrições antes de enviar. (Pode haver cashback/
  condições separadas na loja; não prometemos isso.)
- **Preço real:** "De/Por" deve refletir preço real e atual; confira **estoque/região/validade**;
  preços mudam. Não gerar promoção sem dados.
- **WhatsApp/LGPD:** **não envia**; você envia manualmente; só para **clientes com opt-in** (você
  informou que sua lista autorizou); mantenha **opt-out**; sem spam; não impersonar a Natura;
  não prometer o que não foi verificado. **Você é responsável** pelo conteúdo enviado.
- **Privacidade:** não armazena números de telefone/PII de clientes; `promos.example.csv` é exemplo.
- **Reversível:** cria só arquivos novos; não apaga, não envia, não altera telefone, não instala nada.
