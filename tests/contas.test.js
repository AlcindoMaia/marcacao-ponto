// Testes das contas de dinheiro. Correm com:  node --test   (na raiz do repositório)
// Sem nada para instalar: lê os ficheiros da app como estão e executa as
// funções verdadeiras, em vez de as copiar para aqui.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const raiz = path.join(__dirname, "..");
const ler = f => fs.readFileSync(path.join(raiz, f), "utf8");

// rh.js não toca na página ao carregar: corre inteiro num contexto isolado
const rh = vm.createContext({});
vm.runInContext(ler("rh.js") + "\n;globalThis.__rh = { valorDoRegisto, basePagamento, rhValorOrdenado, rhDiasPagos, custoDiaFunc, custoHoras, rhFaltasPorMotivo, rhFracaoFalta, rhPagaDiaInteiro, ePagamentoOrdenado, rhPagamentosDoMes, rhEstadoPagamento, rhChaveNome };", rh);
const { valorDoRegisto, basePagamento, rhValorOrdenado, rhDiasPagos, custoDiaFunc, custoHoras, rhFaltasPorMotivo, rhFracaoFalta, rhPagaDiaInteiro, ePagamentoOrdenado, rhPagamentosDoMes, rhEstadoPagamento, rhChaveNome } = rh.__rh;

// admin.js mexe na página ao carregar: tiram-se só as funções que se testam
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
vm.runInContext([funcaoDe("admin.js", "semIva"), funcaoDe("admin.js", "orcSemIva")].join("\n")
    + "\n;globalThis.__adm = { semIva, orcSemIva };", adm);
const { semIva, orcSemIva } = adm.__adm;

// DRE de uma obra: mesmo Custo real do painel (custosDasObras)
const dre = vm.createContext({ ePagamentoOrdenado });
vm.runInContext(`const eReciboVencimento = ePagamentoOrdenado;\n${funcaoDe("admin.js", "custosDreObra")}\n;globalThis.__f = custosDreObra;`, dre);
test("DRE da obra: o custo inclui o material do armazém e não repete os ordenados", () => {
    const c = { matFat: 100, moFat: 50, matStock: 30, moHoras: 200, moEntrou: 10, matEntrou: 5, moSaiu: 0, matSaiu: 20 };
    c.total = c.moHoras + c.moFat - c.moSaiu + c.moEntrou + c.matFat - c.matSaiu + c.matEntrou + c.matStock;
    const movs = [{ tipo: "saida", fonte: "ordenados" }, { tipo: "saida", referencia: "FT 1" }, { tipo: "entrada" }];
    const r = dre.__f(c, movs);
    assert.equal(r.totalCus + c.moHoras + r.ajusteObras, c.total);
    assert.deepEqual(r.custosFat, [movs[1]]);
});

const temporario  = { valor_dia: 50 };
const assalariado = { valor_dia: 45, salario_mensal: 1000 };

test("temporário: um dia inteiro numa obra vale o valor/dia", () => {
    assert.equal(valorDoRegisto(temporario, 8, 8), 50);
});

test("temporário: meio dia paga metade (decisão do Alcindo, 09/11)", () => {
    assert.equal(valorDoRegisto(temporario, 4, 4), 25);
});

test("temporário: mais de 8 h num dia paga um dia, não mais", () => {
    assert.equal(valorDoRegisto(temporario, 10, 10), 50);
});

test("temporário: um dia em duas obras reparte-se pelas horas e soma o valor/dia", () => {
    const a = valorDoRegisto(temporario, 6, 8), b = valorDoRegisto(temporario, 2, 8);
    assert.equal(a, 37.5);
    assert.equal(b, 12.5);
    assert.equal(a + b, 50);
});

test("com salário mensal não há valor por registo, mesmo com valor/dia preenchido", () => {
    assert.equal(valorDoRegisto(assalariado, 8, 8), null);
    assert.equal(basePagamento(assalariado), "salário mensal");
    assert.equal(basePagamento(temporario), "à jornada");
});

test("sem valor/dia nem horas não se inventa um valor", () => {
    assert.equal(valorDoRegisto({}, 8, 8), null);
    assert.equal(valorDoRegisto(temporario, 0, 0), null);
    assert.equal(valorDoRegisto(null, 8, 8), null);
});

test("Ordenados: temporário recebe dias pagos × valor/dia", () => {
    assert.equal(rhValorOrdenado(temporario, 20).valor, 1000);
    // 3 dias: um inteiro, um meio dia, um dia repartido por duas obras
    const pres = [{ data: "2026-11-02", horas: 8 }, { data: "2026-11-03", horas: 4 },
                  { data: "2026-11-04", horas: 6 }, { data: "2026-11-04", horas: 2 }];
    assert.equal(rhDiasPagos(pres), 2.5);
    assert.equal(rhValorOrdenado(temporario, 3, {}, rhDiasPagos(pres)).valor, 125);
    assert.match(rhValorOrdenado(temporario, 3, {}, 2.5).nota, /meio dia paga metade/);
});

test("Ordenados: assalariado recebe o salário, menos as injustificadas", () => {
    assert.equal(rhValorOrdenado(assalariado, 22).valor, 1000);
    const dia = 1000 * 12 / 260;
    assert.ok(Math.abs(rhValorOrdenado(assalariado, 21, { injustificada: 1 }).valor - (1000 - dia)) < 1e-9);
});

test("custo de um dia de quem tem salário: 14 meses + TSU ÷ 220 dias úteis", () => {
    assert.ok(Math.abs(custoDiaFunc(assalariado) - 1000 * 14 * 1.2375 / 220) < 1e-9);
    assert.equal(custoDiaFunc(temporario), 50);
});

test("semIva: IVA a 0 % (autoliquidação) fica com a base, não cai para o total", () => {
    assert.equal(semIva({ valor_base: 1000, valor_total: 1000 }), 1000);
    assert.equal(semIva({ valor_base: 0, valor_total: 0 }), 0);
    assert.equal(semIva({ valor_base: 100, valor_total: 123 }), 100);
});

test("orcSemIva: orçamento de PDF só com o total com IVA tira o IVA da taxa", () => {
    assert.ok(Math.abs(orcSemIva({ total_sem_iva: 0, total_com_iva: 1230, taxa_iva: 23 }) - 1000) < 1e-9);
    assert.equal(orcSemIva({ total_sem_iva: 500, total_com_iva: 615 }), 500);
    assert.ok(Math.abs(orcSemIva({ total_com_iva: 1060, taxa_iva: 6 }) - 1000) < 1e-9);
});

// Pagamentos parciais: um recibo de metade não dá a fatura como paga
const parc = vm.createContext({});
vm.runInContext(["semIva", "valorPagoMov", "semIvaPago", "mesmaRef", "valorDoReciboParaFatura"].map(n => funcaoDe("admin.js", n)).join("\n")
    + "\n;globalThis.__p = { valorPagoMov, semIvaPago, valorDoReciboParaFatura };", parc);
const { valorPagoMov, semIvaPago, valorDoReciboParaFatura } = parc.__p;
const ft12 = { id: "ft12", valor_base: 3135, valor_total: 3856.05, estado_pagamento: "por_pagar" };

test("fatura por receber sem recibos: recebido 0", () => {
    assert.equal(valorPagoMov(ft12, {}), 0);
    assert.equal(semIvaPago(ft12, {}), 0);
});
test("recibo parcial de 1930 €: conta só a parte recebida, sem IVA na mesma proporção", () => {
    const p = { ft12: [{ valor: 1930 }] };
    assert.equal(valorPagoMov(ft12, p), 1930);
    assert.ok(Math.abs(semIvaPago(ft12, p) - 3135 * 1930 / 3856.05) < 0.001);
});
test("fatura paga conta por inteiro, mesmo sem recibos registados", () => {
    const paga = { ...ft12, estado_pagamento: "pago" };
    assert.equal(valorPagoMov(paga, {}), 3856.05);
    assert.equal(semIvaPago(paga, {}), 3135);
});
test("recibos a mais nunca passam o total da fatura", () => {
    assert.equal(valorPagoMov(ft12, { ft12: [{ valor: 3000 }, { valor: 3000 }] }), 3856.05);
});
test("valor do recibo por fatura: o da linha da fatura, senão o total quando só paga uma", () => {
    const rc9 = { valor_recebido: 1930, faturas_liquidadas: [{ numero: "FT 2026/12", valor: 1930 }] };
    assert.equal(valorDoReciboParaFatura(rc9, "FT2026/12"), 1930);
    assert.equal(valorDoReciboParaFatura({ valor_recebido: 500, faturas_liquidadas: [{ numero: "FT 1", valor: null }] }, "FT 1"), 500);
    assert.equal(valorDoReciboParaFatura({ valor_recebido: 900, faturas_liquidadas: [{ numero: "FT 1" }, { numero: "FT 2" }] }, "FT 1"), null);
});

// Regra do meio dia (Alcindo, 17/11): a contrato (salário mensal) recebe
// 100% e o resto do dia é falta; à jornada recebe a parte do dia.
test("meio dia: só quem tem salário mensal leva falta no resto do dia", () => {
    assert.equal(rhPagaDiaInteiro({ salario_mensal: 920 }), true);
    assert.equal(rhPagaDiaInteiro({ valor_dia: 60 }), false);
});

test("falta de parte do dia vale (8 − horas) ÷ 8; sem presença vale 1", () => {
    assert.equal(rhFracaoFalta(4), 0.5);
    assert.equal(rhFracaoFalta(6), 0.25);
    assert.equal(rhFracaoFalta(0), 1);
    assert.equal(rhFracaoFalta(9), 0);
});

test("faltas por motivo somam meios dias; um dia em duas obras conta as horas juntas", () => {
    const regs = [
        { data: "2026-11-02", tipo: "falta", horas: 0, motivo: "injustificada" },            // dia inteiro
        { data: "2026-11-03", tipo: "presenca", horas: 4 },
        { data: "2026-11-03", tipo: "falta", horas: 0, motivo: "injustificada" },            // meio dia
        { data: "2026-11-04", tipo: "presenca", horas: 3 }, { data: "2026-11-04", tipo: "presenca", horas: 3 },
        { data: "2026-11-04", tipo: "falta", horas: 0 },                                     // 2 h sem motivo
    ];
    const f = rhFaltasPorMotivo(regs);
    assert.equal(f.injustificada, 1.5);
    assert.equal(f.sem_motivo, 0.25);
});

test("salário mensal: meio dia sem motivo não desconta; injustificada desconta meio dia", () => {
    const fixo = { salario_mensal: 1300 };
    const dia = 1300 * 12 / 260;
    assert.equal(rhValorOrdenado(fixo, 20, { sem_motivo: 0.5 }).valor, 1300);
    assert.equal(rhValorOrdenado(fixo, 20, { injustificada: 0.5 }).valor, 1300 - dia / 2);
    assert.match(rhValorOrdenado(fixo, 20, { injustificada: 0.5 }).nota, /−0,5 falta/);
});

// Composição de custo da Biblioteca de serviços (estrutura DDC, preços nossos)
const comp = vm.createContext({ _bibArtigos: [{ id: "a1", preco_atual: 8 }, { id: "a2", preco_atual: null }] });
vm.runInContext(funcaoDe("admin.js", "custoComposicao") + "\n;globalThis.__c = custoComposicao;", comp);
const custoComposicao = comp.__c;

test("composição: MO por dia ÷ rendimento + material com perdas + equipamento, vezes a margem", () => {
    const s = { rendimento_mo: 20, custo_mo_dia: 240, equipamento_unidade: 1, margem: 1.3 };
    const mats = [
        { descricao: "Cola", quantidade: 5, artigo_id: "a1", perdas_pct: 10 },      // 5 × 1,1 × 8 = 44
        { descricao: "Rede", quantidade: 1.1, preco_manual: 2 },                     // 2,2
    ];
    const c = custoComposicao(s, mats);
    assert.equal(c.mo, 12);
    assert.equal(c.mat, 46.2);
    assert.equal(c.custo, 59.2);
    assert.equal(c.preco, 76.96);
    assert.equal(JSON.stringify(c.faltam), "[]");
});

test("composição: diz o que falta (rendimento, preço do artigo) e não inventa", () => {
    const c = custoComposicao({ rendimento_mo: null }, [{ descricao: "Tinta", quantidade: 0.3, artigo_id: "a2" }]);
    assert.equal(c.mo, null);
    assert.equal(c.custo, 0);
    assert.equal(JSON.stringify(c.faltam), JSON.stringify(["rendimento da mão de obra", "preço de Tinta"]));
});

// Assistente › "faturas por pagar": o que falta pagar de cada fatura.
// A função está em TypeScript (Edge Function): tiram-se os ": any" para correr aqui.
const assist = vm.createContext({});
vm.runInContext(funcaoDe("supabase/functions/assistente/index.ts", "emFaltaFatura").replace(/: any/g, "")
    + "\n;globalThis.__f = emFaltaFatura;", assist);
const emFaltaFatura = assist.__f;

test("assistente: fatura por pagar sem recibos fica em falta pelo total", () => {
    assert.equal(emFaltaFatura("1230.50", undefined), 1230.5);
});

test("assistente: pagamentos parciais descontam, em cêntimos certos", () => {
    assert.equal(emFaltaFatura(100.1, 33.4), 66.7);      // 100,1 − 33,4 dava 66,69999…
    assert.equal(emFaltaFatura(500, 500), 0);
});

test("assistente: pago a mais nunca dá valor negativo em falta", () => {
    assert.equal(emFaltaFatura(100, 120), 0);
});

// ---- Pagamentos de ordenados no Fluxo de caixa ----
test("recibos e pagamentos dos Ordenados não somam no DRE; uma fatura normal soma", () => {
    assert.equal(ePagamentoOrdenado({ fonte: "email_recibos" }), true);
    assert.equal(ePagamentoOrdenado({ fonte: "ordenados" }), true);
    assert.equal(ePagamentoOrdenado({ referencia: "Recibo vencimento 10/2026" }), true);
    assert.equal(ePagamentoOrdenado({ fonte: null, referencia: "Mão de obra extra" }), false);
});

test("o nome do recibo do e-mail é o primeiro nome sem acentos", () => {
    assert.equal(rhChaveNome("Gabriel Cândido"), "gabriel");
    assert.equal(rhChaveNome("Ângelo Sá"), "angelo");
});

test("pagamentos do mês: só os da pessoa e do mês certos", () => {
    const f = { id: "f1", nome: "Jacob Lucas" }, t = { id: "t1", nome: "Pai" };
    const movs = [
        { fonte: "email_recibos", fonte_id: "abc#jacob", referencia: "Recibo vencimento 10/2026", valor_total: 876 },
        { fonte: "email_recibos", fonte_id: "abd#jacob", referencia: "Recibo vencimento 09/2026", valor_total: 870 },
        { fonte: "ordenados", fonte_id: "2026-10#t1#1", valor_total: 500 },
        { fonte: "ordenados", fonte_id: "2026-10#t1#2", valor_total: 100, ativo: false },
        { fonte: "ordenados", fonte_id: "2026-11#t1#3", valor_total: 300 },
    ];
    assert.equal(rhPagamentosDoMes(f, "2026-10", movs).length, 1);
    assert.deepEqual(rhPagamentosDoMes(t, "2026-10", movs).map(m => m.valor_total), [500]);
});

test("estado do pagamento à jornada: por pagar, parte, pago, a mais", () => {
    const t = { valor_dia: 100 };
    assert.equal(rhEstadoPagamento(t, 600, [], true).estado, "por_pagar");
    const parte = rhEstadoPagamento(t, 600, [{ valor_total: 500 }], true);
    assert.equal(parte.estado, "parte"); assert.equal(parte.falta, 100);
    assert.equal(rhEstadoPagamento(t, 600, [{ valor_total: 600 }], true).estado, "pago");
    assert.equal(rhEstadoPagamento(t, 600, [{ valor_total: 700 }], true).estado, "a_mais");
    assert.equal(rhEstadoPagamento(t, 0, [], true).estado, "nada");
});

test("com salário mensal só se diz se o recibo foi lançado (o recibo traz o líquido)", () => {
    const s = { salario_mensal: 1000 };
    assert.equal(rhEstadoPagamento(s, 1000, [{ valor_total: 876 }], true).estado, "recibo");
    assert.equal(rhEstadoPagamento(s, 1000, [], true).estado, "recibo_em_falta");
    assert.equal(rhEstadoPagamento(s, 1000, [], false).estado, "recibo_fim_mes");
});

test("cotNumInput: preço com ponto decimal a começar em 0 não vira milhares", () => {
    const cot = vm.createContext({});
    vm.runInContext(funcaoDe("cotacoes.js", "cotNumInput"), cot);
    assert.equal(cot.cotNumInput("0.125"), 0.125);
    assert.equal(cot.cotNumInput("0,125"), 0.125);
    assert.equal(cot.cotNumInput("1.234"), 1234);
    assert.equal(cot.cotNumInput("1.234,56"), 1234.56);
    assert.equal(cot.cotNumInput("1234.56"), 1234.56);
});

test("custo de horas: um dia custa no máximo 8 h, como se paga", () => {
    assert.equal(custoHoras(temporario, 10), 50);            // antes: 62,5
    assert.equal(custoHoras(temporario, 4), 25);
    assert.equal(custoHoras(temporario, 0), 0);
    assert.equal(custoHoras(null, 8), 0);
    assert.equal(custoHoras(temporario, 10), rhValorOrdenado(temporario, 1, {}, rhDiasPagos([{ data: "d", horas: 10 }])).valor);
});

test("custo por ligar a serviços: usa o teto de 8 h/dia do custoHoras", () => {
    // 10 h registadas, 4 já ligadas: faltam 6 h de um dia que custa 50 €, não 6/8 × 50
    const r = { horas: 10, funcionarios: temporario }, falta = 6;
    assert.equal(custoHoras(r.funcionarios, r.horas) * falta / r.horas, 30);
    assert.ok(!/falta \* vd \/ 8/.test(ler("admin.js")), "admin.js voltou à conta sem teto");
});

test("taxaIvaOrc: IVA 0 % num orçamento não vira 23 %", () => {
    const o = vm.createContext({});
    vm.runInContext(funcaoDe("admin.js", "taxaIvaOrc"), o);
    assert.equal(o.taxaIvaOrc("0"), 0);
    assert.equal(o.taxaIvaOrc(0), 0);
    assert.equal(o.taxaIvaOrc("6"), 6);
    assert.equal(o.taxaIvaOrc(""), 23);
    assert.equal(o.taxaIvaOrc(null), 23);
    assert.equal(o.taxaIvaOrc("abc"), 23);
});

// Visão geral: "Recebido este mês" é dinheiro que entrou mesmo, não faturado.
// Caso real de dezembro de 2026: FT 2026/13 (18 400 €) com só 7 360 € recebidos
// e o 2.º recibo de uma fatura de novembro pago a 01/12.
test("Visão geral: recebido do mês conta recibos pela data do recibo e não soma o por receber", async () => {
    const movs = [
        { id: 1, valor_total: 18400, tipo: "entrada", estado_pagamento: "por_pagar", data_documento: "2026-12-01", referencia: "FT 2026/13" },
        { id: 2, valor_total: 1600, tipo: "entrada", estado_pagamento: "pago", data_documento: "2026-12-06", referencia: "Pagamento final" },
        { id: 3, valor_total: 900, tipo: "entrada", estado_pagamento: "pago", data_documento: "2026-12-08", referencia: "Pagamento trabalhos" },
        { id: 4, valor_total: 613.79, tipo: "saida", estado_pagamento: "por_pagar", data_documento: "2026-12-12" },
        { id: 5, valor_total: 2390, tipo: "saida", estado_pagamento: "pago", data_documento: "2026-12-03" },
    ];
    const recibosDoMes = [
        { movimento_id: 1, data: "2026-12-01", valor: 7360, recibo: "RC 2026/10", movimentos_financeiros: { tipo: "entrada", referencia: "FT 2026/13" } },
        { movimento_id: 9, data: "2026-12-01", valor: 1926.05, recibo: "RC 2026/11", movimentos_financeiros: { tipo: "entrada", referencia: "FT 2026/12" } },
    ];
    const parciaisDosMovs = [{ movimento_id: 1, data: "2026-12-01", valor: 7360, recibo: "RC 2026/10" }];
    let chamadasPagamentos = 0;
    const consulta = dados => { const q = { select: () => q, gte: () => q, lt: () => q, eq: () => q, in: () => q, order: () => q, then: r => r({ data: dados }) }; return q; };
    const SB = { from: t => t === "movimentos_financeiros" ? consulta(movs) : consulta(chamadasPagamentos++ ? parciaisDosMovs : recibosDoMes) };
    const ctx = vm.createContext({ SB, console });
    vm.runInContext(["async " + funcaoDe("admin.js", "lerPagamentosParciais"), funcaoDe("admin.js", "valorPagoMov"), "async " + funcaoDe("admin.js", "caixaDoMes")].join("\n")
        + "\n;globalThis.__f = caixaDoMes;", ctx);
    const r = await ctx.__f("2026-12-01", "2027-01-01");
    assert.equal(Math.round(r.entrada.valor * 100) / 100, 11786.05);
    assert.equal(r.entrada.pendente, 11040);
    assert.equal(r.saida.valor, 2390);
    assert.equal(r.saida.pendente, 613.79);
});

// Pagamentos parciais lidos em blocos: com centenas de ids (Fluxo de todos os
// anos) o pedido ia num só URL, o servidor recusava e os recibos desapareciam
// em silêncio — faturas meio pagas apareciam como por pagar por inteiro.
test("lerPagamentosParciais: muitos ids vão em pedidos pequenos e nenhum recibo se perde", async () => {
    const pedidos = [];
    const SB = { from: () => ({ select: () => ({ in: (_c, ids) => ({ order: async () => {
        pedidos.push(ids.length);
        if (ids.length > 150) return { data: null, error: { message: "URI too long" } };
        return { data: ids.map(id => ({ movimento_id: id, data: "2026-12-01", valor: 10, recibo: "R" })), error: null };
    } }) }) }) };
    const ctx = vm.createContext({ SB, console });
    vm.runInContext("async " + funcaoDe("admin.js", "lerPagamentosParciais") + "\n;globalThis.__l = lerPagamentosParciais;", ctx);
    const ids = Array.from({ length: 450 }, (_, i) => "id" + i);
    const r = await ctx.__l(ids);
    assert.equal(Object.keys(r).length, 450);
    assert.ok(pedidos.every(n => n <= 150));
});

test("orcTotais: linhas e IVA arredondados ao cêntimo; c/ IVA = s/ IVA + IVA", () => {
    const o = vm.createContext({});
    vm.runInContext(funcaoDe("admin.js", "orcTotais"), o);
    // 1,33 × 0,35 = 0,4655: antes guardava-se s/IVA 0,47 + IVA 0,11 e c/IVA 0,57
    const t = o.orcTotais([{ tipo: "material", qtd: 1.33, preco: 0.35, n: 1 }], 23);
    assert.equal(t.semIva, 0.47); assert.equal(t.iva, 0.11); assert.equal(t.comIva, 0.58);
    // mão de obra multiplica pelas pessoas; vazio dá zeros
    assert.equal(o.orcTotais([{ tipo: "mao_obra", qtd: 8, preco: 12.5, n: 3 }], 0).comIva, 300);
    assert.equal(o.orcTotais([], 23).comIva, 0);
    assert.ok(!/\)\|\|1;\s*\n\s*const pu/.test(ler("admin.js")), "a quantidade guardada voltou a ser 1 quando vazia");
});

test("Movimento gravado sem base (fatura sem IVA): a base vale o total, não zero", () => {
    const f = vm.createContext({});
    vm.runInContext(funcaoDe("admin.js", "baseDoMovimento") + "\n;globalThis.__b = baseDoMovimento;", f);
    assert.equal(f.__b("", 123.45), 123.45);
    assert.equal(f.__b(undefined, 50), 50);
    assert.equal(f.__b("100.00", 123), 100);
    assert.equal(f.__b("0", 123), 0);
});

test("orçamento: o PDF usa as contas do editor (linha a linha ao cêntimo), não somas por arredondar", () => {
    const o = vm.createContext({});
    vm.runInContext(funcaoDe("admin.js", "orcTotais"), o);
    // duas linhas de 1 × 0,075 €: o editor guarda 0,08 + 0,08 = 0,16 (antes o PDF somava 0,15)
    const t = o.orcTotais([{ tipo: "material", qtd: 1, preco: 0.075, n: 1 }, { tipo: "material", qtd: 1, preco: 0.075, n: 1 }], 23);
    assert.equal(t.semIva, 0.16);
    const pdf = ler("admin.js").slice(ler("admin.js").indexOf("async function exportarPDFOrcamento"));
    assert.ok(/orcTotais\(cats\.flatMap/.test(pdf), "o PDF voltou a somar sem orcTotais");
    assert.ok(!/pdfSemIva\s*=\s*pdfMaoObra/.test(pdf));
});

test("guardar orçamento: erro ao gravar categorias/linhas não diz «guardado»", () => {
    const f = ler("admin.js"), g = f.slice(f.indexOf("async function guardarOrcamento"), f.indexOf("async function duplicarOrcamento"));
    assert.ok(/delErr/.test(g) && /linErr/.test(g) && /linhasFalharam/.test(g));
    assert.ok(!/^\s*await SB\.from\('orcamento_linhas'\)\.insert/m.test(g), "insert das linhas sem verificar o erro");
});
