// Testes das calculadoras de materiais, dos imprevistos e da margem prevista
// no fim. Correm com:  node --test   (na raiz do repositório)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const raiz = path.join(__dirname, "..");
const ler = f => fs.readFileSync(path.join(raiz, f), "utf8");

// calculadoras.js não toca na página ao carregar
const ctx = vm.createContext({});
vm.runInContext(ler("calculadoras.js") + "\n;globalThis.__c = { calcEmbalagens, calcResultado, calcImprevistos, calcPctDaDescricao, calcDescricaoImprevistos };", ctx);
const { calcEmbalagens, calcResultado, calcImprevistos, calcPctDaDescricao, calcDescricaoImprevistos } = ctx.__c;

function funcaoDe(ficheiro, nome) {
    const src = ler(ficheiro);
    const i = src.indexOf(`function ${nome}(`);
    assert.ok(i >= 0, `${nome} não encontrada em ${ficheiro}`);
    let n = 0, j = src.indexOf("{", i);
    for (let k = j; k < src.length; k++) {
        if (src[k] === "{") n++;
        else if (src[k] === "}" && --n === 0) { j = k + 1; break; }
    }
    return src.slice(i, j);
}
const adm = vm.createContext({});
vm.runInContext(funcaoDe("admin.js", "previsaoNoFim") + "\n;globalThis.__p = previsaoNoFim;", adm);
const previsaoNoFim = adm.__p;

const porNome = (r, inicio) => r.materiais.find(m => m.descricao.startsWith(inicio));

test("embalagens: arredonda sempre para cima, sem contar a mais por causa de vírgulas", () => {
    assert.equal(calcEmbalagens(15, 15), 1);
    assert.equal(calcEmbalagens(15.01, 15), 2);
    assert.equal(calcEmbalagens(45.000000001, 15), 3);
    assert.equal(calcEmbalagens(0, 15), 0);
});

test("pintura: 90 m², 2 demãos, 10 m²/L, 10% perdas = 19,8 L = 2 latas de 15 L", () => {
    const r = calcResultado("pintura", { paredes: 68, tetos: 22, demaos: 2, rend: 10, lata: 15, primario: 0, perdas: 10 });
    const t = porNome(r, "Tinta");
    assert.equal(t.qtd, 19.8);
    assert.equal(t.embalagens, 2);
    assert.equal(porNome(r, "Primário"), undefined);
});

test("pladur: parede de 4 × 2,6 m, 2 faces, 1 placa: placas, montantes e canais", () => {
    const r = calcResultado("pladur", { comp: 4, alt: 2.6, vaos: 0, faces: 2, camadas: 1, esp: 0.6, placaM2: 3, perfil: 3, la: 1, laPack: 7.2, perdas: 10 });
    assert.equal(r.area, 10.4);
    assert.equal(porNome(r, "Placa").embalagens, 8);          // 10,4 × 2 × 1,1 = 22,88 m² ÷ 3
    assert.equal(porNome(r, "Montantes").embalagens, 8);      // 4 ÷ 0,6 → 7 + 1
    assert.equal(porNome(r, "Canais").embalagens, 3);         // 8,4 m ÷ 3
    assert.equal(porNome(r, "Lã").embalagens, 2);             // 10,92 m² ÷ 7,2
});

test("pladur: sem comprimento não dá materiais", () => {
    assert.equal(calcResultado("pladur", { alt: 2.6 }).materiais.length, 0);
});

test("cerâmico: 20 m² com 10% perdas em caixas de 1,44 m²", () => {
    const r = calcResultado("ceramico", { area: 20, caixa: 1.44, perdas: 10, cola: 5, sacoCola: 25, betume: 0.4, sacoBet: 5 });
    assert.equal(porNome(r, "Cerâmico").embalagens, 16);      // 22 ÷ 1,44 = 15,3
    assert.equal(porNome(r, "Cimento-cola").embalagens, 5);   // 105 kg ÷ 25
    assert.equal(porNome(r, "Betume").embalagens, 2);         // 8,4 kg ÷ 5
});

test("imprevistos: % sobre a base e texto que se volta a ler", () => {
    assert.equal(calcImprevistos(10000, 5), 500);
    assert.equal(calcImprevistos(10000, 0), 0);
    assert.equal(calcPctDaDescricao(calcDescricaoImprevistos(7.5)), 7.5);
    assert.equal(calcPctDaDescricao("Imprevistos da obra"), null);
});

test("margem prevista no fim: custo ÷ avanço", () => {
    const p = previsaoNoFim(10000, 4000, 50);
    assert.equal(p.custoFim, 8000);
    assert.equal(p.margemFim, 2000);
    assert.equal(p.margemPct, 20);
    assert.equal(p.falta, 4000);
});

test("margem prevista no fim: avisa prejuízo e não prevê cedo demais", () => {
    assert.equal(previsaoNoFim(10000, 6000, 50).margemFim, -2000);
    assert.ok(previsaoNoFim(10000, 500, 5).motivo);
    assert.ok(previsaoNoFim(10000, 0, 50).motivo);
    assert.equal(previsaoNoFim(10000, 9000, 100).custoFim, 9000);
});

test("orçamento: o nº de pessoas vazio ou 0 conta como 1, em todas as contas", () => {
    const c = vm.createContext({});
    vm.runInContext(funcaoDe("admin.js", "orcNPessoas") + "\n;globalThis.__n = orcNPessoas;", c);
    assert.equal(c.__n(""), 1);
    assert.equal(c.__n(undefined), 1);
    assert.equal(c.__n("0"), 1);
    assert.equal(c.__n("3"), 3);
    assert.equal(c.__n("2.5"), 2);
    // nenhuma conta de totais volta a tratar o vazio como 0
    assert.doesNotMatch(ler("admin.js"), /n_pessoas"\]'\)\?\.value\) \|\| 0/);
});
