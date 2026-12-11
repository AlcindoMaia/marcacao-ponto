// Testes do cronograma da obra e da curva ABC. Correm com:  node --test
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Em Windows o git guarda os ficheiros com CRLF, e as expressões que recortam
// funções deste teste procuram "\n}". Sem isto, passam em Linux e falham cá.
const ler = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const ctx = vm.createContext({});
vm.runInContext(ler("cronograma.js"), ctx);
const f = nome => vm.runInContext(nome, ctx);
const json = v => JSON.parse(JSON.stringify(v));

// Feriados de dezembro de 2026 e início de 2027
const FER = { "2026-12-08": "Imaculada Conceição", "2026-12-25": "Natal", "2027-01-01": "Ano Novo" };

test("dias úteis: fins de semana e feriados não contam", () => {
    assert.equal(f("ehDiaUtil")("2026-12-12", FER), false);         // sábado
    assert.equal(f("ehDiaUtil")("2026-12-25", FER), false);         // Natal, sexta
    assert.equal(f("ehDiaUtil")("2026-12-14", FER), true);          // segunda
    assert.equal(f("proximoDiaUtil")("2026-12-12", FER), "2026-12-14");
    // 5 dias a partir de terça 22/12: 22, 23, 24, (25 Natal), 28, 29
    assert.equal(f("fimDiasUteis")("2026-12-22", 5, FER), "2026-12-29");
    assert.equal(f("fimDiasUteis")("2026-12-14", 1, FER), "2026-12-14");
    assert.equal(f("diasUteisEntre")("2026-12-18", "2026-12-23", FER), 3);   // 21, 22, 23
    assert.equal(f("deslocarDiasUteis")("2026-12-23", 2, FER), "2026-12-28");
});

test("dias da equipa: os escritos ganham; senão horas ÷ 8 ÷ pessoas, aos meios dias", () => {
    const d = f("diasDaEquipa");
    assert.equal(d({ dias_previstos: 4, horas_orcamento: 800 }, 3), 4);
    assert.equal(d({ horas_orcamento: 96 }, 3), 4);       // 12 dias de uma pessoa ÷ 3
    assert.equal(d({ horas_orcamento: 100 }, 3), 4.5);    // 4,17 → 4,5
    assert.equal(d({ horas_orcamento: 0 }, 3), null);
});

test("cronograma: em sequência, em paralelo, e os concluídos não ocupam tempo", () => {
    const r = json(f("calcularCronograma")([
        { id: "andaimes", dias: 2 },
        { id: "feito", dias: null },                           // concluído
        { id: "estrutura", dias: 3 },
        { id: "redes", dias: 4, paralelo: true },              // subempreiteiro, ao mesmo tempo
        { id: "painel", dias: 3 },
    ], "2026-12-12", FER));                                   // sábado: começa na segunda
    assert.deepEqual(r.map(x => [x.id, x.inicio, x.fim]), [
        ["andaimes", "2026-12-14", "2026-12-15"],
        ["estrutura", "2026-12-16", "2026-12-18"],
        ["redes", "2026-12-16", "2026-12-21"],
        ["painel", "2026-12-22", "2026-12-24"],              // depois do fim das redes
    ]);
    const fases = json(f("datasDasFases")(r.map(x => ({ ...x, fase_id: x.id === "andaimes" || x.id === "estrutura" ? "F1" : "F2" }))));
    assert.deepEqual(fases, { F1: { inicio: "2026-12-14", fim: "2026-12-18" }, F2: { inicio: "2026-12-16", fim: "2026-12-24" } });
});

test("atraso: conta os dias úteis desde o fim mais antigo e empurra o que vem depois", () => {
    const pac = [
        { id: "a", data_inicio_prevista: "2026-12-14", data_fim_prevista: "2026-12-15", concluido: true },
        { id: "b", fase_id: "F1", data_inicio_prevista: "2026-12-16", data_fim_prevista: "2026-12-18", percentagem: 60 },
        { id: "c", fase_id: "F2", data_inicio_prevista: "2026-12-21", data_fim_prevista: "2026-12-23", percentagem: 0 },
    ];
    const a = json(f("atrasoCronograma")(pac, "2026-12-22", FER));
    assert.equal(a.ancora, "2026-12-18");
    assert.equal(a.dias, 2);                                   // 21 e 22
    assert.deepEqual(a.pacotes.map(p => p.id), ["b"]);
    const m = json(f("empurrarCronograma")(pac, a.ancora, a.dias, FER));
    assert.deepEqual(m, [
        { id: "b", fase_id: "F1", inicio: "2026-12-16", fim: "2026-12-22" },   // já começou: o início fica
        { id: "c", fase_id: "F2", inicio: "2026-12-23", fim: "2026-12-28" },   // salta o Natal
    ]);
    assert.equal(f("atrasoCronograma")(pac, "2026-12-18", FER), null);
});

test("avanço previsto: a parte dos dias úteis que já passou, pesada pelo valor", () => {
    const pac = [
        { valor_orcamento: 300, data_inicio_prevista: "2026-12-14", data_fim_prevista: "2026-12-18" },
        { valor_orcamento: 100, data_inicio_prevista: "2026-12-21", data_fim_prevista: "2026-12-23" },
    ];
    assert.equal(Math.round(f("avancoPrevisto")(pac, "2026-12-15", FER)), 30);   // 2 de 5 dias × 75%
    assert.equal(f("avancoPrevisto")(pac, "2026-12-31", FER), 100);
    assert.equal(f("avancoPrevisto")([{ valor_orcamento: 1 }], "2026-12-31", FER), null);
});

test("curva ABC: classe pelo ponto onde o item começa, valores 0 de fora", () => {
    const r = json(f("curvaABC")([
        { nome: "Capoto", valor: 11800 }, { nome: "Cobertura", valor: 21500 }, { nome: "Nada", valor: 0 },
        { nome: "Pinturas", valor: 4300 }, { nome: "Limpeza", valor: 1000 }, { nome: "Redes", valor: 9600 },
    ]));
    assert.deepEqual(r.map(x => [x.nome, x.classe]), [["Cobertura", "A"], ["Capoto", "A"], ["Redes", "A"], ["Pinturas", "B"], ["Limpeza", "C"]]);
    assert.equal(Math.round(r[r.length - 1].acum), 100);
});

test("tarefas propostas: um cartão por pacote e dia útil, sem repetir as que existem", () => {
    const pac = [
        { id: "p1", nome: "Andaimes", data_inicio_prevista: "2026-12-10", data_fim_prevista: "2026-12-15" },
        { id: "p2", nome: "Feito", concluido: true, data_inicio_prevista: "2026-12-14", data_fim_prevista: "2026-12-15" },
        { id: "p3", nome: "Mais tarde", data_inicio_prevista: "2027-02-01", data_fim_prevista: "2027-02-05" },
    ];
    const r = json(f("tarefasPropostas")(pac, "2026-12-11", "2026-12-31", FER, new Set(["p1|2026-12-14"])));
    assert.deepEqual(r.map(x => x.data), ["2026-12-11", "2026-12-15"]);
    assert.ok(r.every(x => x.obra_servico_id === "p1" && x.nome === "Andaimes"));
});

// A conta dos dias na função sugerir-fases (TypeScript): tira-se a função do
// ficheiro e corre-se sem os tipos
test("sugerir-fases: dias pela Biblioteca, parte de uma etapa, ou a estimativa", () => {
    const ts = ler("supabase/functions/sugerir-fases/index.ts");
    const corpo = ts.match(/export function diasDoPacote\([\s\S]*?\n\}\n/)[0]
        .replace("export function diasDoPacote(", "function diasDoPacote(")
        .replace(/\(\s*p: \{[\s\S]*?\},\s*biblioteca: \{[^}]*\}\[\],\s*\): \{[^}]*\} \{/, "(p, biblioteca) {")
        .replace(/ as number/g, "");
    const c = vm.createContext({});
    vm.runInContext(corpo, c);
    const d = (p, b) => json(vm.runInContext("diasDoPacote", c)(p, b));
    const bib = [{ ref: "B1", rendimento: 5 }, { ref: "B2", rendimento: 8 }];
    // Capoto 460 m2 a 5 m2 por dia de uma pessoa = 92 dias; a etapa leva 25%
    assert.deepEqual(d({ quantidade: 460, biblioteca: "b1", dias_homem: 40, parte: 0.25 }, bib), { dias_homem: 23, base: "biblioteca", biblioteca_ref: "B1" });
    assert.deepEqual(d({ quantidade: 460, biblioteca: "B1", dias_homem: 40 }, bib).dias_homem, 92);
    // Sem quantidade, ou ref que não existe: fica a estimativa
    assert.deepEqual(d({ quantidade: null, biblioteca: "B2", dias_homem: 6.2 }, bib), { dias_homem: 6, base: "estimado", biblioteca_ref: null });
    assert.deepEqual(d({ quantidade: 10, biblioteca: "B9", dias_homem: 3 }, bib).base, "estimado");
    assert.deepEqual(d({}, bib), { dias_homem: null, base: null, biblioteca_ref: null });
});

test("espera: o pacote não começa antes da data de que depende", () => {
    const r = json(f("calcularCronograma")([
        { id: "andaimes", dias: 2 },
        { id: "estrutura", dias: 3 },
        { id: "painel", dias: 3, espera: "2026-12-26" },       // sábado → segunda 28
        { id: "rufos", dias: 2 },
    ], "2026-12-14", FER));
    assert.deepEqual(r.map(x => [x.id, x.inicio, x.fim]), [
        ["andaimes", "2026-12-14", "2026-12-15"],
        ["estrutura", "2026-12-16", "2026-12-18"],
        ["painel", "2026-12-28", "2026-12-30"],
        ["rufos", "2026-12-31", "2027-01-04"],               // 1/1 feriado, fim de semana
    ]);
    // Espera já passada não atrasa nada
    const r2 = json(f("calcularCronograma")([{ id: "a", dias: 1, espera: "2026-12-01" }], "2026-12-14", FER));
    assert.deepEqual(r2.map(x => x.inicio), ["2026-12-14"]);
});

test("espera mudou: recalcula daí para a frente, o que está antes fica", () => {
    const pac = [
        { id: "andaimes", fase_id: "F1", data_inicio_prevista: "2026-12-14", data_fim_prevista: "2026-12-15", dias_previstos: 2 },
        { id: "estrutura", fase_id: "F1", data_inicio_prevista: "2026-12-16", data_fim_prevista: "2026-12-18", dias_previstos: 3 },
        { id: "painel", fase_id: "F2", data_inicio_prevista: "2026-12-21", data_fim_prevista: "2026-12-23", dias_previstos: 3, espera_data: "2026-12-18" },
        { id: "redes", fase_id: "F3", data_inicio_prevista: "2026-12-21", data_fim_prevista: "2026-12-29", em_paralelo: true },   // sem dias: 6 úteis (25/12 feriado)
        { id: "rufos", fase_id: "F2", data_inicio_prevista: "2026-12-30", data_fim_prevista: "2026-12-31", dias_previstos: 2 },
    ];
    // O painel só chega a 7/1: painel, redes (ao mesmo tempo) e rufos deslizam
    const m = json(f("recalcularDesde")(pac, { painel: "2027-01-07" }, FER));
    assert.deepEqual(m.map(x => [x.id, x.inicio, x.fim]), [
        ["painel", "2027-01-07", "2027-01-11"],
        ["redes", "2027-01-07", "2027-01-14"],
        ["rufos", "2027-01-15", "2027-01-18"],
    ]);
    // Tirar a espera: o painel volta para logo a seguir à estrutura, nada muda
    assert.deepEqual(json(f("recalcularDesde")(pac, { painel: null }, FER)), []);
    // Pacote sem datas (cronograma por calcular): nada a recalcular
    assert.deepEqual(json(f("recalcularDesde")([{ id: "x" }], { x: "2027-01-07" }, FER)), []);
});
