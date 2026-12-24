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

test("plano 14,3/14,3/14,3: o acumulado é 42,9 e não 42,900000000000006", () => {
    const ctx = contexto();
    const r = vm.runInContext('planoAcumulado("14,3/14,3/14,3")', ctx);
    assert.deepEqual([...r], [14.3, 28.6, 42.9]);
});

test("novo auto às 00:30 de Lisboa tem a data de hoje, não a de ontem", () => {
    const ctx = contexto();
    vm.runInContext(`desenharAndamento = () => {};
        _painelObraActual = { plano_pagamentos: "" };
        _andamento = { autos: [], servicos: [{ id: "s1", valor_orcamento: 100 }] };
        novoAuto();`, ctx);
    assert.equal(vm.runInContext("_autoEmEdicao.data", ctx), "2026-07-11");
});

test("dois autos (50% e 100%) somam o valor do serviço, sem cêntimo a mais", () => {
    const ctx = contexto();
    const r = vm.runInContext(`[valorAutoServico(33.33, 50, 0), valorAutoServico(33.33, 100, 50)]`, ctx);
    assert.equal(Math.round((r[0] + r[1]) * 100), 3333);
});

test("plano apagado (null) quer dizer sem plano; coluna em falta usa o habitual", () => {
    const ctx = contexto();
    vm.runInContext(`desenharAndamento = () => {};
        _painelObraActual = { plano_pagamentos: null };
        _andamento = { autos: [], servicos: [{ id: "s1", valor_orcamento: 100 }] };
        novoAuto();`, ctx);
    assert.equal(vm.runInContext("_autoEmEdicao.pct.s1", ctx), 0);
    assert.equal(vm.runInContext("(_painelObraActual = {}, planoDaObra())", ctx), "50/30/20");
});

test("foto tirada às 00:30 de Lisboa conta no dia de Lisboa, não no dia UTC anterior", () => {
    const ctx = contexto();
    vm.runInContext(`_andamento = { registos: [], tarefas: [], diario: [],
        fotos: [{ id: "f1", created_at: "2026-07-10T23:30:00.123+00:00" }] };`, ctx);
    assert.equal(vm.runInContext("diasDoDiario()[0].data", ctx), "2026-07-11");
});

test("auto com IVA fora de 0–23% não se grava (230 ou -23 davam totais absurdos)", () => {
    for (const iva of ["230", "-23"]) {
        const ctx = contexto();
        vm.runInContext(`
            const el = id => ({ value: ({ autoIva: "${iva}", autoData: "2026-07-10", autoEstado: "rascunho", autoNotas: "" })[id] });
            document = { getElementById: el, querySelectorAll: () => [] };
            window = {}; msgs = []; chamadas = 0;
            msgAndamento = t => msgs.push(t);
            recalcularAuto = () => {};
            SB = { rpc: async () => { chamadas++; return {}; } };
            _painelObraActual = { id: "o1" };
            _andamento = { autos: [], servicos: [{ id: "s1", valor_orcamento: 100 }] };
            _autoEmEdicao = { id: null, numero: 1, pct: { s1: 50 } };`, ctx);
        vm.runInContext("gravarAuto()", ctx);
        assert.equal(vm.runInContext("chamadas", ctx), 0);
        assert.match(vm.runInContext("msgs[0]", ctx), /IVA/);
    }
});
