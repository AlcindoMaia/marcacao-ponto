// Comparação do Registo diário com o ponto. Corre com:  node --test
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "registo-admin.js"), "utf8");
const ctx = vm.createContext({});
vm.runInContext(src.slice(src.indexOf("function horasDoPonto"), src.indexOf("async function mostrarComparacao")), ctx);

test("horas do ponto: a vista já desconta o almoço, não se desconta outra vez", () => {
    assert.equal(ctx.horasDoPonto("08:00"), 8);   // 08h–17h = 9h − 1h de almoço
    assert.equal(ctx.horasDoPonto("07:30"), 7.5);
    assert.equal(ctx.horasDoPonto(null), 0);
});

test("a comparação ignora as faltas do admin (não têm ponto)", () => {
    assert.ok(/\.eq\("data", data\)\.neq\("tipo", "falta"\)/.test(src));
});

test("duas obras no mesmo dia: cada linha do admin compara com o ponto da sua obra", () => {
    const ponto = [
        { funcionario: "Rui", obra: "A", horas: "04:00" },
        { funcionario: "Rui", obra: "B", horas: "04:00" },
    ];
    assert.equal(ctx.pontoDaPessoa(ponto, "Rui", "B").obra, "B");   // antes: sempre a A
    assert.equal(ctx.pontoDaPessoa(ponto, "Rui", "C").obra, "A");   // sem a obra, a primeira
    assert.equal(ctx.pontoDaPessoa(ponto, "Ana", "A"), undefined);
});
