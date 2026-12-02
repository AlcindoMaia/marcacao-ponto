// Testes da resposta a uma publicação da equipa. Correm com:  node --test
// Lê as funções dos ficheiros da app como estão, em vez de as copiar: um teste
// com uma cópia da lógica não apanha o defeito que lá está.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const raiz = path.join(__dirname, "..");
const ler = f => fs.readFileSync(path.join(raiz, f), "utf8");

// Recorta entre a assinatura e o que vem logo a seguir no ficheiro. Contar
// chavetas não serve: as dos tipos e dos objetos fecham-se primeiro.
function recorte(ficheiro, inicio, fim) {
    const src = ler(ficheiro);
    const i = src.indexOf(inicio), j = src.indexOf(fim, i);
    assert.ok(i >= 0 && j > i, `não encontrei ${i < 0 ? inicio : fim} em ${ficheiro}`);
    return src.slice(i, j);
}

// ── publicacaoResponder (admin.js): o que vai mesmo para a base de dados ──
function gravar(texto, resolver) {
    let dados = null;
    const ctx = vm.createContext({
        SB: { from: () => ({ update: d => { dados = d; return { eq: () => ({ error: null }) }; } }) },
    });
    vm.runInContext(recorte("admin.js", "async function publicacaoResponder", "\n// Enviar a resposta sem fechar")
        + `\n;publicacaoResponder("id", ${JSON.stringify(texto ?? null)}, ${!!resolver});`, ctx);
    return dados;
}

test("responder manda a nota e deixa o problema aberto", () => {
    const d = gravar("Já encomendei a tijoleira", false);
    assert.equal(d.resolucao, "Já encomendei a tijoleira");
    assert.equal("estado" in d, false);
    assert.ok(d.visto_em);
});

test("resolver com nota nova fecha o problema e grava a nota", () => {
    const d = gravar("Trocada hoje", true);
    assert.equal(d.estado, "resolvido");
    assert.equal(d.resolucao, "Trocada hoje");
    assert.ok(d.resolvido_em);
});

test("resolver sem escrever nada não apaga a resposta já enviada", () => {
    for (const vazio of ["", null, undefined]) {
        const d = gravar(vazio, true);
        assert.equal(d.estado, "resolvido");
        assert.equal("resolucao" in d, false, `apagou a resposta com ${JSON.stringify(vazio)}`);
    }
});

// ── pubAvisoResposta (app.js): o aviso no telemóvel de quem publicou ──
function telemovel() {
    const guardado = {};
    const el = { textContent: "", style: {} };
    const ctx = vm.createContext({
        document: { getElementById: id => (id === "pubEstado" ? el : null) },
        localStorage: {
            getItem: k => (k in guardado ? guardado[k] : null),
            setItem: (k, v) => { guardado[k] = String(v); },
        },
    });
    vm.runInContext(recorte("app.js", "function pubAvisoResposta", "\nfunction pubPreparar")
        + "\n;globalThis.__aviso = pubAvisoResposta;", ctx);
    return { aviso: ctx.__aviso, el, guardado };
}

const NORMAL = "fotos, nota ou problema";

test("com o painel fechado, a resposta nova aparece no botão", () => {
    const { aviso, el } = telemovel();
    aviso([{ id: "a", resolucao: "Vai amanhã" }, { id: "b", resolucao: null }], false);
    assert.match(el.textContent, /1 resposta do escritório/);
});

test("depois de lida com o painel aberto, a mesma resposta não volta a avisar", () => {
    const { aviso, el } = telemovel();
    const pubs = [{ id: "a", resolucao: "Vai amanhã" }];
    aviso(pubs, true);
    assert.equal(el.textContent, NORMAL);
    aviso(pubs, false);
    assert.equal(el.textContent, NORMAL);
});

test("se o escritório mudar a resposta, volta a avisar", () => {
    const { aviso, el } = telemovel();
    aviso([{ id: "a", resolucao: "Vai amanhã" }], true);
    aviso([{ id: "a", resolucao: "Mudou: só na sexta" }], false);
    assert.match(el.textContent, /1 resposta do escritório/);
});

test("sem publicações o botão fica com o texto do costume", () => {
    const { aviso, el } = telemovel();
    aviso([], false);
    assert.equal(el.textContent, NORMAL);
});

test("telemóvel sem localStorage (janela privada) não rebenta", () => {
    const el = { textContent: "", style: {} };
    const ctx = vm.createContext({
        document: { getElementById: () => el },
        localStorage: { getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("bloqueado"); } },
    });
    vm.runInContext(recorte("app.js", "function pubAvisoResposta", "\nfunction pubPreparar")
        + "\n;globalThis.__aviso = pubAvisoResposta;", ctx);
    ctx.__aviso([{ id: "a", resolucao: "Vai amanhã" }], true);
    assert.equal(el.textContent, NORMAL);
});
