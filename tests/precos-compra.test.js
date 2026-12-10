// Stock › Preços de compra. Corre com:  node --test
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { agruparPrecosCompra, pcPrecoLinha } = require("../precos-compra.js");

const L = (o) => ({ fornecedor_id: "ca", fornecedor: "Casa Alves", quantidade: 1, unidade: "UN", ...o });

test("o mesmo texto do mesmo fornecedor junta-se e mede a subida", () => {
    const g = agruparPrecosCompra([
        L({ descricao: "Perfil canto c/rede 2,5mt", data: "2026-04-24", quantidade: 13, valor_total: 12.88, preco_unitario: 0.9908 }),
        L({ descricao: "PERFIL CANTO C/REDE 2,5MT ", data: "2026-09-25", quantidade: 15, valor_total: 17.33, preco_unitario: 1.1553 }),
    ]);
    assert.equal(g.length, 1);
    assert.equal(g[0].estado, "subiu");
    assert.equal(Math.round(g[0].varTotal), 17);
});

test("fornecedores diferentes sem artigo não se misturam; com artigo juntam-se", () => {
    const sem = agruparPrecosCompra([
        L({ descricao: "Telha lusa", data: "2026-10-01", valor_total: 0.8 }),
        L({ descricao: "Telha lusa", data: "2026-10-02", valor_total: 0.9, fornecedor_id: "lm", fornecedor: "Leroy" }),
    ]);
    assert.equal(sem.length, 2);
    const com = agruparPrecosCompra([
        L({ artigo_id: "t1", descricao: "Telha lusa VM", data: "2026-10-01", valor_total: 0.8 }),
        L({ artigo_id: "t1", descricao: "Telha lusa", data: "2026-10-02", valor_total: 0.9, fornecedor_id: "lm", fornecedor: "Leroy" }),
    ]);
    assert.equal(com.length, 1);
    assert.deepEqual(com[0].fornecedores, ["Casa Alves", "Leroy"]);
});

test("menos de 1% conta como manteve; notas de crédito ficam de fora", () => {
    const g = agruparPrecosCompra([
        L({ descricao: "Cimento 25 kg", data: "2026-09-25", quantidade: 30, valor_total: 130.35 }),
        L({ descricao: "Cimento 25 kg", data: "2026-10-30", quantidade: 40, valor_total: 173.80 }),
        L({ descricao: "Cimento 25 kg", data: "2026-11-02", quantidade: -5, valor_total: -21.7 }),
    ]);
    assert.equal(g[0].compras.length, 2);
    assert.equal(g[0].estado, "manteve");
});

test("várias linhas no mesmo dia dão uma compra ao preço médio pesado", () => {
    const g = agruparPrecosCompra([
        L({ descricao: "Weber therm", data: "2026-04-24", quantidade: 3, valor_total: 28.51 }),
        L({ descricao: "Weber therm", data: "2026-04-24", quantidade: 1, valor_total: 9.88 }),
    ]);
    assert.equal(g[0].compras.length, 1);
    assert.ok(Math.abs(g[0].compras[0].preco - 38.39 / 4) < 1e-9);
});

test("preço efetivo usa valor ÷ quantidade (apanha descontos no total)", () => {
    assert.equal(pcPrecoLinha({ quantidade: 2, valor_total: 9, preco_unitario: 5 }), 4.5);
    assert.equal(pcPrecoLinha({ quantidade: 2, valor_total: null, preco_unitario: 5 }), 5);
    assert.equal(pcPrecoLinha({ quantidade: 0, valor_total: 5 }), null);
});
