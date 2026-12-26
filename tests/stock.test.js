// Stock e carga. Corre com:  node --test
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ler = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("carga de consumível para o armazém é entrada; o resto continua saída", () => {
    const src = ler("carga.js");
    const corte = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
    const ctx = vm.createContext({});
    vm.runInContext(corte("function temStock", "function diaLocal") , ctx);
    assert.equal(ctx.tipoMovimentoCarga("armazem", "consumivel"), "entrada");
    assert.equal(ctx.tipoMovimentoCarga("armazem", "mercadoria"), "entrada");
    assert.equal(ctx.tipoMovimentoCarga("armazem", "ferramenta"), "saida");
    assert.equal(ctx.tipoMovimentoCarga("obra-1", "consumivel"), "saida");
});

test("stock.js escapa o código do QR e os nomes das obras", () => {
    const src = ler("stock.js");
    assert.ok(src.includes("${esc(codigoArtigo)}"));
    assert.ok(src.includes("${esc(o.nome)}"));
});

test("criar artigo não regista um movimento de entrada além do stock_inicial (contava 2 vezes)", () => {
    const src = ler("admin.js");
    const corpo = src.slice(src.indexOf("// CRIAR novo artigo"), src.indexOf("fecharModalArtigo();", src.indexOf("// CRIAR novo artigo")));
    assert.ok(corpo.includes("payload.stock_inicial = qtd"));
    assert.ok(!corpo.includes("movimentos_stock"));
});

test("histórico de stock: ajuste_saida subtrai e o saldo parte do stock inicial", async () => {
    const src = ler("admin.js");
    const ini = src.indexOf("async function abrirHistoricoStock");
    const corpo = src.slice(ini, src.indexOf("\n}\n", ini) + 3);
    const els = {};
    const el = id => els[id] ||= { classList: { remove() {} }, textContent: "", innerHTML: "" };
    const movs = [
        { tipo_movimento: "ajuste_saida", quantidade: 5, data_movimento: "2026-01-03" },
        { tipo_movimento: "entrada", quantidade: 10, data_movimento: "2026-01-02" },
    ];
    const SB = { from: t => {
        const r = { select: () => r, eq: () => r, order: () => Promise.resolve({ data: movs, error: null }),
                    single: () => Promise.resolve({ data: { stock_inicial: 100 } }) };
        return r; } };
    const ctx = vm.createContext({ SB, esc: x => String(x), document: { getElementById: el } });
    vm.runInContext(corpo, ctx);
    await ctx.abrirHistoricoStock("a", "Tinta");
    // 100 + 10 - 5 = 105; a linha mais recente mostra -5 e saldo 105
    assert.match(els.histCorpo.innerHTML, /-5<\/td>\s*<td[^>]*>105</);
    assert.match(els.histCorpo.innerHTML, /Ajuste −/);
});

test("carga: o código lido do QR segue exacto para o servidor (só o escrito à mão vai a maiúsculas)", () => {
    const src = ler("carga.js");
    const corpo = src.slice(src.indexOf("async function processarCodigo"), src.indexOf("abrirModalArtigo(artigo);"));
    assert.ok(!corpo.includes("toUpperCase"));
    assert.equal(src.split('.value.trim().toUpperCase()').length - 1, 2);
});
