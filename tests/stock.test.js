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
