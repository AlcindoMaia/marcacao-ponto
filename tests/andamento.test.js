// Testes do andamento da obra (autos de medição). Correm com:  node --test
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ler = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

// Relógio parado: 11/07/2026 às 00:30 em Lisboa (verão) = 10/07 23:30 UTC
function relogioParado(iso) {
    const t = new Date(iso).getTime();
    return class extends Date {
        constructor(...a) { a.length ? super(...a) : super(t); }
        static now() { return t; }
    };
}

function contexto() {
    const hoje = ler("admin.js").match(/function hojeISO\(\) \{[\s\S]*?\n\}/)[0];
    const ctx = vm.createContext({ Date: relogioParado("2026-07-10T23:30:00Z") });
    vm.runInContext(ler("andamento.js") + "\n" + hoje, ctx);
    return ctx;
}

test("plano de pagamentos aceita vírgula decimal: 33,3/33,3/33,4", () => {
    const ctx = contexto();
    const r = vm.runInContext('planoAcumulado("33,3/33,3/33,4")', ctx);
    assert.deepEqual([...r], [33.3, 66.6, 100]);
});

test("novo auto às 00:30 de Lisboa tem a data de hoje, não a de ontem", () => {
    const ctx = contexto();
    vm.runInContext(`desenharAndamento = () => {};
        _painelObraActual = { plano_pagamentos: "" };
        _andamento = { autos: [], servicos: [{ id: "s1", valor_orcamento: 100 }] };
        novoAuto();`, ctx);
    assert.equal(vm.runInContext("_autoEmEdicao.data", ctx), "2026-07-11");
});
