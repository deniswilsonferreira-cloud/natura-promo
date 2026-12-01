# Publicar no Google Sites

**Honestidade:** eu **não publico** no Google Sites e não tenho acesso ao seu Google. `index.html` está **pronto para incorporar**, mas você precisa publicar/incorporar. Não testei no seu Google Sites.

## Realidade do Google Sites

- O Google Sites **não hospeda** uma página `index.html` crua como página própria (sem hospedagem externa).
- Use **Inserir → Incorporar → Incorporar código** com um `<iframe>`, **ou** incorpore uma **URL pública**.
- `index.html` deve estar num host **público HTTPS**. Um arquivo local `C:\...\index.html` **não** funciona no Google Sites.
- **Hosts possíveis:** GitHub Pages, Cloudflare Pages, Netlify, Firebase Hosting, Vercel, etc. (não configurado aqui).
- Scripts/formulários podem sofrer **sandbox**; `navigator.clipboard` pode exigir permissão (`allow="clipboard-write"`); downloads podem ser restritos. **Teste**. Página funciona sem internet externa para os dados, mas `natura.com.br`, `wa.me` e o host precisam estar acessíveis.
- `robots.txt` da Natura / honestidade / não envio permanecem.

## Passos

1. **Hospede** `index.html` (e opcionalmente `promos.real.csv`, não usado via `fetch`; está embutido) num host público HTTPS. Ex.: repo GitHub + GitHub Pages → `https://SEUUSUARIO.github.io/SEUREPO/index.html`.
2. No Google Sites: **Editar → Inserir → Incorporar → Incorporar código**.
3. Cole o conteúdo de `google-sites-embed.txt` substituindo `https://SUA_URL_PUBLICA` pela URL real (`https://.../index.html`).
4. Ajuste `height`/`min-height`. Salve/publique o Google Sites.

## O que já está pronto em `index.html`

- HTML5 + `<meta charset=utf-8>` + `viewport`; **autocontido**; **sem dependências externas**; sem build; **sem servidor obrigatório** para uso local; servível estático.
- **Responsivo** (grid → 1 coluna; tabelas com `overflow`); **dark mode** automático; foco; `aria-live`; `aria-label`.
- **“Maior % OFF” e “Maior R$ economizado” um abaixo do outro.**
- **Sem `localStorage`/cookies**; não pede senha; **não armazena clientes**; **não envia**; só `wa.me` aberto por você.
- **`navigator.clipboard` + fallback**; `navigator.clipboard?.` seguro.
- Links externos `target=_blank rel=noopener noreferrer`.
- `Ctrl/Cmd+Enter`; `scrollIntoView`; `scroll-margin-top`.
- Dados reais (`promos.real.csv` + `REAL_CSV`) + exemplo fake só por botão; **honestidade** preservada.

## Não incluído (não inventado)

- Publicação automática no Google Sites; hospedagem; domínio; credenciais; Google Sites API.
- Garantia de funcionar dentro do sandbox do Google Sites; teste.
- Verificação de cupom `APROVADO`; preço no carrinho; estoque; validade; disponibilidade na sua loja `wanessafrancoo`.
