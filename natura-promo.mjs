#!/usr/bin/env node
/**
 * natura-promo — sistema LOCAL e REVERSÍVEL.
 *
 * O que faz:
 *   - scan (melhor-esforço): lê páginas PÚBLICAS, respeita robots.txt, para em 403,
 *     NÃO burla login/anti-bot, NÃO inventa produto/preço, NÃO envia mensagens.
 *   - rank: classifica promoções por (a) MAIOR % OFF e (b) MAIOR R$ ECONOMIZADO.
 *   - messages: gera mensagens no modelo + link wa.me. NÃO envia nada.
 *
 * O que NÃO faz (honesto):
 *   - não garante varredura completa da Natura (robots.txt disallow, JS, auth, anti-bot, mudanças);
 *   - não verifica cupom "APROVADO" na conta Natura (você confirma; revalidar antes de enviar);
 *   - não verifica estoque/região/validade reais se não vierem nos dados;
 *   - não envia WhatsApp; não armazena números de clientes; não baixa nada; não apaga nada.
 *
 * Node 22+, sem dependências externas.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const COUPON_DEFAULT = 'APROVADO';
const DEFAULT_STORE_URL = 'https://www.minhaloja.natura.com/consultoria/wanessafrancoo';
const USER_AGENT = 'natura-promo/1.0 (local best-effort scanner; respects robots.txt)';

/* ----------------------------- utilidades ----------------------------- */

function parseMoney(v) {
  if (v === null || v === undefined) return NaN;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let s = String(v).trim();
  if (!s) return NaN;
  s = s.replace(/R\$/gi, '').replace(/\s/g, '');
  // formato BR 1.234,56  |  formato US 1,234.56  |  simples 1234.56
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function fmtBRL(n) {
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pct(n) {
  return Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '';
}

/* CSV mínimo (sem dependências). Separador ',' ou ';'. Aspas duplas "" . */
function parseCSV(text) {
  const rows = [];
  let field = '', row = [], inQ = false, sep = null;
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  sep = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c === '\r') { /* ignora; \n encerra */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const clean = rows.filter(r => r.some(x => x.trim() !== ''));
  if (!clean.length) return [];
  const headers = clean[0].map(h => h.trim().toLowerCase());
  return clean.slice(1).map(cols => {
    const o = {};
    headers.forEach((h, idx) => { o[h] = (cols[idx] ?? '').trim(); });
    return o;
  });
}

/* --------------------------- normalização --------------------------- */

const FIELD_ALIASES = {
  produto: ['produto', 'product', 'nome', 'name', 'titulo', 'title'],
  preco_antigo: ['preco_antigo', 'precoantigo', 'de', 'preco_de', 'old_price', 'preco_original', 'original_price', 'lista', 'preco_lista'],
  preco_atual: ['preco_atual', 'precoatual', 'por', 'preco_por', 'new_price', 'preco', 'price', 'preco_promocional', 'sale_price'],
  link: ['link', 'url', 'product_url', 'link_produto', 'href'],
  validade: ['validade', 'valid_until', 'expires', 'data_fim', 'prazo'],
  estoque: ['estoque', 'stock', 'in_stock', 'disponivel', 'available'],
};

function pick(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') return obj[k];
    // case-insensitive fallback
    const found = Object.keys(obj).find(x => x.toLowerCase() === k);
    if (found && String(obj[found]).trim() !== '') return obj[found];
  }
  return '';
}

function normalizeProduct(p) {
  return {
    produto: String(pick(p, FIELD_ALIASES.produto)).trim(),
    preco_antigo: parseMoney(pick(p, FIELD_ALIASES.preco_antigo)),
    preco_atual: parseMoney(pick(p, FIELD_ALIASES.preco_atual)),
    link: String(pick(p, FIELD_ALIASES.link)).trim(),
    validade: String(pick(p, FIELD_ALIASES.validade)).trim(),
    estoque: String(pick(p, FIELD_ALIASES.estoque)).trim(),
    fonte: String(p.fonte || p.source || '').trim(),
  };
}

function computePromo(p) {
  const de = p.preco_antigo, por = p.preco_atual;
  const hasOld = Number.isFinite(de) && de > 0;
  const hasNew = Number.isFinite(por) && por >= 0;
  const economizado = hasOld && hasNew ? Math.max(0, de - por) : 0;
  const pct_off = hasOld && hasNew && economizado > 0 ? (economizado / de) * 100 : 0;
  const isPromo = hasOld && hasNew && economizado > 0 && pct_off > 0;
  // dados mínimos para mensagem honesta:
  const hasMinForMessage = p.produto && hasOld && hasNew && p.link && isPromo;
  return { ...p, economizado, pct_off, isPromo, hasMinForMessage };
}

/* ------------------------------ ranking ------------------------------ */

function rank(products) {
  const promos = products.map(computePromo).filter(p => p.isPromo);
  const porPercentual = [...promos].sort((a, b) =>
    (b.pct_off - a.pct_off) || (b.economizado - a.economizado));
  const porValor = [...promos].sort((a, b) =>
    (b.economizado - a.economizado) || (b.pct_off - a.pct_off));
  return { promos, porPercentual, porValor };
}

/* ---------------------------- mensagens ---------------------------- */

function buildMessage(p, { coupon, storeUrl }) {
  // modelo pedido pelo usuário; preços reais; NÃO prometer o que não foi verificado.
  return [
    '🛍️ Promoção encontrada!',
    '',
    `- Produto: ${p.produto}`,
    `- De: R$ ${fmtBRL(p.preco_antigo)}`,
    `- Por: R$ ${fmtBRL(p.preco_atual)}`,
    '',
    `Use o cupom ${coupon}`,
    '',
    `Compre aqui: ${storeUrl}`,
    p.link ? `Produto: ${p.link}` : null,
  ].filter(Boolean).join('\n');
}

function waLink(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/* --------------------------- entrada manual --------------------------- */

async function readInput(file) {
  const raw = await readFile(file, 'utf8');
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const data = JSON.parse(trimmed);
    const arr = Array.isArray(data) ? data : (data.products || data.promos || data.items || [data]);
    return arr.map(normalizeProduct);
  }
  return parseCSV(raw).map(normalizeProduct);
}

/* ---------------------- scan melhor-esforço ---------------------- */

async function fetchText(url, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: ctrl.signal, redirect: 'follow' });
    const body = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, body };
  } finally { clearTimeout(t); }
}

async function robotsAllows(origin, path) {
  // Retorna {allowed:boolean, note:string}. Conservador: se robots disallow tudo, não varrer.
  try {
    const r = await fetchText(new URL('/robots.txt', origin).href);
    if (!r.ok) return { allowed: true, note: `robots.txt indisponível (status ${r.status}); melhor-esforço conservador` };
    const txt = r.body;
    // parse simples: blocos por User-agent; procurar '*' e regras Disallow.
    const lines = txt.split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean);
    let appliesToAll = false, disallowAll = false;
    let currentApplies = false;
    const disallows = [];
    for (const line of lines) {
      const m = line.match(/^([^:]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim().toLowerCase(), val = m[2].trim();
      if (key === 'user-agent') {
        currentApplies = val === '*';
        if (currentApplies) appliesToAll = true;
      } else if (key === 'disallow' && currentApplies) {
        if (val === '/') disallowAll = true;
        else if (val !== '') disallows.push(val);
      }
    }
    if (appliesToAll && disallowAll) return { allowed: false, note: 'robots.txt: User-agent * / Disallow: /' };
    // regra Disallow que cobre o path:
    for (const d of disallows) {
      if (path.startsWith(d)) return { allowed: false, note: `robots.txt: Disallow ${d}` };
    }
    return { allowed: true, note: 'robots.txt ok' };
  } catch (e) {
    return { allowed: true, note: `robots.txt não lido (${e.message}); melhor-esforço conservador` };
  }
}

function extractJsonLdProducts(html, baseUrl) {
  const products = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const nodes = Array.isArray(data) ? data : [data];
    for (const node of nodes) {
      collect(node, products, baseUrl);
    }
  }
  return products;
}

function collect(node, out, baseUrl) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(n => collect(n, out, baseUrl)); return; }
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  if (types.some(t => String(t).toLowerCase() === 'product')) {
    const offers = node.offers || {};
    const offer = Array.isArray(offers) ? offers[0] : offers;
    const price = offer?.price ?? offer?.priceSpecification?.price ?? node.price;
    const old = offer?.priceSpecification?.price ?? node.priceSpecification?.price;
    const link = node.url || node['@id'] || '';
    out.push(normalizeProduct({
      produto: node.name || '',
      preco_atual: price,
      preco_antigo: old && parseMoney(old) !== parseMoney(price) ? old : '',
      link: link ? new URL(link, baseUrl).href : '',
      estoque: offer?.availability ? String(offer.availability).split('/').pop() : '',
      fonte: baseUrl,
    }));
  }
  // varrer @graph / itemListElement / lista
  for (const key of ['@graph', 'itemListElement', 'itemList', 'hasPart', 'mainEntity']) {
    if (node[key]) collect(node[key], out, baseUrl);
  }
  if (node.item && typeof node.item === 'object') collect(node.item, out, baseUrl);
}

async function scan(storeUrl) {
  const u = new URL(storeUrl);
  const robots = await robotsAllows(u.origin, u.pathname);
  const result = { storeUrl, robots, scanned: false, products: [], note: '', status: null };
  if (!robots.allowed) {
    result.note = `Varredura automática NÃO realizada por política do site (${robots.note}). ` +
      `Use entrada manual/arquivo. Nenhum dado inventado.`;
    return result;
  }
  let page;
  try { page = await fetchText(storeUrl); }
  catch (e) { result.note = `Falha de rede: ${e.message}`; return result; }
  result.status = page.status;
  if (!page.ok) {
    result.note = `Página não acessível (status ${page.status}). Não burla proteções. Use entrada manual.`;
    return result;
  }
  result.scanned = true;
  result.products = extractJsonLdProducts(page.body, page.url || storeUrl);
  result.note = result.products.length
    ? `${result.products.length} produto(s) com dados estruturados encontrados. Verifique preços/estoque/validade antes de enviar.`
    : `Página lida, mas NENHUM produto estruturado (JSON-LD) encontrado. ` +
      `Site pode renderizar por JS/API ou não expor preços. Use entrada manual/arquivo.`;
  return result;
}

/* ------------------------------- saída ------------------------------- */

async function writeOut(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content, 'utf8');
}

/* ------------------------------- CLI ------------------------------- */

function arg(args, name, def = undefined) {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'help';
  const coupon = String(arg(args, 'coupon', COUPON_DEFAULT));
  const storeUrl = String(arg(args, 'store-url', DEFAULT_STORE_URL));
  const outDir = resolve(String(arg(args, 'out-dir', 'out')));

  if (cmd === 'scan') {
    const url = String(arg(args, 'store', storeUrl));
    const r = await scan(url);
    console.log(JSON.stringify(r, null, 2));
    if (arg(args, 'save')) {
      const file = resolve(outDir, 'scan.json');
      await writeOut(file, JSON.stringify(r, null, 2));
      console.error(`\n(salvo em ${file})`);
    }
    return;
  }

  if (cmd === 'rank' || cmd === 'messages' || cmd === 'all') {
    let products = [];
    const scanFlag = arg(args, 'scan', false);
    if (scanFlag) {
      const s = await scan(storeUrl);
      products.push(...s.products);
      if (!s.products.length) console.error(`Aviso: scan não trouxe produtos (${s.note})`);
    }
    const input = arg(args, 'in', null);
    if (input) products.push(...await readInput(resolve(String(input))));

    const { porPercentual, porValor, promos } = rank(products);
    const onlyMsg = porPercentual.filter(p => p.hasMinForMessage); // só mensagem com dados reais

    const safePromos = promos.map(({ produto, preco_antigo, preco_atual, economizado, pct_off, link, validade, estoque, fonte }) =>
      ({ produto, preco_antigo, preco_atual, economizado, pct_off: Number(pct_off.toFixed(2)), link, validade, estoque, fonte }));

    // rankings
    await writeOut(resolve(outDir, 'maior-percentual-off.json'), JSON.stringify(porPercentual, null, 2));
    await writeOut(resolve(outDir, 'maior-valor-economizado.json'), JSON.stringify(porValor, null, 2));
    await writeOut(resolve(outDir, 'promocoes-ordenadas.json'), JSON.stringify(safePromos, null, 2));

    // mensagens (não enviadas). Duas ordenações; só itens com dados mínimos reais.
    const msgsPercentual = onlyMsg.map(p => buildMessage(p, { coupon, storeUrl }));
    const msgsValor = [...onlyMsg].sort((a, b) => b.economizado - a.economizado || b.pct_off - a.pct_off)
      .map(p => buildMessage(p, { coupon, storeUrl }));
    await writeOut(resolve(outDir, 'messages-maior-percentual-off.txt'),
      header('MAIOR % OFF', coupon, storeUrl) + msgsPercentual.map((m, i) => `#${i + 1}\n${m}`).join('\n\n---\n\n'));
    await writeOut(resolve(outDir, 'messages-maior-valor-economizado.txt'),
      header('MAIOR R$ ECONOMIZADO', coupon, storeUrl) + msgsValor.map((m, i) => `#${i + 1}\n${m}`).join('\n\n---\n\n'));
    await writeOut(resolve(outDir, 'wa-links-maior-percentual-off.txt'),
      msgsPercentual.map(m => waLink(m)).join('\n'));
    await writeOut(resolve(outDir, 'wa-links-maior-valor-economizado.txt'),
      msgsValor.map(m => waLink(m)).join('\n'));

    console.error(`OK. promos=${promos.length} mensagens=${onlyMsg.length} saída=${outDir}`);
    console.error(`Rankings: maior % off + maior R$ economizado. Cupom=${coupon}. NADA foi enviado.`);
    console.error(`Aviso: verifique preço real, estoque, validade e cupom na Natura antes de enviar; você é responsável.`);
    return;
  }

  if (cmd === 'template') {
    console.log(header('MODELO', coupon, storeUrl) + buildMessage(
      { produto: 'NOME DO PRODUTO', preco_antigo: 0, preco_atual: 0, link: 'https://.../produto' },
      { coupon, storeUrl }).replace('De: R$ 0,00', 'De: R$ X').replace('Por: R$ 0,00', 'Por: R$ Y'));
    return;
  }

  // help
  console.log(`natura-promo (local, reversível, NÃO envia WhatsApp)

Comandos:
  scan   --store <url> [--save] [--out-dir out]
         Melhor-esforço em página pública. Respeita robots.txt. Para em 403. Não inventa.
  rank   [--in promos.csv|json] [--scan] [--coupon APROVADO] [--store-url <url>] [--out-dir out]
         Rankings: MAIOR % OFF + MAIOR R$ ECONOMIZADO. Gera mensagens + wa.me. NÃO envia.
  messages (alias de rank)
  all    (scan + rank juntos)
  template   mostra o modelo de mensagem

Campos aceitos (CSV ; ou , / JSON): produto, preco_antigo, preco_atual, link, validade, estoque
  (aliases: de/por, preco/preco_de/preco_por, name/url, etc.)
Preços aceitos: 1.234,56 | 1234.56 | R$ 99,90

Padrão: cupom=${COUPON_DEFAULT}  loja=${DEFAULT_STORE_URL}

Honestidade:
  - robots.txt Disallow => scan não roda; sem produto estruturado => nada inventado;
  - cupom NÃO verificado na Natura; preço/estoque/validade reais precisam ser conferidos;
  - mensagem só é gerada com dados mínimos reais; você envia manualmente;
  - não armazena dados de clientes; LGPD/opt-in; sem spam; você é responsável.`);
}

function header(title, coupon, storeUrl) {
  return `# ${title}\n# cupom=${coupon} loja=${storeUrl}\n# NÃO ENVIADO. Verifique preço/estoque/validade/cupom antes. Clientes com opt-in.\n\n`;
}

main().catch(e => { console.error('Erro:', e.message); process.exit(1); });
