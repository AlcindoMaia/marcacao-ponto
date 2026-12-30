
// =======================================================
// DARK MODE
// =======================================================
function toggleDark() {
    const isDark = document.body.classList.toggle('dark');
    // O tema escuro é o de arranque; só fica guardado quando alguém escolhe o claro
    try { localStorage.setItem('tema', isDark ? 'escuro' : 'claro'); } catch (e) {}
    const btn = document.getElementById('darkBtn');
    if (btn) { btn.textContent = isDark ? '☀️' : '🌙'; btn.title = isDark ? 'Modo claro' : 'Modo escuro'; }
}

function iniciarDarkMode() {
    let isDark = true;
    try { isDark = localStorage.getItem('tema') !== 'claro'; } catch (e) {}
    document.body.classList.toggle('dark', isDark);
    const btn = document.getElementById('darkBtn');
    if (btn) { btn.textContent = isDark ? '☀️' : '🌙'; btn.title = isDark ? 'Modo claro' : 'Modo escuro'; }
}
iniciarDarkMode();

// =======================================================
// SUPABASE — vem de config.js (SB já está disponível)
// =======================================================

// =======================================================
// ESTADO GLOBAL
// =======================================================
let currentDate   = new Date();
let filtroDia     = null;
let artigoEditId  = null;
let movEditId     = null;
let movimentos    = [];
let funcEditId    = null;
let chartLinhas   = null;
let chartObras    = null;
let chartFuncs    = null;
let _paginaFluxo  = 0;
const _PAGINA_FLUXO_TAM = 50;

// =======================================================
// AUTH — Login com Supabase Auth (email + password)
// =======================================================
// O botão Entrar liga-se já, sem esperar pelo "load" (que espera por todas as
// imagens e CDN): no telemóvel o "load" pode tardar e o botão ficava morto.
document.getElementById("btnLogin")?.addEventListener("click", fazerLogin);
document.addEventListener("keydown", e => {
    if (e.key === "Enter" && loginVisivel()) fazerLogin();
});

function loginVisivel() {
    const lb = document.getElementById("loginBox");
    return !!lb && lb.style.display !== "none";
}

document.addEventListener("DOMContentLoaded", async () => {
    // Sem a biblioteca do Supabase o config.js falhou e o SB nem pode ser lido
    // (nem com typeof); fazerLogin explica o que falhou.
    if (!window.supabase) return;
    ligarEventosGlobais();

    // Verificar se já há sessão activa
    let session = null;
    try { ({ data: { session } } = await SB.auth.getSession()); } catch (e) {}
    if (session) {
        mostrarPainel();
        return;
    }
    document.getElementById("emailInput")?.focus();
});

let _aEntrar = false;
async function fazerLogin() {
    if (_aEntrar) return;
    const email    = document.getElementById("emailInput")?.value?.trim();
    const password = document.getElementById("passwordInput")?.value;
    const msg      = document.getElementById("pinMsg");
    const erro = t => { msg.textContent = t; msg.style.color = "#e09486"; };

    if (!email || !password) {
        erro("Preencha email e password.");
        return;
    }
    // Sem a biblioteca do Supabase (CDN bloqueado ou sem rede) não há login
    if (!window.supabase) {
        erro("Não foi possível carregar a ligação ao servidor. Verifique a internet e recarregue a página.");
        return;
    }

    msg.textContent = "A autenticar...";
    msg.style.color = "";

    _aEntrar = true;
    let error;
    try {
        ({ error } = await SB.auth.signInWithPassword({ email, password }));
    } catch (e) {
        error = e;
    } finally {
        _aEntrar = false;
    }

    if (error) {
        const semRede = !error.status || /fetch|network|rede/i.test(error.message || "");
        erro(semRede ? "Sem ligação ao servidor. Verifique a internet e tente de novo."
                     : "Credenciais inválidas.");
        return;
    }

    msg.textContent = "";
    mostrarPainel();
}

async function fazerLogout() {
    await SB.auth.signOut();
    document.getElementById("adminArea").classList.add("hidden");
    document.getElementById("loginBox").style.display = "flex";
    document.getElementById("emailInput").value    = "";
    document.getElementById("passwordInput").value = "";
    document.getElementById("pinMsg").textContent  = "";
}

function mostrarPainel() {
    const lb = document.getElementById("loginBox");
    if (lb) lb.style.display = "none";
    const aa = document.getElementById("adminArea");
    if (aa) aa.classList.remove("hidden");
    inicializarPainel();
}

// =======================================================
// INICIALIZAÇÃO / TABS
// =======================================================
function inicializarPainel() {
    ativarTabs();
    // Um link com #tab=… ou #ler-fatura manda; sem ele volta-se ao sítio
    // onde se estava, se a app foi usada há menos de LEMBRAR_MINUTOS.
    const sitio = location.hash ? null : lerSitio();
    if (sitio && document.querySelector(`.tab[data-tab="${sitio.tab}"]`)) {
        abrirTab(sitio.tab, sitio.sub || undefined);
        if (sitio.obra) reabrirObraLembrada(sitio.obra, sitio.painelTab);
    } else {
        abrirTab(tabPedidaNoEndereco() || "visaogeral");
    }
    vigiarUsoDaApp();
    carregarNotificacoes(); // Carregar alertas iniciais
    tratarAccaoNoEndereco();
}

// =======================================================
// LEMBRAR ONDE SE ESTAVA
// Ao atualizar a página volta-se ao separador, sub-separador e obra
// aberta. Só se volta à Visão geral depois de LEMBRAR_MINUTOS sem a app
// aberta. Fica guardado só neste browser (localStorage).
// =======================================================
const LEMBRAR_MINUTOS = 30;
const CHAVE_SITIO = "ultimoSitio";

function lerSitio() {
    try {
        const s = JSON.parse(localStorage.getItem(CHAVE_SITIO) || "null");
        if (s && s.tab && Date.now() - s.t < LEMBRAR_MINUTOS * 60000) return s;
    } catch (e) {}
    return null;
}

function guardarSitio(mudancas) {
    try {
        const s = Object.assign(lerSitio() || {}, mudancas, { t: Date.now() });
        localStorage.setItem(CHAVE_SITIO, JSON.stringify(s));
    } catch (e) {}
}

// Enquanto a app está aberta o relógio não conta: renova-se a hora
// de minuto a minuto e ao sair ou mudar de janela.
function vigiarUsoDaApp() {
    const renovar = () => { if (lerSitio()) guardarSitio({}); };
    setInterval(() => { if (document.visibilityState === "visible") renovar(); }, 60000);
    document.addEventListener("visibilitychange", renovar);
    window.addEventListener("pagehide", renovar);
}

async function reabrirObraLembrada(id, painelTab) {
    const { data: obra } = await SB.from("obras").select("*").eq("id", id).maybeSingle();
    if (!obra) return guardarSitio({ obra: null });
    await abrirPainelObra(obra);
    if (painelTab && painelTab !== "resumo" && _painelObraActual?.id === obra.id) abrirPainelTab(painelTab);
}

// O assistente manda para aqui com #tab=financeiro ou #ler-fatura.
// Sem hash, nada muda: abre o fluxo como sempre.
function tabPedidaNoEndereco() {
    const m = (location.hash || "").match(/^#tab=([a-z-]+)$/);
    if (!m) return null;
    if (SEPARADOR_ANTIGO[m[1]]) return m[1];
    return document.querySelector(`.tab[data-tab="${m[1]}"]`) ? m[1] : null;
}

function tratarAccaoNoEndereco() {
    if ((location.hash || "") !== "#ler-fatura") return;
    abrirTab("financeiro");
    setTimeout(async () => {
        await abrirModalMovimento();
        // O picker não abre sozinho — os browsers exigem um clique teu.
        const btn = document.getElementById("btnLerFatura");
        if (!btn) return;
        btn.style.transition = "box-shadow .3s";
        btn.style.boxShadow  = "0 0 0 4px rgba(181,136,99,.5)";
        setTimeout(() => { btn.style.boxShadow = ""; }, 2500);
    }, 400);
}

function ativarTabs() {
    document.querySelectorAll(".tab").forEach(btn => {
        btn.onclick = () => abrirTab(btn.dataset.tab);
    });
    document.querySelectorAll(".sec-subtab").forEach(btn => {
        btn.onclick = () => abrirTab(btn.dataset.grupo === "func" ? "funcionarios" : "obras", btn.dataset.sub);
    });
}

// Separadores que passaram a ser sub-separadores de outros.
// Os nomes antigos continuam a funcionar (atalhos, links do "Hoje").
const SEPARADOR_ANTIGO = {
    fluxo:    ["financeiro", "fluxo"],
    registos: ["funcionarios", "registos"],
    gerarqr:  ["obras", "qr"],
};

// Mostra um sub-separador das Obras ("obras") ou dos Funcionários ("func")
function mostrarSecSub(grupo, sub) {
    document.querySelectorAll(`.sec-subtab[data-grupo="${grupo}"]`).forEach(b =>
        b.classList.toggle("active", b.dataset.sub === sub));
    const prefixo = grupo === "func" ? "funcSub-" : "obrasSub-";
    document.querySelectorAll(`[id^="${prefixo}"]`).forEach(c =>
        c.style.display = c.id === prefixo + sub ? "block" : "none");
}

function abrirTab(nome, sub) {
    if (SEPARADOR_ANTIGO[nome]) [nome, sub] = SEPARADOR_ANTIGO[nome];
    const subFin = sub;
    document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
    // Esconder sub-conteúdos que usam style.display inline (fin-subtab, reg-subtab)
    document.querySelectorAll(".fin-subtab-content").forEach(c => c.style.display = "none");
    document.querySelectorAll(".reg-subtab-content, [id^='regTabContent-']").forEach(c => c.style.display = "none");
    const tabBtn = document.querySelector(`.tab[data-tab="${nome}"]`);
    const tabDiv = document.getElementById("tab-" + nome);
    if (!tabBtn || !tabDiv) return;
    tabBtn.classList.add("active");
    tabDiv.classList.add("active");
    guardarSitio({ tab: nome, sub: sub || null });
    if (nome === "visaogeral")   initVisaoGeral();
    if (nome === "financeiro")   { switchFinTab(subFin || "fluxo"); }
    if (nome === "funcionarios") {
        mostrarSecSub("func", sub || "equipa");
        if (sub === "registos") switchRegTab("ponto");
        else if (sub === "empresa") carregarDocsEmpresa();
        else initFuncionarios();
    }
    if (nome === "inventario") {
        // O initInventario só liga os onclick das subtabs depois do primeiro
        // await: clicar antes disso não faz nada e o ecrã fica nos Artigos
        const pronto = initInventario();
        if (sub === "movimentos") abrirSubTabMovimentos();
        else if (sub === "precos") pronto.then(() => document.querySelector('.inv-subtab[data-invtab="precos"]')?.click());
        else guardarSitio({ sub: document.querySelector(".inv-subtab.active")?.dataset.invtab || null });
    }
    if (nome === "obras") {
        mostrarSecSub("obras", sub || "lista");
        if (sub === "qr") initGerarQr();
        else initObras();
    }
    if (nome === "orcamentos") {
        initOrcamentos();
        if (sub) switchOrcSub(sub);
        else guardarSitio({ sub: document.querySelector(".orc-subtab.active")?.dataset.orcsub || null });
    }
    if (nome === "config")        initConfig();
    if (nome === "planeamento")   initPlaneamento();
}

// =======================================================
// FINANCEIRO
// =======================================================

// =======================================================
// VALORES SEM IVA
// Margens, resultados e o painel da obra contam tudo sem IVA, nas entradas
// e nas compras: o IVA das compras deduz-se, não é custo. O Fluxo de caixa
// continua com IVA porque é o dinheiro que passa pelo banco.
// O IVA tira-se de valor_total − valor_base e não da coluna iva, porque os
// movimentos gravados à mão até 2026-10 tinham lá a taxa e não o valor.
// =======================================================
function semIva(m)   { return Number(m.valor_base ?? m.valor_total ?? 0); }
function ivaMov(m)   { return Number(m.valor_total || 0) - semIva(m); }
function taxaIvaMov(m) {
    const base = Number(m.valor_base || 0);
    return base > 0 ? Math.round(ivaMov(m) / base * 100) : 0;
}

// =======================================================
// PAGAMENTOS PARCIAIS (tabela pagamentos_fatura, recebimentos_parciais.sql)
// Uma fatura "por pagar" pode já ter parte paga ou recebida por recibos.
// Lê-se à parte e sem falhar: se a tabela ainda não existir, tudo fica como
// antes (só "pago" ou "por pagar").
// =======================================================
async function lerPagamentosParciais(ids) {
    const r = {};
    if (!ids?.length) return r;
    // Em blocos de 100 ids: uuids a mais num só pedido passam o limite do URL
    for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await SB.from("pagamentos_fatura")
            .select("movimento_id, data, valor, recibo").in("movimento_id", ids.slice(i, i + 100)).order("data");
        if (error) { console.warn("pagamentos_fatura:", error.message); continue; }
        (data || []).forEach(p => (r[p.movimento_id] ||= []).push(p));
    }
    return r;
}
// Base (sem IVA) a gravar: se o campo está vazio (fatura sem IVA, ou lida sem
// o IVA), vale o total. Gravar 0 dava custo e recebido a zero em todas as contas.
function baseDoMovimento(texto, total) {
    const b = String(texto ?? "").trim();
    return b !== "" && Number.isFinite(Number(b)) ? Number(b) : total;
}
// Com IVA: quanto deste movimento já foi pago ou recebido
function valorPagoMov(m, parciais) {
    const total = Number(m.valor_total || 0);
    if (m.estado_pagamento === "pago") return total;
    const soma = (parciais?.[m.id] || []).reduce((s, p) => s + Number(p.valor || 0), 0);
    return Math.min(total, soma);
}
// Sem IVA, na mesma proporção do que foi pago
function semIvaPago(m, parciais) {
    const total = Number(m.valor_total || 0);
    if (m.estado_pagamento === "pago" || !total) return m.estado_pagamento === "pago" ? semIva(m) : 0;
    return semIva(m) * valorPagoMov(m, parciais) / total;
}
// Etiqueta pequena com o estado: nada quando está pago, "por receber" ou
// "recebido X de Y" quando há parte paga
function estadoPagamentoCurto(m, parciais) {
    if (m.estado_pagamento === "pago") return "";
    const ent = m.tipo === "entrada", pago = valorPagoMov(m, parciais);
    const txt = pago > 0.004
        ? `${ent ? "recebido" : "pago"} ${pago.toFixed(2)} € · falta ${(Number(m.valor_total) - pago).toFixed(2)} €`
        : (ent ? "por receber" : "por pagar");
    return `<div style="font-size:11px;color:#fb923c">${txt}</div>`;
}
// Grava um pagamento (parcial ou total) de uma fatura. A base de dados põe a
// fatura como "pago" quando a soma dos pagamentos chega ao total.
async function registarPagamentoFatura(mov, { data, valor, recibo, obraDocumentoId = null }) {
    const { error } = await SB.from("pagamentos_fatura").upsert({
        movimento_id: mov.id, data, valor: Math.round(Number(valor) * 100) / 100,
        recibo: recibo || null, obra_documento_id: obraDocumentoId,
    }, { onConflict: "movimento_id,recibo", ignoreDuplicates: true });
    if (error) throw new Error(/pagamentos_fatura/.test(error.message)
        ? "falta correr o ficheiro recebimentos_parciais.sql no Supabase (SQL Editor)." : error.message);
    const dPt = data ? ` de ${data.split("-").reverse().join("/")}` : "";
    const nota = `${mov.tipo === "entrada" ? "Recebido" : "Pago"} ${Number(valor).toFixed(2).replace(".", ",")} € pelo recibo ${recibo || "?"}${dPt}`;
    if (!(mov.observacoes || "").includes(recibo || nota)) {
        await SB.from("movimentos_financeiros")
            .update({ observacoes: [mov.observacoes, nota].filter(Boolean).join(" · ") }).eq("id", mov.id);
    }
}
// =======================================================
// "DE ONDE VEM ESTE VALOR?" — botão ⓘ discreto ao lado de um número
// botaoContas(titulo, linhas, nota) devolve o HTML do botão; ao carregar,
// abre uma janela com as contas. Cada linha: { t: texto, v: número ou
// texto, total: true na linha do resultado, itens: [{ t, v }] com o
// detalhe (fica fechado), info: true para linhas que não entram na conta }.
// =======================================================
const _contas = new Map();
let _contasSeq = 0;

function botaoContas(titulo, linhas, nota = "") {
    const id = "ct" + (++_contasSeq);
    _contas.set(id, { titulo, linhas, nota });
    if (_contas.size > 400) _contas.delete(_contas.keys().next().value);   // não cresce sem fim
    return `<button type="button" class="btn-contas" title="Ver as contas deste valor" aria-label="Ver as contas"
        onclick="event.stopPropagation();mostrarContas('${id}')">i</button>`;
}

function mostrarContas(id) {
    const c = _contas.get(id);
    if (!c) return;
    const fmt = v => typeof v === "number"
        ? v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €" : esc(String(v ?? ""));
    const linha = l => {
        const cab = `<div class="contas-linha${l.total ? " total" : ""}${l.info ? " info" : ""}">
            <span>${esc(l.t)}</span><b>${fmt(l.v)}</b></div>`;
        if (!l.itens?.length) return cab;
        return `<details class="contas-det"><summary>${cab}</summary>
            ${l.itens.map(x => `<div class="contas-linha item"><span>${esc(x.t)}</span><span>${fmt(x.v)}</span></div>`).join("")}
        </details>`;
    };
    document.getElementById("modalContas")?.remove();
    const m = document.createElement("div");
    m.id = "modalContas";
    m.innerHTML = `<div class="card contas-caixa" role="dialog" aria-label="${esc(c.titulo)}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px">
            <h3 style="margin:0;font-size:16px">${esc(c.titulo)}</h3>
            <button type="button" class="btn-secondary" style="padding:2px 10px" onclick="document.getElementById('modalContas').remove()">×</button>
        </div>
        ${c.linhas.length ? c.linhas.map(linha).join("") : '<div style="opacity:.6;font-size:13px">Sem dados.</div>'}
        ${c.nota ? `<div style="font-size:12px;opacity:.65;margin-top:12px;line-height:1.45">${esc(c.nota)}</div>` : ""}
    </div>`;
    m.onclick = e => { if (e.target === m) m.remove(); };
    document.body.appendChild(m);
}

// Taxa de IVA do orçamento: 0 % (isenção, autoliquidação) é uma taxa válida; só
// o campo vazio ou inválido volta aos 23 %
function taxaIvaOrc(v) {
    const n = v === "" || v == null ? NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 23;
}

// Orçamento sem IVA; nos importados de PDF pode faltar o total sem IVA
function orcSemIva(o) {
    const sem = Number(o.total_sem_iva || 0);
    if (sem > 0) return sem;
    return Number(o.total_com_iva || 0) / (1 + Number(o.taxa_iva ?? 23) / 100);
}

// =======================================================
// LER TUDO — o Supabase devolve no máximo 1000 linhas por pedido. Para
// listas que podem passar disso (Fluxo de todos os anos, DRE "tudo",
// custos das obras), pede-se em blocos até acabar. fazerPedido() tem de
// devolver um pedido novo de cada vez, já ordenado.
// =======================================================
async function lerTudo(fazerPedido) {
    const BLOCO = 1000;
    let tudo = [];
    for (let de = 0; ; de += BLOCO) {
        const { data, error } = await fazerPedido().range(de, de + BLOCO - 1);
        if (error) return { data: tudo.length ? tudo : null, error };
        tudo = tudo.concat(data || []);
        if (!data || data.length < BLOCO) return { data: tudo, error: null };
    }
}

// Último dia do mês ("2026-11" → "2026-11-30"): o mês nem sempre tem 31
function ultimoDiaMes(ano, mes) {
    return `${ano}-${String(mes).padStart(2, "0")}-${String(new Date(ano, mes, 0).getDate()).padStart(2, "0")}`;
}
// Data local em AAAA-MM-DD (o toISOString dá a data em UTC, um dia antes de
// madrugada no verão)
function dataLocalIso(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// =======================================================
// CUSTO REAL DAS OBRAS — a mesma conta no painel (Resumo e Serviços) e na
// Visão geral. Tudo sem IVA.
//  - Faturas de compra (saídas) lançadas na obra; as de categoria Ordenados
//    / Mão de obra contam como mão de obra.
//  - Horas do Registo diário × custo/dia ÷ 8 (custoDiaFunc: salário com TSU
//    para quem tem recibo, valor/dia combinado para os temporários).
//  - Uma fatura pode ter material de várias obras: a parte ligada a um
//    serviço de outra obra sai desta obra e entra na do serviço. O mesmo para
//    horas marcadas numa obra e ligadas a um serviço de outra. Assim nada
//    conta em duas obras.
//  - Os recebimentos (entradas) nunca são custo.
// =======================================================
const eMOCategoria = m => /ordenad|m[ãa]o de obra|sal[áa]ri/i.test(m?.categorias_financeiras?.nome || "");

async function custosDasObras(ids, periodo = null) {
    ids = (ids || []).map(String);
    // periodo opcional { inicio, fim } (AAAA-MM-DD), para o DRE de uma obra
    const noPeriodo = d => !periodo || (d && d >= periodo.inicio && d <= periodo.fim);
    const filtrarData = (q, campo) => periodo ? q.gte(campo, periodo.inicio).lte(campo, periodo.fim) : q;
    const r = {};
    const novo = () => ({ matFat: 0, moFat: 0, moHoras: 0, horas: 0, faturasMat: [], faturasMO: [], regs: [],
                          entrou: [], saiu: [], moEntrou: 0, matEntrou: 0, moSaiu: 0, matSaiu: 0,
                          matStock: 0, stock: [], mo: 0, mat: 0, total: 0 });
    ids.forEach(id => r[id] = novo());
    if (!ids.length) return r;

    const dPt = d => d ? d.split("-").reverse().join("/") : "";
    const nomeMov = m => m?.fornecedores?.nome || m?.referencia || "Sem nome";
    const [fat, regs, ligMov, ligReg, stk] = await Promise.all([
        lerTudo(() => filtrarData(SB.from("movimentos_financeiros")
            .select("id, obra_id, valor_base, valor_total, referencia, data_documento, fonte, fornecedores(nome), categorias_financeiras(nome)")
            .in("obra_id", ids).eq("tipo", "saida").eq("ativo", true), "data_documento").order("data_documento").order("id")),
        lerTudo(() => filtrarData(SB.from("registos_admin")
            .select("id, obra_id, horas, data, funcionarios(nome, valor_dia, salario_mensal)")
            .in("obra_id", ids).eq("tipo", "presenca"), "data").order("data").order("id")),
        // As ligações são poucas: lêem-se todas e filtra-se aqui
        lerTudo(() => SB.from("movimento_servicos")
            .select("id, valor, obra_servicos(obra_id, nome, obras(nome)), movimentos_financeiros(tipo, ativo, obra_id, referencia, data_documento, fonte, fornecedores(nome), categorias_financeiras(nome), obras(nome))")
            .order("id")),
        lerTudo(() => SB.from("registo_servicos")
            .select("id, horas, obra_servicos(obra_id, nome, obras(nome)), registos_admin(obra_id, data, tipo, funcionarios(nome, valor_dia, salario_mensal), obras(nome))")
            .order("id")),
        // Stock: tudo (são poucas linhas). As entradas dão o preço médio de cada artigo
        lerTudo(() => SB.from("movimentos_stock")
            .select("id, artigo_id, tipo_movimento, quantidade, preco_unitario, data_movimento, obra_origem_id, obra_destino_id, artigos(descricao, tipo_artigo, preco_atual)")
            .order("id")),
    ]);
    // Uma leitura falhada daria um custo a zero ou incompleto sem ninguém
    // saber: mais vale parar e dizer que não foi possível ler
    const falhou = [fat, regs, ligMov, ligReg, stk].find(x => x.error);
    if (falhou) throw new Error("Não foi possível ler os custos da obra (" + falhou.error.message + "). Atualiza a página.");

    (fat.data || []).forEach(m => {
        const o = r[String(m.obra_id)]; if (!o) return;
        // Ordenados pagos (recibos, pagamentos dos Ordenados) já contam pelas
        // horas do Registo diário: somá-los era contar a pessoa duas vezes
        if (ePagamentoOrdenado(m)) return;
        const v = semIva(m), it = { t: `${dPt(m.data_documento)} ${nomeMov(m)}`, v };
        if (eMOCategoria(m)) { o.moFat += v; o.faturasMO.push(it); }
        else                 { o.matFat += v; o.faturasMat.push(it); }
    });
    (regs.data || []).forEach(x => {
        const o = r[String(x.obra_id)]; if (!o) return;
        const h = Number(x.horas || 0), cd = custoDiaFunc(x.funcionarios), v = custoHoras(x.funcionarios, h);
        o.horas += h; o.moHoras += v;
        o.regs.push({ t: `${dPt(x.data)} ${x.funcionarios?.nome || ""}: ${h} h × ${cd.toFixed(2)} €/dia ÷ 8`, v });
    });
    (ligMov.data || []).forEach(l => {
        const m = l.movimentos_financeiros, s = l.obra_servicos;
        if (!m || !s || m.tipo !== "saida" || m.ativo === false || !noPeriodo(m.data_documento)) return;
        if (ePagamentoOrdenado(m)) return;
        const de = String(m.obra_id), para = String(s.obra_id);
        if (de === para) return;
        const v = Number(l.valor || 0), mo = eMOCategoria(m);
        const t = `${dPt(m.data_documento)} ${nomeMov(m)}`;
        if (r[de])   { r[de].saiu.push({ t: `${t}: ligada a "${s.nome}" (${s.obras?.nome || "outra obra"})`, v: -v }); if (mo) r[de].moSaiu += v; else r[de].matSaiu += v; }
        if (r[para]) { r[para].entrou.push({ t: `${t}: fatura lançada em ${m.obras?.nome || "outra obra"}`, v }); if (mo) r[para].moEntrou += v; else r[para].matEntrou += v; }
    });
    (ligReg.data || []).forEach(l => {
        const g = l.registos_admin, s = l.obra_servicos;
        if (!g || !s || g.tipo !== "presenca" || !noPeriodo(g.data)) return;   // só presenças, como as horas da obra
        const de = String(g.obra_id), para = String(s.obra_id);
        if (de === para) return;
        const v = custoHoras(g.funcionarios, l.horas);
        const t = `Horas de ${g.funcionarios?.nome || "—"} (${dPt(g.data)})`;
        if (r[de])   { r[de].saiu.push({ t: `${t} ligadas a "${s.nome}" (${s.obras?.nome || "outra obra"})`, v: -v }); r[de].moSaiu += v; }
        if (r[para]) { r[para].entrou.push({ t: `${t} marcadas em ${g.obras?.nome || "outra obra"}`, v }); r[para].moEntrou += v; }
    });
    // Material do armazém: o que sai para uma obra conta nessa obra, ao preço
    // médio a que entrou (sem IVA); o que volta da obra para o armazém desconta.
    // Ferramentas e equipamentos só mudam de sítio: não são custo.
    const precoMedio = {};
    (stk.data || []).forEach(m => {
        if (m.tipo_movimento !== "entrada" || !(Number(m.preco_unitario) > 0)) return;
        const p = precoMedio[m.artigo_id] ||= { q: 0, v: 0 };
        p.q += Number(m.quantidade || 0); p.v += Number(m.quantidade || 0) * Number(m.preco_unitario);
    });
    const precoDe = m => { const p = precoMedio[m.artigo_id];
        return p?.q > 0 ? p.v / p.q : Number(m.preco_unitario || m.artigos?.preco_atual || 0); };
    (stk.data || []).forEach(m => {
        const a = m.artigos;
        if (!a || !["consumivel", "mercadoria"].includes(a.tipo_artigo) || !noPeriodo(m.data_movimento)) return;
        const q = Number(m.quantidade || 0), v = q * precoDe(m);
        const t = `${dPt(m.data_movimento)} ${q.toLocaleString("pt-PT")} × ${a.descricao || "artigo"}`;
        const para = m.obra_destino_id && String(m.obra_destino_id), de = m.obra_origem_id && String(m.obra_origem_id);
        if (m.tipo_movimento === "saida") {
            if (para && r[para]) { r[para].matStock += v; r[para].stock.push({ t: t + (de ? " (veio de outra obra)" : " (do armazém)"), v }); }
            if (de && r[de] && para) { r[de].matStock -= v; r[de].stock.push({ t: t + " (foi para outra obra)", v: -v }); }
        } else if (m.tipo_movimento === "entrada" && de && !para && r[de]) {
            r[de].matStock -= v; r[de].stock.push({ t: t + " (voltou ao armazém)", v: -v });
        }
    });
    Object.values(r).forEach(o => {
        o.mo    = o.moHoras + o.moFat - o.moSaiu + o.moEntrou;
        o.mat   = o.matFat - o.matSaiu + o.matEntrou + o.matStock;
        o.total = o.mo + o.mat;
    });
    return r;
}

// Linhas para o botão ⓘ do custo real de uma obra (ver custosDasObras)
function linhasContasCusto(c) {
    return [
        { t: `Faturas de material desta obra (${c.faturasMat.length})`, v: c.matFat, itens: c.faturasMat },
        ...(c.faturasMO.length ? [{ t: `Faturas de mão de obra desta obra (${c.faturasMO.length})`, v: c.moFat, itens: c.faturasMO }] : []),
        { t: `Horas do Registo diário (${c.horas.toLocaleString("pt-PT")} h × custo/dia ÷ 8)`, v: c.moHoras, itens: c.regs },
        ...(c.entrou.length ? [{ t: "Ligado a serviços desta obra, mas lançado noutra obra", v: c.moEntrou + c.matEntrou, itens: c.entrou }] : []),
        ...(c.saiu.length ? [{ t: "Lançado aqui, mas ligado a serviços de outra obra (conta lá)", v: -(c.moSaiu + c.matSaiu), itens: c.saiu }] : []),
        ...(c.stock.length ? [{ t: "Material do armazém (preço médio de compra)", v: c.matStock, itens: c.stock }] : []),
        { t: "Custo real", v: c.total, total: true },
    ];
}
const NOTA_CUSTO_REAL = "Tudo sem IVA. A mão de obra é horas × custo/dia ÷ 8: quem tem salário custa 14 meses mais a TSU da empresa (23,75 %) a dividir por 220 dias úteis; os temporários custam o valor/dia combinado. Uma fatura ou horas ligadas a um serviço de outra obra contam nessa obra e não aqui. Os recebimentos do cliente não são custo. O material que sai do armazém para a obra conta ao preço médio a que foi comprado.";

// =======================================================
// FINANCEIRO — sub-tabs: Fluxo de caixa · DRE · Ordenados
// =======================================================
function switchFinTab(tab) {
    // Uma sub-tab lembrada que já não existe (ex.: Orçado vs Real) abre o Fluxo
    if (!document.getElementById("finTab-" + tab)) tab = "fluxo";
    document.querySelectorAll(".fin-subtab").forEach(btn => {
        const active = btn.dataset.fintab === tab;
        btn.style.background   = active ? "rgba(181,136,99,.15)" : "none";
        btn.style.color        = active ? "var(--primary)" : "var(--text-muted)";
        btn.style.borderBottom = active ? "2px solid var(--primary)" : "2px solid transparent";
    });
    document.querySelectorAll(".fin-subtab-content").forEach(c => c.style.display = "none");
    const el = document.getElementById("finTab-" + tab);
    if (el) el.style.display = "block";
    guardarSitio({ sub: tab });
    if (tab === "ordenados")  carregarFinanceiro();
    if (tab === "dre")        carregarDRE();
    if (tab === "fluxo")      initFluxo();
}

let _pedidoOrdenados = 0;
async function carregarFinanceiro() {
    // Determinar mês a consultar
    const filtroEl = document.getElementById("filtroMesFinanceiro");
    const hoje     = new Date();
    const anoMes   = filtroEl?.value || `${hoje.getFullYear()}-${String(hoje.getMonth()+1).padStart(2,"0")}`;
    const [ano, mes] = anoMes.split("-").map(Number);
    const inicio   = `${ano}-${String(mes).padStart(2,"0")}-01`;
    const ultimoDia = new Date(ano, mes, 0).getDate();
    const fim      = ultimoDiaMes(ano, mes);

    const tbody = document.querySelector("#tabelaFinanceira tbody");
    if (!tbody) return;

    // Buscar registos_admin do mês (fonte de verdade para salários)
    const pedido = ++_pedidoOrdenados;
    const [registosRes, funcsRes, pagosRes] = await Promise.all([
        SB.from("registos_admin")
            .select("funcionario_id, horas, data, tipo, motivo, obra_id, obras(nome)")
            .gte("data", inicio).lte("data", fim),
        SB.from("funcionarios")
            .select("id, nome, valor_dia, salario_mensal, ativo"),
        // O que já saiu no Fluxo de caixa: recibos do e-mail e pagamentos
        // marcados aqui (são poucas linhas; filtra-se por pessoa e mês depois)
        SB.from("movimentos_financeiros")
            .select("id, tipo, fonte, fonte_id, referencia, valor_total, data_documento, ativo")
            .in("fonte", [FONTE_ORDENADOS, "email_recibos"]).eq("ativo", true).eq("tipo", "saida")
    ]);
    if (pedido !== _pedidoOrdenados) return; // já se pediu outro mês entretanto
    const pagosMes = pagosRes.data || [];
    const mesAcabou = fim < dataLocalIso();

    const registos = registosRes.data || [];
    // Ativos, e também quem já saiu mas trabalhou nesse mês: sem isto os
    // meses passados perdiam quem entretanto deixou a empresa
    const comRegisto = new Set(registos.map(r => r.funcionario_id));
    const funcs    = (funcsRes.data || []).filter(f => f.ativo || comRegisto.has(f.id))
        .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt"));

    // Agrupar por funcionário: dias trabalhados e faltas por motivo
    const porFunc = {};
    registos.forEach(r => {
        const fid = r.funcionario_id;
        if (!porFunc[fid]) porFunc[fid] = { horas: 0, dias: new Set(), faltas: {}, presencas: [], registos: [] };
        porFunc[fid].registos.push(r);
        if (r.tipo === "falta") return;
        porFunc[fid].horas += Number(r.horas) || 0;
        porFunc[fid].dias.add(r.data);
        porFunc[fid].presencas.push(r);
    });
    // Faltas em dias, com o resto de um meio dia a contar como meia falta
    Object.values(porFunc).forEach(d => { d.faltas = rhFaltasPorMotivo(d.registos); });

    let totalHoras = 0, totalDias = 0, totalPagar = 0, totalPago = 0, totalFalta = 0;
    const linhasF = [];
    tbody.innerHTML = "";

    funcs.forEach(f => {
        const dados = porFunc[f.id];
        // Quem recebe ao mês aparece sempre, mesmo sem registos
        if (!dados && !f.salario_mensal) return;
        const d = dados || { horas: 0, dias: new Set(), faltas: {}, presencas: [] };
        const horas = d.horas;
        const dias  = d.dias.size;
        const calc  = rhValorOrdenado(f, dias, d.faltas, rhDiasPagos(d.presencas));
        totalHoras += horas;
        totalDias  += dias;
        totalPagar += calc.valor;
        const pags = rhPagamentosDoMes(f, anoMes, pagosMes);
        const est  = rhEstadoPagamento(f, calc.valor, pags, mesAcabou);
        totalPago += est.pago;
        if (est.falta > 0) totalFalta += est.falta;
        linhasF.push({ f, horas, dias, calc, est, pags });
        tbody.innerHTML += `<tr>
            <td>${esc(f.nome)}${f.ativo ? "" : ' <span style="font-size:11px;opacity:.6">(já saiu)</span>'}${calc.nota ? `<div style="font-size:11px;opacity:.6">${esc(calc.nota)}</div>` : ""}</td>
            <td>${horas.toFixed(2)}h</td>
            <td>${dias}</td>
            <td>${calc.valor.toFixed(2)} €</td>
            <td>${celulaPagamentoOrdenado(f, est, pags, anoMes)}</td>
        </tr>`;
    });

    // KPIs
    const kpiFEl = document.getElementById("kpiFuncionarios");
    const kpiHEl = document.getElementById("kpiHoras");
    const kpiDEl = document.getElementById("kpiDias");
    const kpiTEl = document.getElementById("kpiTotal");
    if (kpiFEl) kpiFEl.textContent = linhasF.length;
    if (kpiHEl) kpiHEl.textContent = totalHoras.toFixed(2) + "h";
    if (kpiDEl) kpiDEl.textContent = totalDias;
    if (kpiTEl) kpiTEl.textContent = totalPagar.toFixed(2) + " €";
    _ordenadosMes = { anoMes, linhas: linhasF, totalPagar };
    const subT = document.getElementById("kpiTotalSub");
    if (subT) subT.textContent = totalFalta > 0.004
        ? `Pago ${totalPago.toFixed(2)} € · à jornada falta pagar ${totalFalta.toFixed(2)} €`
        : (totalPago > 0 ? `Pago no Fluxo: ${totalPago.toFixed(2)} €` : "");
    // TSU da empresa: não está no valor a pagar às pessoas, paga-se à
    // Segurança Social no mês seguinte. Estimativa sobre os salários mensais.
    const salBrutos = linhasF.filter(l => Number(l.f.salario_mensal) > 0).reduce((s, l) => s + l.calc.valor, 0);
    const tsu = salBrutos * TSU_EMPRESA;

    const NOTA_ORD = "Sai do Registo diário do mês. Quem tem salário recebe o salário mensal menos as faltas injustificadas e os dias de baixa; os temporários recebem o valor/dia combinado por cada dia de 8 h, e metade por meio dia (horas do dia ÷ 8, no máximo um dia). É o valor bruto, antes de descontos e sem a TSU da empresa.";
    porContas("kpiFuncionariosContas", "Funcionários", linhasF.map(l => ({ t: l.f.nome + (l.f.ativo ? "" : " (já saiu)"), v: l.f.salario_mensal ? "salário" : "à jornada" })),
        "Quem tem salário aparece sempre; os outros aparecem quando têm registos no mês.");
    porContas("kpiHorasContas", "Horas do mês", [...linhasF.map(l => ({ t: l.f.nome, v: l.horas.toFixed(2) + " h" })), { t: "Total", v: totalHoras.toFixed(2) + " h", total: true }],
        "Horas de presença no Registo diário.");
    porContas("kpiDiasContas", "Dias trabalhados", [...linhasF.map(l => ({ t: l.f.nome, v: String(l.dias) })), { t: "Total", v: String(totalDias), total: true }],
        "Dias com presença no Registo diário (um dia em duas obras conta uma vez).");
    porContas("kpiTotalContas", "Total a pagar", [...linhasF.map(l => ({ t: l.f.nome + (l.calc.nota ? ` (${l.calc.nota})` : ""), v: l.calc.valor })), { t: "Total", v: totalPagar, total: true },
        { t: "Já lançado no Fluxo de caixa (recibos pelo líquido)", v: totalPago, info: true },
        ...(salBrutos > 0 ? [{ t: `TSU da empresa, estimativa (${(TSU_EMPRESA * 100).toFixed(2).replace(".", ",")}% dos salários), paga à Seg. Social no mês seguinte e não somada`, v: tsu, info: true }] : [])],
        NOTA_ORD + " A Segurança Social e o IRS retido só aparecem no Fluxo de caixa quando se lança o pagamento das guias.");
}

// Excel dos Ordenados do mês que está no ecrã
let _ordenadosMes = null;
async function exportarOrdenadosExcel() {
    if (!_ordenadosMes?.linhas.length) { alert("Sem ordenados para exportar neste mês."); return; }
    const [ano, mes] = _ordenadosMes.anoMes.split("-");
    const L = _ordenadosMes.linhas;
    await baixarExcel(`ordenados_${ano}_${mes}.xlsx`, [{
        nome: "Ordenados",
        titulo: `Ordenados de ${xlNomeMes(ano, mes)}`,
        subtitulo: "Sai do Registo diário do mês. Valor bruto, antes de descontos e sem a TSU da empresa.",
        colunas: [
            { t: "Funcionário", w: 24 }, { t: "Tipo", w: 12 }, { t: "Horas", w: 9, f: "num1" },
            { t: "Dias", w: 7, f: "int" }, { t: "Valor a pagar (€)", w: 16, f: "euro" }, { t: "Pago no Fluxo (€)", w: 16, f: "euro" }, { t: "Notas", w: 50, quebrar: true },
        ],
        linhas: L.map(l => [{ v: l.f.nome + (l.f.ativo === false ? " (já saiu)" : ""), negrito: true },
            l.f.salario_mensal ? "Salário" : "À jornada", l.horas, l.dias, l.calc.valor, l.est?.pago || 0,
            [l.calc.nota, l.f.salario_mensal && l.est?.pago ? "recibo pelo líquido" : ""].filter(Boolean).join(" · ")]),
        total: ["Total", "", L.reduce((s, l) => s + l.horas, 0), L.reduce((s, l) => s + l.dias, 0), _ordenadosMes.totalPagar, L.reduce((s, l) => s + (l.est?.pago || 0), 0), ""],
        notas: ["Quem tem salário recebe o salário mensal menos as faltas injustificadas e os dias de baixa; quem trabalha à jornada recebe o valor/dia por cada dia de 8 h, e metade por meio dia."],
    }]);
}

// Coluna "Pagamento" dos Ordenados. Com salário: diz se o recibo do mês já
// está no Fluxo de caixa. À jornada: botão para lançar o pagamento como saída
// paga (categoria Ordenados, obra GERAL / EMPRESA), e anular se foi engano.
function celulaPagamentoOrdenado(f, est, pags, anoMes) {
    const dPt = d => d ? d.split("-").reverse().slice(0, 2).join("/") : "";
    const eur = v => Number(v).toFixed(2) + " €";
    const ultima = [...(pags || [])].sort((a, b) => (b.data_documento || "").localeCompare(a.data_documento || ""))[0];
    const fid = esc(JSON.stringify(String(f.id))), am = esc(JSON.stringify(anoMes));
    const btn = (txt, acao, sec) => `<button type="button" class="${sec ? "btn-secondary" : "btn-pequeno"}" style="font-size:12px;padding:4px 10px" onclick='${acao}'>${txt}</button>`;
    const anular = btn("Anular", `anularPagamentoOrdenado(${fid}, ${am})`, true);
    const pagar  = v => btn(`💶 Marcar pago ${eur(v)}`, `marcarOrdenadoPago(${fid}, ${am}, ${v})`);
    const ok = t => `<span style="color:#8fbfa0">✓ ${t}</span>`;
    const aviso = t => `<span style="color:#e0b070">⚠ ${t}</span>`;
    switch (est.estado) {
        case "recibo":          return ok(`Recibo lançado (${eur(est.pago)} líquido)`);
        case "recibo_em_falta": return aviso("Recibo por lançar");
        case "recibo_fim_mes":  return `<span style="opacity:.6">Recibo no fim do mês</span>`;
        case "por_pagar":       return pagar(est.falta);
        case "parte":           return `${aviso(`Pago ${eur(est.pago)}, falta ${eur(est.falta)}`)}<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">${pagar(est.falta)} ${anular}</div>`;
        case "a_mais":          return `${aviso(`Pago ${eur(est.pago)}: ${eur(-est.falta)} a mais`)}<div style="margin-top:4px">${anular}</div>`;
        case "pago":            return `${ok(`Pago ${eur(est.pago)}${ultima ? ` em ${dPt(ultima.data_documento)}` : ""}`)} ${anular}`;
        default:                return "—";
    }
}

async function idObraGeralECategoria() {
    const [ob, cat] = await Promise.all([
        SB.from("obras").select("id, nome").ilike("nome", "GERAL%").limit(1),
        SB.from("categorias_financeiras").select("id, nome").ilike("nome", "Ordenados").limit(1),
    ]);
    return { obraId: ob.data?.[0]?.id, categoriaId: cat.data?.[0]?.id };
}

async function marcarOrdenadoPago(fid, anoMes, valor) {
    const l = _ordenadosMes?.anoMes === anoMes && _ordenadosMes.linhas.find(x => String(x.f.id) === String(fid));
    if (!l) return;
    valor = Math.round(Number(valor) * 100) / 100;
    if (!(valor > 0)) return;
    const [ano, mes] = anoMes.split("-");
    const hoje = dataLocalIso();
    if (!confirm(`Lançar no Fluxo de caixa o pagamento de ${l.f.nome}?\n\n${valor.toFixed(2)} € · ordenado de ${mes}/${ano}\nSaída paga hoje (${hoje.split("-").reverse().join("/")}), categoria Ordenados, obra GERAL / EMPRESA.\n\nSe pagaste noutro dia, muda a data depois no Fluxo de caixa.`)) return;
    const { obraId, categoriaId } = await idObraGeralECategoria();
    if (!obraId) { alert("Não encontrei a obra GERAL / EMPRESA. Nada foi lançado."); return; }
    const { error } = await SB.from("movimentos_financeiros").insert({
        tipo: "saida", data_documento: hoje,
        referencia: `Ordenado ${mes}/${ano} · ${l.f.nome}`,
        obra_id: obraId, categoria_id: categoriaId || null,
        valor_base: valor, iva: 0, valor_total: valor, estado_pagamento: "pago",
        fonte: FONTE_ORDENADOS, fonte_id: `${anoMes}#${fid}#${Date.now()}`,
        observacoes: `Marcado pago nos Ordenados: ${l.dias} dia(s), ${l.horas.toFixed(2)} h${l.calc.nota ? " · " + l.calc.nota : ""}`,
        ativo: true,
    });
    if (error) { alert("Não foi possível lançar o pagamento: " + error.message); return; }
    carregarFinanceiro();
}

async function anularPagamentoOrdenado(fid, anoMes) {
    const l = _ordenadosMes?.anoMes === anoMes && _ordenadosMes.linhas.find(x => String(x.f.id) === String(fid));
    const meus = (l?.pags || []).filter(m => m.fonte === FONTE_ORDENADOS);
    if (!meus.length) return;
    const tot = meus.reduce((s, m) => s + Number(m.valor_total || 0), 0);
    if (!confirm(`Anular ${meus.length === 1 ? "o pagamento" : `os ${meus.length} pagamentos`} de ${l.f.nome} deste mês (${tot.toFixed(2)} €)?\nSaem do Fluxo de caixa.`)) return;
    // Como os duplicados retirados: fica inactivo, não se apaga
    const { error } = await SB.from("movimentos_financeiros").update({ ativo: false }).in("id", meus.map(m => m.id));
    if (error) { alert("Não foi possível anular: " + error.message); return; }
    carregarFinanceiro();
}

// =======================================================
// CALENDÁRIO
// =======================================================
function gerarCalendario() {
    const grid  = document.getElementById("calendarGrid");
    const title = document.getElementById("calendarTitle");
    if (!grid || !title) return;
    const ano = currentDate.getFullYear();
    const mes = currentDate.getMonth();
    title.textContent = currentDate.toLocaleString("pt-PT", { month: "long", year: "numeric", timeZone: "Europe/Lisbon" });
    grid.innerHTML = "";
    const primeiroDia = new Date(ano, mes, 1).getDay();
    const diasNoMes   = new Date(ano, mes + 1, 0).getDate();
    for (let i = 0; i < primeiroDia; i++) grid.innerHTML += `<div></div>`;
    for (let dia = 1; dia <= diasNoMes; dia++) {
        const div = document.createElement("div");
        div.classList.add("calendar-day");
        div.textContent = dia;
        div.dataset.data = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        div.onclick = () => {
            filtroDia = new Date(ano, mes, dia);
            document.querySelectorAll(".calendar-day").forEach(d => d.classList.remove("active"));
            div.classList.add("active");
            carregarRegistos();
        };
        grid.appendChild(div);
    }
    // Feriados a vermelho, quando chegarem
    carregarFeriados(ano).then(() => grid.querySelectorAll(".calendar-day").forEach(el => {
        const fer = feriadoEm(el.dataset.data);
        if (fer) { el.style.color = "#e09486"; el.title = `Feriado: ${fer}`; }
    }));
    title.onclick = () => {
        filtroDia = null;
        document.querySelectorAll(".calendar-day").forEach(d => d.classList.remove("active"));
        carregarRegistos();
    };
    document.getElementById("prevMonth").onclick = () => {
        currentDate.setMonth(currentDate.getMonth() - 1);
        gerarCalendario(); carregarRegistos();
    };
    document.getElementById("nextMonth").onclick = () => {
        currentDate.setMonth(currentDate.getMonth() + 1);
        gerarCalendario(); carregarRegistos();
    };
}

// =======================================================
// REGISTOS DE PONTO
// =======================================================
// ═══════════════════════════════════════════════════════
// SUB-TABS REGISTOS
// ═══════════════════════════════════════════════════════
function switchRegTab(tab) {
    ["ponto","admin"].forEach(t => {
        const btn  = document.getElementById(`regTab-${t}`);
        const cont = document.getElementById(`regTabContent-${t}`);
        const active = t === tab;
        if (btn) {
            btn.style.background   = active ? "rgba(181,136,99,.15)" : "none";
            btn.style.color        = active ? "var(--primary)" : "var(--text-muted)";
            btn.style.borderBottom = active ? "2px solid var(--primary)" : "2px solid transparent";
        }
        if (cont) {
            cont.style.display    = active ? "block" : "none";
            cont.style.visibility = active ? "visible" : "hidden";
            cont.style.overflow   = "hidden";
        }
    });
    if (tab === "ponto") {
        gerarCalendario();
        carregarRegistos();
    }
    if (tab === "admin") {
        // Inicializar mês actual se não estiver definido
        const el = document.getElementById("raFiltroMes");
        if (el && !el.value) {
            const hoje = new Date();
            el.value = `${hoje.getFullYear()}-${String(hoje.getMonth()+1).padStart(2,"0")}`;
        }
        carregarRegistosAdmin();
    }
}

// ═══════════════════════════════════════════════════════
// REGISTOS ADMIN — mapa por funcionário e por obra
// ═══════════════════════════════════════════════════════
let _raCache = [];

// Nome de um temporário (funcionario_id null) a partir de observacoes "[TEMP] Nome"
function nomeTempRA(obs) {
    if (!obs) return "Temporário";
    const m = obs.match(/^\[TEMP\]\s*(.*)$/);
    return (m && m[1].trim()) || "Temporário";
}

async function carregarRegistosAdmin() {
    const mesEl  = document.getElementById("raFiltroMes");
    const vista  = document.getElementById("raFiltroVista")?.value || "func";
    if (!mesEl?.value) return;

    const [ano, mes] = mesEl.value.split("-");
    const inicio = `${ano}-${mes}-01`;
    const fim    = `${ano}-${mes}-${new Date(ano, mes, 0).getDate()}`;

    const raConteudo = document.getElementById("raConteudo");
    raConteudo.innerHTML = `<div style="padding:24px;text-align:center;opacity:.4">A carregar…</div>`;

    const { data, error } = await lerTudo(() => SB.from("registos_admin")
        .select("id, data, tipo, motivo, horas, funcionario_id, obra_id, observacoes, funcionarios(id, nome, valor_dia, salario_mensal), obras(id, nome)")
        .gte("data", inicio).lte("data", fim)
        .order("data").order("funcionarios(nome)").order("id"));

    if (error) {
        console.error(error);
        raConteudo.innerHTML = `<div style="padding:24px;color:#e09486">Não foi possível carregar os registos.</div>`;
        return;
    }
    _raCache = data || [];
    await carregarFeriados(ano);

    // KPIs
    const presMes   = _raCache.filter(r => r.tipo === "presenca");
    const faltasMes = _raCache.filter(r => r.tipo === "falta");
    const totalH    = presMes.reduce((s,r) => s + Number(r.horas||0), 0);
    const funcsUniq = new Set(presMes.map(r => r.funcionarios?.nome)).size;
    const obrasUniq = new Set(presMes.filter(r => r.obras?.nome).map(r => r.obras?.nome)).size;

    document.getElementById("raKpis").innerHTML = [
        { label:"Dias com registo", val: new Set(presMes.map(r=>r.data)).size, cor:"" },
        { label:"Total horas", val: totalH.toFixed(0)+"h", cor:"" },
        { label:"Faltas registadas", val: faltasMes.length, cor:"#a5483d" },
        { label:"Obras activas", val: obrasUniq, cor:"" },
    ].map(k => `<div class="card metric">
        <h3>${k.label}</h3>
        <div class="value"${k.cor?` style="color:${k.cor}"`:""}>${k.val}</div>
    </div>`).join("");

    if (vista === "func") renderRaMapaFuncionario(ano, mes);
    else if (vista === "obra") renderRaMapaObra(ano, mes);
    else renderRaDetalhe();
}

// Dias do mês como "AAAA-MM-DD", para os mapas mensais dos Registos
function diasDoMes(ano, mes) {
    const ultimoDia = new Date(ano, mes, 0).getDate();
    return Array.from({length: ultimoDia}, (_,i) => {
        const d = String(i+1).padStart(2,"0");
        return `${ano}-${String(mes).padStart(2,"0")}-${d}`;
    });
}

// Cabeçalho com um <th> por dia (fins de semana e feriados esbatidos)
function cabecalhoDiasMes(dias) {
    return dias.map(d => {
        const dObj = new Date(d+"T12:00:00");
        const dow  = dObj.getDay();
        const fer  = feriadoEm(d);
        const isWE = dow===0||dow===6||!!fer;
        return `<th style="padding:4px 2px;text-align:center;min-width:28px;font-size:11px;font-weight:500;${isWE?"opacity:.3":""}${fer?";color:#a5483d":""}"${fer?` title="Feriado: ${esc(fer)}"`:""}>${String(dObj.getDate()).padStart(2,"0")}</th>`;
    }).join("");
}

// Agrupa os registos do mês por pessoa, para o mapa "Por funcionário" e
// para o Excel (os dois mostram exatamente as mesmas contas).
// O valor do mês é o mesmo do ecrã Ordenados (rhValorOrdenado): com
// salário mensal, o salário menos as faltas descontáveis; à jornada, os
// dias pagos × valor/dia (meio dia paga metade). Um dia em duas obras
// conta uma vez.
function agruparRaPorFuncionario() {
    const porFunc = {};
    _raCache.forEach(r => {
        const nome = r.funcionarios?.nome || (r.funcionario_id ? "—" : nomeTempRA(r.observacoes));
        if (!porFunc[nome]) porFunc[nome] = { f: r.funcionarios || null, dias: {}, totalH: 0, diasTrab: new Set(), faltas: {}, presencas: [], registos: [] };
        porFunc[nome].registos.push(r);
        // Um dia em duas obras soma as horas, para o ½ só aparecer em meio dia.
        // Presença e falta no mesmo dia = meio dia com o resto como falta.
        const ant = porFunc[nome].dias[r.data];
        if (ant && ant.tipo === "presenca" && r.tipo === "presenca")
            porFunc[nome].dias[r.data] = { ...ant, horas: ant.horas + Number(r.horas||0), obra: [ant.obra, r.obras?.nome].filter(Boolean).join(" + ") };
        else if (ant && ant.tipo === "presenca" && r.tipo === "falta") ant.comFalta = true;
        else if (ant && ant.tipo === "falta" && r.tipo === "presenca")
            porFunc[nome].dias[r.data] = { tipo: "presenca", horas: Number(r.horas||0), obra: r.obras?.nome||"", comFalta: true };
        else porFunc[nome].dias[r.data] = { tipo: r.tipo, horas: Number(r.horas||0), obra: r.obras?.nome||"" };
        if (r.tipo === "presenca") {
            porFunc[nome].totalH += Number(r.horas||0);
            porFunc[nome].diasTrab.add(r.data);
            porFunc[nome].presencas.push(r);
        }
    });
    Object.values(porFunc).forEach(fd => {
        fd.faltas = rhFaltasPorMotivo(fd.registos);
        fd.totalDias = fd.diasTrab.size;
        fd.calc = fd.f && (Number(fd.f.salario_mensal) > 0 || Number(fd.f.valor_dia) > 0)
            ? rhValorOrdenado(fd.f, fd.totalDias, fd.faltas, rhDiasPagos(fd.presencas)) : null;
    });
    return { porFunc, funcs: Object.keys(porFunc).sort() };
}

// Como fica um dia de uma pessoa no mapa: o mesmo no ecrã e no Excel.
// tipo: "fds" | "feriado" | "falta" | "meiofalta" | "meio" | "presente" | ""
function estadoDiaRA(fd, d) {
    const dow = new Date(d+"T12:00:00").getDay();
    const fer = feriadoEm(d);
    const reg = fd.dias[d];
    // Trabalho ao sábado/domingo também aparece (antes ficava escondido,
    // mas contava nos dias e nas horas)
    if (!reg) {
        if (dow===0 || dow===6) return { tipo: "fds", sym: "", title: "" };
        return fer ? { tipo: "feriado", sym: "", title: `Feriado: ${fer}` } : { tipo: "", sym: "", title: "" };
    }
    if (reg.tipo === "falta") return { tipo: "falta", sym: "✕", title: reg.obra || "Falta" };
    if (reg.horas > 0) {
        if (reg.comFalta) return { tipo: "meiofalta", sym: "½✕", title: `${reg.obra||""} ${reg.horas}h + falta no resto do dia` };
        return { tipo: reg.horas < 8 ? "meio" : "presente", sym: reg.horas < 8 ? "½" : "✓", title: `${reg.obra||""} ${reg.horas}h` };
    }
    return { tipo: "", sym: "", title: "" };
}

function renderRaMapaFuncionario(ano, mes) {
    const dias = diasDoMes(ano, mes);
    const { porFunc, funcs } = agruparRaPorFuncionario();
    const raConteudo = document.getElementById("raConteudo");
    const FUNDO = {
        fds: "rgba(0,0,0,.03)", feriado: "rgba(0,0,0,.03)", falta: "rgba(224,148,134,.15)",
        meio: "rgba(143,191,160,.15)", presente: "rgba(143,191,160,.15)",
        meiofalta: "linear-gradient(90deg,rgba(143,191,160,.18) 50%,rgba(224,148,134,.18) 50%)",
    };

    let html = `<table style="border-collapse:collapse;font-size:12px;width:100%">
    <thead>
        <tr style="background:var(--primary-lt)">
            <th style="padding:8px 12px;text-align:left;position:sticky;left:0;background:var(--panel-solid);z-index:2;min-width:140px;font-size:11px;">Funcionário</th>
            ${cabecalhoDiasMes(dias)}
            <th style="padding:8px 10px;text-align:right;min-width:60px;font-size:11px;">Dias</th>
            <th style="padding:8px 10px;text-align:right;min-width:60px;font-size:11px;">Horas</th>
            <th style="padding:8px 10px;text-align:right;min-width:70px;font-size:11px;">Valor €</th>
        </tr>
    </thead>
    <tbody>`;

    funcs.forEach((func, fi) => {
        const fd  = porFunc[func];
        const bg  = fi%2===1 ? "rgba(0,0,0,.03)" : "transparent";
        const val = fd.calc ? `<span title="${esc(fd.calc.nota || basePagamento(fd.f))}">${fd.calc.valor.toFixed(2)}€</span>` : "—";

        html += `<tr style="background:${bg};border-bottom:1px solid rgba(0,0,0,.07)">
            <td style="padding:8px 12px;position:sticky;left:0;background:var(--panel-solid);z-index:1;font-weight:500;white-space:nowrap;border-right:1px solid rgba(0,0,0,.1)">${esc(func)}</td>
            ${dias.map(d => {
                const e = estadoDiaRA(fd, d);
                return `<td style="text-align:center;padding:4px 2px;background:${FUNDO[e.tipo] || "transparent"};border:1px solid rgba(0,0,0,.05);font-size:11px" title="${esc(e.title)}">${e.sym}</td>`;
            }).join("")}
            <td style="padding:8px 10px;text-align:right;font-weight:600">${fd.totalDias}</td>
            <td style="padding:8px 10px;text-align:right">${fd.totalH.toFixed(1)}h</td>
            <td style="padding:8px 10px;text-align:right;color:#4f7a63;font-weight:600">${val}</td>
        </tr>`;
    });

    html += "</tbody></table>";
    raConteudo.innerHTML = html;
}

// Presenças do mês por obra e dia (mapa "Por obra" e Excel)
function agruparRaPorObra() {
    const porObra = {};
    _raCache.filter(r => r.tipo==="presenca" && r.obras?.nome).forEach(r => {
        const nome = r.obras.nome;
        const func = r.funcionarios?.nome || (r.funcionario_id ? "—" : nomeTempRA(r.observacoes));
        if (!porObra[nome]) porObra[nome] = { dias: {}, totalH: 0, funcs: new Set() };
        if (!porObra[nome].dias[r.data]) porObra[nome].dias[r.data] = {};
        porObra[nome].dias[r.data][func] = (porObra[nome].dias[r.data][func]||0) + Number(r.horas||0);
        porObra[nome].totalH += Number(r.horas||0);
        porObra[nome].funcs.add(func);
    });
    return { porObra, obras: Object.keys(porObra).sort() };
}

function renderRaMapaObra(ano, mes) {
    const dias = diasDoMes(ano, mes);
    const { porObra, obras } = agruparRaPorObra();
    const raConteudo = document.getElementById("raConteudo");

    let html = `<table style="border-collapse:collapse;font-size:12px;width:100%">
    <thead>
        <tr style="background:var(--primary-lt)">
            <th style="padding:8px 12px;text-align:left;position:sticky;left:0;background:var(--panel-solid);z-index:2;min-width:160px;font-size:11px;">Obra</th>
            ${cabecalhoDiasMes(dias)}
            <th style="padding:8px 10px;text-align:right;min-width:60px;font-size:11px;">Horas</th>
            <th style="padding:8px 10px;text-align:right;min-width:60px;font-size:11px;">Colabs.</th>
        </tr>
    </thead>
    <tbody>`;

    obras.forEach((obra, oi) => {
        const od  = porObra[obra];
        const bg  = oi%2===1 ? "rgba(0,0,0,.03)" : "transparent";

        html += `<tr style="background:${bg};border-bottom:1px solid rgba(0,0,0,.07)">
            <td style="padding:8px 12px;position:sticky;left:0;background:var(--panel-solid);z-index:1;font-weight:500;white-space:nowrap;border-right:1px solid rgba(0,0,0,.1)">${esc(obra)}</td>
            ${dias.map(d => {
                const dObj = new Date(d+"T12:00:00");
                const dow  = dObj.getDay();
                const isWE = dow===0||dow===6;
                const fer  = feriadoEm(d);
                const reg  = od.dias[d];
                let bg2 = "transparent", sym = "", title = "";
                if (!reg && isWE) { bg2="rgba(0,0,0,.03)"; }
                else if (!reg && fer) { bg2="rgba(0,0,0,.03)"; title=`Feriado: ${fer}`; }
                else if (reg) {
                    const nFunc = Object.keys(reg).length;
                    const totalH = Object.values(reg).reduce((s,v)=>s+v,0);
                    bg2 = `rgba(143,191,160,.${Math.min(10+nFunc*6,30)})`;
                    sym = nFunc.toString();
                    title = Object.entries(reg).map(([f,h])=>`${f}: ${h}h`).join(", ");
                }
                return `<td style="text-align:center;padding:4px 2px;background:${bg2};border:1px solid rgba(0,0,0,.05);font-size:11px;font-weight:${reg?"600":"400"}" title="${esc(title)}">${sym}</td>`;
            }).join("")}
            <td style="padding:8px 10px;text-align:right;font-weight:600">${od.totalH.toFixed(1)}h</td>
            <td style="padding:8px 10px;text-align:right;opacity:.7">${od.funcs.size}</td>
        </tr>`;
    });

    html += "</tbody></table>";
    raConteudo.innerHTML = html;
}

// Horas de cada pessoa em cada dia, para repartir o valor do dia pelas
// obras desse dia (ver valorDoRegisto, no rh.js)
function chaveDiaRA(r) {
    return (r.funcionario_id || nomeTempRA(r.observacoes)) + "|" + r.data;
}
function horasPorPessoaEDia(registos) {
    const h = {};
    registos.filter(r => r.tipo === "presenca").forEach(r => {
        const k = chaveDiaRA(r);
        h[k] = (h[k] || 0) + Number(r.horas || 0);
    });
    return h;
}
function textoValorRegisto(r, horasDia) {
    if (r.tipo !== "presenca") return "—";
    if (Number(r.funcionarios?.salario_mensal) > 0)
        return `<span style="font-size:11px;opacity:.6" title="O valor é o do mês, no ecrã Ordenados">salário mensal</span>`;
    const v = valorDoRegisto(r.funcionarios, r.horas, horasDia[chaveDiaRA(r)]);
    return v == null ? "—" : v.toFixed(2) + "€";
}

function renderRaDetalhe() {
    const raConteudo = document.getElementById("raConteudo");
    const presencas = _raCache.filter(r => r.tipo === "presenca");
    const faltas    = _raCache.filter(r => r.tipo === "falta");

    let html = `<table style="border-collapse:collapse;font-size:13px;width:100%">
    <thead style="background:var(--primary-lt)">
        <tr>
            <th style="padding:8px 12px;text-align:left">Data</th>
            <th style="padding:8px 12px;text-align:left">Funcionário</th>
            <th style="padding:8px 12px;text-align:left">Obra</th>
            <th style="padding:8px 12px;text-align:center">Tipo</th>
            <th style="padding:8px 12px;text-align:right">Horas</th>
            <th style="padding:8px 12px;text-align:right">Valor</th>
        </tr>
    </thead><tbody>`;

    const horasDia = horasPorPessoaEDia(_raCache);
    _raCache.forEach((r, i) => {
        const val = textoValorRegisto(r, horasDia);
        const bg  = i%2===1 ? "rgba(0,0,0,.03)" : "transparent";
        const dataFmt = r.data ? r.data.split("-").reverse().join("/") : "—";

        html += `<tr style="background:${bg};border-bottom:1px solid rgba(0,0,0,.05)">
            <td style="padding:8px 12px;font-variant-numeric:tabular-nums">${dataFmt}</td>
            <td style="padding:8px 12px;font-weight:500">${esc(r.funcionarios?.nome || (r.funcionario_id ? "—" : nomeTempRA(r.observacoes)))}</td>
            <td style="padding:8px 12px;opacity:.7">${esc(r.obras?.nome||"—")}</td>
            <td style="padding:8px 12px;text-align:center">
                ${r.tipo==="presenca"
                    ? `<span style="background:rgba(143,191,160,.15);color:#4f7a63;padding:2px 8px;border-radius:8px;font-size:11px;font-weight:600">Presente</span>`
                    : `<span style="background:rgba(224,148,134,.15);color:#a5483d;padding:2px 8px;border-radius:8px;font-size:11px;font-weight:600">Falta</span>`}
            </td>
            <td style="padding:8px 12px;text-align:right">${r.tipo==="presenca"?Number(r.horas||0).toFixed(1)+"h":"—"}</td>
            <td style="padding:8px 12px;text-align:right;color:#4f7a63">${val}</td>
        </tr>`;
    });

    html += "</tbody></table>";
    raConteudo.innerHTML = html;
}

// Excel dos Registos Admin: três folhas, a primeira é a vista que está no
// ecrã. "Por funcionário" é a grelha do ecrã (✓ ½ ✕) com dias, horas,
// faltas e valor; "Por obra" quantas pessoas estiveram em cada obra em cada
// dia; "Detalhe" uma linha por registo, com filtros.
async function exportarRegistosAdminExcel() {
    if (!_raCache.length) { alert("Sem dados para exportar. Carrega primeiro."); return; }
    const mesEl = document.getElementById("raFiltroMes");
    const [ano, mes] = (mesEl?.value || "").split("-");
    const vista = document.getElementById("raFiltroVista")?.value || "func";
    const nomeMes = xlNomeMes(ano, mes);
    const dias = diasDoMes(ano, mes);
    const diaSemana = d => XL_DIA_SEMANA[new Date(d+"T12:00:00").getDay()];
    const fdsOuFeriado = d => { const w = new Date(d+"T12:00:00").getDay(); return w===0 || w===6 || !!feriadoEm(d); };
    const cabDias = dias.map(d => ({ t: String(Number(d.slice(8))), w: 4.6, f: "texto", alinhar: "center" }));
    const cabSemana = dias.map(d => ({ v: diaSemana(d), fundo: fdsOuFeriado(d) ? "FF4B5563" : undefined }));

    // ── Por funcionário ──
    const { porFunc, funcs } = agruparRaPorFuncionario();
    const FUNDO = { fds: XL_COR.fds, feriado: XL_COR.feriado, falta: XL_COR.falta, meiofalta: XL_COR.falta, meio: XL_COR.meio, presente: XL_COR.presente };
    const COR = { falta: XL_COR.vermelho, meiofalta: XL_COR.vermelho, meio: XL_COR.verde, presente: XL_COR.verde };
    let somaDias = 0, somaH = 0, somaFaltas = 0, somaValor = 0;
    const linhasFunc = funcs.map(nome => {
        const fd = porFunc[nome];
        const nFaltas = Object.values(fd.faltas).reduce((s, v) => s + v, 0);
        somaDias += fd.totalDias; somaH += fd.totalH; somaFaltas += nFaltas; somaValor += fd.calc?.valor || 0;
        return [
            { v: nome, negrito: true },
            ...dias.map(d => {
                const e = estadoDiaRA(fd, d);
                return { v: e.sym, fundo: FUNDO[e.tipo], cor: COR[e.tipo], negrito: !!e.sym, nota: e.sym ? e.title.trim() : undefined };
            }),
            fd.totalDias, fd.totalH, nFaltas || null,
            basePagamento(fd.f) || "—",
            fd.calc ? fd.calc.valor : null,
            fd.calc?.nota && fd.calc.nota !== "salário mensal" ? fd.calc.nota : "",
        ];
    });
    const folhaFunc = {
        nome: "Por funcionário",
        titulo: `Registos de ${nomeMes} · por funcionário`,
        subtitulo: "✓ dia inteiro   ½ meio dia   ½✕ meio dia e falta no resto   ✕ falta   cinzento = fim de semana ou feriado",
        cabecalhoExtra: ["", ...cabSemana, "", "", "", "", "", ""],
        colunas: [
            { t: "Funcionário", w: 24 }, ...cabDias,
            { t: "Dias", w: 7, f: "int" }, { t: "Horas", w: 8, f: "num1" }, { t: "Faltas", w: 8, f: "dias" },
            { t: "Pagamento", w: 16, alinhar: "center" }, { t: "Valor (€)", w: 13, f: "euro" }, { t: "Notas", w: 44 },
        ],
        linhas: linhasFunc,
        total: [{ v: "Total" }, ...dias.map(() => ""), somaDias, somaH, somaFaltas || null, "", somaValor, ""],
        notas: [
            "Valor: quem tem salário recebe o salário do mês menos as faltas injustificadas e os dias de baixa; quem trabalha à jornada recebe o valor/dia por cada dia de 8 h (meio dia paga metade). Valor bruto, antes de descontos.",
            "Toca numa marca (✓ ½ ✕) para ver a obra e as horas desse dia.",
        ],
        congelarColunas: 1,
    };

    // ── Por obra ──
    const { porObra, obras } = agruparRaPorObra();
    const folhaObra = {
        nome: "Por obra",
        titulo: `Registos de ${nomeMes} · por obra`,
        subtitulo: "Cada número é quantas pessoas estiveram na obra nesse dia.",
        cabecalhoExtra: ["", ...cabSemana, "", ""],
        colunas: [{ t: "Obra", w: 30 }, ...dias.map(d => ({ t: String(Number(d.slice(8))), w: 4.6, f: "int", alinhar: "center" })),
            { t: "Horas", w: 9, f: "num1" }, { t: "Pessoas", w: 9, f: "int" }],
        linhas: obras.map(nome => {
            const od = porObra[nome];
            return [{ v: nome, negrito: true }, ...dias.map(d => {
                const reg = od.dias[d];
                if (!reg) return fdsOuFeriado(d) ? { v: null, fundo: XL_COR.fds } : null;
                return { v: Object.keys(reg).length, fundo: XL_COR.presente, cor: XL_COR.verde, negrito: true,
                    nota: Object.entries(reg).map(([f, h]) => `${f}: ${h} h`).join("\n") };
            }), od.totalH, od.funcs.size];
        }),
        total: [{ v: "Total" }, ...dias.map(() => ""), obras.reduce((s, o) => s + porObra[o].totalH, 0), ""],
        notas: ["Toca num número para ver quem esteve na obra e quantas horas."],
        congelarColunas: 1,
    };

    // ── Detalhe ──
    const horasDia = horasPorPessoaEDia(_raCache);
    let somaHDet = 0, somaVDet = 0;
    const linhasDet = _raCache.map(r => {
        const f = r.funcionarios;
        const pres = r.tipo === "presenca";
        const vd = pres && f?.valor_dia && !(Number(f.salario_mensal) > 0) ? Number(f.valor_dia) : null;
        const v = pres ? valorDoRegisto(f, r.horas, horasDia[chaveDiaRA(r)]) : null;
        const h = pres ? Number(r.horas || 0) : null;
        somaHDet += h || 0; somaVDet += v || 0;
        const motivo = pres ? "" : (MOTIVOS_FALTA_RH[r.motivo || "sem_motivo"] || r.motivo || "").replace(/^\S+\s/, "");
        return [
            r.data, diaSemana(r.data),
            f?.nome || (r.funcionario_id ? "—" : nomeTempRA(r.observacoes)),
            r.obras?.nome || "—",
            pres ? { v: "Presença", cor: XL_COR.verde } : { v: "Falta", cor: XL_COR.vermelho, fundo: XL_COR.falta },
            motivo, h, basePagamento(f) || "—", vd, v,
        ];
    });
    const folhaDet = {
        nome: "Detalhe",
        titulo: `Registos de ${nomeMes} · detalhe`,
        subtitulo: "Uma linha por registo. Usa as setas do cabeçalho para filtrar por pessoa ou obra.",
        colunas: [
            { t: "Data", w: 11, f: "data" }, { t: "Dia", w: 6, alinhar: "center" }, { t: "Funcionário", w: 24 }, { t: "Obra", w: 30 },
            { t: "Tipo", w: 10 }, { t: "Motivo da falta", w: 16 }, { t: "Horas", w: 8, f: "num1" },
            { t: "Pagamento", w: 17, alinhar: "center" }, { t: "Valor/dia (€)", w: 13, f: "euro" }, { t: "Valor estimado (€)", w: 16, f: "euro" },
        ],
        linhas: linhasDet,
        total: ["Total", "", "", "", "", "", somaHDet, "", "", somaVDet],
        notas: ["Valor estimado só existe para quem trabalha à jornada. O valor de quem tem salário está na folha \"Por funcionário\"."],
        congelarColunas: 0,
        filtro: true,
    };

    const ordem = vista === "obra" ? [folhaObra, folhaFunc, folhaDet]
        : vista === "detalhe" ? [folhaDet, folhaFunc, folhaObra]
        : [folhaFunc, folhaObra, folhaDet];
    await baixarExcel(`registos_${ano}_${mes}.xlsx`, ordem);
}

// =======================================================
let _vistaRegistos = "lista";   // "lista" ou "mapa"
function setVistaRegistos(v) {
    _vistaRegistos = v;
    const btnL = document.getElementById("btnVistaLista");
    const btnM = document.getElementById("btnVistaMapa");
    if (btnL) {
        btnL.style.background = v==="lista" ? "rgba(181,136,99,.15)" : "rgba(255,255,255,.06)";
        btnL.style.color      = v==="lista" ? "var(--primary)"        : "var(--text-muted)";
        btnL.style.borderColor= v==="lista" ? "rgba(181,136,99,.4)"  : "rgba(255,255,255,.1)";
    }
    if (btnM) {
        btnM.style.background = v==="mapa" ? "rgba(181,136,99,.15)" : "rgba(255,255,255,.06)";
        btnM.style.color      = v==="mapa" ? "var(--primary)"       : "var(--text-muted)";
        btnM.style.borderColor= v==="mapa" ? "rgba(181,136,99,.4)" : "rgba(255,255,255,.1)";
    }
    document.getElementById("vistaLista").style.display  = v==="lista" ? "block" : "none";
    document.getElementById("mapaPresencas").style.display = v==="mapa"  ? "block" : "none";
    if (v === "mapa") renderMapaPresencas();
}

let _todosRegistos = []; // cache para o mapa

async function carregarRegistos() {
    const table = document.getElementById("tabelaRegistos");
    let tbody = table.querySelector("tbody");
    if (!tbody) { tbody = document.createElement("tbody"); table.appendChild(tbody); }
    tbody.innerHTML = "";

    const ano       = currentDate.getFullYear();
    const mes       = currentDate.getMonth() + 1;
    const mesStr    = String(mes).padStart(2, "0");
    const ultimoDia = new Date(ano, mes, 0).getDate();

    let query = SB.from("vw_registos_ponto").select("*")
        .gte("dia", `${ano}-${mesStr}-01`)
        .lte("dia", `${ano}-${mesStr}-${ultimoDia}`);
    if (filtroDia) query = query.eq("dia", filtroDia.toISOString().split("T")[0]);

    const { data, error } = await query.order("dia", { ascending: false });
    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return; }

    _todosRegistos = data || [];
    await carregarFeriados(ano);
    carregarParaCorrigir(ano, mes);

    // ---- KPIs Assiduidade ----
    if (!filtroDia) {
        // Dias úteis: sem fins de semana nem feriados nacionais
        let diasUteis = 0;
        for (let d = 1; d <= ultimoDia; d++) {
            const dow = new Date(ano, mes-1, d).getDay();
            const ds  = `${ano}-${mesStr}-${String(d).padStart(2, "0")}`;
            if (dow !== 0 && dow !== 6 && !feriadoEm(ds)) diasUteis++;
        }
        const diasComRegisto = new Set((data||[]).map(r => r.dia)).size;
        // Dias trabalhados ao fim de semana ou num feriado não passam dos 100%
        const assid = diasUteis > 0 ? Math.min(100, Math.round(diasComRegisto / diasUteis * 100)) : 0;
        const incompletos = (data||[]).filter(r => r.estado === "Incompleto").length;

        // Calcular horas extras (registos com horas > 8)
        let totalExtras = 0;
        (data||[]).forEach(r => {
            if (!r.horas) return;
            let h = 0;
            if (typeof r.horas === "string" && r.horas.includes(":")) {
                const [hh,mm] = r.horas.split(":").map(Number); h = hh + mm/60;
            } else h = Number(r.horas) || 0;
            if (h > 8) totalExtras += (h - 8);
        });

        document.getElementById("kpiAssiduidade").textContent = assid + "%";
        document.getElementById("kpiAssiduidade").style.color = assid >= 80 ? "#8fbfa0" : assid >= 60 ? "var(--color-warn)" : "#e09486";
        document.getElementById("kpiDiasRegisto").textContent  = diasComRegisto + " / " + diasUteis;
        document.getElementById("kpiHorasExtras").textContent  = totalExtras.toFixed(1) + "h";
        document.getElementById("kpiIncompletos").textContent  = incompletos;
    }

    if (!data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:20px;opacity:.6">Sem registos neste período</td></tr>`;
        return;
    }

    const fmt = v => v ? new Date(v).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" }) : "";

    data.forEach(r => {
        const tr = document.createElement("tr");
        const incompleto = r.estado === "Incompleto";

        // Highlight visual para registos incompletos
        if (incompleto) tr.style.borderLeft = "3px solid #e09486";

        // Calcular horas extras (>8h) — destacar a laranja
        let horasNum = 0;
        if (r.horas && typeof r.horas === "string" && r.horas.includes(":")) {
            const [hh,mm] = r.horas.split(":").map(Number); horasNum = hh + mm/60;
        } else horasNum = Number(r.horas) || 0;
        const temExtras = horasNum > 8;
        const horasDisplay = r.horas || "–";

        tr.innerHTML = `
            <td>${r.funcionario}</td>
            <td>${r.obra}</td>
            <td>${r.dia}</td>
            <td>${fmt(r.entrada)}</td>
            <td>${fmt(r.saida)}</td>
            <td class="col-horas" style="${temExtras ? "color:var(--color-warn);font-weight:600" : ""}">
                ${horasDisplay}${temExtras ? ` <span style="font-size:11px;background:rgba(249,115,22,.15);padding:1px 4px;border-radius:4px">+EXT</span>` : ""}
            </td>
            <td>${incompleto
                ? `<span class="estado-incompleto">Incompleto</span>`
                : `<span class="estado-ok">OK</span>`
            }${r.a_rever ? ` <span class="estado-incompleto" title="Marcado na área do funcionário, sem o QR">A rever · ${r.distancia_m != null ? esc(r.distancia_m) + " m da obra" : "obra sem GPS"}</span>
                <button class="btn-icone btn-confirmar-rever" title="Confirmar que estava na obra">✓</button>` : ""}</td>
            <td class="acoes-td"><button class="btn-icone btn-corrigir-dia" title="Corrigir as horas deste dia">✏️</button></td>`;

        tr.querySelector(".btn-corrigir-dia").addEventListener("click", () => abrirCorrigirDia(r.funcionario_id, r.dia, r.funcionario));

        // Marcações da área do funcionário fora do raio ou em obra sem GPS
        tr.querySelector(".btn-confirmar-rever")?.addEventListener("click", async () => {
            const { error } = await SB.from("ponto").update({ a_rever: false }).in("id", r.ids_a_rever || []);
            if (error) { console.error(error); alert("Não foi possível confirmar."); return; }
            carregarRegistos();
        });

        tbody.appendChild(tr);
    });

    if (_vistaRegistos === "mapa") renderMapaPresencas();
}

// ---- Mapa de Presenças ----
function renderMapaPresencas() {
    const container = document.getElementById("mapaPresencas");
    if (!container) return;

    const ano = currentDate.getFullYear();
    const mes = currentDate.getMonth() + 1;
    const ultimoDia = new Date(ano, mes, 0).getDate();

    // Agrupar por funcionário e dia
    const porFunc = {};
    _todosRegistos.forEach(r => {
        if (!porFunc[r.funcionario]) porFunc[r.funcionario] = {};
        porFunc[r.funcionario][r.dia] = r.estado;
    });

    const dias = Array.from({length: ultimoDia}, (_,i) => {
        const d = `${ano}-${String(mes).padStart(2,"0")}-${String(i+1).padStart(2,"0")}`;
        return d;
    });

    const funcs = Object.keys(porFunc).sort();
    if (funcs.length === 0) { container.innerHTML = `<p style="opacity:.4;text-align:center;padding:20px">Sem dados</p>`; return; }

    let html = `<div style="overflow-x:auto"><table style="border-collapse:collapse;font-size:11px;width:100%">
        <thead><tr>
            <th style="padding:6px 10px;text-align:left;position:sticky;left:0;background:var(--bg-dark-panel,#3d4d55);z-index:2;min-width:120px">Funcionário</th>
            ${dias.map(d => {
                const dObj = new Date(d + "T12:00:00");
                const dow = dObj.getDay();
                const fer = feriadoEm(d);
                const isWeekend = dow === 0 || dow === 6 || !!fer;
                const label = String(dObj.getDate()).padStart(2,"0");
                return `<th style="padding:4px 4px;text-align:center;min-width:24px;${isWeekend?"opacity:.35":""}${fer?";color:#e09486":""}"${fer?` title="Feriado: ${esc(fer)}"`:""}>${label}</th>`;
            }).join("")}
        </tr></thead>
        <tbody>
        ${funcs.map(f => `
            <tr>
                <td style="padding:6px 10px;position:sticky;left:0;background:var(--bg-dark-panel,#3d4d55);z-index:1;font-weight:500;white-space:nowrap">${f}</td>
                ${dias.map(d => {
                    const dObj = new Date(d + "T12:00:00");
                    const dow = dObj.getDay();
                    const isWeekend = dow === 0 || dow === 6;
                    const estado = porFunc[f]?.[d];
                    let bg = "transparent", symbol = "";
                    if (isWeekend) { bg = "rgba(255,255,255,.03)"; symbol = ""; }
                    else if (!estado && feriadoEm(d)) { bg = "rgba(255,255,255,.03)"; symbol = ""; }
                    else if (estado === "OK") { bg = "rgba(143,191,160,.25)"; symbol = "✓"; }
                    else if (estado === "Incompleto") { bg = "rgba(249,115,22,.25)"; symbol = "⚠"; }
                    else { bg = "rgba(224,148,134,.12)"; symbol = "·"; }
                    return `<td style="text-align:center;padding:4px 2px;background:${bg};border:1px solid rgba(255,255,255,.05)">${symbol}</td>`;
                }).join("")}
            </tr>`).join("")}
        </tbody>
    </table></div>
    <div style="display:flex;gap:16px;margin-top:10px;font-size:11px;opacity:.7">
        <span>✓ <span style="color:rgba(143,191,160,.8)">Presente</span></span>
        <span>⚠ <span style="color:rgba(249,115,22,.8)">Incompleto</span></span>
        <span>· Ausente</span>
    </div>`;

    container.innerHTML = html;
}

// ---- Exportar Excel do mês ----
// Duas folhas: o resumo por pessoa (dias, horas, incompletos) e as
// marcações uma a uma, com filtros.
async function exportarPontoExcel() {
    if (!_todosRegistos.length) { alert("Sem dados para exportar"); return; }
    const ano = currentDate.getFullYear();
    const mes = String(currentDate.getMonth() + 1).padStart(2, "0");
    const hora = v => v ? new Date(v).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" }) : "";
    const regs = [..._todosRegistos].sort((a, b) => String(a.dia).localeCompare(String(b.dia)) || String(a.funcionario).localeCompare(String(b.funcionario)) || String(a.entrada || "").localeCompare(String(b.entrada || "")));
    const porPessoa = {};
    regs.forEach(r => {
        const p = porPessoa[r.funcionario] ??= { dias: new Set(), horas: 0, incompletos: 0 };
        p.dias.add(r.dia); p.horas += Number(r.horas) || 0;
        if (r.estado === "Incompleto") p.incompletos++;
    });
    const nomes = Object.keys(porPessoa).sort();
    const filtroTxt = filtroDia ? ` (só o dia ${filtroDia.toLocaleDateString("pt-PT")})` : "";
    await baixarExcel(`ponto_${ano}_${mes}.xlsx`, [{
        nome: "Resumo",
        titulo: `Ponto de ${xlNomeMes(ano, mes)}${filtroTxt}`,
        subtitulo: "Marcações com o QR. Incompleto = entrada sem saída (ou ao contrário).",
        colunas: [{ t: "Funcionário", w: 26 }, { t: "Dias", w: 7, f: "int" }, { t: "Horas", w: 9, f: "num1" }, { t: "Incompletos", w: 12, f: "int" }],
        linhas: nomes.map(n => [{ v: n, negrito: true }, porPessoa[n].dias.size, porPessoa[n].horas,
            porPessoa[n].incompletos ? { v: porPessoa[n].incompletos, cor: XL_COR.vermelho, negrito: true } : null]),
        total: ["Total", "", nomes.reduce((s, n) => s + porPessoa[n].horas, 0), nomes.reduce((s, n) => s + porPessoa[n].incompletos, 0) || null],
    }, {
        nome: "Marcações",
        titulo: `Ponto de ${xlNomeMes(ano, mes)}${filtroTxt} · marcações`,
        colunas: [{ t: "Dia", w: 11, f: "data" }, { t: "Funcionário", w: 24 }, { t: "Obra", w: 30 },
            { t: "Entrada", w: 9, alinhar: "center" }, { t: "Saída", w: 9, alinhar: "center" }, { t: "Horas", w: 8, f: "num1" }, { t: "Estado", w: 12 }],
        linhas: regs.map(r => [r.dia, r.funcionario, r.obra, hora(r.entrada), hora(r.saida),
            r.horas == null || r.horas === "" ? null : Number(r.horas),
            r.estado === "Incompleto" ? { v: "Incompleto", cor: XL_COR.vermelho, fundo: XL_COR.falta } : r.estado]),
        filtro: true,
    }]);
}

// ---- Fechar mês (aprovação) ----
async function fecharMes() {
    const ano = currentDate.getFullYear();
    const mes = currentDate.getMonth() + 1;
    const label = `${String(mes).padStart(2,"0")}/${ano}`;
    if (!confirm(`Fechar o mês de ${label}?
Os registos completos serão marcados como aprovados.`)) return;
    // Por agora apenas informa — a coluna 'aprovado' pode ser adicionada futuramente
    alert(`✓ Mês ${label} fechado. Exporta o Excel para arquivo.`);
    await exportarPontoExcel();
}

// =======================================================
// CORRIGIR MARCAÇÕES DE PONTO
// As correções passam pelas funções ponto_corrigir / ponto_adicionar /
// ponto_apagar (ponto_correcoes.sql): mudam a hora que conta (datahora), o
// servidor faz a conta do fuso de Lisboa, as horas do Registo diário são
// recalculadas e fica no histórico quem corrigiu, quando e porquê.
// =======================================================
const lxDia  = iso => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
const lxHora = iso => new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
const lxDiaCurto = dia => dia.slice(8, 10) + "/" + dia.slice(5, 7);
const distTexto = m => m == null ? "" : m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " km" : m + " m";

let _pcObras = {};   // id → nome, para a janela do dia

// Problemas de um dia de um funcionário (marcações já ordenadas)
function problemasDoDia(marcas, dia, hoje) {
    const p = [];
    if (marcas[0].tipo === "saida") p.push("Saída sem entrada");
    const ult = marcas[marcas.length - 1];
    if (ult.tipo === "entrada" && dia < hoje) p.push(`Sem saída (entrou às ${lxHora(ult.datahora)})`);
    marcas.forEach(m => {
        if (!m.a_rever) return;
        if (m.tipo === "saida" && m.origem === "declarada") {
            p.push(`Esqueceu-se da saída: diz que saiu às ${lxHora(m.datahora)}`);
        } else if (m.tipo === "saida" && new Date(m.created_at) - new Date(m.datahora) > 5 * 60000) {
            p.push(`Marcou a saída às ${lxHora(m.created_at)}${m.distancia_m != null ? " a " + distTexto(m.distancia_m) + " da obra" : ""}; diz que saiu às ${lxHora(m.datahora)}`);
        } else if (m.tipo === "saida") {
            p.push(m.distancia_m != null
                ? `Saída às ${lxHora(m.datahora)} a ${distTexto(m.distancia_m)} da obra (marcada em casa?)`
                : `Saída às ${lxHora(m.datahora)} numa obra sem GPS`);
        } else {
            p.push(m.distancia_m != null
                ? `Entrada às ${lxHora(m.datahora)} a ${distTexto(m.distancia_m)} da obra`
                : `Entrada às ${lxHora(m.datahora)} numa obra sem GPS`);
        }
    });
    for (let i = 0; i + 1 < marcas.length; i++) {
        const e = marcas[i], s = marcas[i + 1];
        if (e.tipo !== "entrada" || s.tipo !== "saida") continue;
        const h = (new Date(s.datahora) - new Date(e.datahora)) / 3600000;
        if (h > 11) p.push(`Dia de ${h.toFixed(1).replace(".", ",")} h (${lxHora(e.datahora)}–${lxHora(s.datahora)})`);
    }
    return p;
}

// Os dias de um mês com marcações de ponto por ver ou por corrigir.
// Serve a caixa "Para corrigir" dos Registos e o aviso da Visão geral.
// Devolve null se não deu para ler.
async function itensParaCorrigir(ano, mes) {
    const mesStr = `${ano}-${String(mes).padStart(2, "0")}`;
    // Um dia a mais de cada lado: o mês é contado em hora de Lisboa
    const ini = new Date(Date.UTC(ano, mes - 1, 1) - 86400000).toISOString();
    const fim = new Date(Date.UTC(ano, mes, 1) + 86400000).toISOString();
    const [pontoRes, funcsRes, obrasRes] = await Promise.all([
        SB.from("ponto").select("id, funcionario_id, obra_id, tipo, datahora, created_at, a_rever, distancia_m, origem")
            .gte("datahora", ini).lt("datahora", fim).order("datahora"),
        SB.from("funcionarios").select("id, nome"),
        SB.from("obras").select("id, nome")
    ]);
    if (pontoRes.error) { console.error(pontoRes.error); return null; }
    const nomes = Object.fromEntries((funcsRes.data || []).map(f => [f.id, f.nome]));
    _pcObras = Object.fromEntries((obrasRes.data || []).map(o => [o.id, o.nome]));

    const hoje = lxDia(new Date());
    const grupos = {};
    (pontoRes.data || []).forEach(m => {
        const dia = lxDia(m.datahora);
        if (!dia.startsWith(mesStr)) return;
        (grupos[m.funcionario_id + "|" + dia] ||= []).push(m);
    });

    const itens = Object.entries(grupos).map(([k, marcas]) => {
        const [funcId, dia] = k.split("|");
        const problemas = problemasDoDia(marcas, dia, hoje);
        // ✓ rápido só quando o único problema é estar "a rever"
        const soRever = marcas.some(m => m.a_rever) && marcas[0].tipo === "entrada"
            && !(marcas[marcas.length - 1].tipo === "entrada" && dia < hoje);
        return { funcId, dia, nome: nomes[funcId] || "—", problemas, idsRever: marcas.filter(m => m.a_rever).map(m => m.id), soRever };
    }).filter(i => i.problemas.length)
      .sort((a, b) => b.dia.localeCompare(a.dia) || a.nome.localeCompare(b.nome));
    return itens;
}

async function carregarParaCorrigir(ano, mes) {
    const caixa = document.getElementById("pontoParaCorrigir");
    if (!caixa) return;
    const itens = await itensParaCorrigir(ano, mes);
    if (!itens) { caixa.style.display = "none"; return; }
    if (!itens.length) { caixa.style.display = "none"; caixa.innerHTML = ""; return; }
    caixa.style.display = "";
    caixa.innerHTML = `<h3 style="margin:0 0 6px;font-size:14px">⚠️ Para corrigir (${itens.length})</h3>
        <div style="font-size:12px;opacity:.65;margin-bottom:6px">Saídas esquecidas, marcadas longe da obra ou dias muito longos. As marcações "a rever" só contam para as horas depois de vistas.</div>
        ${itens.map((it, n) => `<div class="pc-item">
            <div class="pc-txt"><b>${esc(it.nome)}</b> · ${lxDiaCurto(it.dia)}
                <div class="pc-sub">${it.problemas.map(esc).join(" · ")}</div></div>
            ${it.soRever ? `<button class="btn-icone" data-ok="${n}" title="Está certo: dar como visto">✓</button>` : ""}
            <button class="btn-pequeno" data-corrigir="${n}">Corrigir</button>
        </div>`).join("")}`;
    caixa.querySelectorAll("[data-corrigir]").forEach(b => b.onclick = () => {
        const it = itens[b.dataset.corrigir];
        abrirCorrigirDia(it.funcId, it.dia, it.nome);
    });
    caixa.querySelectorAll("[data-ok]").forEach(b => b.onclick = async () => {
        const it = itens[b.dataset.ok];
        const { error } = await SB.from("ponto").update({ a_rever: false }).in("id", it.idsRever);
        if (error) { console.error(error); alert("Não foi possível confirmar."); return; }
        carregarRegistos();
    });
}

// ---- Janela "Corrigir dia" ----
let _cd = null;

async function abrirCorrigirDia(funcId, dia, nome) {
    if (!funcId) { alert("Atualiza a página: falta correr ponto_correcoes.sql no Supabase."); return; }
    const ini = new Date(new Date(dia + "T00:00:00Z").getTime() - 86400000).toISOString();
    const fim = new Date(new Date(dia + "T00:00:00Z").getTime() + 2 * 86400000).toISOString();
    const { data, error } = await SB.from("ponto")
        .select("id, obra_id, tipo, datahora, created_at, a_rever, distancia_m, origem")
        .eq("funcionario_id", funcId).gte("datahora", ini).lt("datahora", fim).order("datahora");
    if (error) { console.error(error); alert("Não foi possível abrir as marcações."); return; }
    const marcas = (data || []).filter(m => lxDia(m.datahora) === dia);

    _cd = {
        funcId, dia, nome, avisado: false,
        linhas: marcas.map(m => ({
            id: m.id, tipo: m.tipo, hora: lxHora(m.datahora), horaOrig: lxHora(m.datahora),
            obra_id: m.obra_id, a_rever: m.a_rever, apagar: false,
            info: [
                _pcObras[m.obra_id] || "",
                Math.abs(new Date(m.created_at) - new Date(m.datahora)) > 5 * 60000 ? `marcada às ${lxHora(m.created_at)}` : "",
                m.origem === "declarada" ? "dita pelo funcionário" : m.origem === "painel" ? "posta no painel" : "",
                m.distancia_m != null ? `a ${distTexto(m.distancia_m)} da obra` : "",
                m.a_rever ? "a rever" : ""
            ].filter(Boolean).join(" · ")
        }))
    };
    document.getElementById("cdTitulo").textContent = `${nome} · ${lxDiaCurto(dia)}`;
    document.getElementById("cdMotivo").value = "";
    document.getElementById("cdMsg").textContent = "";
    document.querySelectorAll("#cdMotivos .cd-chip").forEach(c => {
        c.classList.remove("ativo");
        c.onclick = () => c.classList.toggle("ativo");
    });
    renderCorrigirDia();

    const hist = document.getElementById("cdHistorico");
    hist.innerHTML = "";
    if (marcas.length) {
        const { data: corr } = await SB.from("ponto_correcoes")
            .select("acao, tipo, antes, depois, motivo, feito_por, feito_em")
            .in("ponto_id", marcas.map(m => m.id)).order("feito_em");
        if (corr?.length) {
            const nomeTipo = t => t === "entrada" ? "a entrada" : "a saída";
            const h = v => v ? lxHora(v) : "—";
            hist.innerHTML = `<div style="font-size:12px;font-weight:600;margin-bottom:4px">Histórico</div>` +
                corr.map(c => {
                    const quando = `${lxDiaCurto(lxDia(c.feito_em))} ${lxHora(c.feito_em)}`;
                    const o = c.acao === "alterar"   ? `${esc(c.feito_por)} mudou ${nomeTipo(c.tipo)} de ${h(c.antes)} para ${h(c.depois)}`
                            : c.acao === "adicionar" ? `${esc(c.feito_por)} acrescentou ${nomeTipo(c.tipo)} às ${h(c.depois)}`
                            : c.acao === "apagar"    ? `${esc(c.feito_por)} apagou ${nomeTipo(c.tipo)} das ${h(c.antes)}`
                            : c.acao === "declarar"  ? `O funcionário disse que saiu às ${h(c.depois)}`
                            : `Correção antiga: ${nomeTipo(c.tipo)} de ${h(c.antes)} para ${h(c.depois)}`;
                    return `<div class="cd-hist">${quando} · ${o}${c.motivo ? ` · ${esc(c.motivo)}` : ""}</div>`;
                }).join("");
        }
    }

    const m = document.getElementById("modalCorrigirDia");
    m.style.display = "";
    m.classList.remove("hidden");
}

function fecharCorrigirDia() {
    const m = document.getElementById("modalCorrigirDia");
    m.classList.add("hidden");
    _cd = null;
}

function renderCorrigirDia() {
    const caixa = document.getElementById("cdLinhas");
    caixa.innerHTML = _cd.linhas.map((l, i) => `<div class="cd-linha${l.apagar ? " apagada" : ""}">
        <span class="cd-tipo">${l.tipo === "entrada" ? "Entrada" : "Saída"}</span>
        <input type="time" value="${esc(l.hora)}" data-i="${i}" ${l.apagar ? "disabled" : ""} aria-label="Hora">
        <span class="cd-info">${esc(l.id ? l.info : "nova")}</span>
        <button class="btn-icone" data-apagar="${i}" title="${l.apagar ? "Não apagar" : "Apagar esta marcação"}">${l.apagar ? "↺" : "🗑"}</button>
    </div>`).join("") || `<div style="opacity:.6;font-size:13px">Sem marcações neste dia.</div>`;
    caixa.querySelectorAll("input[type=time]").forEach(inp => inp.oninput = () => {
        _cd.linhas[inp.dataset.i].hora = inp.value;
        _cd.avisado = false;
    });
    caixa.querySelectorAll("[data-apagar]").forEach(b => b.onclick = () => {
        const l = _cd.linhas[b.dataset.apagar];
        if (!l.id) _cd.linhas.splice(b.dataset.apagar, 1);
        else l.apagar = !l.apagar;
        _cd.avisado = false;
        renderCorrigirDia();
    });
}

function cdAdicionarLinha(tipo) {
    const base = _cd.linhas.filter(l => l.obra_id).pop();
    if (!base) { document.getElementById("cdMsg").textContent = "Não há obra neste dia para a marcação nova."; return; }
    _cd.linhas.push({ id: null, tipo, hora: "", obra_id: base.obra_id, apagar: false });
    _cd.avisado = false;
    renderCorrigirDia();
    const ins = document.querySelectorAll("#cdLinhas input[type=time]");
    ins[ins.length - 1]?.focus();
}

async function guardarCorrigirDia() {
    const msg = document.getElementById("cdMsg");
    msg.textContent = "";
    const ficam = _cd.linhas.filter(l => !l.apagar);
    if (ficam.some(l => !/^\d{2}:\d{2}$/.test(l.hora))) { msg.textContent = "Falta a hora numa das marcações."; return; }

    // A sequência do dia deve ser entrada, saída, entrada, saída…
    const ordem = [...ficam].sort((a, b) => a.hora.localeCompare(b.hora));
    const alterna = ordem.every((l, i) => l.tipo === (i % 2 ? "saida" : "entrada"));
    if (!alterna && !_cd.avisado) {
        msg.textContent = "Por ordem de hora, as marcações não ficam entrada → saída. Carrega outra vez em Guardar para gravar mesmo assim.";
        _cd.avisado = true;
        return;
    }

    const motivo = [...document.querySelectorAll("#cdMotivos .cd-chip.ativo")].map(c => c.textContent)
        .concat(document.getElementById("cdMotivo").value.trim()).filter(Boolean).join(" · ") || null;

    const btn = document.getElementById("cdGuardar");
    btn.disabled = true;
    const erros = [];
    const correr = async (fn, args) => {
        const { error } = await SB.rpc(fn, args);
        if (error) { console.error(fn, error); erros.push(error.message || ""); }
    };
    try {
        for (const l of _cd.linhas) {
            if (l.id && l.apagar) await correr("ponto_apagar", { p_id: l.id, p_motivo: motivo });
        }
        // Corrigir também dá como vista a marcação "a rever"
        for (const l of ficam) {
            if (l.id && (l.hora !== l.horaOrig || l.a_rever))
                await correr("ponto_corrigir", { p_id: l.id, p_dia: _cd.dia, p_hora: l.hora, p_motivo: motivo });
        }
        for (const l of ficam) {
            if (!l.id) await correr("ponto_adicionar", {
                p_funcionario: _cd.funcId, p_obra: l.obra_id, p_tipo: l.tipo,
                p_dia: _cd.dia, p_hora: l.hora, p_motivo: motivo
            });
        }
    } finally {
        btn.disabled = false;
    }

    if (erros.length) {
        msg.textContent = erros.some(e => e.includes("hora_no_futuro")) ? "Não se pode pôr uma hora que ainda não passou."
            : erros.some(e => /function|função|schema cache/i.test(e)) ? "Falta correr o ficheiro ponto_correcoes.sql no Supabase."
            : "Algumas correções não foram gravadas. Abre o dia outra vez para ver como ficou.";
        carregarRegistos();
        return;
    }
    fecharCorrigirDia();
    carregarRegistos();
}

// =======================================================
// FUNCIONÁRIOS — CRUD COMPLETO
// =======================================================
async function initFuncionarios() {
    await carregarFuncionarios();
}

async function carregarFuncionarios() {
    const { data, error } = await SB
        .from("funcionarios")
        .select("*")
        .order("nome");

    const tbody = document.querySelector("#tabelaFuncionarios tbody");
    if (!tbody) return;

    if (error) {
        console.error("carregarArtigos error:", error);
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;color:#e09486">Erro: ${error.message}</td></tr>`;
        return;
    }

    // KPIs
    const total    = data?.length || 0;
    const ativos   = data?.filter(f => f.ativo !== false).length || 0;
    const inativos = total - ativos;
    document.getElementById("funcKpiTotal").textContent   = total;
    document.getElementById("funcKpiAtivos").textContent  = ativos;
    document.getElementById("funcKpiInativos").textContent = inativos;

    tbody.innerHTML = "";
    if (!data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;opacity:.6">Sem funcionários. Clique + para adicionar.</td></tr>`;
        return;
    }

    // Semáforo dos documentos de cada um (rh.js)
    if (typeof _rhTemComContrato !== "undefined") _rhTemComContrato = "com_contrato" in data[0];
    const semaforos = await rhSemaforos(data).catch(() => ({}));

    data.forEach(f => {
        const ativo    = f.ativo !== false;
        const data_reg = f.created_at ? new Date(f.created_at).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" }) : "—";
        const temDevice = !!f.device_id;

        const tr = document.createElement("tr");
        tr.style.opacity = ativo ? "1" : ".45";
        if (!temDevice) tr.style.borderLeft = "3px solid #b58863";

        tr.innerHTML = `
            <td style="font-weight:500">
                ${semaforos[f.id] ? `<span title="${esc(semaforos[f.id].dica)}" style="margin-right:4px">${semaforos[f.id].icone}</span>` : ""}${esc(f.nome || "—")}
                ${!temDevice ? '<span style="font-size:11px;color:#b58863;margin-left:4px">⚠ sem QR</span>' : ""}
                ${f.tipo_contrato === 'temporario' ? '<span style="font-size:11px;font-weight:600;background:rgba(181,136,99,.15);color:#c8901e;padding:1px 6px;border-radius:8px;margin-left:4px">TEMP</span>' : ""}
            </td>
            <td style="font-size:12px;opacity:.7">${f.codigo || "—"}</td>
            <td>
                <span style="font-size:12px;opacity:.8">${f.categoria || "—"}</span>
            </td>
            <td>${f.valor_dia ? Number(f.valor_dia).toFixed(2) + " €" : "—"}</td>
            <td>
                <span class="badge-estado ${ativo ? "pago" : "por_pagar"}">${ativo ? "Ativo" : "Inativo"}</span>
            </td>
            <td class="acoes-td">
                <button class="btn-acao btn-hist-func" title="Histórico">📊</button>
                <button class="btn-acao btn-stock-func" title="${f.acesso_stock ? 'Revogar Stock' : 'Dar Stock'}" style="font-size:11px;color:${f.acesso_stock ? '#8fbfa0' : '#888'}">📦</button>
                <button class="btn-acao btn-edit-func" title="Editar">✏️</button>
                <button class="btn-acao btn-toggle-func" title="${ativo ? "Desativar" : "Ativar"}">${ativo ? "🔴" : "🟢"}</button>
            </td>`;

        tr.dataset.ativo = ativo ? "1" : "";
        tr.dataset.temp  = f.tipo_contrato === "temporario" ? "1" : "";
        tr.dataset.semqr = temDevice ? "" : "1";
        tr.querySelector(".btn-hist-func").onclick  = () => abrirHistoricoFuncionario(f);
        tr.querySelector(".btn-stock-func").onclick = () => toggleAcessoStock(f.id, f.nome, !!f.acesso_stock);
        tr.querySelector(".btn-edit-func").onclick  = () => abrirModalFuncionario(f);
        tr.querySelector(".btn-toggle-func").onclick= () => toggleAtivoFuncionario(f.id, f.nome, ativo);
        tbody.appendChild(tr);
    });
    filtrarFuncionarios();
}

// Pesquisa + botões de estado (Só ativos, Inativos, Temporários, Sem QR, Todos)
function filtrarFuncionarios() {
    const txt    = (document.getElementById("pesquisaFuncionarios")?.value || "").toLowerCase();
    const estado = document.querySelector("#chipsEstadoFunc .chip-estado.ativo")?.dataset.estado || "";
    document.querySelectorAll("#tabelaFuncionarios tbody tr").forEach(tr => {
        if (!("ativo" in tr.dataset)) return;   // linha "Sem funcionários"
        const d = tr.dataset;
        const passaEstado = estado === "ativos"      ? !!d.ativo
                          : estado === "inativos"    ? !d.ativo
                          : estado === "temporarios" ? !!d.temp && !!d.ativo
                          : estado === "semqr"       ? !!d.semqr && !!d.ativo
                          : true;
        tr.style.display = passaEstado && tr.innerText.toLowerCase().includes(txt) ? "" : "none";
    });
}

function abrirModalFuncionario(func = null) {
    funcEditId = func?.id || null;

    document.getElementById("modalFuncTitulo").textContent = func ? "Editar Funcionário" : "Novo Funcionário";
    document.getElementById("funcNome").value       = func?.nome || "";
    document.getElementById("funcCodigo").value     = func?.codigo || "";
    document.getElementById("funcValorDia").value   = func?.valor_dia || "";
    document.getElementById("funcAtivo").value      = func?.ativo === false ? "false" : "true";
    const tipoContEl = document.getElementById("funcTipoContrato");
    if (tipoContEl) tipoContEl.value = func?.tipo_contrato || "fixo";
    const setField = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ""; };
    setField("funcCategoria",  func?.categoria);
    setField("funcTelemovel",  func?.telemovel);
    setField("funcNif",        func?.nif);
    setField("funcIban",       func?.iban);
    setField("funcNiss",            func?.niss);
    setField("funcDataNascimento",  func?.data_nascimento);
    setField("funcNacionalidade",   func?.nacionalidade);
    setField("funcMorada",          func?.morada);
    setField("funcDataAdmissao",    func?.data_admissao);
    setField("funcDataFimContrato", func?.data_fim_contrato);
    setField("funcDataSaida",       func?.data_saida);
    setField("funcSalarioMensal",   func?.salario_mensal);
    setField("funcEmergenciaNome",  func?.emergencia_nome);
    setField("funcEmergenciaTel",   func?.emergencia_telefone);
    rhPrepararFicha(func);   // separadores Documentos, Férias e Obras (rh.js)

    // Info dispositivo — só em edição
    const deviceInfo = document.getElementById("funcDeviceInfo");
    const deviceIdEl = document.getElementById("funcDeviceId");
    const semDisp    = document.getElementById("funcSemDispositivo");
    const codGerado  = document.getElementById("funcCodigoGerado");

    if (codGerado) codGerado.style.display = "none";

    if (func?.device_id) {
        deviceInfo.style.display = "block";
        deviceIdEl.textContent   = func.device_id;
        if (semDisp) semDisp.style.display = "none";
    } else {
        deviceInfo.style.display = "none";
        // Em edição de alguém sem dispositivo, oferecer o código de inscrição.
        // Em criação (sem func) não faz sentido: ainda não há id.
        if (semDisp) semDisp.style.display = func?.id ? "block" : "none";
    }

    document.getElementById("modalFuncMsg").textContent = "";
    const _mf = document.getElementById("modalFuncionario");
    _mf.style.display = "";
    _mf.classList.remove("hidden");
}

function fecharModalFuncionario() {
    const m = document.getElementById("modalFuncionario");
    if (m) { m.style.display = "none"; m.classList.add("hidden"); }
    funcEditId = null;
}

async function guardarFuncionario() {
    const nome     = document.getElementById("funcNome").value.trim();
    const msg      = document.getElementById("modalFuncMsg");

    if (!nome) { msg.textContent = "O nome é obrigatório."; return; }

    const payload = {
        nome,
        codigo:    document.getElementById("funcCodigo").value.trim() || null,
        valor_dia: parseFloat(document.getElementById("funcValorDia").value) || null,
        ativo:     document.getElementById("funcAtivo").value === "true",
        tipo_contrato: document.getElementById("funcTipoContrato")?.value || "fixo",
        categoria: document.getElementById("funcCategoria")?.value || null,
        telemovel: document.getElementById("funcTelemovel")?.value.trim() || null,
        nif:       document.getElementById("funcNif")?.value.trim() || null,
        iban:      document.getElementById("funcIban")?.value.trim() || null,
        ...rhCamposFicha(),
    };

    if (funcEditId) {
        const { error } = await SB.from("funcionarios").update(payload).eq("id", funcEditId);
        if (error) { console.error(error); msg.textContent = "Não foi possível gravar."; return; }
    } else {
        // Novo funcionário — device_id fica vazio até o funcionário fazer o
        // cadastro no seu dispositivo via QR (é assim que o cadastro o encontra)
        const { error } = await SB.from("funcionarios").insert(payload);
        if (error) { console.error(error); msg.textContent = "Não foi possível gravar."; return; }
    }

    fecharModalFuncionario();
    await carregarFuncionarios();
}

async function toggleAtivoFuncionario(id, nome, ativoAtual) {
    const acao = ativoAtual ? "desativar" : "ativar";
    if (!confirm(`${acao.charAt(0).toUpperCase() + acao.slice(1)} "${nome}"?`)) return;

    const { error } = await SB.from("funcionarios")
        .update({ ativo: !ativoAtual })
        .eq("id", id);

    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return; }
    await carregarFuncionarios();
}


// =======================================================
// HISTÓRICO DE FUNCIONÁRIO (ficha 📊) — por mês, a partir do Registo diário
// =======================================================
// Os ids começam por fichaFunc: "histCorpo" já existe no admin.html (outra
// tabela) e o getElementById devolvia essa, por isso a ficha ficava a carregar.
// Fonte: registos_admin, o mesmo que paga os Ordenados, por isso o "Ganho"
// usa rhValorOrdenado (valor/dia × dias, ou salário mensal menos faltas).
let _histFunc = null;
let _histMes  = null;   // "AAAA-MM"
let _histDados = null;  // { presencas, faltas, calc } do mês aberto

function histLimitesMes(anoMes) {
    const [a, m] = anoMes.split("-").map(Number);
    const ultimo = new Date(a, m, 0).getDate();
    return { inicio: `${anoMes}-01`, fim: `${anoMes}-${String(ultimo).padStart(2, "0")}` };
}
function histNomeMes(anoMes) {
    const [a, m] = anoMes.split("-").map(Number);
    const s = new Date(a, m - 1, 1).toLocaleString("pt-PT", { month: "long", year: "numeric" });
    return s.charAt(0).toUpperCase() + s.slice(1);
}
function histMudarMes(delta) {
    const [a, m] = _histMes.split("-").map(Number);
    const d = new Date(a, m - 1 + delta, 1);
    carregarFichaMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
}

async function abrirHistoricoFuncionario(func) {
    _histFunc = func;
    const hoje = new Date();
    const anoMes = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;

    document.getElementById("modalHistFuncionario")?.remove();
    const div = document.createElement("div");
    div.id = "modalHistFuncionario";
    div.style.cssText = "display:flex;position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:1100;align-items:center;justify-content:center;padding:12px";
    div.innerHTML = `
      <div style="background:var(--bg-dark-panel,#3d4d55);border-radius:16px;padding:22px;width:100%;max-width:520px;max-height:88vh;overflow-y:auto;box-shadow:0 8px 40px rgba(0,0,0,.5)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
            <h3 style="font-family:var(--font-title,sans-serif);margin:0">${esc(func.nome)}</h3>
            <button id="fichaFuncFechar" aria-label="Fechar" style="background:none;border:none;font-size:20px;cursor:pointer;opacity:.6;color:inherit">×</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:16px">
            <button id="fichaFuncAnt" class="btn-icone" aria-label="Mês anterior" style="min-width:40px">◀</button>
            <input id="fichaFuncMes" type="month" value="${anoMes}" style="flex:1;min-width:0;text-align:center">
            <button id="fichaFuncSeg" class="btn-icone" aria-label="Mês seguinte" style="min-width:40px">▶</button>
        </div>
        <div id="fichaFuncCorpo"><p style="opacity:.5;font-size:13px">A carregar…</p></div>
        <button id="btnPDFFuncionario"
            style="margin-top:16px;width:100%;background:rgba(181,136,99,.12);border:1px solid rgba(181,136,99,.3);color:var(--primary,#b58863);border-radius:8px;padding:10px;font-size:13px;cursor:pointer;font-weight:600">
            📄 Exportar PDF do mês
        </button>
      </div>`;
    div.addEventListener("click", e => { if (e.target === div) div.remove(); });
    document.body.appendChild(div);

    div.querySelector("#fichaFuncFechar").onclick = () => div.remove();
    div.querySelector("#fichaFuncAnt").onclick = () => histMudarMes(-1);
    div.querySelector("#fichaFuncSeg").onclick = () => histMudarMes(1);
    div.querySelector("#fichaFuncMes").onchange = e => { if (e.target.value) carregarFichaMes(e.target.value); };
    div.querySelector("#btnPDFFuncionario").onclick = exportarPDFFuncionario;

    await carregarFichaMes(anoMes);
}

async function carregarFichaMes(anoMes) {
    _histMes = anoMes;
    const func = _histFunc;
    const corpo = document.getElementById("fichaFuncCorpo");
    if (!func || !corpo) return;
    const inpMes = document.getElementById("fichaFuncMes");
    if (inpMes) inpMes.value = anoMes;
    corpo.innerHTML = '<p style="opacity:.5;font-size:13px">A carregar…</p>';

    const { inicio, fim } = histLimitesMes(anoMes);
    const { data, error } = await SB.from("registos_admin")
        .select("data, horas, tipo, motivo, observacoes, obras(nome)")
        .eq("funcionario_id", func.id)
        .gte("data", inicio).lte("data", fim)
        .order("data");
    if (_histMes !== anoMes || _histFunc !== func) return;   // entretanto mudou de mês ou de funcionário
    if (error) {
        corpo.innerHTML = `<p style="color:#e09486;font-size:13px">Não foi possível ler o registo diário.</p>`;
        _histDados = null;
        return;
    }

    const presencas = [], faltas = [];
    (data || []).forEach(r => {
        if (r.tipo === "falta") faltas.push({ dia: r.data, motivo: r.motivo || "sem_motivo", obs: r.observacoes || "" });
        else presencas.push({ dia: r.data, horas: Number(r.horas) || 0, obra: r.obras?.nome || "Sem obra", obs: r.observacoes || "" });
    });

    const dias = new Set(presencas.map(r => r.dia)).size;
    const horas = presencas.reduce((s, r) => s + r.horas, 0);
    // Meio dia de quem tem salário: o resto do dia conta como meia falta
    const faltasPorMotivo = rhFaltasPorMotivo((data || []).map(r => ({ ...r, motivo: r.motivo || "sem_motivo" })));
    const horasDia = {};
    presencas.forEach(r => { horasDia[r.dia] = (horasDia[r.dia] || 0) + r.horas; });
    faltas.forEach(f => { if (horasDia[f.dia] > 0) f.parcial = true; });
    const calc = rhValorOrdenado(func, dias, faltasPorMotivo, rhDiasPagos(presencas));
    _histDados = { presencas, faltas, dias, horas, faltasPorMotivo, calc };

    // Por obra: um dia conta uma vez por obra, mesmo com várias linhas
    const porObra = {};
    presencas.forEach(r => {
        const o = porObra[r.obra] ||= { dias: new Set(), horas: 0 };
        o.dias.add(r.dia); o.horas += r.horas;
    });
    const obras = Object.entries(porObra).sort((a, b) => b[1].dias.size - a[1].dias.size);

    const kpi = (rot, val, cor) => `
        <div style="background:rgba(255,255,255,.05);border-radius:8px;padding:12px 6px;text-align:center">
            <div style="font-size:11px;opacity:.5;margin-bottom:4px">${rot}</div>
            <div style="font-size:20px;font-weight:600${cor ? ";color:" + cor : ""}">${val}</div>
        </div>`;
    const fmtH = h => (Math.round(h * 10) / 10).toLocaleString("pt-PT");

    corpo.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:14px">
            ${kpi("Dias", dias)}
            ${kpi("Horas", fmtH(horas) + "h")}
            ${kpi("Ganho", calc.valor ? calc.valor.toFixed(0) + "€" : "—", "var(--color-warn)")}
        </div>
        ${calc.nota ? `<div style="font-size:11px;opacity:.6;margin:-6px 0 12px">${esc(calc.nota)}</div>` : ""}

        ${func.categoria || func.salario_mensal || func.valor_dia || func.telemovel || func.nif || func.iban ? `
        <div style="background:rgba(255,255,255,.04);border-radius:8px;padding:12px 14px;margin-bottom:14px;font-size:13px">
            ${func.categoria ? `<div style="margin-bottom:4px"><span style="opacity:.5">Categoria:</span> ${esc(func.categoria)}</div>` : ""}
            ${func.salario_mensal ? `<div style="margin-bottom:4px"><span style="opacity:.5">Salário mensal:</span> ${Number(func.salario_mensal).toFixed(2)} €</div>`
              : func.valor_dia ? `<div style="margin-bottom:4px"><span style="opacity:.5">Valor/dia:</span> ${Number(func.valor_dia).toFixed(2)} €</div>` : ""}
            ${func.telemovel ? `<div style="margin-bottom:4px"><span style="opacity:.5">Telemóvel:</span> ${esc(func.telemovel)}</div>` : ""}
            ${func.nif       ? `<div style="margin-bottom:4px"><span style="opacity:.5">NIF:</span> ${esc(func.nif)}</div>` : ""}
            ${func.iban      ? `<div><span style="opacity:.5">IBAN:</span> <span style="font-family:monospace;font-size:11px">${esc(func.iban)}</span></div>` : ""}
        </div>` : ""}

        <div style="font-family:var(--font-title,sans-serif);font-size:11px;opacity:.5;margin-bottom:6px">Obras em ${esc(histNomeMes(anoMes).toLowerCase())}</div>
        ${obras.length === 0 ? '<p style="opacity:.4;font-size:13px;margin:4px 0 10px">Sem dias no registo diário neste mês.</p>' :
          obras.map(([obra, o]) =>
            `<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:13px">
                <span${obra === "Sem obra" ? ' style="color:#fb923c" title="Presenças gravadas sem obra no registo diário"' : ""}>${esc(obra)}</span>
                <span style="opacity:.6;white-space:nowrap">${o.dias.size} dia(s) · ${fmtH(o.horas)}h</span>
            </div>`).join("")}

        ${faltas.length ? `
        <div style="font-family:var(--font-title,sans-serif);font-size:11px;opacity:.5;margin:14px 0 6px">Faltas</div>
        ${Object.entries(faltasPorMotivo).map(([m, n]) =>
            `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:13px">
                <span>${MOTIVOS_FALTA_RH[m] || esc(m)}</span><span style="opacity:.6">${rhNumDias(n)} dia(s)</span>
            </div>`).join("")}` : ""}`;
}

// ---- PDF do mês aberto na ficha ----
// Antes abria uma janela e chamava window.print(): no telemóvel saía em branco
// (imprime antes de a página estar desenhada, ou o popup é bloqueado). Agora
// é um ficheiro PDF a sério, feito com o jsPDF, como os outros PDFs da app.
async function exportarPDFFuncionario() {
    const func = _histFunc, d = _histDados, anoMes = _histMes;
    if (!func || !d) { alert("Espera que o mês acabe de carregar."); return; }
    if (!d.presencas.length && !d.faltas.length) { alert("Não há registos neste mês."); return; }

    let jsPDF;
    try { ({ jsPDF } = await carregarJsPDF()); }
    catch (e) { alert("Não foi possível preparar o PDF: " + e.message); return; }

    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), M = 40;
    const fmtH = h => (Math.round(h * 10) / 10).toLocaleString("pt-PT");
    let y = 50;

    pdf.setFont("helvetica", "bold"); pdf.setFontSize(16);
    pdf.text(func.nome || "", M, y); y += 16;
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(10); pdf.setTextColor(110);
    pdf.text(`Registo diário · ${histNomeMes(anoMes)}${func.categoria ? " · " + func.categoria : ""}`, M, y); y += 24;
    pdf.setTextColor(0);

    // Caixas de totais
    const caixas = [["Dias", String(d.dias)], ["Horas", fmtH(d.horas) + " h"]];
    if (func.salario_mensal) caixas.push(["Salário mensal", Number(func.salario_mensal).toFixed(2) + " €"]);
    else if (func.valor_dia) caixas.push(["Valor/dia", Number(func.valor_dia).toFixed(2) + " €"]);
    if (d.calc.valor) caixas.push(["Total", d.calc.valor.toFixed(2) + " €"]);
    const cw = (W - 2 * M - (caixas.length - 1) * 8) / caixas.length;
    caixas.forEach(([rot, val], i) => {
        const x = M + i * (cw + 8);
        pdf.setFillColor(245, 245, 245); pdf.roundedRect(x, y, cw, 44, 4, 4, "F");
        pdf.setFontSize(8); pdf.setTextColor(120); pdf.text(rot.toUpperCase(), x + cw / 2, y + 15, { align: "center" });
        pdf.setFontSize(14); pdf.setTextColor(rot === "Total" ? 165 : 0, rot === "Total" ? 72 : 0, rot === "Total" ? 61 : 0);
        pdf.setFont("helvetica", "bold"); pdf.text(val, x + cw / 2, y + 34, { align: "center" });
        pdf.setFont("helvetica", "normal");
    });
    pdf.setTextColor(0); y += 58;
    if (d.calc.nota) { pdf.setFontSize(8); pdf.setTextColor(110); pdf.text(pdf.splitTextToSize(d.calc.nota, W - 2 * M), M, y); pdf.setTextColor(0); y += 16; }

    // Tabela dia a dia (presenças e faltas juntas, por data)
    const linhas = [
        ...d.presencas.map(r => ({ dia: r.dia, obra: r.obra, horas: fmtH(r.horas), obs: r.obs })),
        ...d.faltas.map(f => ({ dia: f.dia, obra: (f.parcial ? "Falta no resto do dia: " : "Falta: ") + (MOTIVOS_FALTA_RH[f.motivo] || f.motivo).replace(/^\S+\s/, ""), horas: "—", obs: f.obs })),
    ].sort((a, b) => a.dia.localeCompare(b.dia));

    const cols = [
        { t: "Dia",         x: M,       w: 70 },
        { t: "Obra",        x: M + 70,  w: 190 },
        { t: "Horas",       x: M + 260, w: 45 },
        { t: "Observações", x: M + 305, w: W - 2 * M - 305 },
    ];
    const cabecalho = () => {
        pdf.setFillColor(181, 136, 99); pdf.rect(M, y - 12, W - 2 * M, 18, "F");
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(8.5); pdf.setTextColor(255);
        cols.forEach(c => pdf.text(c.t.toUpperCase(), c.x + 4, y));
        pdf.setFont("helvetica", "normal"); pdf.setTextColor(0); y += 18;
    };
    cabecalho();
    pdf.setFontSize(9.5);
    linhas.forEach((l, i) => {
        const vals = [rhData(l.dia), l.obra, l.horas, l.obs || ""];
        const partidos = vals.map((v, k) => pdf.splitTextToSize(String(v), cols[k].w - 8));
        // y = linha de base do texto; a linha fica a meio do espaço entre linhas
        const alt = Math.max(...partidos.map(p => p.length)) * 11;
        if (y + alt > H - 50) { pdf.addPage(); y = 50; cabecalho(); pdf.setFontSize(9.5); }
        if (i % 2) { pdf.setFillColor(248, 248, 248); pdf.rect(M, y - 10, W - 2 * M, alt + 6, "F"); }
        partidos.forEach((txt, k) => pdf.text(txt, cols[k].x + 4, y));
        pdf.setDrawColor(230); pdf.line(M, y + alt - 4, W - M, y + alt - 4);
        y += alt + 6;
    });

    pdf.setFontSize(8); pdf.setTextColor(150);
    pdf.text(`Maia Solutions · Gerado em ${new Date().toLocaleDateString("pt-PT")}`, W / 2, H - 24, { align: "center" });
    pdf.save(`${func.nome} - ${anoMes}.pdf`);
}

async function toggleAcessoStock(id, nome, temAcesso) {
    const acao = temAcesso ? "revogar o acesso ao stock" : "dar acesso ao stock";
    if (!confirm(`${temAcesso ? "Revogar" : "Dar"} acesso ao stock a "${nome}"?`)) return;

    const { error } = await SB.from("funcionarios")
        .update({ acesso_stock: !temAcesso })
        .eq("id", id);

    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return; }
    await carregarFuncionarios();
}

// Gera o código que substitui o nome como credencial no cadastro. O nome não
// é um segredo: quem o soubesse ficava com a identidade de quem ainda não
// tinha dispositivo associado.
async function gerarCodigoInscricao() {
    if (!funcEditId) return;

    const caixa = document.getElementById("funcCodigoGerado");
    const btn   = document.getElementById("btnGerarCodigo");
    const msgEl = document.getElementById("modalFuncMsg");

    if (btn) { btn.disabled = true; btn.textContent = "A gerar…"; }

    const { data: codigo, error } = await SB.rpc("gerar_codigo_inscricao", {
        p_funcionario: funcEditId
    });

    if (btn) { btn.disabled = false; btn.textContent = "Gerar outro código"; }

    if (error || !codigo) {
        console.error(error);
        msgEl.textContent = "Não foi possível gerar o código.";
        msgEl.style.color = "#e09486";
        return;
    }

    // textContent, não innerHTML: nada aqui precisa de marcação.
    caixa.querySelector("div").textContent = codigo;
    caixa.style.display = "block";
    msgEl.textContent = "";
}

// Telemóvel novo, perdido ou com os dados do site apagados: revoga e gera o
// código num só passo, para dar logo à pessoa.
async function trocarTelemovelFuncionario() {
    if (!funcEditId) return;
    if (!confirm("Trocar o telemóvel desta pessoa?\nO antigo deixa de marcar e aparece um código para registar o novo.")) return;
    if (!(await revogarDispositivoFuncionario(true))) return;
    await gerarCodigoInscricao();
    const msgEl = document.getElementById("modalFuncMsg");
    if (document.getElementById("funcCodigoGerado").style.display !== "none") {
        msgEl.textContent = "Telemóvel antigo revogado. No novo: abrir o link da obra › Tenho um código.";
        msgEl.style.color = "#8fbfa0";
    }
}

async function revogarDispositivoFuncionario(semPerguntar) {
    if (!funcEditId) return false;
    if (semPerguntar !== true && !confirm("Revogar o dispositivo deste funcionário?\nEle terá de fazer novo cadastro.")) return false;

    const { error } = await SB.from("funcionarios")
        .update({ device_id: null })
        .eq("id", funcEditId);

    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return false; }

    document.getElementById("funcDeviceInfo").style.display = "none";
    // Aparece a caixa do código, para se poder gerar um logo a seguir.
    const _semDisp = document.getElementById("funcSemDispositivo");
    if (_semDisp) _semDisp.style.display = "block";
    const _cod = document.getElementById("funcCodigoGerado");
    if (_cod) _cod.style.display = "none";
    document.getElementById("modalFuncMsg").textContent = "Dispositivo revogado. Gere um código de inscrição para esta pessoa se registar de novo.";
    document.getElementById("modalFuncMsg").style.color = "#8fbfa0";
    await carregarFuncionarios();
    return true;
}

// =======================================================
// OBRAS — listagem, QR codes
// =======================================================
async function initObras() {
    await carregarObras();
}

// Pesquisa + "Só as ativas" (é o que abre por defeito) ou "Todas as obras"
function filtrarObras() {
    const f      = (document.getElementById("pesquisaObras")?.value || "").toLowerCase();
    const estado = document.getElementById("filtroEstadoObras")?.value || "";
    const linhas = [...document.querySelectorAll("#tabelaObras tbody tr[data-estado]")];
    linhas.forEach(tr => {
        const ok = (!estado || tr.dataset.estado === estado) && tr.innerText.toLowerCase().includes(f);
        tr.style.display = ok ? "" : "none";
    });
    const tbody = document.querySelector("#tabelaObras tbody");
    let vazio = tbody?.querySelector(".obras-sem-resultados");
    if (linhas.length && !linhas.some(tr => tr.style.display !== "none")) {
        if (!vazio && tbody) {
            vazio = document.createElement("tr");
            vazio.className = "obras-sem-resultados";
            vazio.innerHTML = `<td colspan="7" style="text-align:center;padding:20px;opacity:.6">Nenhuma obra com este filtro.</td>`;
            tbody.appendChild(vazio);
        }
    } else vazio?.remove();
}

async function carregarObras() {
    const { data, error } = await SB.from("obras").select("*").order("created_at", { ascending: false });
    const tbody = document.querySelector("#tabelaObras tbody");
    if (!tbody) return;

    if (error) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;color:#e09486">Erro: ${error.message}</td></tr>`;
        return;
    }

    // KPIs
    const total     = data?.length || 0;
    const ativas    = data?.filter(o => !o.estado || o.estado === "ativa").length || 0;
    const concluidas = data?.filter(o => o.estado === "concluida").length || 0;
    document.getElementById("obrasKpiTotal").textContent     = total;
    document.getElementById("obrasKpiAtivas").textContent    = ativas;
    document.getElementById("obrasKpiConcluidas").textContent = concluidas;
    // Botão (i): que obras entram em cada número
    const listaObras = l => l.map(o => ({ t: `${o.codigo ? o.codigo + " · " : ""}${o.nome || "—"}`, v: o.estado || "ativa" }));
    const porContas = (id, titulo, lista, nota) => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = botaoContas(titulo, [...listaObras(lista), { t: "Total", v: String(lista.length), total: true }], nota);
    };
    porContas("obrasKpiTotalContas", "Obras: total", data || [], "Todas as obras registadas, em qualquer estado.");
    porContas("obrasKpiAtivasContas", "Obras ativas", (data || []).filter(o => !o.estado || o.estado === "ativa"),
        "Obras com estado Ativa (ou sem estado). É o estado que escolhes ao editar a obra.");
    porContas("obrasKpiConcluidasContas", "Obras concluídas", (data || []).filter(o => o.estado === "concluida"),
        "Obras com estado Concluída.");

    tbody.innerHTML = "";
    if (!data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;opacity:.6">Sem obras. Use o botão + para criar uma obra.</td></tr>`;
        return;
    }

    data.forEach(o => {
        const tr = document.createElement("tr");
        const estado = o.estado || "ativa";
        tr.dataset.estado = estado;

        tr.innerHTML = `
            <td style="font-family:monospace;font-size:12px">${o.codigo || "—"}</td>
            <td style="font-weight:500">${o.nome || "—"}</td>
            <td style="font-size:12px;opacity:.7">${o.morada || "—"}</td>
            <td style="text-align:center">${o.raio || 120}</td>
            <td>
                <span class="badge-estado ${estado === "ativa" ? "pago" : "por_pagar"}">
                    ${estado.charAt(0).toUpperCase() + estado.slice(1)}
                </span>
            </td>
            <td>
                ${o.percentagem_conclusao != null ? `
                <div style="display:flex;align-items:center;gap:6px">
                    <div style="flex:1;background:rgba(255,255,255,.1);border-radius:4px;height:6px;overflow:hidden">
                        <div style="width:${Math.min(o.percentagem_conclusao,100)}%;height:100%;background:${o.percentagem_conclusao>=100?"#8fbfa0":o.percentagem_conclusao>=75?"var(--primary)":"#8a9aa6"};border-radius:4px"></div>
                    </div>
                    <span style="font-size:11px;opacity:.7;white-space:nowrap">${o.percentagem_conclusao}%</span>
                </div>
                ${o.data_conclusao_prevista ? `<div style="font-size:11px;opacity:.5;margin-top:2px;${new Date(o.data_conclusao_prevista) < new Date() && estado==="ativa" ? "color:var(--color-warn);opacity:1;font-weight:600" : ""}">📅 ${o.data_conclusao_prevista}</div>` : ""}
                ` : "<span style='opacity:.3;font-size:11px'>—</span>"}
            </td>
            <td class="acoes-td" style="white-space:nowrap">
                <button class="btn-acao btn-painel-obra" title="Ver Painel">📊</button>
                <button class="btn-acao btn-drive-obra" title="${o.drive_pastas?.pasta ? "Abrir pasta no Google Drive" : "Sem pasta no Google Drive"}" style="${o.drive_pastas?.pasta ? "" : "opacity:.3"}">📁</button>
                <button class="btn-acao btn-editar-obra" title="Editar">✏️</button>
                <button class="btn-acao btn-qr-obra" title="Ver QR">🔲</button>
                <button class="btn-acao btn-estado-obra" title="${estado === "ativa" ? "Concluir" : "Reativar"}">${estado === "ativa" ? "✅" : "🔄"}</button>
                <button class="btn-acao btn-eliminar-obra" title="Eliminar" style="opacity:.5">🗑️</button>
            </td>`;

        // Usar classes em vez de querySelector composto — evita o bug
        tr.querySelector(".btn-painel-obra").onclick   = () => abrirPainelObra(o);
        tr.querySelector(".btn-drive-obra").onclick    = () => o.drive_pastas?.pasta
            ? window.open(urlPastaDrive(o.drive_pastas.pasta), "_blank")
            : alert("Esta obra ainda não tem pasta no Google Drive. Edita a obra e cola o link da pasta.");
        tr.querySelector(".btn-editar-obra").onclick  = () => editarObra(o);
        tr.querySelector(".btn-qr-obra").onclick      = () => abrirModalQR(o);
        tr.querySelector(".btn-estado-obra").onclick  = () => toggleEstadoObra(o.id, o.nome, estado);
        tr.querySelector(".btn-eliminar-obra").onclick = () => eliminarObra(o.id, o.nome);
        tbody.appendChild(tr);
    });
    filtrarObras();
}

function abrirModalQR(obra) {
    const url = `https://alcindomaia.github.io/marcacao-ponto/app.html?obra=${obra.id}`;
    document.getElementById("modalQRTitulo").textContent = obra.nome;
    document.getElementById("qrUrlAdmin").textContent    = url;

    const canvas = document.getElementById("qrCanvasAdmin");

    new QRious({
        element: canvas,
        size:    220,
        value:   url,
        level:   "H"
    });

    const dl = document.getElementById("qrDownloadAdmin");
    dl.href     = canvas.toDataURL("image/png");
    dl.download = "QR_" + obra.nome.replace(/\s+/g, "_") + ".png";

    document.getElementById("modalQR").classList.remove("hidden");
}

function fecharModalQR() {
    document.getElementById("modalQR").classList.add("hidden");
}

// ═══════════════════════════════════════════════════════
// MODAL OBRA — tabs Detalhes + Serviços
// ═══════════════════════════════════════════════════════
function switchObraTab(tab) {
    ["detalhes","servicos"].forEach(t => {
        const btn  = document.getElementById(`obraTab-${t}`);
        const cont = document.getElementById(`obraTabContent-${t}`);
        const active = t === tab;
        if (btn) {
            btn.style.background   = active ? "rgba(181,136,99,.15)" : "none";
            btn.style.color        = active ? "var(--primary,#b58863)" : "rgba(255,255,255,.5)";
            btn.style.borderBottom = active ? "2px solid var(--primary,#b58863)" : "2px solid transparent";
        }
        if (cont) cont.style.display = active ? "block" : "none";
    });
    if (tab === "servicos") {
        devolverServicosAoModal();
        carregarServicosModal();
    }
}

// ── O separador Serviços também no painel da obra ───────────
// É o mesmo bloco da ficha (lista + novo serviço): muda-se de sítio em vez
// de haver uma segunda cópia. No painel, cada alteração redesenha também a
// tabela e os KPIs de cima.
let _servicosCasaOriginal = null;   // { pai, seguinte } dentro da ficha

function servicosNoPainel() {
    return document.getElementById("obraTabContent-servicos")?.parentElement?.id === "painelTab-servicos";
}

function levarServicosParaPainel(obra) {
    const bloco = document.getElementById("obraTabContent-servicos");
    const destino = document.getElementById("painelTab-servicos");
    if (!bloco || !destino || !obra) return;
    if (!servicosNoPainel()) {
        _servicosCasaOriginal = { pai: bloco.parentElement, seguinte: bloco.nextSibling };
        destino.appendChild(bloco);
    }
    document.getElementById("editObraId").value = obra.id;
    bloco.style.display = "block";
    carregarServicosModal();
}

function devolverServicosAoModal() {
    const bloco = document.getElementById("obraTabContent-servicos");
    if (!bloco || !servicosNoPainel() || !_servicosCasaOriginal) return;
    _servicosCasaOriginal.pai.insertBefore(bloco, _servicosCasaOriginal.seguinte);
}

// Depois de criar, mudar ou apagar um serviço
async function servicosMudaram() {
    if (servicosNoPainel() && _painelObraActual) await abrirPainelObra(_painelObraActual, "servicos");   // também relê a lista
    else await carregarServicosModal();
}


// =======================================================
// OBRAS — guardarObra
// =======================================================
async function guardarObra() {
    const id     = document.getElementById("editObraId")?.value;
    const nome   = document.getElementById("editObraNome")?.value?.trim();
    const codigo = document.getElementById("editObraCodigo")?.value?.trim();
    const morada = document.getElementById("editObraMorada")?.value?.trim();
    const estado = document.getElementById("editObraEstado")?.value || "ativa";
    const raio   = parseInt(document.getElementById("editObraRaio")?.value) || 120;
    const percent = document.getElementById("editObraPercent")?.value;
    const dataFim = document.getElementById("editObraData")?.value;

    if (!nome) { alert("O nome da obra é obrigatório."); return; }

    const gps = lerGpsDaObra();
    if (gps === false) return;

    // A coluna chama-se "morada". Até aqui gravava-se "endereco", que não
    // existe na tabela, e por isso guardar uma obra com morada dava erro.
    const payload = {
        nome, estado, raio,
        morada:                  morada || null,
        percentagem_conclusao:   percent !== "" && percent != null ? parseInt(percent) : null,
        data_conclusao_prevista: dataFim || null,
        latitude:                gps.lat,
        longitude:               gps.lon,
    };
    if (codigo) payload.codigo = codigo;

    let err;
    if (id) {
        const { error } = await SB.from("obras").update(payload).eq("id", id);
        err = error;
    } else {
        const { error } = await SB.from("obras").insert(payload);
        err = error;
    }

    if (err) { alert("Erro: " + err.message); return; }
    document.getElementById("modalEditarObra").style.display = "none";
    await carregarObras();
}

async function editarObra(obra) {
    if (!obra) {
        document.getElementById("editObraId").value      = "";
        document.getElementById("editObraNome").value    = "";
        const _mor0 = document.getElementById("editObraMorada"); if (_mor0) _mor0.value = "";
        const _rai0 = document.getElementById("editObraRaio"); if (_rai0) _rai0.value = "";
        const _est0 = document.getElementById("editObraEstado"); if (_est0) _est0.value = "ativa";
        const _cod0 = document.getElementById("editObraCodigo"); if (_cod0) _cod0.value = "";
        const _pct0 = document.getElementById("editObraPercent"); if (_pct0) _pct0.value = "";
        const _dat0 = document.getElementById("editObraData"); if (_dat0) _dat0.value = "";
        const _drv0 = document.getElementById("editObraDrive"); if (_drv0) _drv0.value = "";
        mostrarGpsDaObra(null, null);
        document.getElementById("editObraTitulo").textContent = "✏️ Nova Obra";
        devolverServicosAoModal();
        switchObraTab("detalhes");
        const _mo = document.getElementById("modalEditarObra"); _mo.style.display = "flex"; _mo.classList.remove("hidden");
        return;
    }
    document.getElementById("editObraId").value = obra.id;
    document.getElementById("editObraNome").value = obra.nome || "";
    const _morE = document.getElementById("editObraMorada"); if (_morE) _morE.value = obra.morada || "";
    const _pctE = document.getElementById("editObraPercent"); if (_pctE) _pctE.value = obra.percentagem_conclusao ?? "";
    const _datE = document.getElementById("editObraData"); if (_datE) _datE.value = obra.data_conclusao_prevista || "";
    const _drvE = document.getElementById("editObraDrive"); if (_drvE) _drvE.value = obra.drive_pastas?.pasta ? urlPastaDrive(obra.drive_pastas.pasta) : "";
    const _raiE = document.getElementById("editObraRaio"); if (_raiE) _raiE.value = obra.raio || "";
    const _estE = document.getElementById("editObraEstado"); if (_estE) _estE.value = obra.estado || "ativa";
    const _codE = document.getElementById("editObraCodigo"); if (_codE) _codE.value = obra.codigo || "";
    mostrarGpsDaObra(obra.latitude, obra.longitude);
    document.getElementById("editObraTitulo").textContent = `✏️ ${obra.nome || "Editar Obra"}`;
    devolverServicosAoModal();
    switchObraTab("detalhes");
    const _moE = document.getElementById("modalEditarObra"); _moE.style.display = "flex"; _moE.classList.remove("hidden");
}

// ── Localização GPS da obra ─────────────────────────────────
// Sem latitude e longitude, o ponto_marcar não verifica a distância e aceita
// a marcação em qualquer sítio. O painel não tinha onde as pôr: só se
// conseguiam gravar pela base de dados. O botão "Estou na obra" lê a posição
// do telemóvel de quem está no local, que é a forma mais fiável de a acertar.
function mostrarGpsDaObra(lat, lon) {
    const res = document.getElementById("editObraMoradaResultados");
    if (res) res.textContent = "";
    const elLat = document.getElementById("editObraLat");
    const elLon = document.getElementById("editObraLon");
    if (!elLat || !elLon) return;
    elLat.value = lat ?? "";
    elLon.value = lon ?? "";
    actualizarInfoGpsDaObra();
}

function actualizarInfoGpsDaObra(precisao) {
    const info = document.getElementById("editObraGpsInfo");
    if (!info) return;
    const lat = document.getElementById("editObraLat").value.trim();
    const lon = document.getElementById("editObraLon").value.trim();
    if (!lat || !lon) {
        info.textContent = "Sem localização, o ponto aceita marcações em qualquer sítio.";
        return;
    }
    const mapa = `https://www.google.com/maps?q=${encodeURIComponent(lat)},${encodeURIComponent(lon)}`;
    info.innerHTML = (precisao ? `Precisão do telemóvel: ±${Math.round(precisao)} m. ` : "") +
        `<a href="${mapa}" target="_blank" rel="noopener" style="color:var(--primary)">Ver no mapa</a>`;
}

function usarLocalizacaoActualNaObra() {
    const info = document.getElementById("editObraGpsInfo");
    if (!navigator.geolocation) { alert("Este dispositivo não dá a localização."); return; }
    info.textContent = "A obter a localização…";
    navigator.geolocation.getCurrentPosition(
        pos => {
            document.getElementById("editObraLat").value = pos.coords.latitude.toFixed(7);
            document.getElementById("editObraLon").value = pos.coords.longitude.toFixed(7);
            actualizarInfoGpsDaObra(pos.coords.accuracy);
            // Um raio mais pequeno do que o erro do GPS recusa marcações de
            // quem está mesmo dentro da obra.
            const elRaio = document.getElementById("editObraRaio");
            const minimo = Math.max(100, Math.ceil(pos.coords.accuracy * 2));
            if (elRaio && (parseInt(elRaio.value) || 0) < minimo) elRaio.value = minimo;
        },
        err => {
            info.textContent = err.code === 1
                ? "Sem autorização para usar a localização. Ativa-a nas definições do browser."
                : "Não foi possível obter a localização. Tenta outra vez ao ar livre.";
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
}

// Procura a morada no OpenStreetMap (Nominatim) e mostra até 5 sítios para
// escolher. É uma posição aproximada, por isso o raio sobe para 150 m; o
// botão "Estou na obra" continua a ser o mais exato.
let _resultadosMorada = [];

async function procurarGpsPelaMorada() {
    const caixa  = document.getElementById("editObraMoradaResultados");
    const texto  = document.getElementById("editObraMorada").value.trim();
    if (texto.length < 3) { caixa.textContent = "Escreva primeiro a morada da obra."; return; }
    caixa.textContent = "A procurar…";
    try {
        _resultadosMorada = await procurarMorada(texto);
    } catch (e) {
        console.error(e);
        caixa.textContent = "Não foi possível procurar agora. Tente daqui a pouco.";
        return;
    }
    if (!_resultadosMorada.length) {
        caixa.textContent = "Não encontrei esta morada. Experimente só a rua e a localidade.";
        return;
    }
    caixa.innerHTML = `<div style="opacity:.6;margin-bottom:2px">Escolha o sítio certo:</div>` +
        _resultadosMorada.map((r, i) =>
            `<a href="#" onclick="usarResultadoMorada(${i});return false" style="display:block;padding:4px 0;color:var(--primary)">📍 ${esc(r.nome)}</a>`
        ).join("") +
        `<div style="opacity:.45;font-size:11px;margin-top:2px">Dados © colaboradores do OpenStreetMap</div>`;
}

function usarResultadoMorada(i) {
    const r = _resultadosMorada[i];
    if (!r) return;
    document.getElementById("editObraLat").value = r.lat.toFixed(7);
    document.getElementById("editObraLon").value = r.lon.toFixed(7);
    const elRaio = document.getElementById("editObraRaio");
    if (elRaio && (parseInt(elRaio.value) || 0) < 150) elRaio.value = 150;
    document.getElementById("editObraMoradaResultados").textContent =
        "Posição aproximada pela morada. Confirme no mapa e, quando estiver na obra, use \"Estou na obra\" para a acertar.";
    actualizarInfoGpsDaObra();
}

// Devolve { lat, lon } (ambos null quando vazios) ou false se forem inválidos.
function lerGpsDaObra() {
    const elLat = document.getElementById("editObraLat");
    const elLon = document.getElementById("editObraLon");
    if (!elLat || !elLon) return { lat: undefined, lon: undefined };
    const tLat = elLat.value.trim().replace(",", ".");
    const tLon = elLon.value.trim().replace(",", ".");
    if (!tLat && !tLon) return { lat: null, lon: null };
    const lat = Number(tLat), lon = Number(tLon);
    if (!tLat || !tLon || !Number.isFinite(lat) || !Number.isFinite(lon) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        alert("A localização GPS não é válida. Preenche latitude e longitude, ou deixa as duas vazias.");
        return false;
    }
    return { lat, lon };
}

// ═══════════════════════════════════════════════════════
// SERVIÇOS DA OBRA
// ═══════════════════════════════════════════════════════
// Os serviços da obra são pacotes de trabalho entregável, agrupados por zona
// (Cozinha, WC, Fachada…). Cada pacote diz quem responde por ele, o que quer
// dizer "terminado", até quando devia estar feito e a % feita (a aprovada no
// último corte semanal, ou 100 % quando se marca ✓).
const pctPacote = s => s?.concluido ? 100 : Math.max(0, Math.min(100, Number(s?.percentagem || 0)));
// Um pacote com mais de 1/4 do valor da obra é grande demais para se medir
// numa semana: o botão "Partir" divide-o por zona.
const PACOTE_GRANDE = 0.25;

// Modelos de pacotes por tipo de obra (as fases-tipo estão em andamento.js).
// Só um ponto de partida: [zona, pacote, terminado quando…]. Os valores
// escrevem-se depois, ou vêm do serviço que se parte.
const PACOTES_TIPO = {
    remodelacao: { nome: "Remodelação", pacotes: [
        ["Geral", "Demolições e remoções", "entulho retirado e espaço limpo"],
        ["Geral", "Eletricidade (quadro e circuitos)", "quadro montado e circuitos testados"],
        ["Geral", "Canalização e esgotos", "redes testadas sem fugas"],
        ["Geral", "Paredes e tetos (pladur/estuque)", "superfícies prontas para pintar"],
        ["Cozinha", "Revestimentos", "azulejo e pavimento assentes e betumados"],
        ["Cozinha", "Móveis e equipamentos", "móveis montados e equipamentos a funcionar"],
        ["Casa de banho", "Revestimentos", "azulejo e pavimento assentes e betumados"],
        ["Casa de banho", "Loiças e torneiras", "loiças e torneiras montadas, sem fugas"],
        ["Geral", "Pavimentos", "pavimento assente com rodapés"],
        ["Geral", "Carpintarias e portas", "portas a abrir e fechar, ferragens montadas"],
        ["Geral", "Pinturas", "duas demãos, sem manchas"],
        ["Geral", "Limpeza e entrega", "obra limpa e visita final com o cliente"]] },
    alvenaria: { nome: "Construção nova (alvenaria)", pacotes: [
        ["Exterior", "Estaleiro e implantação", "estaleiro montado e obra implantada"],
        ["Estrutura", "Fundações", "sapatas e lintéis betonados"],
        ["Estrutura", "Pilares, vigas e lajes", "lajes betonadas e descofradas"],
        ["Estrutura", "Alvenarias", "paredes levantadas até à cobertura"],
        ["Cobertura", "Cobertura e impermeabilização", "telhado fechado e sem infiltrações"],
        ["Interior", "Redes (águas, esgotos, eletricidade)", "redes embutidas e testadas"],
        ["Exterior", "Caixilharia", "janelas e portas exteriores montadas"],
        ["Exterior", "Isolamento e capoto", "capoto com acabamento final"],
        ["Interior", "Rebocos e estuques", "paredes prontas para pintar"],
        ["Interior", "Revestimentos e pavimentos", "pavimentos e azulejos assentes"],
        ["Interior", "Carpintarias e loiças", "portas, cozinha e loiças montadas"],
        ["Interior", "Pinturas", "duas demãos interior e exterior"],
        ["Exterior", "Arranjos exteriores e limpeza final", "exterior arrumado e obra limpa"]] },
    steelframe: { nome: "Steel frame", pacotes: [
        ["Estrutura", "Fundações / laje", "laje betonada e nivelada"],
        ["Estrutura", "Estrutura LSF", "estrutura montada e aparafusada"],
        ["Cobertura", "Cobertura", "cobertura fechada e sem infiltrações"],
        ["Exterior", "Fechamento exterior (OSB e membrana)", "OSB e membrana aplicados em todas as faces"],
        ["Exterior", "Caixilharia", "janelas e portas exteriores montadas"],
        ["Interior", "Redes (águas, esgotos, eletricidade)", "redes passadas e testadas"],
        ["Interior", "Isolamento e placas interiores", "lã e gesso cartonado fechados"],
        ["Exterior", "Capoto / revestimento exterior", "acabamento final aplicado"],
        ["Interior", "Acabamentos interiores", "pavimentos, azulejos e carpintarias montados"],
        ["Interior", "Pinturas", "duas demãos, sem manchas"],
        ["Geral", "Limpeza e entrega", "obra limpa e visita final com o cliente"]] },
};

// Obra sem pacotes: criar os do modelo de uma vez (sem valores)
async function criarPacotesTipo(tipo) {
    const obraId = document.getElementById("editObraId").value;
    const t = PACOTES_TIPO[tipo];
    if (!obraId || !t) return;
    if (!confirm(`Criar ${t.pacotes.length} pacotes de "${t.nome}"? Depois apagas os que não se aplicam e pões os valores.`)) return;
    const { error } = await SB.from("obra_servicos").insert(t.pacotes.map(([zona, nome, criterio_fim], i) =>
        ({ obra_id: obraId, zona, nome, criterio_fim, ordem: i + 1 })));
    if (error) { console.error(error); alert("Não foi possível criar os pacotes: " + error.message
        + (/column/.test(error.message) ? "\n\nFalta correr o ficheiro novidades_novembro.sql no Supabase." : "")); return; }
    await servicosMudaram();
}

// No ✂️ Partir: enche as linhas com os pacotes do modelo (valores em branco)
function partirComModelo(id, tipo) {
    const t = PACOTES_TIPO[tipo], cont = document.getElementById("partirLinhas-" + id);
    if (!t || !cont) return;
    cont.innerHTML = "";
    t.pacotes.forEach(([zona, nome]) => partirLinha(id, zona, nome, ""));
}

// Avanço da obra: a % de cada pacote pesada pelo seu valor. Sem valores,
// conta cada pacote por igual.
// Previsão do custo e da margem no fim (ideia da Atelier Metric, 05/12/2026):
// se gastámos X para fazer P % do trabalho, ao ritmo de agora o fim custa
// X ÷ P. Abaixo de 10 % feito é cedo demais para prever, e sem custos não há
// ritmo. Engana quando o material é comprado todo no início (prevê a mais).
function previsaoNoFim(valor, custo, pct) {
    const v = Number(valor) || 0, c = Number(custo) || 0, p = Number(pct) || 0;
    if (!(v > 0)) return { motivo: "sem valor" };
    if (!(c > 0)) return { motivo: "sem custos lançados" };
    if (p < 10)   return { motivo: "cedo demais (menos de 10 % feito)" };
    const custoFim = p >= 100 ? c : c / (p / 100);
    const r2 = x => Math.round(x * 100) / 100;
    return { custoFim: r2(custoFim), margemFim: r2(v - custoFim), margemPct: Math.round((v - custoFim) / v * 1000) / 10, falta: r2(Math.max(custoFim - c, 0)) };
}

function avancoDosPacotes(servicos) {
    const l = servicos || [];
    if (!l.length) return null;
    const tot = l.reduce((t, s) => t + Number(s.valor_orcamento || 0), 0);
    if (tot > 0) return Math.round(l.reduce((t, s) => t + Number(s.valor_orcamento || 0) * pctPacote(s), 0) / tot);
    return Math.round(l.reduce((t, s) => t + pctPacote(s), 0) / l.length);
}

// O que falta definir num pacote (aparece como aviso na linha)
function avisosPacote(s, totalObra) {
    if (s.concluido) return [];
    const a = [];
    if (!s.responsavel_funcionario_id && !s.responsavel_externo) a.push("sem responsável");
    if (!s.criterio_fim) a.push('sem "terminado quando"');
    if (s.data_fim_prevista && s.data_fim_prevista < hojeISO()) a.push("atrasado");
    if (totalObra > 0 && Number(s.valor_orcamento || 0) > totalObra * PACOTE_GRANDE) a.push("grande demais: parte-o");
    return a;
}

function hojeISO() {
    return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
}

let _funcsPacote = null;   // funcionários ativos para "quem responde"
async function funcionariosParaPacotes() {
    if (!_funcsPacote) {
        const { data, error } = await SB.from("funcionarios").select("id, nome").eq("ativo", true).order("nome");
        if (error) { console.error(error); return []; }
        _funcsPacote = data || [];
    }
    return _funcsPacote;
}
function nomeResponsavel(s) {
    if (s.responsavel_funcionario_id) return (_funcsPacote || []).find(f => f.id === s.responsavel_funcionario_id)?.nome || "funcionário";
    return s.responsavel_externo || "";
}

async function carregarServicosModal() {
    const obraId = document.getElementById("editObraId").value;
    if (!obraId) {
        document.getElementById("listaServicos").innerHTML =
            `<div style="opacity:.4;font-size:13px;text-align:center;padding:16px">Guarda a obra primeiro para adicionar serviços.</div>`;
        return;
    }
    const [servRes, , cortesRes] = await Promise.all([
        SB.from("obra_servicos").select("*").eq("obra_id", obraId)
            .order("zona", { nullsFirst: false }).order("ordem").order("created_at")
            // Sem o SQL novo não há coluna zona: lê pela ordem antiga
            .then(r => r.error ? SB.from("obra_servicos").select("*").eq("obra_id", obraId).order("ordem").order("created_at") : r),
        funcionariosParaPacotes(),
        SB.from("cortes_semanais").select("id, semana, estado, notas, created_at, atualizado_em, funcionarios(nome), corte_linhas(obra_servico_id, percentagem_antes, percentagem)")
            .eq("obra_id", obraId).eq("estado", "pendente").order("semana", { ascending: false }).limit(1),
    ]);
    const data = servRes.data;

    // Buscar horas e materiais em paralelo
    const ids = (data||[]).map(s=>s.id);
    const [regRes, movRes] = ids.length ? await Promise.all([
        SB.from("registo_servicos").select("obra_servico_id, horas").in("obra_servico_id", ids),
        SB.from("movimento_servicos").select("obra_servico_id, valor, movimentos_financeiros(tipo, ativo)").in("obra_servico_id", ids),
    ]) : [{data:[]},{data:[]}];

    // As entradas ligadas a um serviço são o que o cliente pagou, não material
    const horasP = {}, matP = {}, recP = {};
    (regRes.data||[]).forEach(r => horasP[r.obra_servico_id] = (horasP[r.obra_servico_id]||0)+Number(r.horas||0));
    (movRes.data||[]).forEach(r => {
        const m = r.movimentos_financeiros;
        if (m?.ativo === false) return;
        const alvo = m?.tipo === "entrada" ? recP : matP;
        alvo[r.obra_servico_id] = (alvo[r.obra_servico_id]||0) + Number(r.valor||0);
    });

    const lista = document.getElementById("listaServicos");
    if (!data?.length) {
        lista.innerHTML = `<div style="opacity:.6;font-size:13px;text-align:center;padding:12px 8px">Sem pacotes. Começa pelo modelo do tipo de obra, ou adiciona um a um aqui em baixo.</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-bottom:6px">
                ${Object.entries(PACOTES_TIPO).map(([k, t]) => `<button class="btn-secondary" style="font-size:12px" onclick="criarPacotesTipo('${k}')">${esc(t.nome)}</button>`).join("")}
            </div>`;
        return;
    }
    _servicosModal = Object.fromEntries(data.map(s => [s.id, s]));
    const totalObra = data.reduce((t, s) => t + Number(s.valor_orcamento || 0), 0);

    // Corte semanal à espera de aprovação (a tabela pode ainda não existir
    // se o SQL não foi corrido: aí não aparece nada)
    const corte = cortesRes?.error ? null : cortesRes?.data?.[0];
    const htmlCorte = corte ? htmlCortePendente(corte, _servicosModal) : "";

    const linha = s => {
        const mR  = matP[s.id]||0;
        const vS  = Number(s.valor_orcamento||0);
        const pct = pctPacote(s);
        const resp = nomeResponsavel(s);
        const av = avisosPacote(s, totalObra);
        const det = [
            `💶 ${vS ? vS.toFixed(0)+"€ valor" : "sem valor"}`,
            `🧱 ${mR.toFixed(0)}€ custos ligados`,
            recP[s.id] ? `💰 ${Number(recP[s.id]).toFixed(0)}€ recebido` : "",
            resp ? `👷 ${esc(resp)}` : "",
            s.data_fim_prevista ? `📅 até ${esc(s.data_fim_prevista.split("-").reverse().join("/"))}` : "",
        ].filter(Boolean);
        return `<div id="servRow-${esc(s.id)}" style="background:rgba(255,255,255,.04);border-radius:8px;padding:12px 14px;display:flex;align-items:center;gap:10px;border:1px solid ${s.concluido?"rgba(143,191,160,.2)":"rgba(255,255,255,.06)"}">
            <div style="flex:1;min-width:0">
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap">
                    <span style="font-size:13px;font-weight:600">${esc(s.nome)}</span>
                    ${s.extra?`<span style="font-size:11px;background:rgba(251,146,60,.15);color:#fb923c;padding:1px 6px;border-radius:10px">Extra</span>`:""}
                    ${s.concluido?`<span style="font-size:11px;background:rgba(143,191,160,.15);color:#8fbfa0;padding:1px 6px;border-radius:10px">✓ Concluído</span>`
                                 :`<span style="font-size:11px;background:rgba(181,136,99,.15);color:var(--primary,#b58863);padding:1px 6px;border-radius:10px">${pct.toFixed(0)}% feito</span>`}
                </div>
                <div style="display:flex;gap:4px 14px;font-size:11px;opacity:.6;flex-wrap:wrap">${det.map(d => `<span>${d}</span>`).join("")}</div>
                ${s.criterio_fim ? `<div style="font-size:11px;opacity:.6;margin-top:4px">Terminado quando: ${esc(s.criterio_fim)}</div>` : ""}
                ${av.length ? `<div style="font-size:11px;color:#fb923c;margin-top:4px">⚠ ${esc(av.join(" · "))}</div>` : ""}
                <div style="margin-top:6px;background:rgba(255,255,255,.1);border-radius:3px;height:3px"><div style="width:${pct}%;height:100%;background:${s.concluido ? "#8fbfa0" : "var(--primary,#b58863)"};border-radius:3px"></div></div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
                <button onclick="editarServico('${esc(s.id)}')" style="background:rgba(255,255,255,.07);border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px" title="Editar o pacote">✏️</button>
                ${!s.concluido ? `<button onclick="partirServico('${esc(s.id)}')" style="background:rgba(255,255,255,.07);border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:12px" title="Partir em pacotes por zona">✂️</button>` : ""}
                <button onclick="toggleServicoConcluido('${esc(s.id)}',${s.concluido ? "true" : "false"})" style="background:${s.concluido?"rgba(143,191,160,.15)":"rgba(255,255,255,.07)"};border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px" title="${s.concluido?"Reabrir":"Concluir"}">${s.concluido?"↩":"✓"}</button>
                <button data-servico-id="${esc(s.id)}" data-servico-nome="${esc(s.nome)}" class="btn-elim-servico" style="background:rgba(224,148,134,.1);border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px;opacity:.6">🗑</button>
            </div>
        </div>`;
    };

    // Agrupar por zona (sem zona fica no fim)
    const zonas = [];
    data.forEach(s => {
        const z = (s.zona || "").trim();
        let g = zonas.find(x => x.zona === z);
        if (!g) zonas.push(g = { zona: z, itens: [] });
        g.itens.push(s);
    });
    zonas.sort((a, b) => (a.zona === "") - (b.zona === ""));
    const avanco = avancoDosPacotes(data);
    lista.innerHTML = datalistZonas() + htmlCorte
        + `<div style="font-size:12px;opacity:.7;margin-bottom:2px">Avanço da obra: <b>${avanco}%</b> (a % de cada pacote, pesada pelo valor)</div>`
        + zonas.map(g => {
            const vz = g.itens.reduce((t, s) => t + Number(s.valor_orcamento || 0), 0);
            const titulo = g.zona || (zonas.length > 1 ? "Sem zona" : "");
            return (titulo ? `<div style="font-size:11px;opacity:.55;margin:8px 0 2px;display:flex;justify-content:space-between;gap:8px">
                    <span>${esc(titulo)}</span><span>${avancoDosPacotes(g.itens)}% · ${vz ? vz.toFixed(0) + " €" : ""}</span></div>` : "")
                + g.itens.map(linha).join("");
        }).join("");

    // O nome do serviço ia interpolado dentro do onclick; agora vem do dataset.
    lista.querySelectorAll(".btn-elim-servico").forEach(b => {
        b.addEventListener("click", () => eliminarServico(b.dataset.servicoId, b.dataset.servicoNome));
    });
}

async function adicionarServico() {
    const obraId = document.getElementById("editObraId").value;
    if (!obraId) { alert("Guarda a obra primeiro."); return; }
    const nome = document.getElementById("novoServNome").value.trim();
    if (!nome) { alert("Nome do serviço obrigatório."); return; }
    const horas = parseFloat(document.getElementById("novoServHoras").value) || null;
    const valor = parseFloat(document.getElementById("novoServValor").value) || null;
    const extra = document.getElementById("novoServExtra").checked;
    const zona  = document.getElementById("novoServZona")?.value.trim() || null;
    const novo = { obra_id: obraId, nome, horas_orcamento: horas, valor_orcamento: valor, extra };
    if (zona) novo.zona = zona;
    const { error } = await SB.from("obra_servicos").insert(novo);
    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return; }
    document.getElementById("novoServNome").value  = "";
    document.getElementById("novoServHoras").value = "";
    document.getElementById("novoServValor").value = "";
    document.getElementById("novoServExtra").checked = false;
    await servicosMudaram();
}

// Zonas já usadas na obra, para sugerir ao escrever
function datalistZonas() {
    const zs = [...new Set(Object.values(_servicosModal).map(s => (s.zona || "").trim()).filter(Boolean))];
    return `<datalist id="zonasObra">${zs.map(z => `<option value="${esc(z)}">`).join("")}</datalist>`;
}

// Editar o pacote, ali mesmo na lista
let _servicosModal = {};
function editarServico(id) {
    const s = _servicosModal[id], row = document.getElementById("servRow-" + id);
    if (!s || !row) return;
    const funcs = _funcsPacote || [];
    const respVal = s.responsavel_funcionario_id ? "f:" + s.responsavel_funcionario_id : s.responsavel_externo ? "x" : "";
    row.innerHTML = `<div style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:end">
            <label style="font-size:11px;opacity:.7">Zona<input id="servEdZona-${id}" list="zonasObra" value="${esc(s.zona || "")}" placeholder="Ex.: Cozinha, WC, Fachada"></label>
            <label style="font-size:11px;opacity:.7">Pacote<input id="servEdNome-${id}" value="${esc(s.nome)}"></label>
            <label style="font-size:11px;opacity:.7">Valor sem IVA (€)<input id="servEdValor-${id}" type="number" step="0.01" min="0" value="${s.valor_orcamento ?? ""}"></label>
            <label style="font-size:11px;opacity:.7">% feito<input id="servEdPct-${id}" type="number" step="1" min="0" max="100" value="${pctPacote(s)}"></label>
            <label style="font-size:11px;opacity:.7">Quem responde
                <select id="servEdResp-${id}" onchange="document.getElementById('servEdExt-${id}').style.display=this.value==='x'?'':'none'">
                    <option value="">—</option>
                    ${funcs.map(f => `<option value="f:${esc(f.id)}"${respVal === "f:" + f.id ? " selected" : ""}>${esc(f.nome)}</option>`).join("")}
                    <option value="x"${respVal === "x" ? " selected" : ""}>Subempreiteiro / outro…</option>
                </select>
                <input id="servEdExt-${id}" value="${esc(s.responsavel_externo || "")}" placeholder="Nome do subempreiteiro" style="margin-top:4px;${respVal === "x" ? "" : "display:none"}">
            </label>
            <label style="font-size:11px;opacity:.7">Terminar até<input id="servEdData-${id}" type="date" value="${esc(s.data_fim_prevista || "")}"></label>
            ${"fase_id" in s ? `<label style="font-size:11px;opacity:.7;grid-column:1/-1">Fase da obra (aba Andamento)
                <select id="servEdFase-${id}"><option value="">— sem fase —</option></select></label>` : ""}
            <label style="font-size:11px;opacity:.7;grid-column:1/-1">Terminado quando…<input id="servEdCrit-${id}" value="${esc(s.criterio_fim || "")}" placeholder="Ex.: tomadas e interruptores ligados e testados"></label>
            <label style="font-size:12px;display:flex;gap:6px;align-items:center"><input id="servEdExtra-${id}" type="checkbox" style="width:auto"${s.extra ? " checked" : ""}> Extra</label>
            <div style="display:flex;gap:6px;justify-content:flex-end">
                <button class="btn-primary" style="padding:4px 12px;font-size:12px" onclick="gravarServico('${esc(id)}')">Gravar</button>
                <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="carregarServicosModal()">Cancelar</button>
            </div>
        </div>`;
    document.getElementById("servEdZona-" + id).focus();
    if ("fase_id" in s) preencherFasesDoPacote(id, s);
}

// As fases vêm da aba Andamento; o pacote fica ligado a uma delas
async function preencherFasesDoPacote(id, s) {
    const { data } = await SB.from("obra_fases").select("id, nome").eq("obra_id", s.obra_id).order("ordem");
    const sel = document.getElementById("servEdFase-" + id);
    if (!sel) return;
    sel.innerHTML = `<option value="">— sem fase —</option>` + (data || []).map(f =>
        `<option value="${esc(f.id)}"${f.id === s.fase_id ? " selected" : ""}>${esc(f.nome)}</option>`).join("");
    sel.dataset.pronto = "1";
}

async function gravarServico(id) {
    const $ = k => document.getElementById(k + id);
    const nome = $("servEdNome-").value.trim();
    if (!nome) { alert("Nome do pacote obrigatório."); return; }
    const v = $("servEdValor-").value;
    const valor = v === "" ? null : Math.round(parseFloat(v) * 100) / 100;
    if (valor !== null && !(valor >= 0)) { alert("Valor inválido."); return; }
    const pct = Math.round(Number($("servEdPct-").value || 0));
    if (!(pct >= 0 && pct <= 100)) { alert("A % feita tem de estar entre 0 e 100."); return; }
    const resp = $("servEdResp-").value;
    const antes = _servicosModal[id] || {};
    const concluido = pct >= 100;
    const upd = {
        nome, valor_orcamento: valor, extra: $("servEdExtra-").checked,
        zona: $("servEdZona-").value.trim() || null,
        responsavel_funcionario_id: resp.startsWith("f:") ? resp.slice(2) : null,
        responsavel_externo: resp === "x" ? ($("servEdExt-").value.trim() || null) : null,
        criterio_fim: $("servEdCrit-").value.trim() || null,
        data_fim_prevista: $("servEdData-").value || null,
        percentagem: pct, concluido,
        concluido_em: concluido ? (antes.concluido_em || hojeISO()) : null,
    };
    // Só mexe na fase se a lista de fases chegou a carregar
    const selFase = $("servEdFase-");
    if (selFase?.dataset.pronto) upd.fase_id = selFase.value || null;
    const { error } = await SB.from("obra_servicos").update(upd).eq("id", id);
    if (error) { console.error(error); alert("Não foi possível gravar o pacote: " + error.message
        + (/column/.test(error.message) ? "\n\nFalta correr o ficheiro novidades_novembro.sql no Supabase." : "")); return; }
    await servicosMudaram();
}

// ✂️ Partir: um serviço passa a vários pacotes por zona. O primeiro pacote é
// o próprio serviço (mantém as horas, faturas e autos já ligados); os outros
// são novos. A soma dos valores tem de dar o valor do serviço.
function partirServico(id) {
    const s = _servicosModal[id], row = document.getElementById("servRow-" + id);
    if (!s || !row) return;
    const v = Number(s.valor_orcamento || 0);
    row.innerHTML = `<div style="flex:1">
        <div style="font-size:12px;margin-bottom:6px"><b>Partir "${esc(s.nome)}"</b> em pacotes que se consigam medir numa semana.
            ${v ? `A soma tem de dar <b>${v.toFixed(2)} €</b>.` : ""}</div>
        <div id="partirLinhas-${esc(id)}" style="display:flex;flex-direction:column;gap:6px"></div>
        <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;flex-wrap:wrap">
            <span style="display:flex;gap:6px;flex-wrap:wrap">
                <button class="btn-secondary" style="padding:4px 10px;font-size:12px" onclick="partirLinha('${esc(id)}')">+ Pacote</button>
                <select style="width:auto;font-size:12px;padding:4px 8px" onchange="if(this.value)partirComModelo('${esc(id)}', this.value)">
                    <option value="">Usar o modelo de…</option>
                    ${Object.entries(PACOTES_TIPO).map(([k, t]) => `<option value="${k}">${esc(t.nome)}</option>`).join("")}
                </select>
            </span>
            <span id="partirSoma-${esc(id)}" style="font-size:12px;opacity:.75"></span>
            <span style="display:flex;gap:6px">
                <button class="btn-primary" style="padding:4px 12px;font-size:12px" onclick="gravarPartir('${esc(id)}')">Partir</button>
                <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="carregarServicosModal()">Cancelar</button>
            </span>
        </div>
    </div>`;
    partirLinha(id, s.zona || "", s.nome, v || "");
    partirLinha(id);
}

function partirLinha(id, zona = "", nome = "", valor = "") {
    const cont = document.getElementById("partirLinhas-" + id);
    if (!cont) return;
    const d = document.createElement("div");
    d.className = "partir-linha";
    d.style.cssText = "display:grid;grid-template-columns:1fr 1.4fr 100px;gap:6px";
    d.innerHTML = `<input class="p-zona" list="zonasObra" placeholder="Zona" value="${esc(zona)}">
        <input class="p-nome" placeholder="Pacote (ex.: Tomadas e luz)" value="${esc(nome)}">
        <input class="p-valor" type="number" step="0.01" min="0" placeholder="€" value="${esc(valor)}">`;
    d.querySelector(".p-valor").addEventListener("input", () => partirSoma(id));
    cont.appendChild(d);
    partirSoma(id);
}

function partirSoma(id) {
    const s = _servicosModal[id], el = document.getElementById("partirSoma-" + id);
    if (!s || !el) return;
    const soma = [...document.querySelectorAll(`#partirLinhas-${CSS.escape(id)} .p-valor`)].reduce((t, i) => t + (Number(i.value) || 0), 0);
    const v = Number(s.valor_orcamento || 0);
    const dif = Math.round((v - soma) * 100) / 100;
    el.textContent = v ? (dif === 0 ? "✓ Soma certa" : dif > 0 ? `Faltam ${dif.toFixed(2)} €` : `Sobram ${(-dif).toFixed(2)} €`) : `Soma: ${soma.toFixed(2)} €`;
    el.style.color = v && dif !== 0 ? "#fb923c" : "";
}

// Evita que um duplo clique em "Partir" crie os pacotes novos duas vezes
const _partirEmCurso = new Set();
async function gravarPartir(id) {
    if (_partirEmCurso.has(id)) return;
    _partirEmCurso.add(id);
    try { await _gravarPartir(id); } finally { _partirEmCurso.delete(id); }
}

async function _gravarPartir(id) {
    const s = _servicosModal[id];
    if (!s) return;
    const linhas = [...document.querySelectorAll(`#partirLinhas-${CSS.escape(id)} .partir-linha`)].map(d => ({
        zona: d.querySelector(".p-zona").value.trim() || null,
        nome: d.querySelector(".p-nome").value.trim(),
        valor: d.querySelector(".p-valor").value === "" ? null : Math.round(Number(d.querySelector(".p-valor").value) * 100) / 100,
    })).filter(l => l.nome || l.valor);
    if (linhas.length < 2) { alert("Escreve pelo menos dois pacotes."); return; }
    if (linhas.some(l => !l.nome)) { alert("Cada pacote precisa de um nome."); return; }
    if (linhas.some(l => l.valor !== null && !(l.valor >= 0))) { alert("Há um valor inválido."); return; }
    const v = Number(s.valor_orcamento || 0);
    const soma = linhas.reduce((t, l) => t + (l.valor || 0), 0);
    if (v && Math.abs(soma - v) > 0.009) {
        alert(`A soma dos pacotes (${soma.toFixed(2)} €) tem de dar o valor do serviço (${v.toFixed(2)} €).`);
        return;
    }
    const [primeiro, ...resto] = linhas;
    const { error: e1 } = await SB.from("obra_servicos")
        .update({ nome: primeiro.nome, zona: primeiro.zona, valor_orcamento: primeiro.valor }).eq("id", s.id);
    if (e1) { console.error(e1); alert("Não foi possível partir o serviço: " + e1.message); return; }
    const ordemBase = Math.max(0, ...Object.values(_servicosModal).map(x => x.ordem || 0));
    const { error: e2 } = await SB.from("obra_servicos").insert(resto.map((l, i) => ({
        obra_id: s.obra_id, orcamento_id: s.orcamento_id, extra: s.extra,
        nome: l.nome, zona: l.zona, valor_orcamento: l.valor,
        percentagem: s.percentagem || 0, ordem: ordemBase + i + 1,
        // Ficam na mesma fase do serviço partido (só se a coluna existir)
        ...("fase_id" in s ? { fase_id: s.fase_id } : {}),
    })));
    if (e2) {
        console.error(e2);
        // Repõe o serviço como estava, para o valor da obra não ficar a menos
        await SB.from("obra_servicos").update({ nome: s.nome, zona: s.zona, valor_orcamento: s.valor_orcamento }).eq("id", s.id);
        alert("Não foi possível criar os pacotes novos; o serviço ficou como estava.\n" + e2.message);
        return;
    }
    await servicosMudaram();
}

async function toggleServicoConcluido(id, concluido) {
    const s = _servicosModal[id] || {};
    const upd = concluido
        ? { concluido: false, concluido_em: null, percentagem: Math.min(Number(s.percentagem || 0), 99) }
        : { concluido: true, concluido_em: hojeISO(), percentagem: 100 };
    let { error } = await SB.from("obra_servicos").update(upd).eq("id", id);
    // Sem o SQL novo as colunas ainda não existem: grava só o concluído
    if (error) ({ error } = await SB.from("obra_servicos").update({ concluido: !concluido }).eq("id", id));
    if (error) { console.error(error); alert("Não foi possível gravar."); return; }
    await servicosMudaram();
}

async function eliminarServico(id, nome) {
    if (!confirm(`Eliminar serviço "${nome}"?\nAs imputações associadas também serão removidas.`)) return;
    await SB.from("obra_servicos").delete().eq("id", id);
    await servicosMudaram();
}

// =======================================================
// CORTE SEMANAL
// No telemóvel, quem está na obra marca a % de cada pacote (app.html). O
// corte fica pendente até ser aprovado aqui; só então as % mudam e o
// cliente as vê.
// =======================================================
function htmlCortePendente(c, servicos) {
    const semana = c.semana ? c.semana.split("-").reverse().join("/") : "";
    const linhas = (c.corte_linhas || []).map(l => {
        const s = servicos[l.obra_servico_id];
        const sobe = Number(l.percentagem) - Number(l.percentagem_antes);
        return `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:2px 0">
            <span>${esc([s?.zona, s?.nome || "pacote apagado"].filter(Boolean).join(" · "))}</span>
            <span style="white-space:nowrap">${Number(l.percentagem_antes).toFixed(0)}% → <b>${Number(l.percentagem).toFixed(0)}%</b>${sobe < 0 ? ' <span style="color:#e09486">(desce)</span>' : ""}</span>
        </div>`;
    }).join("");
    return `<div style="background:rgba(181,136,99,.12);border:1px solid rgba(181,136,99,.35);border-radius:8px;padding:12px 14px;margin-bottom:6px">
        <div style="font-weight:600;font-size:13px;margin-bottom:4px">📏 Corte da semana de ${esc(semana)} por aprovar</div>
        <div style="font-size:11px;opacity:.7;margin-bottom:6px">Medido por ${esc(c.funcionarios?.nome || "—")}. Só depois de aprovares é que as % mudam e o cliente as vê.</div>
        ${linhas}
        ${c.notas ? `<div style="font-size:12px;opacity:.8;margin-top:6px;white-space:pre-wrap">"${esc(c.notas)}"</div>` : ""}
        <div style="display:flex;gap:6px;margin-top:8px;justify-content:flex-end">
            <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="rejeitarCorte('${esc(c.id)}')">Rejeitar</button>
            <button class="btn-primary" style="padding:4px 12px;font-size:12px" onclick="aprovarCorte('${esc(c.id)}')">Aprovar</button>
        </div>
    </div>`;
}

async function aprovarCorte(id, depois = servicosMudaram) {
    const { error } = await SB.rpc("corte_aprovar", { p_corte_id: id });
    if (error) { console.error(error); alert("Não foi possível aprovar o corte: " + error.message); return false; }
    await depois();
    if (typeof listaMudou === "function") listaMudou();
    return true;
}

async function rejeitarCorte(id, depois = servicosMudaram) {
    if (!confirm("Rejeitar este corte? As % ficam como estavam e quem mediu pode voltar a enviar esta semana.")) return false;
    const { error } = await SB.from("cortes_semanais").update({ estado: "rejeitado", tratado_em: new Date().toISOString() }).eq("id", id);
    if (error) { console.error(error); alert("Não foi possível rejeitar o corte."); return false; }
    await depois();
    if (typeof listaMudou === "function") listaMudou();
    return true;
}

// ═══════════════════════════════════════════════════════
// PAINEL DE OBRA — orçamentado vs real
// ═══════════════════════════════════════════════════════
async function abrirPainelObra(obra, tabInicial = "resumo") {
    const modal = document.getElementById("modalPainelObra");
    _painelObraActual = obra;   // os separadores (resumo, financeiro, ponto,
                                // stock) leem a obra daqui
    guardarSitio({ obra: obra.id, painelTab: tabInicial });
    document.getElementById("painelObraNome").textContent = obra.nome;

    // Meta: data prevista + estado
    const metaEl = document.getElementById("painelObraMeta");
    const estadoBadge = obra.estado === "concluida"
        ? `<span style="background:rgba(143,191,160,.15);color:#8fbfa0;padding:2px 10px;border-radius:10px;font-size:11px;font-weight:600">✓ Concluída</span>`
        : `<span style="background:rgba(181,136,99,.12);color:var(--primary,#b58863);padding:2px 10px;border-radius:10px;font-size:11px;font-weight:600">Em curso</span>`;
    metaEl.innerHTML = `${estadoBadge}${obra.data_conclusao_prevista
        ? `<span style="color:rgba(255,255,255,.35)">📅 ${obra.data_conclusao_prevista}</span>` : ""}`;

    // Estado vazio enquanto carrega
    document.getElementById("painelObraKpis").innerHTML = "";
    document.getElementById("painelServicosTbody").innerHTML =
        `<div style="padding:40px;text-align:center;color:rgba(255,255,255,.25);font-size:13px">A carregar…</div>`;
    modal.style.display = "flex";

    const { data: servicos } = await SB.from("obra_servicos").select("*").eq("obra_id", obra.id).order("ordem").order("created_at");
    const ids = (servicos||[]).map(s=>s.id);

    if (!ids.length) {
        // Estado vazio elegante
        document.getElementById("painelObraKpis").innerHTML = "";
        document.getElementById("painelServicosTbody").innerHTML = `
            <div style="padding:48px 24px;text-align:center">
                <div style="font-size:36px;margin-bottom:12px;opacity:.3">📋</div>
                <div style="font-family:var(--font-title,'Oswald',sans-serif);font-size:14px;color:rgba(255,255,255,.3);margin-bottom:8px">Sem serviços definidos</div>
                <div style="font-size:12px;color:rgba(255,255,255,.2)">Adiciona o primeiro serviço aqui em baixo</div>
            </div>`;
        // Sem serviços, os separadores continuam a ter conteúdo útil
        // (financeiro, ponto e stock não dependem dos serviços)
        abrirPainelTab(tabInicial);
        return;
    }

    // Horas ligadas a serviços, com o registo de origem (valor/dia e obra
    // onde a presença foi marcada)
    const { data: regServs } = await SB.from("registo_servicos")
        .select("obra_servico_id, horas, registos_admin(obra_id, data, funcionarios(nome, valor_dia, salario_mensal))")
        .in("obra_servico_id", ids);

    // Faturas e recebimentos ligados a serviços. Só as saídas são custo: as
    // entradas ligadas a um serviço são o que o cliente pagou por ele.
    const { data: movServs } = await SB.from("movimento_servicos")
        .select("obra_servico_id, valor, movimentos_financeiros(tipo, obra_id, ativo, referencia, data_documento, fornecedores(nome), categorias_financeiras(nome), obras(nome))")
        .in("obra_servico_id", ids);

    // Custo real da obra inteira (sem IVA), a mesma conta do Resumo e da
    // Visão geral: mostra também o que não está ligado a nenhum serviço,
    // senão a soma das margens dos serviços engana.
    let custo;
    try { custo = (await custosDasObras([obra.id]))[String(obra.id)]; }
    catch (e) {
        console.error(e);
        document.getElementById("painelServicosTbody").innerHTML =
            `<div style="padding:24px;text-align:center;color:#e09486;font-size:13px">${esc(e.message)}</div>`;
        abrirPainelTab(tabInicial);
        return;
    }

    const eur = v => Math.round(v).toLocaleString("pt-PT") + " €";
    const dataPt = d => d ? d.split("-").reverse().join("/") : "";
    const nomeMov = m => m?.fornecedores?.nome || m?.referencia || "Sem nome";
    // Faturas de categoria Ordenados / Mão de obra contam como mão de obra
    const eMO = eMOCategoria;

    // Por serviço: mão de obra, material e recebido, com o detalhe para as contas
    const moP = {}, matP = {}, recP = {}, detP = {};
    const det = sid => (detP[sid] ||= { mo: [], mat: [], rec: [] });
    const somaEm = (o, k, v) => { o[k] = (o[k] || 0) + v; };
    (regServs || []).forEach(r => {
        const reg = r.registos_admin, vd = custoDiaFunc(reg?.funcionarios), h = Number(r.horas || 0);
        const c = custoHoras(reg?.funcionarios, h);
        somaEm(moP, r.obra_servico_id, c);
        det(r.obra_servico_id).mo.push({ t: `${dataPt(reg?.data)} ${reg?.funcionarios?.nome || ""}: ${h} h × ${vd.toFixed(2)} €/dia ÷ 8`, v: c });
    });
    (movServs || []).forEach(r => {
        const m = r.movimentos_financeiros, v = Number(r.valor || 0), sid = r.obra_servico_id;
        if (!m || m.ativo === false) return;
        const t = `${dataPt(m.data_documento)} ${nomeMov(m)}`;
        if (m.tipo === "entrada") { somaEm(recP, sid, v); det(sid).rec.push({ t, v }); return; }
        if (eMO(m)) { somaEm(moP, sid, v); det(sid).mo.push({ t: t + " (fatura de mão de obra)", v }); }
        else        { somaEm(matP, sid, v); det(sid).mat.push({ t: m.obra_id !== obra.id ? `${t} (lançada em ${m.obras?.nome || "outra obra"})` : t, v }); }
    });

    const totValor = (servicos||[]).reduce((s,v)=>s+Number(v.valor_orcamento||0),0);
    const totMO    = Object.values(moP).reduce((s,v)=>s+v,0);
    const totMat   = Object.values(matP).reduce((s,v)=>s+v,0);
    const custoMO  = custo.mo;
    const custoMat = custo.mat;
    const matSemServ = Math.max(custoMat - totMat, 0);
    const moSemServ  = Math.max(custoMO - totMO, 0);
    const custoObra  = custoMO + custoMat;
    const margemObra = totValor - custoObra;
    const margemPctObra = totValor > 0 ? margemObra / totValor * 100 : null;
    const concluidosCount = (servicos||[]).filter(s=>s.concluido).length;
    const corMg = v => v === null ? "rgba(255,255,255,.3)" : v < 0 ? "#e09486" : "#8fbfa0";
    const recTotal = Object.values(recP).reduce((s,v)=>s+v,0);

    // KPIs: valor dos serviços contra o custo real, tudo sem IVA. Cada um
    // tem o botão ⓘ com as contas.
    const kpis = [
        {
            label: "Valor dos serviços",
            val: totValor > 0 ? eur(totValor) : "—",
            sub: "sem IVA",
            cor: "rgba(255,255,255,.85)",
            accent: "#b58863",
            contas: botaoContas("Valor dos serviços", [
                ...(servicos || []).map(x => ({ t: x.nome + (x.extra ? " (extra)" : ""), v: Number(x.valor_orcamento || 0) })),
                { t: "Total", v: totValor, total: true },
            ], "Soma do valor sem IVA de cada serviço. Os serviços de um orçamento aceite trazem o valor do orçamento; os outros têm o valor que lhes deste à mão."),
        },
        {
            label: "Custo real",
            val: custoObra > 0 ? eur(custoObra) : "—",
            sub: `${eur(custoMO)} mão de obra · ${eur(custoMat)} material`,
            cor: "#e09486",
            accent: "#e09486",
            contas: botaoContas("Custo real", linhasContasCusto(custo),
                NOTA_CUSTO_REAL + (recTotal ? ` Os ${eur(recTotal)} recebidos e ligados a serviços aparecem nas contas de cada serviço.` : "")),
        },
        {
            label: "Margem",
            val: totValor > 0 ? eur(margemObra) : "—",
            sub: margemPctObra !== null ? `${margemPctObra.toFixed(1)}% do valor` : "Sem valor nos serviços",
            cor: totValor > 0 ? corMg(margemObra) : "rgba(255,255,255,.6)",
            accent: "#8a9aa6",
            contas: botaoContas("Margem", [
                { t: "Valor dos serviços", v: totValor },
                { t: "− Custo real", v: -custoObra },
                { t: "Margem", v: margemObra, total: true },
                ...(margemPctObra !== null ? [{ t: "Margem ÷ valor", v: margemPctObra.toFixed(1) + " %" }] : []),
            ], "É o que sobra do valor dos serviços depois de tirar o custo real, sem IVA. Não é o dinheiro em caixa: para isso vê o Resumo (recebido menos gasto)."),
        },
        (() => {
            const av = avancoDosPacotes(servicos) || 0;
            const pv = previsaoNoFim(totValor, custoObra, av);
            const nota = "Ao ritmo de agora: se já se gastou o custo real para fazer a % de avanço da obra, o fim custa custo real ÷ avanço. "
                + "Só aparece a partir de 10 % feito. Engana quando o material foi comprado quase todo no início (prevê custo a mais) ou quando há faturas e horas por lançar (prevê a menos). "
                + "Serve para avisar cedo: se der negativo, vê os serviços com ⚠.";
            return {
                label: "Margem prevista no fim",
                val: pv.custoFim == null ? "—" : eur(pv.margemFim),
                sub: pv.custoFim == null ? pv.motivo : `${pv.margemPct.toFixed(1)}% · custo no fim ${eur(pv.custoFim)}`,
                cor: pv.custoFim == null ? "rgba(255,255,255,.6)" : corMg(pv.margemFim),
                accent: "#fb923c",
                contas: botaoContas("Margem prevista no fim", pv.custoFim == null
                    ? [{ t: "Valor dos serviços", v: totValor }, { t: "Custo real até hoje", v: custoObra }, { t: "Avanço", v: av + " %" }, { t: "Sem previsão", v: pv.motivo, total: true }]
                    : [
                        { t: "Custo real até hoje", v: custoObra },
                        { t: "÷ Avanço da obra", v: av + " %" },
                        { t: "= Custo previsto no fim", v: pv.custoFim },
                        { t: "Ainda por gastar (previsto)", v: pv.falta, info: true },
                        { t: "Valor dos serviços", v: totValor },
                        { t: "Margem prevista no fim", v: pv.margemFim, total: true },
                        { t: "Margem prevista ÷ valor", v: pv.margemPct.toFixed(1) + " %" },
                    ], nota),
            };
        })(),
        {
            label: "Avanço",
            val: `${avancoDosPacotes(servicos)}%`,
            sub: `${concluidosCount}/${(servicos||[]).length} pacotes feitos`,
            cor: concluidosCount === (servicos||[]).length ? "#8fbfa0" : "rgba(255,255,255,.7)",
            accent: "#8fbfa0",
            contas: botaoContas("Avanço da obra", [
                ...(servicos || []).map(x => ({ t: [x.zona, x.nome].filter(Boolean).join(" · ") + ` (${Number(x.valor_orcamento || 0).toFixed(0)} €)`, v: pctPacote(x).toFixed(0) + " %" })),
                { t: "Avanço da obra", v: avancoDosPacotes(servicos) + " %", total: true },
            ], "A % de cada pacote pesada pelo seu valor: um pacote de 10 000 € a 50 % conta mais do que um de 1 000 € a 50 %. A % muda quando aprovas o corte semanal, quando a escreves no pacote ou quando o marcas como feito (✓). É esta a % que o cliente vê."),
        },
    ];

    document.getElementById("painelObraKpis").innerHTML = kpis.map((k,i) => `
        <div class="painel-kpi" style="border-top:3px solid ${k.accent}">
            ${k.contas}
            <div class="kpi-label">${k.label}</div>
            <div class="kpi-val" style="color:${k.cor}">${k.val}</div>
            <div class="kpi-sub">${k.sub}</div>
        </div>`).join("");

    // Quanto do valor já foi gasto
    const progEl = document.getElementById("painelObraProgresso");
    if (progEl) {
        progEl.innerHTML = totValor > 0
            ? `<span style="color:rgba(255,255,255,.5)">Custo:</span> <span style="color:var(--primary,#b58863);font-weight:600">${Math.round(custoObra/totValor*100)}% do valor</span>`
            : "";
    }

    // Linhas de serviços: valor contra custo real e a margem que fica
    const linhaServ = (nome, badges, valor, mo, mat, estado, pctBar, contas = "") => {
        const custo  = mo + mat;
        const margem = valor ? valor - custo : null;
        const mPct   = valor ? margem / valor * 100 : null;
        return `<div class="serv-row">
            <div>
                <div style="font-weight:500;font-size:13px;display:flex;align-items:center;flex-wrap:wrap;gap:4px">${nome}${badges}${contas}</div>
                ${pctBar !== null ? `
                <div style="display:flex;align-items:center;gap:6px;margin-top:4px" title="Custo em % do valor">
                    <div style="flex:1;max-width:100px;background:rgba(255,255,255,.08);border-radius:3px;height:3px">
                        <div style="width:${Math.min(pctBar,100)}%;height:100%;background:${pctBar>100?"#e09486":pctBar>=80?"#fb923c":"var(--primary,#b58863)"};border-radius:3px"></div>
                    </div>
                    <span style="font-size:11px;color:rgba(255,255,255,.35)">${pctBar}%</span>
                </div>` : ""}
            </div>
            <div style="color:rgba(255,255,255,.85);font-size:13px">${valor ? eur(valor) : "—"}</div>
            <div style="color:#e09486;font-size:13px">${custo > 0 ? eur(custo) : "—"}</div>
            <div style="font-weight:600;font-size:13px;color:${corMg(margem)}">${margem === null ? "—" : eur(margem)}</div>
            <div style="font-size:12px;color:${corMg(mPct)}">${mPct === null ? "—" : mPct.toFixed(0) + "%"}</div>
            <div style="color:rgba(255,255,255,.45);font-size:12px">${mo > 0 ? eur(mo) : "—"}</div>
            <div style="color:rgba(255,255,255,.45);font-size:12px">${mat > 0 ? eur(mat) : "—"}</div>
            <div style="text-align:center">${estado}</div>
        </div>`;
    };

    const tbody = document.getElementById("painelServicosTbody");
    // Agrupados por zona: um título por zona quando há mais do que uma
    const ordenados = [...(servicos || [])].sort((a, b) =>
        ((a.zona || "") === "") - ((b.zona || "") === "") || String(a.zona || "").localeCompare(String(b.zona || ""), "pt"));
    const variasZonas = new Set(ordenados.map(x => (x.zona || "").trim())).size > 1;
    let zonaAnt = null;
    tbody.innerHTML = ordenados.map(s => {
        const z = (s.zona || "").trim();
        const titulo = variasZonas && z !== zonaAnt
            ? `<div style="padding:8px 14px 4px;font-size:11px;color:rgba(255,255,255,.45);background:rgba(255,255,255,.02)">${esc(z || "Sem zona")} · ${avancoDosPacotes(ordenados.filter(x => (x.zona || "").trim() === z))}%</div>` : "";
        zonaAnt = z;
        const valor = Number(s.valor_orcamento || 0);
        const mo = moP[s.id]||0, mat = matP[s.id]||0;
        const estadoBadge = s.concluido
            ? `<span style="background:rgba(143,191,160,.15);color:#8fbfa0;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:600;white-space:nowrap">✓ Feito</span>`
            : `<span style="background:rgba(255,255,255,.07);color:rgba(255,255,255,.55);padding:2px 8px;border-radius:10px;font-size:11px;white-space:nowrap">${pctPacote(s).toFixed(0)}% feito</span>`;
        const pvS = previsaoNoFim(valor, mo + mat, s.concluido ? 100 : pctPacote(s));
        const extraBadge = (s.extra
            ? `<span style="background:rgba(251,146,60,.15);color:#fb923c;padding:1px 6px;border-radius:6px;font-size:11px;font-weight:600;margin-left:4px">Extra</span>`
            : "") + (pvS.custoFim != null && pvS.margemFim < 0
            ? `<span title="Ao ritmo de agora, este serviço acaba a custar ${eur(pvS.custoFim)}: mais do que vale" style="background:rgba(224,148,134,.15);color:#e09486;padding:1px 6px;border-radius:6px;font-size:11px;font-weight:600;margin-left:4px">⚠ prevê prejuízo</span>`
            : "");
        const d = detP[s.id] || { mo: [], mat: [], rec: [] };
        const contas = botaoContas(s.nome, [
            { t: "Valor do serviço", v: valor },
            { t: `Mão de obra ligada (${d.mo.length})`, v: -mo, itens: d.mo.map(x => ({ ...x, v: -x.v })) },
            { t: `Material ligado (${d.mat.length})`, v: -mat, itens: d.mat.map(x => ({ ...x, v: -x.v })) },
            { t: "Margem do serviço", v: valor - mo - mat, total: true },
            ...(pvS.custoFim != null ? [
                { t: `Custo previsto no fim (custo ÷ ${s.concluido ? 100 : pctPacote(s).toFixed(0)} % feito)`, v: pvS.custoFim, info: true },
                { t: "Margem prevista no fim", v: pvS.margemFim, info: true },
            ] : [{ t: "Previsão no fim", v: pvS.motivo, info: true }]),
            ...(d.rec.length ? [{ t: `Recebido do cliente para este serviço (${d.rec.length})`, v: recP[s.id] || 0, itens: d.rec, info: true }] : []),
        ], "Só conta o que ligaste a este serviço (no movimento, no Registo diário ou em \"Custos sem serviço\"). Sem IVA. O recebido é informação e não entra na margem.");
        return titulo + linhaServ(esc(s.nome), extraBadge, valor, mo, mat, estadoBadge,
            valor > 0 && (mo + mat) > 0 ? Math.round((mo + mat) / valor * 100) : null, " " + contas);
    }).join("") + (matSemServ + moSemServ >= 1 ? linhaServ(
        `<span style="opacity:.6;font-style:italic">Custos sem serviço</span>`,
        `<span style="color:var(--primary,#b58863);font-size:11px;margin-left:6px;white-space:nowrap">▸ ligar a serviço</span>`,
        0, moSemServ, matSemServ, "", null)
        // Tocar na linha abre por baixo a gaveta com as horas e faturas por ligar
        .replace(`<div class="serv-row">`, `<div class="serv-row" id="linhaSemServ" onclick="abrirGavetaSemServico()" style="cursor:pointer" title="Ver as horas e faturas desta obra que não estão ligadas a nenhum serviço">`)
        + `<div id="gavetaSemServ" style="display:none"></div>` : "");
    _servicosPainel = servicos || [];

    // Abrir o separador pedido (por omissão o resumo): é o que dispara o
    // carregamento do seu conteúdo
    abrirPainelTab(tabInicial);
}

// =======================================================
// GAVETA "CUSTOS SEM SERVIÇO" (painel da obra)
// As horas (registos_admin) e as faturas (movimentos de saída) desta obra
// que ainda não estão ligadas a nenhum serviço, ou só em parte. Escolhe-se o
// serviço, marcam-se as linhas e liga-se o que falta de cada uma de uma vez,
// sem ir ao Registo diário nem abrir fatura a fatura.
// =======================================================
let _gavetaSemServ = { horas: [], faturas: [] };

async function abrirGavetaSemServico(forcarAberta = false) {
    const gav = document.getElementById("gavetaSemServ");
    const obra = _painelObraActual;
    if (!gav || !obra) return;
    if (gav.style.display !== "none" && !forcarAberta) { gav.style.display = "none"; return; }
    gav.style.display = "block";
    gav.innerHTML = `<div style="padding:16px;text-align:center;font-size:12px;opacity:.5">A carregar…</div>`;

    const [{ data: regs, error: e1 }, { data: movs, error: e2 }] = await Promise.all([
        SB.from("registos_admin")
            .select("id, data, horas, funcionarios(nome, valor_dia, salario_mensal), registo_servicos(horas)")
            .eq("obra_id", obra.id).eq("tipo", "presenca").order("data", { ascending: false }),
        SB.from("movimentos_financeiros")
            .select("id, data_documento, referencia, valor_base, valor_total, fornecedores(nome), movimento_servicos(valor)")
            .eq("obra_id", obra.id).eq("tipo", "saida").eq("ativo", true).order("data_documento", { ascending: false }),
    ]);
    if (e1 || e2) {
        console.error(e1 || e2);
        gav.innerHTML = `<div style="padding:16px;font-size:12px;color:#e09486">Não foi possível carregar os custos por ligar.</div>`;
        return;
    }

    // O que falta ligar em cada linha (uma linha pode estar ligada só em parte)
    const horas = (regs || []).map(r => {
        const falta = Number(r.horas || 0) - (r.registo_servicos || []).reduce((s, x) => s + Number(x.horas || 0), 0);
        // custoHoras (teto de 8 h/dia) e a parte por ligar: 10 h custam um dia, não 1,25
        const custo = falta > 0 ? custoHoras(r.funcionarios, r.horas) * falta / Number(r.horas) : 0;
        return { id: r.id, data: r.data, nome: r.funcionarios?.nome || "—", horas: Math.round(falta * 100) / 100, custo };
    }).filter(r => r.horas > 0.009);
    const faturas = (movs || []).map(m => {
        const falta = semIva(m) - (m.movimento_servicos || []).reduce((s, x) => s + Number(x.valor || 0), 0);
        return { id: m.id, data: m.data_documento, nome: m.fornecedores?.nome || "Sem fornecedor",
                 ref: m.referencia || "", valor: Math.round(falta * 100) / 100 };
    }).filter(m => m.valor > 0.009);
    _gavetaSemServ = { horas, faturas };
    desenharGavetaSemServico();
}

function desenharGavetaSemServico() {
    const gav = document.getElementById("gavetaSemServ");
    if (!gav) return;
    const { horas, faturas } = _gavetaSemServ;
    const eur = v => v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
    const dataPt = d => d ? d.split("-").reverse().join("/") : "—";
    const servs = _servicosPainel || [];

    if (!horas.length && !faturas.length) {
        gav.innerHTML = `<div style="padding:14px 16px;font-size:12px;opacity:.6;background:rgba(181,136,99,.05)">Já não há horas nem faturas por ligar nesta obra.</div>`;
        return;
    }

    const linha = (tipo, id, col1, col2, col3) => `
        <label style="font-family:var(--font-body);letter-spacing:0;text-transform:none;color:inherit;margin:0;display:flex;align-items:center;gap:10px;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,.04);cursor:pointer;font-size:12px">
            <input type="checkbox" class="gs-item" data-tipo="${tipo}" data-id="${id}" checked style="width:16px;height:16px;flex-shrink:0">
            <span style="width:74px;flex-shrink:0;opacity:.6">${col1}</span>
            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${col2}</span>
            <span style="flex-shrink:0;text-align:right;opacity:.85">${col3}</span>
        </label>`;
    const bloco = (tipo, titulo, resumo, linhas) => `
        <div style="margin-top:12px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px">
                <div style="font-size:11px;opacity:.55">${titulo} · ${resumo}</div>
                <label style="font-family:var(--font-body);letter-spacing:0;text-transform:none;color:inherit;margin:0;display:inline-flex;align-items:center;gap:4px;font-size:11px;opacity:.7;cursor:pointer;white-space:nowrap;flex-shrink:0">
                    <input type="checkbox" checked onchange="marcarTodosGaveta('${tipo}', this.checked)" style="width:14px;height:14px;margin:0"> todas
                </label>
            </div>
            <div style="max-height:260px;overflow-y:auto">${linhas}</div>
        </div>`;

    const totH = horas.reduce((s, r) => s + r.horas, 0), totHC = horas.reduce((s, r) => s + r.custo, 0);
    const totF = faturas.reduce((s, m) => s + m.valor, 0);

    gav.innerHTML = `
    <div style="padding:12px 16px 14px;background:rgba(181,136,99,.05);border-top:1px solid rgba(181,136,99,.15)">
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
            <span style="font-size:12px;opacity:.7;flex-basis:100%">Ligar as marcadas a</span>
            <select id="gsServico" style="flex:1;min-width:0;width:auto;padding:6px 8px;font-size:13px">
                ${servs.length === 1 ? "" : `<option value="">— Serviço —</option>`}
                ${servs.map(s => `<option value="${s.id}">${esc(s.nome)}${s.extra ? " [Extra]" : ""}</option>`).join("")}
            </select>
            <button type="button" id="gsLigar" onclick="ligarGavetaSemServico()" class="btn-primary"
                style="padding:6px 14px;font-size:13px;white-space:nowrap">Ligar</button>
        </div>
        ${horas.length ? bloco("h", "Mão de obra", `${horas.length} registo(s) · ${totH.toLocaleString("pt-PT")} h · ${eur(totHC)}`,
            horas.map(r => linha("h", r.id, dataPt(r.data), esc(r.nome), `${r.horas.toLocaleString("pt-PT")} h · ${eur(r.custo)}`)).join("")) : ""}
        ${faturas.length ? bloco("f", "Faturas", `${faturas.length} · ${eur(totF)} sem IVA`,
            faturas.map(m => linha("f", m.id, dataPt(m.data), esc(m.nome) + (m.ref ? ` <span style="opacity:.5">${esc(m.ref)}</span>` : ""), eur(m.valor))).join("")) : ""}
        <div id="gsMsg" style="font-size:12px;margin-top:8px"></div>
    </div>`;
}

function marcarTodosGaveta(tipo, marcado) {
    document.querySelectorAll(`#gavetaSemServ .gs-item[data-tipo="${tipo}"]`).forEach(c => c.checked = marcado);
}

async function ligarGavetaSemServico() {
    const servId = document.getElementById("gsServico")?.value;
    const msg = document.getElementById("gsMsg");
    if (!servId) { msg.style.color = "#e09486"; msg.textContent = "Escolha o serviço."; return; }
    const marcados = [...document.querySelectorAll("#gavetaSemServ .gs-item:checked")];
    if (!marcados.length) { msg.style.color = "#e09486"; msg.textContent = "Marque pelo menos uma linha."; return; }

    // Liga só o que falta de cada linha, para não contar duas vezes o que já
    // estava ligado a outro serviço
    const ids = t => new Set(marcados.filter(c => c.dataset.tipo === t).map(c => c.dataset.id));
    const idsH = ids("h"), idsF = ids("f");
    const ligH = _gavetaSemServ.horas.filter(r => idsH.has(r.id))
        .map(r => ({ registo_id: r.id, obra_servico_id: servId, horas: r.horas }));
    const ligF = _gavetaSemServ.faturas.filter(m => idsF.has(m.id))
        .map(m => ({ movimento_id: m.id, obra_servico_id: servId, valor: m.valor }));

    const btn = document.getElementById("gsLigar");
    if (btn) btn.disabled = true;
    msg.style.color = ""; msg.textContent = "A ligar…";
    const [rH, rF] = await Promise.all([
        ligH.length ? SB.from("registo_servicos").insert(ligH) : { error: null },
        ligF.length ? SB.from("movimento_servicos").insert(ligF) : { error: null },
    ]);
    if (rH.error || rF.error) {
        console.error(rH.error || rF.error);
        if (btn) btn.disabled = false;
        msg.style.color = "#e09486";
        msg.textContent = "Não foi possível ligar tudo. Volte a abrir a gaveta para ver o que ficou por ligar.";
        return;
    }

    // Redesenhar o painel com os novos números, no mesmo separador
    const tab = document.querySelector(".painel-tab.active")?.dataset.tab || "resumo";
    await abrirPainelObra(_painelObraActual, tab);
    if (!document.getElementById("gavetaSemServ")) return;   // já não há custos por ligar
    await abrirGavetaSemServico(true);
    const m2 = document.getElementById("gsMsg");
    if (m2) { m2.style.color = "#8fbfa0"; m2.textContent = `✓ ${ligH.length + ligF.length} linha(s) ligada(s) ao serviço.`; }
}

async function toggleEstadoObra(id, nome, estadoAtual) {
    const novoEstado = estadoAtual === "ativa" ? "concluida" : "ativa";
    const acao = novoEstado === "concluida" ? "Concluir" : "Reativar";
    if (!confirm(`${acao} a obra "${nome}"?`)) return;

    const { error } = await SB.from("obras")
        .update({ estado: novoEstado })
        .eq("id", id);
    if (error) { { console.error(error); alert("Não foi possível actualizar o estado."); }; return; }
    await carregarObras();
}

async function eliminarObra(id, nome) {
    // Verificar se tem dados associados antes de eliminar
    const [{ count: nMovs }, { count: nPonto }, { count: nMovStock }] = await Promise.all([
        SB.from("movimentos_financeiros").select("id", { count: "exact", head: true }).eq("obra_id", id),
        SB.from("ponto").select("id", { count: "exact", head: true }).eq("obra_id", id),
        SB.from("movimentos_stock").select("id", { count: "exact", head: true })
            .or(`obra_origem_id.eq.${id},obra_destino_id.eq.${id}`)
    ]);

    const total = (nMovs || 0) + (nPonto || 0) + (nMovStock || 0);

    let aviso = `Eliminar a obra "${nome}"?`;
    if (total > 0) {
        aviso = `⚠️ A obra "${nome}" tem dados associados:\n`;
        if (nMovs)     aviso += `• ${nMovs} movimento(s) financeiro(s)\n`;
        if (nPonto)    aviso += `• ${nPonto} registo(s) de ponto\n`;
        if (nMovStock) aviso += `• ${nMovStock} movimento(s) de stock\n`;
        aviso += `\nEliminar a obra NÃO apaga esses registos — ficam sem obra associada.\nContinuar?`;
    }

    if (!confirm(aviso)) return;

    const { error } = await SB.from("obras").delete().eq("id", id);
    if (error) { { console.error(error); alert("Não foi possível eliminar."); }; return; }
    await carregarObras();
}


// =======================================================
// SCANNER QR DE FATURAS PORTUGUESAS
// =======================================================
let qrStream    = null;
let qrAnimFrame = null;
let qrTorchOn   = false;

async function iniciarScanQR() {
    prepararLeitorQR();   // adianta o carregamento do leitor
    const wrap   = document.getElementById("qrReaderWrap");
    const video  = document.getElementById("qrVideo");
    const status = document.getElementById("qrStatusText");
    wrap.style.display = "flex";

    // Bloquear scroll do body enquanto scanner está aberto
    document.body.style.overflow = "hidden";

    try {
        // Pedir resolução alta e câmara traseira com foco contínuo
        const constraints = {
            video: {
                facingMode:  { ideal: "environment" },
                width:       { ideal: 1920, min: 640 },
                height:      { ideal: 1080, min: 480 },
                focusMode:   { ideal: "continuous" },
                advanced: [{ focusMode: "continuous" }]
            }
        };

        qrStream = await navigator.mediaDevices.getUserMedia(constraints);
        video.srcObject = qrStream;
        await video.play();

        // Aplicar foco contínuo via applyConstraints (para suporte mais alargado)
        const track = qrStream.getVideoTracks()[0];
        if (track?.getCapabilities) {
            const caps = track.getCapabilities();
            // Foco contínuo se suportado
            if (caps.focusMode?.includes("continuous")) {
                try { await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch(_) {}
            }
            // Mostrar botão da lanterna se suportado
            if (caps.torch) {
                // Sem o "?." um botão em falta rebentava aqui dentro do try,
                // e o utilizador via um erro de câmara que não era real
                const btnT = document.getElementById("btnTorch");
                if (btnT) btnT.style.display = "inline-flex";
            }
        }

        if (status) status.textContent = "Aponte o QR Code da fatura para a moldura";
        qrAnimFrame = requestAnimationFrame(scanFrame);

    } catch(e) {
        if (status) status.textContent = "Câmara não disponível. Use 'Introduzir manual'.";
        console.warn("Câmara:", e);
    }
}

async function scanFrame() {
    const video  = document.getElementById("qrVideo");
    const canvas = document.getElementById("qrCanvas");
    if (!video || video.readyState < video.HAVE_ENOUGH_DATA) {
        qrAnimFrame = requestAnimationFrame(scanFrame);
        return;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) { qrAnimFrame = requestAnimationFrame(scanFrame); return; }

    // Calcular a zona central correspondente à moldura (260×260 no ecrã)
    // A moldura ocupa aprox 260/min(screenW,screenH) da imagem
    const screenMin = Math.min(window.innerWidth, window.innerHeight);
    const ratio     = Math.min(vw, vh) / screenMin;
    const cropSize  = Math.round(260 * ratio * 1.1); // +10% margem
    const cropX     = Math.round((vw - cropSize) / 2);
    const cropY     = Math.round((vh - cropSize) / 2);

    // Só recortar a zona da moldura (melhora velocidade e precisão em QR pequenos)
    canvas.width  = cropSize;
    canvas.height = cropSize;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, cropX, cropY, cropSize, cropSize, 0, 0, cropSize, cropSize);

    const imgData = ctx.getImageData(0, 0, cropSize, cropSize);
    const valorQR = await lerQR(canvas, imgData);

    if (valorQR) {
        // Flash verde na moldura para feedback visual
        const moldura = document.getElementById("qrMoldura");
        if (moldura) {
            moldura.style.transition = "opacity .15s";
            moldura.style.opacity    = "0";
            setTimeout(() => { if(moldura) moldura.style.opacity="1"; }, 150);
        }
        parsearQRFatura(valorQR);
        fecharScanQR();
        return;
    }
    qrAnimFrame = requestAnimationFrame(scanFrame);
}

function fecharScanQR() {
    if (qrStream) { qrStream.getTracks().forEach(t => t.stop()); qrStream = null; }
    if (qrAnimFrame) { cancelAnimationFrame(qrAnimFrame); qrAnimFrame = null; }
    qrTorchOn = false;
    document.body.style.overflow = "";
    const wrap = document.getElementById("qrReaderWrap");
    if (wrap) wrap.style.display = "none";
}

async function toggleTorch() {
    if (!qrStream) return;
    const track = qrStream.getVideoTracks()[0];
    if (!track) return;
    qrTorchOn = !qrTorchOn;
    try {
        await track.applyConstraints({ advanced: [{ torch: qrTorchOn }] });
        const btn = document.getElementById("btnTorch");
        if (btn) btn.style.background = qrTorchOn
            ? "rgba(181,136,99,.4)"
            : "rgba(255,255,255,.15)";
    } catch(e) { console.warn("Torch:", e); }
}

function colarQRManual() {
    fecharScanQR();
    const texto = prompt("Cole aqui o conteúdo do QR Code da fatura:");
    if (texto?.trim()) parsearQRFatura(texto.trim());
}

function parsearQRFatura(texto) {
    // ── Parser AT (Autoridade Tributária) ─────────────────
    // Formato: A:NIF_emit*B:NIF_adq*C:país*D:tipo*E:estado
    //          *F:YYYYMMDD*G:referência*H:ATCUD
    //          *I1:país_taxa*I7:base*I8:iva_valor
    //          *N:total_iva*O:total_doc*Q:hash*R:cert

    const isFormatoAT = texto.includes('*') && texto.includes(':') &&
                        (texto.includes('*A:') || texto.startsWith('A:'));

    if (!isFormatoAT) {
        // Formato não reconhecido — colocar no campo referência
        const refEl = document.getElementById("movReferencia");
        if (refEl) { refEl.value = texto.substring(0, 100); refEl.focus(); }
        mostrarFeedbackQR("⚠️ Formato não AT — texto colocado na referência", "warn");
        return;
    }

    try {
        const c = {};
        texto.split("*").forEach(par => {
            const sep = par.indexOf(":");
            if (sep > 0) c[par.substring(0, sep)] = par.substring(sep + 1);
        });

        // ── Referência (G = número doc, H = ATCUD) ──
        const ref = (c["G"] || "").trim();
        const atcud = (c["H"] || "").trim();
        if (ref) {
            document.getElementById("movReferencia").value = ref.substring(0, 80);
        }

        // ── Data (F = YYYYMMDD → YYYY-MM-DD) ──
        const f = c["F"] || "";
        if (f.length === 8) {
            document.getElementById("movData").value =
                `${f.substring(0,4)}-${f.substring(4,6)}-${f.substring(6,8)}`;
        }

        // ── Tipo de documento → tipo do movimento ──
        // Fatura nossa (A = NIF do emitente): é ao contrário, entra dinheiro
        const tipoDoc = c["D"] || "";
        const nossa = (c["A"] || "").trim() === NIF_MAIA_SOLUTIONS;
        modoFaturaNossa(nossa);
        const credito = ["NC","ND"].includes(tipoDoc);
        const tipoMov = nossa ? (credito ? "saida" : "entrada") : (credito ? "entrada" : "saida");
        const tipoEl = document.getElementById("movTipo");
        if (tipoEl) tipoEl.value = tipoMov;

        // ── Valores ──
        // I7 = base tributável, I8 = valor de IVA, O = total c/IVA
        const base  = parseFloat((c["I7"] || "0").replace(",", ".")) || 0;
        const ivaV  = parseFloat((c["I8"] || c["N"] || "0").replace(",", ".")) || 0;
        const total = parseFloat((c["O"]  || "0").replace(",", ".")) || 0;

        if (total > 0) {
            document.getElementById("movTotal").value = total.toFixed(2);

            if (base > 0 && ivaV > 0) {
                document.getElementById("movBase").value = base.toFixed(2);
                const pct = Math.round((ivaV / base) * 100);
                document.getElementById("movIva").value = pct;
            } else if (ivaV > 0) {
                // Calcular base a partir do total e IVA
                const baseCalc = total - ivaV;
                document.getElementById("movBase").value = baseCalc.toFixed(2);
                const pct = Math.round((ivaV / baseCalc) * 100);
                document.getElementById("movIva").value = pct;
            }
        }

        // ── NIF do emitente + busca automática do fornecedor ──
        // (na fatura nossa, o NIF que interessa é o do cliente, B)
        const nifEmit = (c[nossa ? "B" : "A"] || "").trim();
        if (nossa) {
            if (nifEmit && nifEmit !== "999999990") {
                document.getElementById("movNif").value = nifEmit;
                SB.from("clientes").select("nome").eq("nif", nifEmit).limit(1)
                    .then(({ data }) => {
                        if (data?.[0]?.nome) document.getElementById("movFornecedor").value = data[0].nome;
                    });
            }
        } else if (nifEmit) {
            document.getElementById("movNif").value = nifEmit;
            verificarNif(nifEmit, document.getElementById("movNifInfo"), { nome: "movFornecedor" });
            // Buscar nome do fornecedor na BD
            SB.from("fornecedores").select("nome").eq("nif", nifEmit).maybeSingle()
                .then(({ data: forn }) => {
                    if (forn?.nome) {
                        document.getElementById("movFornecedor").value = forn.nome;
                    }
                });
        }

        // ── Observações: guardar ATCUD para referência futura ──
        const obsEl = document.getElementById("movObs");
        if (obsEl && atcud) {
            obsEl.value = `ATCUD: ${atcud}`;
        }

        // ── Feedback visual (sem alert) ──
        const camposPreench = [ref, f, total>0, nifEmit].filter(Boolean).length;
        mostrarFeedbackQR(
            `✅ Fatura lida — ${ref || atcud} · ${total.toFixed(2)}€ · NIF ${nifEmit}`,
            "ok"
        );

        // Focar no campo Obra para o utilizador completar
        setTimeout(() => document.getElementById("movObra")?.focus(), 200);

    } catch(e) {
        console.error("Erro parsearQRFatura:", e);
        mostrarFeedbackQR("❌ Erro ao ler QR: " + e.message, "err");
    }
}

// =======================================================
// LER FATURA (PDF ou foto) — assistente
// Mesmo destino do QR: preenche o formulário do movimento. A diferença é
// que o QR só traz os totais, e isto traz também as LINHAS.
// A leitura é feita por uma Edge Function; a chave da IA fica no servidor.
// =======================================================
let _linhasFaturaLidas = [];   // guardadas até o movimento ser gravado

// -------------------------------------------------------
// FATURA NOSSA (emitida pela Maia Solutions a um cliente)
// É dinheiro que entra: grava-se como entrada, com o cliente em
// cliente_nome, e não toca em fornecedores, preços nem inventário.
// -------------------------------------------------------
const NIF_MAIA_SOLUTIONS = "518392074";
let _movEmitidaPorNos = false;

function modoFaturaNossa(ligar) {
    _movEmitidaPorNos = !!ligar;
    const rotulo = (id) => document.getElementById(id)?.closest(".form-group")?.querySelector("label");
    const lNif = rotulo("movNif"), lNome = rotulo("movFornecedor");
    if (lNif)  lNif.textContent  = ligar ? "NIF Cliente"  : "NIF Fornecedor";
    if (lNome) lNome.textContent = ligar ? "Nome Cliente" : "Nome Fornecedor";

    let aviso = document.getElementById("movAvisoNossa");
    if (!aviso) {
        const info = document.getElementById("movNifInfo");
        if (!info) return;
        aviso = document.createElement("div");
        aviso.id = "movAvisoNossa";
        aviso.style.cssText = "display:none;align-items:center;gap:10px;background:rgba(143,191,160,.12);" +
            "border:1px solid rgba(143,191,160,.4);border-radius:8px;padding:8px 12px;font-size:13px;margin:-4px 0 10px";
        info.parentNode.insertBefore(aviso, info);
    }
    aviso.innerHTML = `<span style="flex:1">💶 Fatura da Maia Solutions a um cliente: fica como <b>entrada</b> na obra do cliente.</span>` +
        `<button type="button" class="btn-secondary" style="font-size:12px;padding:4px 10px">Não é nossa</button>`;
    aviso.querySelector("button").onclick = () => {
        modoFaturaNossa(false);
        const tipoEl = document.getElementById("movTipo");
        if (tipoEl) tipoEl.value = "saida";
    };
    aviso.style.display = ligar ? "flex" : "none";
}

// -------------------------------------------------------
// ARTIGOS, SINÓNIMOS E PREÇOS
// Cada linha de fatura pode apontar para um artigo do inventário.
// A ligação é guardada em artigo_sinonimos: da próxima vez que a mesma
// descrição aparecer, o artigo é reconhecido sem gastar IA.
// Com artigo + fornecedor + data, grava-se o preço em "precos" — é daí
// que sai o aviso de material que subiu de preço.
// -------------------------------------------------------
let _artigosFatura   = [];   // artigos activos, para as listas
let _sinonimosFatura = {};   // texto normalizado -> artigo_id (o que está gravado)
let _ultimosPrecos   = {};   // artigo_id -> último preço conhecido
let _unidadesFatura  = [];   // unidades_medida, para criar artigos novos

// Mesma normalização do lado do ecrã e do lado do que se grava:
// minúsculas, sem acentos, sem pontuação, sem espaços a mais.
function normalizarTextoArtigo(s) {
    return String(s == null ? "" : s)
        .normalize("NFD").replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9%.\/ ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

async function carregarArtigosESinonimos(forcar = false) {
    if (_artigosFatura.length && !forcar) return;
    const [{ data: arts }, { data: sins }, { data: uns }] = await Promise.all([
        SB.from("artigos").select("id, codigo, descricao, unidade_compra, preco_atual")
          .eq("ativo", true).order("descricao"),
        SB.from("artigo_sinonimos").select("texto, artigo_id"),
        SB.from("unidades_medida").select("id, codigo"),
    ]);
    _artigosFatura   = arts || [];
    _unidadesFatura  = uns  || [];
    _sinonimosFatura = {};
    (sins || []).forEach(s => { _sinonimosFatura[s.texto] = s.artigo_id; });
}

// A fatura traz "UN", "M2", "sc", "vg"... e o inventário só tem quatro
// unidades. Guarda-se o texto original em unidade_compra e aproxima-se
// à unidade mais parecida; na dúvida, unidade.
function unidadeIdPorTexto(texto) {
    const n = normalizarTextoArtigo(texto).replace(/\s/g, "");
    const porCodigo = (c) => _unidadesFatura.find(u => u.codigo === c)?.id;
    if (/^(m2|mt2|metroquadrado)$/.test(n)) return porCodigo("m2") || 1;
    if (/^(kg|kgs|quilo|quilograma)$/.test(n)) return porCodigo("kg") || 1;
    if (/^(m|ml|mt|metro|metrolinear)$/.test(n)) return porCodigo("m") || 1;
    return porCodigo("un") || _unidadesFatura[0]?.id || 1;
}

// Dar entrada em stock faz sentido quando o material foi comprado para o
// armazém. Quando a fatura já está imputada a uma obra, o material foi
// quase sempre entregue lá: dar entrada encheria o inventário de coisas
// que não estão cá. Fica por isso só sugerido — a decisão é de quem lança.
function sugerirEntradaStock(artigoId, l) {
    if (!artigoId || _movEmitidaPorNos) return false;
    if (!(Number(l.quantidade) > 0)) return false;
    if (document.getElementById("movTipo")?.value === "entrada") return false;   // nota de crédito
    return !document.getElementById("movObra")?.value;
}

// Reconhece pelo sinónimo gravado e, se não houver, pelo próprio nome
// ou código do artigo.
function artigoParaTexto(texto) {
    const n = normalizarTextoArtigo(texto);
    if (!n) return null;
    if (_sinonimosFatura[n]) return _sinonimosFatura[n];
    const a = _artigosFatura.find(x =>
        normalizarTextoArtigo(x.descricao) === n ||
        (x.codigo && normalizarTextoArtigo(x.codigo) === n));
    return a ? a.id : null;
}

async function carregarUltimosPrecos(ids) {
    const falta = [...new Set((ids || []).filter(id => id && !(id in _ultimosPrecos)))];
    if (!falta.length) return;
    falta.forEach(id => { _ultimosPrecos[id] = null; });   // já procurado
    const { data } = await SB.from("precos")
        .select("artigo_id, preco, unidade, data")
        .in("artigo_id", falta)
        .order("data", { ascending: false });
    (data || []).forEach(p => { if (!_ultimosPrecos[p.artigo_id]) _ultimosPrecos[p.artigo_id] = p; });
}

function opcoesArtigos(escolhido) {
    const sel = (v) => (String(escolhido || "") === String(v) ? " selected" : "");
    return `<option value=""${sel("")}>— sem artigo —</option>` +
           `<option value="__novo__">➕ criar artigo novo…</option>` +
           _artigosFatura.map(a =>
               `<option value="${a.id}"${sel(a.id)}>${esc(a.descricao || a.codigo || "(sem nome)")}</option>`
           ).join("");
}

// Mostra, por baixo da lista, o último preço pago e quanto variou.
// É isto que depois alimenta o aviso "fatura acima do cotado".
function actualizarPrecoAnterior(tr) {
    const el = tr?.querySelector(".linha-preco-ant");
    if (!el) return;
    const artigoId = tr.querySelector('[data-campo="artigo"]')?.value;
    const preco    = parseFloat(tr.querySelector('[data-campo="preco_unitario"]')?.value);
    const ant      = artigoId ? _ultimosPrecos[artigoId] : null;

    if (!artigoId || !ant || !(ant.preco > 0)) { el.textContent = ""; return; }

    const antigo = Number(ant.preco);
    if (!(preco > 0)) {
        el.innerHTML = `<span style="opacity:.7">último: ${antigo.toFixed(2)} €</span>`;
        return;
    }
    const var_pc = ((preco - antigo) / antigo) * 100;
    if (Math.abs(var_pc) < 1) {
        el.innerHTML = `<span style="opacity:.7">igual ao último (${antigo.toFixed(2)} €)</span>`;
    } else if (var_pc > 0) {
        el.innerHTML = `<span style="color:#b45309;font-weight:600">▲ ${var_pc.toFixed(0)}%</span>` +
                       `<span style="opacity:.7"> — era ${antigo.toFixed(2)} € em ${ant.data}</span>`;
    } else {
        el.innerHTML = `<span style="color:#15803d;font-weight:600">▼ ${Math.abs(var_pc).toFixed(0)}%</span>` +
                       `<span style="opacity:.7"> — era ${antigo.toFixed(2)} € em ${ant.data}</span>`;
    }
}

// Escolher o artigo de uma linha; "criar artigo novo" cria-o já no inventário.
async function aoEscolherArtigoLinha(sel) {
    const tr = sel.closest("tr");

    if (sel.value === "__novo__") {
        sel.value = "";
        const desc = tr.querySelector('[data-campo="descricao"]')?.value?.trim();
        if (!desc) { alert("Escreve primeiro a descrição da linha."); return; }
        if (!confirm(`Criar o artigo "${desc}" no inventário?`)) return;

        const preco   = parseFloat(tr.querySelector('[data-campo="preco_unitario"]')?.value) || 0;
        const unidade = tr.querySelector('[data-campo="unidade"]')?.value?.trim() || null;
        const { data: novo, error } = await SB.from("artigos").insert({
            descricao:      desc,
            preco_atual:    preco,
            tipo_artigo:    "consumivel",
            unidade_id:     unidadeIdPorTexto(unidade),
            unidade_compra: unidade,
            stock_inicial:  0,
            ativo:          true,
        }).select("id, codigo, descricao, unidade_compra, preco_atual").single();

        if (error) { { console.error(error); alert("Não foi possível criar o artigo."); }; return; }

        _artigosFatura.push(novo);
        _artigosFatura.sort((a, b) => (a.descricao || "").localeCompare(b.descricao || "", "pt"));

        // Refazer as listas de todas as linhas sem perder as escolhas já feitas
        const selects  = [...document.querySelectorAll('#tabelaFaturaLinhas [data-campo="artigo"]')];
        const escolhas = selects.map(s => (s === sel ? novo.id : s.value));
        selects.forEach((s, i) => { s.innerHTML = opcoesArtigos(escolhas[i]); });
    }

    await carregarUltimosPrecos([sel.value]);
    actualizarPrecoAnterior(tr);
}

// -------------------------------------------------------
// FILA DE FATURAS
// Um ficheiro do scanner traz várias faturas, e podes escolher vários
// ficheiros de uma vez. Lança-se uma de cada vez: a primeira preenche o
// formulário, as outras ficam em fila e entram à medida que gravas.
// -------------------------------------------------------
let _filaFaturas = [];   // faturas lidas e ainda por lançar
let _filaTotal   = 0;    // quantas vieram no lote, para o "3 de 7"

function limparFilaFaturas() {
    _filaFaturas = [];
    _filaTotal   = 0;
    const barra = document.getElementById("filaFaturasBarra");
    if (barra) barra.style.display = "none";
}

function actualizarBarraFila() {
    let barra = document.getElementById("filaFaturasBarra");
    if (!barra) {
        barra = document.createElement("div");
        barra.id = "filaFaturasBarra";
        barra.style.cssText = "display:none;align-items:center;gap:10px;background:rgba(181,136,99,.12);" +
            "border:1px solid rgba(181,136,99,.35);border-radius:8px;padding:8px 12px;font-size:13px;margin-bottom:12px";
        const modal = document.getElementById("modalMovimento");
        const conteudo = modal?.querySelector(".modal-content, .modal-body") || modal;
        conteudo?.insertBefore(barra, conteudo.firstChild);
    }

    if (!_filaTotal) { barra.style.display = "none"; return; }

    const actual = _filaTotal - _filaFaturas.length;   // a que está no ecrã
    barra.innerHTML =
        `<span style="font-weight:600">Fatura ${actual} de ${_filaTotal}</span>` +
        `<span style="opacity:.7;flex:1">${_filaFaturas.length} por lançar neste lote</span>` +
        `<button type="button" id="btnSaltarFatura" class="btn-secondary" style="font-size:12px;padding:4px 10px">Saltar esta</button>` +
        `<button type="button" id="btnDescartarFila" class="btn-secondary" style="font-size:12px;padding:4px 10px">Descartar lote</button>`;
    barra.style.display = "flex";

    document.getElementById("btnSaltarFatura").onclick = async () => {
        if (!_filaFaturas.length) { limparFilaFaturas(); mostrarFeedbackQR("Era a última do lote.", "warn"); return; }
        await proximaFaturaDaFila();
    };
    document.getElementById("btnDescartarFila").onclick = () => {
        limparFilaFaturas();
        mostrarFeedbackQR("Lote descartado. O que já gravaste fica.", "warn");
    };
}

// Tira a próxima da fila e põe-na no formulário.
async function proximaFaturaDaFila() {
    const doc = _filaFaturas.shift();
    if (!doc) { limparFilaFaturas(); return; }

    // Recibo de pagamento: não é despesa nova nem tem material. Não enche o
    // formulário do movimento; abre o painel que dá as faturas como pagas.
    if (doc.e_recibo) {
        limparLinhasFatura();
        actualizarBarraFila();
        abrirReciboPagamento(doc);
        return;
    }

    preencherMovimentoComFatura(doc);
    await mostrarLinhasFatura(doc);
    actualizarBarraFila();

    const quem = doc.emitida_por_nos
        ? `nossa, a ${doc.cliente_conhecido?.nome || doc.cliente_nome || "cliente por identificar"}`
        : (doc.fornecedor_nome || "fornecedor por identificar");
    mostrarFeedbackQR(
        `${doc.numero_documento || "Fatura"} · ${quem} · ` +
        `${Number(doc.total_com_iva || 0).toFixed(2)}€ · ${(doc.linhas || []).length} linhas`,
        doc.avisos?.length ? "warn" : "ok"
    );
}

// -------------------------------------------------------
// POR VALIDAR
// O assistente lê as faturas do e-mail da empresa e deixa-as na tabela
// faturas_por_validar. Aqui aparecem em lista no Fluxo: "Abrir" enche o
// formulário do movimento com tudo o que ele propôs (obra, categoria,
// pago ou não, linhas e ferramentas); ao gravar, a linha passa a validada.
// -------------------------------------------------------
let _porValidar      = [];     // linhas pendentes carregadas
let _validacaoActual = null;   // a que está aberta no formulário

async function carregarPorValidar() {
    const cartao = document.getElementById("cartaoPorValidar");
    if (!cartao) return;
    const { data, error } = await SB.from("faturas_por_validar")
        .select("id, created_at, documento, resumo")
        .eq("estado", "pendente")
        .order("created_at");
    // Sem a tabela (SQL ainda por correr) ou sem nada: o cartão fica escondido
    if (error || !data?.length) { _porValidar = []; cartao.style.display = "none"; return; }
    _porValidar = data;

    // Para a escolha rápida da obra na própria linha, e para saber que
    // fornecedores ainda não existem (ao aceitar, a app pergunta se cria)
    if ((document.getElementById("movObra")?.options.length || 0) < 2) await carregarObrasFluxo();
    const nifs = [...new Set(data.map(r => r.documento?.fornecedor_nif).filter(Boolean))];
    const { data: conhecidos } = nifs.length
        ? await SB.from("fornecedores").select("nif").in("nif", nifs)
        : { data: [] };
    const nifsConhecidos = new Set((conhecidos || []).map(f => f.nif));
    const opcoesObra = document.getElementById("movObra")?.innerHTML || "";

    document.getElementById("porValidarConta").textContent = `(${data.length})`;
    const eur = v => Number(v || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
    const dataPt = d => d ? d.split("-").reverse().join("/") : "";
    document.getElementById("listaPorValidar").innerHTML = data.map(r => {
        const d = r.documento || {};
        const pago = d.estado_pagamento === "pago" ? "pago" : "por pagar";
        const nLinhas = (d.linhas || []).length;
        const fornNovo = !d.emitida_por_nos && d.fornecedor_nif && !nifsConhecidos.has(d.fornecedor_nif);
        // Aceitar sem abrir só quando nada pede atenção: avisos do leitor
        // (totais que não batem, repetida, IBAN diferente), recibos ou faturas
        // sem data/valor obrigam a abrir. A obra em falta pede-se na linha.
        const motivoAbrir = d.avisos?.length ? `⚠️ ${d.avisos.length === 1 ? "1 aviso" : d.avisos.length + " avisos"}: abre para ver`
            : d.e_recibo ? "Recibo: abre para dar as faturas como pagas"
            : (!d.data || !(Number(d.total_com_iva) > 0)) ? "Falta a data ou o valor: abre para completar"
            : "";
        const semObra = !d.obra_id && !motivoAbrir;
        return `
        <div class="linha-por-validar" data-id="${r.id}" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 0;border-top:1px solid rgba(128,128,128,.18)">
            <div style="flex:1;min-width:200px">
                <div style="font-weight:600">${esc(d.fornecedor_nome || "Fornecedor?")} · ${esc(d.numero_documento || "")}</div>
                <div style="font-size:12px;opacity:.75">${dataPt(d.data)} · ${esc(d.obra_nome || "obra por escolher")} · ${pago}` +
                `${nLinhas ? ` · ${nLinhas} ${nLinhas === 1 ? "linha" : "linhas"}` : ""}` +
                `${fornNovo ? ` · <span style="color:#d9a066">fornecedor novo</span>` : ""}</div>
                ${r.resumo ? `<div style="font-size:12px;opacity:.75;margin-top:2px">${esc(r.resumo)}</div>` : ""}
                ${motivoAbrir ? `<div style="font-size:12px;color:#d9a066;margin-top:2px">${esc(motivoAbrir)}</div>` : ""}
            </div>
            ${semObra ? `
            <select class="pv-obra" onchange="obraEscolhidaPorValidar('${r.id}')"
                style="flex-basis:100%;font-size:13px;padding:6px 8px;border-radius:6px">${opcoesObra}</select>` : ""}
            <b style="white-space:nowrap">${eur(d.total_com_iva)}</b>
            ${motivoAbrir ? "" : `
            <button type="button" class="btn-primary pv-aceitar" style="font-size:12px;padding:4px 12px"
                ${semObra ? "disabled title=\"Escolhe a obra primeiro\"" : ""}
                onclick="aceitarPorValidar('${r.id}', this)">✓ Aceitar</button>`}
            <button type="button" class="${motivoAbrir ? "btn-primary" : "btn-secondary"}" style="font-size:12px;padding:4px 12px"
                onclick="abrirPorValidar('${r.id}')">Abrir</button>
            <button type="button" class="btn-secondary" style="font-size:12px;padding:4px 10px"
                onclick="rejeitarPorValidar('${r.id}')">Rejeitar</button>
        </div>`;
    }).join("");
    cartao.style.display = "";
}

// A obra escolhida na linha liga o "Aceitar"
function obraEscolhidaPorValidar(id) {
    const linha = document.querySelector(`.linha-por-validar[data-id="${id}"]`);
    const btn = linha?.querySelector(".pv-aceitar");
    if (btn) btn.disabled = !linha.querySelector(".pv-obra")?.value;
}

async function abrirPorValidar(id, opcoes = {}) {
    const r = _porValidar.find(x => x.id === id);
    if (!r) return;
    const d = r.documento || {};
    await abrirModalMovimento(null, { escondido: !!opcoes.escondido });
    _validacaoActual = r;          // depois de abrir: o reset não a apaga
    _filaFaturas = [d];
    _filaTotal   = 1;
    await proximaFaturaDaFila();
    limparFilaFaturas();           // uma só: sem barra "1 de 1"

    // O que o assistente propôs e o ler-fatura não traz
    const set = (campo, v) => { const el = document.getElementById(campo); if (el && v != null && v !== "") el.value = v; };
    // A obra escolhida na linha da lista vale mais do que a proposta
    const obraNaLinha = document.querySelector(`.linha-por-validar[data-id="${id}"] .pv-obra`)?.value;
    set("movObra", obraNaLinha || d.obra_id);
    set("movCategoria", d.categoria_id);
    set("movEstado", d.estado_pagamento);
    if (d.observacoes) set("movObs", d.observacoes);
    actualizarResumoLinhas();
}

// Aceitar sem abrir: enche o mesmo formulário sem o mostrar e grava como se
// fosse o botão Guardar (linhas, stock, preços, fornecedor novo, tudo igual).
// Se a gravação parar por alguma coisa (fornecedor novo recusado, referência
// repetida...), o formulário abre com a mensagem para se resolver ali.
async function aceitarPorValidar(id, btn) {
    const r = _porValidar.find(x => x.id === id);
    if (!r) return;
    const linha = btn?.closest(".linha-por-validar");
    linha?.querySelectorAll("button, select").forEach(b => b.disabled = true);
    if (btn) btn.textContent = "A gravar…";
    try {
        await abrirPorValidar(id, { escondido: true });
        await guardarMovimento();
    } catch (e) {
        console.error("aceitarPorValidar:", e);
    }
    // Gravou: guardarMovimento fecha o formulário e limpa _validacaoActual
    if (_validacaoActual?.id === id) {
        const modal = document.getElementById("modalMovimento");
        if (modal) { modal.style.display = ""; modal.classList.remove("hidden"); }
        activarLeituraBarcode();
        linha?.querySelectorAll("button, select").forEach(b => b.disabled = false);
        if (btn) btn.textContent = "✓ Aceitar";
        obraEscolhidaPorValidar(id);
        return;
    }
    const d = r.documento || {};
    avisoRapido(`✓ Gravada: ${d.fornecedor_nome || "fatura"} ${d.numero_documento || ""} · ` +
        `${Number(d.total_com_iva || 0).toFixed(2)} €`);
}

// Aviso curto no fundo do ecrã, que desaparece sozinho (o do formulário só
// se vê com o formulário aberto)
function avisoRapido(msg) {
    let el = document.getElementById("avisoRapido");
    if (!el) {
        el = document.createElement("div");
        el.id = "avisoRapido";
        el.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:9999;" +
            "max-width:calc(100vw - 32px);background:#1f3a2c;color:#cfe8d8;border:1px solid rgba(143,191,160,.45);" +
            "border-radius:10px;padding:10px 16px;font-size:14px;box-shadow:0 6px 20px rgba(0,0,0,.35);" +
            "transition:opacity .3s;pointer-events:none";
        document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = "1";
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = "0"; }, 3500);
}

async function rejeitarPorValidar(id) {
    const r = _porValidar.find(x => x.id === id);
    const nome = r ? `${r.documento?.fornecedor_nome || ""} ${r.documento?.numero_documento || ""}`.trim() : "esta fatura";
    if (!confirm(`Rejeitar ${nome}? Não entra no Financeiro e sai da lista.`)) return;
    const { error } = await SB.from("faturas_por_validar")
        .update({ estado: "rejeitada", decidido_em: new Date().toISOString() })
        .eq("id", id);
    if (error) { console.error(error); alert("Não foi possível rejeitar."); return; }
    await carregarPorValidar();
}

// Vários ficheiros de uma vez: lê-se um a um e junta-se tudo à mesma fila.
async function lerFicheirosFatura(ficheiros) {
    const lista = [...(ficheiros || [])];
    if (!lista.length) return;

    const todas = [];
    const falhas = [];   // [{nome, erro}] para dizer no fim porque falhou
    for (let i = 0; i < lista.length; i++) {
        if (lista.length > 1) {
            mostrarFeedbackQR(`A ler ficheiro ${i + 1} de ${lista.length}…`, "warn");
        }
        const docs = await lerFicheiroFatura(lista[i], true, falhas);
        todas.push(...(docs || []));
        // Teto diário atingido: os ficheiros seguintes falhavam todos à toa.
        if (falhas.some(f => f.limite)) {
            const resto = lista.length - i - 1;
            if (resto) falhas.push({ nome: `${resto} por ler`, erro: `${resto} ficheiro${resto > 1 ? "s" : ""} ficou por ler` });
            break;
        }
    }

    // Antes só se dizia "nenhum documento", e o erro de cada ficheiro
    // ficava escondido por baixo da mensagem seguinte.
    const resumoFalhas = () => {
        const motivos = [...new Set(falhas.map(f => f.erro))];
        return `${falhas.length} de ${lista.length} ficheiro${lista.length > 1 ? "s" : ""} não ` +
               `${falhas.length > 1 ? "foram lidos" : "foi lido"}: ${motivos.slice(0, 2).join(" · ")}`;
    };

    if (!todas.length) {
        mostrarFeedbackQR(falhas.length ? resumoFalhas() : "Não foi reconhecido nenhum documento.", "err");
        return;
    }

    _filaFaturas = todas;
    _filaTotal   = todas.length;
    await proximaFaturaDaFila();

    if (falhas.length) {
        mostrarFeedbackQR(`${todas.length} documento${todas.length > 1 ? "s" : ""} lido${todas.length > 1 ? "s" : ""}. ` + resumoFalhas(), "warn");
    } else if (todas.length > 1) {
        mostrarFeedbackQR(`${todas.length} documentos lidos. Grava este e o seguinte entra sozinho.`, "ok");
    }
}

// Lê um ficheiro. Com emFila=true devolve as faturas em vez de as mostrar;
// se falhar, junta {nome, erro} a `falhas` para o lote o dizer no fim.
async function lerFicheiroFatura(ficheiro, emFila = false, falhas = null) {
    if (!ficheiro) return null;

    const btn = document.getElementById("btnLerFatura");
    const textoBtn = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "⏳ A ler…"; }
    if (!emFila) mostrarFeedbackQR("A ler o documento… demora alguns segundos.", "warn");

    try {
        // Fotos do iPhone vêm em HEIC, que a IA não aceita (só JPEG, PNG,
        // GIF, WebP), e com 5–7 MB. Passam a JPEG reduzido antes de enviar.
        if (ehImagem(ficheiro)) {
            try { ficheiro = await prepararFoto(ficheiro); }
            catch (e) { throw new Error(`não consegui converter a foto (${e.message})`); }
        }

        const MAX = 8 * 1024 * 1024;
        if (ficheiro.size > MAX) throw new Error("tem mais de 8 MB. Digitaliza com menos qualidade.");

        const base64 = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload  = () => resolve(String(fr.result).split(",")[1]);
            fr.onerror = () => reject(new Error("Não foi possível abrir o ficheiro."));
            fr.readAsDataURL(ficheiro);
        });

        const { data: { session } } = await SB.auth.getSession();
        if (!session) throw new Error("Sessão expirada. Volta a entrar.");

        const r = await fetch(`${SUPABASE_URL}/functions/v1/ler-fatura`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({ ficheiro_base64: base64, tipo: ficheiro.type || "image/jpeg" }),
        });

        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
            const e = new Error(j.erro || `Erro ${r.status}`);
            e.limite = r.status === 429;
            throw e;
        }

        const docs = j.documentos || [];

        // Em lote, quem chamou é que trata das faturas todas.
        if (emFila) return docs;

        if (!docs.length) {
            mostrarFeedbackQR("Não foi reconhecido nenhum documento neste ficheiro.", "err");
            return null;
        }

        // Um ficheiro do scanner pode trazer várias: a primeira entra já,
        // as outras ficam em fila.
        _filaFaturas = docs;
        _filaTotal   = docs.length;
        await proximaFaturaDaFila();
        return docs;

    } catch (e) {
        console.error("lerFicheiroFatura:", e);
        falhas?.push({ nome: ficheiro.name, erro: e.message, limite: !!e.limite });
        mostrarFeedbackQR(`Não foi possível ler "${ficheiro.name}": ` + e.message, "err");
        return null;
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = textoBtn; }
        const inp = document.getElementById("ficheiroFatura");
        if (inp) inp.value = "";   // permite reler o mesmo ficheiro
    }
}

// -------------------------------------------------------
// RECIBO DE PAGAMENTO (ex.: "Recibo Cliente" da Casa Alves)
// O servidor já ligou o recibo às faturas da app. Aqui mostra-se a lista,
// e ao confirmar as escolhidas passam a "pago", com o recibo nas
// observações. Não se cria movimento, linhas de fatura nem stock.
// -------------------------------------------------------
let _reciboAberto = null;

function abrirReciboPagamento(doc) {
    document.getElementById("modalReciboPagamento")?.remove();
    _reciboAberto = doc;
    const eur = v => v == null ? "—" : Number(v).toFixed(2).replace(".", ",") + " €";
    const fats = doc.faturas_encontradas || [];
    const quem = doc.fornecedor_conhecido?.nome || doc.fornecedor_nome || "fornecedor";

    const linhas = fats.map((f, i) => {
        if (!f.encontrada) return `
            <div style="display:flex;gap:8px;padding:6px 0;font-size:13px;opacity:.65">
                <span style="width:18px">✕</span>
                <span>Fatura <b>${esc(f.numero)}</b> · ${eur(f.valor_pago)} · <i>não está na app</i></span>
            </div>`;
        const jaPaga = f.estado_pagamento === "pago";
        // Um pagamento parcial já não dá a fatura como paga por inteiro:
        // regista-se só a parte paga, por isso também vem marcado.
        const marcar = !jaPaga;
        return `
            <label style="display:flex;gap:8px;align-items:flex-start;padding:6px 0;font-size:13px;cursor:pointer">
                <input type="checkbox" class="reciboFatura" data-i="${i}" ${marcar ? "checked" : ""} ${jaPaga ? "disabled" : ""}
                    style="width:16px;height:16px;margin:2px 0 0">
                <span>Fatura <b>${esc(f.referencia)}</b> de ${esc(f.data_documento || "")} · ${eur(f.valor_total)}
                    ${f.obra ? `· obra ${esc(f.obra)}` : ""}
                    <span style="opacity:.7">· pago no recibo ${eur(f.valor_pago)}</span>
                    ${jaPaga ? ` <span style="color:#8fbfa0">(já está paga)</span>` : ""}
                    ${f.parcial ? ` <span style="color:#fb923c">(pagamento parcial: regista ${eur(f.valor_pago)} e ficam ${eur(Number(f.valor_total) - Number(f.valor_pago))} por pagar)</span>` : ""}
                </span>
            </label>`;
    }).join("") || `<div style="font-size:12px;opacity:.6">Não consegui ver que faturas este recibo paga.</div>`;

    const avisos = (doc.avisos || []).map(a => `<li>${esc(a)}</li>`).join("");
    const m = document.createElement("div");
    m.id = "modalReciboPagamento";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1400;display:flex;align-items:center;justify-content:center;padding:16px";
    m.innerHTML = `
    <div style="background:#25363f;border-radius:14px;width:100%;max-width:600px;max-height:90vh;overflow-y:auto;padding:22px;border:1px solid rgba(255,255,255,.08)">
        <div style="font-family:var(--font-title,sans-serif);font-size:18px;margin-bottom:4px">✅ Recibo de pagamento</div>
        <div style="font-size:12px;opacity:.65;margin-bottom:12px">
            ${esc(doc.numero_documento || "Recibo")} · ${esc(quem)} · ${esc(doc.data || "")} · recebido <b>${eur(doc.valor_recebido)}</b><br>
            Um recibo não é despesa nova nem material: só dá como pagas as faturas que já estão na app.
        </div>
        ${avisos ? `<ul style="background:rgba(251,146,60,.12);border:1px solid rgba(251,146,60,.3);color:#fb923c;border-radius:8px;padding:10px 10px 10px 28px;font-size:12px;margin:0 0 12px">${avisos}</ul>` : ""}
        <div style="font-size:12px;font-weight:600;margin-bottom:4px">Faturas que este recibo paga:</div>
        ${linhas}
        <div id="reciboMsg" style="display:none;color:#e09486;font-size:12px;margin-top:10px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
            <button type="button" class="btn-secondary" onclick="fecharReciboPagamento(false)">Agora não</button>
            <button type="button" class="btn-primary" id="btnGravarRecibo" onclick="gravarReciboPagamento()">✓ Dar como pagas</button>
        </div>
    </div>`;
    document.body.appendChild(m);
}

// Fecha o recibo e segue o lote: a seguinte do lote, ou fecha o movimento
// que ficou vazio por baixo.
async function fecharReciboPagamento(gravou) {
    document.getElementById("modalReciboPagamento")?.remove();
    _reciboAberto = null;
    if (gravou) {
        await carregarMovimentos();
        if (_painelObraActual) carregarPainelFinanceiro();
    }
    if (_filaFaturas.length) await proximaFaturaDaFila();
    else fecharModalMovimento();
}

async function gravarReciboPagamento() {
    const doc = _reciboAberto;
    if (!doc) return;
    const fats = doc.faturas_encontradas || [];
    const escolhidas = [...document.querySelectorAll("#modalReciboPagamento .reciboFatura:checked")]
        .map(x => fats[Number(x.dataset.i)]).filter(f => f?.id);
    const msg = document.getElementById("reciboMsg");
    if (!escolhidas.length) {
        msg.style.display = "block";
        msg.textContent = "Não escolheste nenhuma fatura. Usa \"Agora não\" para sair sem gravar.";
        return;
    }

    const btn = document.getElementById("btnGravarRecibo");
    btn.disabled = true; btn.textContent = "⏳ A gravar…";
    const nota = `Paga pelo recibo ${doc.numero_documento || "?"}` +
        (doc.data ? ` de ${doc.data.split("-").reverse().join("/")}` : "");
    try {
        let parciais = 0;
        for (const f of escolhidas) {
            if (f.parcial && f.valor_pago != null) {
                // Só a parte paga; a fatura continua por pagar até ao total
                await registarPagamentoFatura({ ...f, tipo: doc.emitida_por_nos ? "entrada" : "saida" },
                    { data: doc.data || new Date().toISOString().slice(0, 10), valor: f.valor_pago, recibo: doc.numero_documento });
                parciais++;
                continue;
            }
            const obs = f.observacoes && f.observacoes.includes(nota) ? f.observacoes
                      : [f.observacoes, nota].filter(Boolean).join(" · ");
            const { error } = await SB.from("movimentos_financeiros")
                .update({ estado_pagamento: "pago", observacoes: obs }).eq("id", f.id);
            if (error) throw new Error(error.message);
        }
        const inteiras = escolhidas.length - parciais;
        mostrarFeedbackQR(`Recibo ${doc.numero_documento || ""}: ` + [
            inteiras ? `${inteiras} fatura${inteiras === 1 ? "" : "s"} dada${inteiras === 1 ? "" : "s"} como paga${inteiras === 1 ? "" : "s"}` : "",
            parciais ? `${parciais} com pagamento parcial (o resto fica por pagar)` : "",
        ].filter(Boolean).join(", ") + ".", "ok");
        await fecharReciboPagamento(true);
    } catch (e) {
        console.error("gravarReciboPagamento:", e);
        msg.style.display = "block";
        msg.textContent = "Não foi possível gravar: " + e.message;
        btn.disabled = false; btn.textContent = "✓ Dar como pagas";
    }
}

function preencherMovimentoComFatura(d) {
    const set = (id, v) => { const el = document.getElementById(id); if (el && v != null && v !== "") el.value = v; };

    set("movReferencia", (d.numero_documento || "").substring(0, 80));
    set("movData", d.data);
    modoFaturaNossa(d.emitida_por_nos);
    if (d.emitida_por_nos) {
        // A nossa nota de crédito devolve dinheiro ao cliente: é saída
        set("movTipo", d.tipo_documento === "NC" ? "saida" : "entrada");
        set("movNif", d.cliente_nif);
        set("movFornecedor", d.cliente_conhecido?.nome || d.cliente_nome);
        set("movObra", d.obra_sugerida?.id);
        // Fatura-recibo já vem paga; fatura normal fica por receber
        set("movEstado", d.tipo_documento === "FR" ? "pago" : "por_pagar");
        const cat = [...(document.getElementById("movCategoria")?.options || [])]
            .find(o => /servi[cç]os prestados/i.test(o.textContent));
        if (cat && d.tipo_documento !== "NC") set("movCategoria", cat.value);
    } else {
        set("movTipo", d.tipo_documento === "NC" ? "entrada" : "saida");
        set("movNif", d.fornecedor_nif);
        set("movFornecedor", d.fornecedor_conhecido?.nome || d.fornecedor_nome);
        if (d.fornecedor_nif) verificarNif(d.fornecedor_nif, document.getElementById("movNifInfo"));
    }

    const total = Number(d.total_com_iva);
    const base  = Number(d.total_sem_iva);
    const iva   = Number(d.total_iva);
    if (total > 0) {
        set("movTotal", total.toFixed(2));
        if (base > 0) {
            set("movBase", base.toFixed(2));
            set("movIva", iva > 0 ? Math.round((iva / base) * 100) : 0);
        }
    }

    const obs = [];
    if (d.atcud) obs.push(`ATCUD: ${d.atcud}`);
    if (d.motivo_isencao_iva) obs.push(d.motivo_isencao_iva);
    if (obs.length) set("movObs", obs.join(" · "));

    setTimeout(() => document.getElementById("movObra")?.focus(), 200);
}

async function mostrarLinhasFatura(d) {
    await carregarArtigosESinonimos();

    // Cada linha já chega com artigo, ou tenta-se reconhecer pela descrição
    _linhasFaturaLidas = (d.linhas || []).map((l, i) => {
        // Na fatura nossa as linhas são o que vendemos: não são artigos comprados
        const artigoId = _movEmitidaPorNos ? null : (l.artigo_id || artigoParaTexto(l.descricao));
        return { ...l, ordem: i, artigo_id: artigoId, stock: l.stock ?? sugerirEntradaStock(artigoId, l) };
    });
    await carregarUltimosPrecos(_linhasFaturaLidas.map(l => l.artigo_id));

    const wrap  = document.getElementById("faturaLinhasWrap");
    const tbody = document.querySelector("#tabelaFaturaLinhas tbody");
    const avisosEl = document.getElementById("faturaAvisos");
    if (!wrap || !tbody) return;

    // Avisos do servidor: totais que não batem, fatura repetida, IBAN diferente
    if (d.avisos?.length) {
        avisosEl.innerHTML = d.avisos.map(a => `
            <div style="background:rgba(251,146,60,.12);border:1px solid rgba(251,146,60,.3);color:#9a5b04;border-radius:6px;padding:6px 10px;font-size:12px;margin-bottom:4px">
                ${esc(a)}
            </div>`).join("");
        avisosEl.style.display = "block";
    } else {
        avisosEl.style.display = "none";
        avisosEl.innerHTML = "";
    }

    tbody.innerHTML = _linhasFaturaLidas.map((l, i) => `
        <tr data-i="${i}">
            <td style="padding:4px 6px"><input value="${esc(l.descricao || "")}" data-campo="descricao"
                style="width:100%;padding:4px 6px;border-radius:5px;font-size:12px"></td>
            <td style="padding:4px 6px">
                <select data-campo="artigo" onchange="aoEscolherArtigoLinha(this)"
                    style="width:100%;padding:4px 6px;border-radius:5px;font-size:12px">
                    ${opcoesArtigos(l.artigo_id)}
                </select>
                <div class="linha-preco-ant" style="font-size:11px;margin-top:2px;line-height:1.3"></div>
            </td>
            <td style="padding:4px 6px"><input type="number" step="0.001" value="${l.quantidade ?? ""}" data-campo="quantidade"
                style="width:100%;padding:4px 6px;border-radius:5px;font-size:12px;text-align:right"></td>
            <td style="padding:4px 6px"><input value="${esc(l.unidade || "")}" data-campo="unidade"
                style="width:100%;padding:4px 6px;border-radius:5px;font-size:12px"></td>
            <td style="padding:4px 6px"><input type="number" step="0.01" value="${l.preco_unitario ?? ""}" data-campo="preco_unitario"
                style="width:100%;padding:4px 6px;border-radius:5px;font-size:12px;text-align:right"></td>
            <td style="padding:4px 6px"><input type="number" step="0.01" value="${l.valor_total ?? ""}" data-campo="valor_total"
                style="width:100%;padding:4px 6px;border-radius:5px;font-size:12px;text-align:right"></td>
            <td style="padding:4px 6px;text-align:center">
                <input type="checkbox" data-campo="stock" ${l.stock ? "checked" : ""}
                    title="Dar entrada desta quantidade no inventário"
                    style="width:16px;height:16px;cursor:pointer">
            </td>
            <td style="padding:4px 6px;text-align:center">
                <button type="button" onclick="this.closest('tr').remove(); actualizarResumoLinhas()"
                    style="background:rgba(224,148,134,.1);border:none;border-radius:5px;padding:4px 6px;cursor:pointer;font-size:12px">✕</button>
            </td>
        </tr>`).join("");

    // Comparação com o último preço pago, e a recalcular enquanto se corrige
    tbody.querySelectorAll("tr").forEach(tr => {
        actualizarPrecoAnterior(tr);
        tr.querySelector('[data-campo="preco_unitario"]')
          ?.addEventListener("input", () => actualizarPrecoAnterior(tr));
        tr.querySelector('[data-campo="stock"]')
          ?.addEventListener("change", actualizarResumoLinhas);
    });

    wrap.style.display = "block";
    actualizarResumoLinhas();
}

// Lê as linhas tal como estão no ecrã (já com as correções do utilizador)
function linhasFaturaDoEcra() {
    return [...document.querySelectorAll("#tabelaFaturaLinhas tbody tr")].map((tr, i) => {
        const v = (campo) => tr.querySelector(`[data-campo="${campo}"]`)?.value ?? "";
        const artigo = v("artigo");
        return {
            descricao_original: v("descricao").trim(),
            artigo_id:      artigo && artigo !== "__novo__" ? artigo : null,
            quantidade:     v("quantidade")     !== "" ? parseFloat(v("quantidade"))     : null,
            unidade:        v("unidade").trim() || null,
            preco_unitario: v("preco_unitario") !== "" ? parseFloat(v("preco_unitario")) : null,
            valor_total:    v("valor_total")    !== "" ? parseFloat(v("valor_total"))    : null,
            ordem: i,
            // Só para o ecrã: não é coluna de fatura_linhas, é retirado
            // antes de gravar e usado para a entrada em inventário.
            stock: !!tr.querySelector('[data-campo="stock"]')?.checked,
        };
    }).filter(l => l.descricao_original);
}

function actualizarResumoLinhas() {
    const el = document.getElementById("faturaLinhasResumo");
    if (!el) return;
    const linhas = linhasFaturaDoEcra();
    const soma   = linhas.reduce((s, l) => s + (l.valor_total || 0), 0);
    const base   = parseFloat(document.getElementById("movBase")?.value) || 0;
    const difere = base > 0 && Math.abs(soma - base) > 0.05;
    const paraStock = linhas.filter(l => l.stock && l.artigo_id && Number(l.quantidade) > 0).length;
    el.innerHTML = `${linhas.length} linha${linhas.length === 1 ? "" : "s"} · soma ${soma.toFixed(2)} €` +
        (difere ? ` <span style="color:#9a5b04">— não bate com a base de ${base.toFixed(2)} €</span>` : "") +
        (paraStock ? ` · ${paraStock} ${paraStock === 1 ? "dá" : "dão"} entrada em stock` : "");
}

function limparLinhasFatura() {
    _linhasFaturaLidas = [];
    const wrap = document.getElementById("faturaLinhasWrap");
    const tbody = document.querySelector("#tabelaFaturaLinhas tbody");
    if (tbody) tbody.innerHTML = "";
    if (wrap) wrap.style.display = "none";
}

// Depois de as linhas estarem gravadas (com os preços e o stock, pela
// gravar_linhas_fatura): aprender os sinónimos das descrições.
async function aprenderDaFatura(linhas) {
    const comArtigo = (linhas || []).filter(l => l.artigo_id);
    if (!comArtigo.length) return;

    // 1) Aprender: a descrição desta fatura passa a reconhecer o artigo
    const sinonimos = [];
    comArtigo.forEach(l => {
        const n = normalizarTextoArtigo(l.descricao_original);
        if (!n) return;
        if (_sinonimosFatura[n] === l.artigo_id) return;            // já aprendido
        const art = _artigosFatura.find(a => a.id === l.artigo_id);
        if (art && normalizarTextoArtigo(art.descricao) === n) return;  // é o próprio nome
        sinonimos.push({ texto: n, artigo_id: l.artigo_id, origem: "correcao" });
    });
    if (sinonimos.length) {
        const { error } = await SB.from("artigo_sinonimos")
            .upsert(sinonimos, { onConflict: "texto" });
        if (error) console.error("sinónimos:", error);
        else sinonimos.forEach(s => { _sinonimosFatura[s.texto] = s.artigo_id; });
    }

    // 2) Os preços e o preço actual de cada artigo já foram gravados pela
    //    gravar_linhas_fatura. Aqui só se refresca o que o ecrã guardou em
    //    memória, numa só consulta para todos os artigos.
    const ids = [...new Set(comArtigo.map(l => l.artigo_id))];
    ids.forEach(id => { delete _ultimosPrecos[id]; });
    const { data: arts } = await SB.from("artigos").select("id, preco_atual").in("id", ids);
    (arts || []).forEach(x => {
        const a = _artigosFatura.find(y => y.id === x.id);
        if (a) a.preco_atual = x.preco_atual;
    });
}

function mostrarFeedbackQR(msg, tipo) {
    // Feedback visual no modal — sem alert()
    let el = document.getElementById("qrFeedbackBar");
    if (!el) {
        el = document.createElement("div");
        el.id = "qrFeedbackBar";
        el.style.cssText = "border-radius:8px;padding:10px 14px;font-size:13px;font-weight:500;margin-bottom:12px;transition:opacity .3s;display:flex;align-items:center;gap:8px";
        // Inserir no início do modal, depois do título
        const modal = document.getElementById("modalMovimento");
        const conteudo = modal?.querySelector(".modal-content, .modal-body") || modal;
        conteudo?.insertBefore(el, conteudo.firstChild);
    }
    const cores = {
        ok:   { bg: "rgba(143,191,160,.15)",  border: "rgba(143,191,160,.3)",  color: "#8fbfa0" },
        warn: { bg: "rgba(251,146,60,.15)",   border: "rgba(251,146,60,.3)",  color: "#fb923c" },
        err:  { bg: "rgba(224,148,134,.15)",  border: "rgba(224,148,134,.3)", color: "#e09486" },
    };
    const c = cores[tipo] || cores.warn;
    el.style.background   = c.bg;
    el.style.border       = `1px solid ${c.border}`;
    el.style.color        = c.color;
    el.style.opacity      = "1";
    el.textContent        = msg;
    el.style.display      = "flex";
    // Auto-esconder após 6s
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.style.display="none", 300); }, 6000);
}



// =======================================================
// VISÃO GERAL
// O primeiro separador: o estado da casa num ecrã. O que precisa de
// decisão em cima, os números do mês a seguir, as obras, e os caminhos
// para o resto. Nada aqui é novo — é o que já está noutros separadores,
// reunido para não se ter de ir a cada um ver se há alguma coisa.
// =======================================================
const VG_SUBIDA_PC = 5;    // a partir daqui, um preço que sobe é para avisar
const _vgListas = {};      // o que cada aviso encontrou, para a lista rápida

async function initVisaoGeral() {
    document.getElementById("vgActualizar")?.addEventListener("click", carregarVisaoGeral, { once: true });
    await carregarVisaoGeral();
}

async function carregarVisaoGeral() {
    const btn = document.getElementById("vgActualizar");
    if (btn) { btn.disabled = true; btn.textContent = "A ler…"; }

    await Promise.all([vgCarregarAlertas(), vgCarregarPontoHoje(), vgCarregarNumeros(), vgCarregarObras(), vgCarregarAtalhos()]);

    if (btn) {
        btn.disabled = false;
        btn.textContent = "Actualizar";
        btn.addEventListener("click", carregarVisaoGeral, { once: true });
    }
}

const vgEuros = (n) =>
    new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(Number(n) || 0);

// ---------- Hoje no ponto ----------
// Quem estava planeado para hoje e onde marcou (ou não). As saídas por
// marcar (de dias anteriores, ou de hoje depois das 18h30) têm o botão
// "Lembrar", que abre o WhatsApp com a mensagem pronta para o trabalhador.
const diaLisboa = d => new Date(d).toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
const horaLisboa = d => new Date(d).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });

// WhatsApp com uma mensagem pronta para um número (ver linkWhatsApp, que é
// a do link da Área do cliente)
function linkWhatsAppTexto(telefone, texto) {
    const tel = telefoneWhatsApp(telefone);
    if (!tel) return null;
    const msg = encodeURIComponent(texto);
    return eTelemovel() ? `whatsapp://send?phone=${tel}&text=${msg}` : `https://wa.me/${tel}?text=${msg}`;
}

// E-mail da Área do cliente: abre o Gmail já na conta geralmaiasolutions,
// com o destinatário, o assunto e o texto preenchidos. Não envia sozinho:
// o Alcindo vê e carrega em Enviar. (Sem palavras-passe nem chaves na app.)
const EMAIL_AREA_CLIENTE = "geralmaiasolutions@gmail.com";
function linkEmailCliente(email, assunto, corpo) {
    if (!email || !/@/.test(email)) return null;
    const q = new URLSearchParams({ authuser: EMAIL_AREA_CLIENTE, view: "cm", fs: "1", to: email, su: assunto, body: corpo });
    return "https://mail.google.com/mail/?" + q.toString();
}

async function vgCarregarPontoHoje() {
    const cont = document.getElementById("vgPontoHoje");
    if (!cont) return;
    const hoje = diaLisboa(Date.now());
    const desde = new Date(Date.now() - 6 * 86400000).toISOString();
    // A tabela ponto não tem chave estrangeira para obras, por isso o nome
    // da obra não vem junto ("obras(nome)" fazia falhar a leitura toda)
    const [fRes, pRes, tRes, oRes] = await Promise.all([
        SB.from("funcionarios").select("id, nome, telemovel").eq("ativo", true).order("nome"),
        SB.from("ponto").select("funcionario_id, obra_id, datahora, tipo, a_rever")
            .gte("datahora", desde).order("datahora"),
        SB.from("tarefas").select("obra_id, estado, obras(nome), tarefa_funcionarios(funcionario_id)")
            .eq("data_prevista", hoje).neq("estado", "cancelada"),
        SB.from("obras").select("id, nome"),
    ]);
    const nomeObra = new Map((oRes.data || []).map(o => [o.id, o.nome]));
    (pRes.data || []).forEach(p => { p.obras = { nome: nomeObra.get(p.obra_id) }; });
    if (fRes.error || pRes.error) {
        console.error(fRes.error || pRes.error);
        cont.innerHTML = '<div style="padding:14px 0;font-size:13px;opacity:.7">Não foi possível ler o ponto de hoje.</div>';
        return;
    }
    const plan = {};   // funcionário → obras planeadas hoje
    (tRes.data || []).forEach(t => (t.tarefa_funcionarios || []).forEach(tf => {
        (plan[tf.funcionario_id] ||= new Map()).set(t.obra_id, t.obras?.nome || "obra");
    }));
    const porFunc = {};
    (pRes.data || []).forEach(p => (porFunc[p.funcionario_id] ||= []).push(p));
    const tardeHoje = Number(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Lisbon" }).replace(":", "")) >= 1830;

    const linhas = (fRes.data || []).map(f => {
        const marcas = porFunc[f.id] || [];
        const deHoje = marcas.filter(m => diaLisboa(m.datahora) === hoje);
        const ultima = marcas[marcas.length - 1];
        const planeadas = plan[f.id] ? [...plan[f.id].entries()] : [];
        // Saída por marcar: a última marcação é uma entrada de outro dia, ou
        // de hoje já ao fim da tarde
        const aberta = ultima?.tipo === "entrada" && (diaLisboa(ultima.datahora) !== hoje || tardeHoje) ? ultima : null;
        let estado, cor = "rgba(255,255,255,.55)";
        if (deHoje.length) {
            const ent = deHoje.find(m => m.tipo === "entrada");
            const sai = [...deHoje].reverse().find(m => m.tipo === "saida");
            const obraNome = (ent || deHoje[0]).obras?.nome || "obra";
            const foraDoPlano = planeadas.length && !planeadas.some(([id]) => id === (ent || deHoje[0]).obra_id);
            estado = `${ent ? "Entrou " + horaLisboa(ent.datahora) : ""}${sai && (!ent || sai.datahora > ent.datahora) ? " · saiu " + horaLisboa(sai.datahora) : ""} em ${esc(obraNome)}`
                + (foraDoPlano ? ` <span style="color:#fb923c">(planeado: ${esc(planeadas.map(x => x[1]).join(", "))})</span>` : "");
            cor = foraDoPlano ? "#fb923c" : "#8fbfa0";
        } else if (planeadas.length) {
            estado = `Sem marcação · planeado em ${esc(planeadas.map(x => x[1]).join(", "))}`;
            cor = "#e09486";
        } else {
            return aberta ? { f, estado: "Sem marcação hoje", cor, aberta, ordem: 2 } : null;
        }
        return { f, estado, cor, aberta, ordem: cor === "#e09486" ? 0 : cor === "#fb923c" ? 1 : 3 };
    }).filter(Boolean).sort((a, b) => a.ordem - b.ordem);

    if (!linhas.length) {
        cont.innerHTML = '<div style="padding:14px 0;font-size:14px;opacity:.7">Ninguém planeado nem a marcar hoje.</div>';
        return;
    }
    cont.innerHTML = linhas.map(l => {
        let aviso = "", botao = "";
        if (l.aberta) {
            const diaAb = diaLisboa(l.aberta.datahora), hAb = horaLisboa(l.aberta.datahora);
            const quando = diaAb === hoje ? "hoje" : "no dia " + dataCurta(diaAb).slice(0, 5);
            const texto = `Olá ${l.f.nome.split(" ")[0]}, ${quando} marcaste a entrada às ${hAb} e ainda não marcaste a saída. Abre a app do ponto e diz a que horas saíste. Obrigado!`;
            const url = linkWhatsAppTexto(l.f.telemovel, texto);
            aviso = `<div style="font-size:12px;color:#fb923c;margin-top:2px">Saída por marcar: entrada ${esc(quando)} às ${hAb}</div>`;
            botao = url
                ? `<a class="btn-secondary" style="font-size:12px;padding:4px 12px;flex-shrink:0;text-decoration:none" href="${esc(url)}" target="_blank" rel="noopener noreferrer">📲 Lembrar</a>`
                : `<span style="font-size:11px;opacity:.6;flex-shrink:0">sem telemóvel na ficha</span>`;
        }
        return `<div class="vg-linha">
            <span class="vg-linha-ponto" style="background:${l.cor}"></span>
            <div class="vg-linha-txt">
                <div class="vg-linha-tit">${esc(l.f.nome)}</div>
                <div class="vg-linha-sub">${l.estado}</div>
                ${aviso}
            </div>
            ${botao}
        </div>`;
    }).join("");
}

// ---------- O que precisa de decisão ----------
async function vgCarregarAlertas() {
    const cont = document.getElementById("vgAlertas");
    if (!cont) return;
    cont.innerHTML = '<div style="padding:14px 0;font-size:13px;opacity:.6">A ver…</div>';

    // As respostas dos clientes vêm primeiro, uma linha cada, com o
    // comentário à vista: é o cliente à espera de uma resposta nossa.
    const alertas = [];
    try { alertas.push(...await vgRespostasClientes()); }
    catch (e) { console.warn("vgRespostasClientes", e); }
    try { const a = await vgPedidosClientes(); if (a) alertas.push(a); }
    catch (e) { console.warn("vgPedidosClientes", e); }
    try { const a = await vgExtrasRespondidos(); if (a) alertas.push(a); }
    catch (e) { console.warn("vgExtrasRespondidos", e); }
    try { const a = await vgDaEquipa(); if (a) alertas.push(a); }
    catch (e) { console.warn("vgDaEquipa", e); }
    for (const procurar of [vgCortesPorAprovar, vgPedidosPorValidar, vgPrecosSubiram, vgDespesasSemObra,
                            vgFaturasPorPagar, vgStockAbaixoMinimo, vgTarefasAtrasadas, vgPontoParaCorrigir]) {
        try { const a = await procurar(); if (a) alertas.push(a); }
        catch (e) { console.warn(procurar.name, e); }
    }

    if (!alertas.length) {
        cont.innerHTML = '<div style="padding:14px 0;font-size:14px;opacity:.7">' +
            'Nada à tua espera. Nem preços fora do normal, nem faturas por imputar, nem tarefas atrasadas.</div>';
        return;
    }

    cont.innerHTML = alertas.map(a => `
        <div class="vg-linha">
            <span class="vg-linha-ic" style="background:${a.cor}">${a.icone}</span>
            <div class="vg-linha-txt">
                <div class="vg-linha-tit">${esc(a.titulo)}</div>
                <div class="vg-linha-sub">${esc(a.sub)}</div>
            </div>
            ${a.lista || a.fluxo || a.tab || a.ir || a.orc || a.accao ? `<button class="btn-secondary" style="font-size:12px;padding:4px 12px;flex-shrink:0"
                        onclick="${a.lista ? `abrirListaRapida('${a.lista}')`
                                 : a.accao ? vgAccaoOnclick(a.accao)
                                 : a.fluxo ? `abrirFluxoFiltrado(${esc(JSON.stringify(a.fluxo))})`
                                 : a.orc ? `abrirOrcamentoPeloNumero(${esc(JSON.stringify(a.orc))})`
                                 : a.tab ? `abrirTab('${a.tab}')` : `location.href='${a.ir}'`}">Ver</button>` : ""}
        </div>`).join("");
}

// A acção do botão "Ver" vem como { fn, arg }: só correm funções desta lista
// e o argumento entra como texto JSON escapado, nunca colado no código.
const VG_ACCOES = new Set(["abrirPontoParaCorrigir", "abrirExtrasRespondidos"]);
function vgAccaoOnclick(a) {
    if (!a || !VG_ACCOES.has(a.fn)) return "";
    return `${a.fn}(${esc(JSON.stringify(a.arg ?? null))})`;
}

async function vgRespostasClientes() {
    const { data } = await SB.from("orcamento_respostas")
        .select("resposta, comentario, created_at, orcamentos(numero, cliente_nome, obras(nome))")
        .is("tratada_em", null).order("created_at");
    return (data || []).map(r => {
        const o = r.orcamentos || {};
        const quando = new Date(r.created_at).toLocaleString("pt-PT",
            { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        const quem = o.cliente_nome || o.obras?.nome || "Cliente";
        const aceite = r.resposta === "aceite", recusa = r.resposta === "recusa";
        return { icone: aceite ? "✅" : recusa ? "❌" : "💬", cor: "rgba(181,136,99,.22)",
                 titulo: `${quem} ${aceite ? "aceitou" : recusa ? "recusou" : "comentou"} o orçamento ${o.numero || ""}`.trim(),
                 sub: (r.comentario ? `"${r.comentario}"` : aceite ? "Falta confirmares o aceite" : recusa ? "Sem motivo" : "Sem comentário")
                      + ` · ${quando}`,
                 orc: o.numero || "" };
    });
}

// Abre a lista de orçamentos já filtrada por um número (a resposta do
// cliente aparece por baixo do estado, com os botões para a tratar)
function abrirOrcamentoPeloNumero(numero) {
    const pesq = document.getElementById("pesquisaOrcamentos");
    if (pesq) pesq.value = numero || "";
    abrirTab("orcamentos");
    if (typeof switchOrcSub === "function") switchOrcSub("clientes");
}

// Pedidos que os clientes escreveram na Área do cliente, por responder
async function vgPedidosClientes() {
    const { data, error } = await SB.from("cliente_pedidos").select("id, tipo, clientes(nome)").eq("estado", "novo");
    if (error || !data?.length) return null;   // sem o SQL novo a tabela não existe
    const recl = data.filter(p => p.tipo === "reclamacao").length;
    const quem = [...new Set(data.map(p => p.clientes?.nome || "Cliente"))];
    return { icone: recl ? "⚠️" : "✉️", cor: "rgba(181,136,99,.22)",
             titulo: (data.length === 1 ? "1 pedido de cliente" : `${data.length} pedidos de clientes`) + (recl ? ` (${recl} reclamaç${recl === 1 ? "ão" : "ões"})` : ""),
             sub: quem.slice(0, 3).join(", ") + (quem.length > 3 ? "…" : "") + " · a resposta aparece na Área do cliente",
             lista: "pedidosCliente" };
}

// O que a equipa publicou da obra (área do funcionário): problemas em
// aberto e publicações que ainda não viste
async function vgDaEquipa() {
    const { data, error } = await SB.from("obra_publicacoes")
        .select("id, problema, urgente, estado, obras(nome)")
        .or("estado.eq.aberto,and(problema.eq.false,visto_em.is.null)");
    if (error || !data?.length) return null;   // sem o SQL novo a tabela não existe
    const probs = data.filter(p => p.estado === "aberto"), urg = probs.filter(p => p.urgente).length;
    const novas = data.length - probs.length;
    const obras = [...new Set(data.map(p => p.obras?.nome || "obra"))];
    const partes = [];
    if (probs.length) partes.push((probs.length === 1 ? "1 problema da obra" : `${probs.length} problemas da obra`) + (urg ? ` (${urg} urgente${urg === 1 ? "" : "s"})` : ""));
    if (novas) partes.push(novas === 1 ? "1 publicação nova" : `${novas} publicações novas`);
    return { icone: urg ? "🔴" : probs.length ? "⚠️" : "📷", cor: urg ? "rgba(165,72,61,.18)" : "rgba(181,136,99,.22)",
             titulo: "Da equipa: " + partes.join(" e "),
             sub: obras.slice(0, 3).join(", ") + (obras.length > 3 ? "…" : "") + " · fotos e notas de quem está na obra",
             lista: "equipa" };
}

// Cortes semanais das obras à espera de aprovação
async function vgCortesPorAprovar() {
    const { data, error } = await SB.from("cortes_semanais").select("id, obras(nome)").eq("estado", "pendente");
    if (error || !data?.length) return null;   // sem o SQL novo a tabela não existe
    const obras = [...new Set(data.map(c => c.obras?.nome || "obra"))];
    return { icone: "📏", cor: "rgba(181,136,99,.22)",
             titulo: data.length === 1 ? "1 corte semanal por aprovar" : `${data.length} cortes semanais por aprovar`,
             sub: obras.slice(0, 3).join(", ") + (obras.length > 3 ? "…" : "") + " · o cliente só vê a % depois de aprovares",
             lista: "cortes" };
}

async function vgPedidosPorValidar() {
    const { count } = await SB.from("pedidos").select("id", { count: "exact", head: true }).eq("estado", "rascunho");
    if (!count) return null;
    return { icone: "🛒", cor: "rgba(0,0,0,.06)",
             titulo: count === 1 ? "1 pedido de material por validar" : `${count} pedidos de material por validar`,
             sub: "Vieram do assistente e estão à espera de ti", ir: "assistente.html?f=pedidos" };
}

async function vgPrecosSubiram() {
    _vgListas.precos = [];
    const { data } = await SB.from("precos")
        .select("artigo_id, preco, data, artigos(descricao)")
        .order("data", { ascending: false }).limit(400);
    if (!data?.length) return null;

    const porArtigo = {};
    data.forEach(p => { (porArtigo[p.artigo_id] ||= []).push(p); });

    const subidas = [];
    Object.values(porArtigo).forEach(lista => {
        if (lista.length < 2) return;
        const [novo, anterior] = lista;
        const a = Number(anterior.preco), n = Number(novo.preco);
        if (!(a > 0) || !(n > a)) return;
        const pc = ((n - a) / a) * 100;
        if (pc >= VG_SUBIDA_PC) subidas.push({ id: novo.artigo_id, nome: novo.artigos?.descricao || "artigo", pc,
                                               antes: a, agora: n, dAntes: anterior.data, dAgora: novo.data });
    });
    if (!subidas.length) return null;

    subidas.sort((x, y) => y.pc - x.pc);
    _vgListas.precos = subidas;
    return { icone: "📄", cor: "rgba(181,136,99,.22)",
             titulo: subidas.length === 1 ? "Preço acima do anterior" : `${subidas.length} preços acima do anterior`,
             sub: `+${subidas[0].pc.toFixed(0)}% em ${subidas[0].nome}`, lista: "precos" };
}

async function vgDespesasSemObra() {
    const { count } = await SB.from("movimentos_financeiros")
        .select("id", { count: "exact", head: true })
        .is("obra_id", null).eq("tipo", "saida").eq("ativo", true);
    if (!count) return null;
    return { icone: "🧾", cor: "rgba(0,0,0,.06)",
             titulo: count === 1 ? "1 despesa sem obra" : `${count} despesas sem obra`,
             sub: "Não entram no custo de nenhuma obra", lista: "semObra" };
}

async function vgFaturasPorPagar() {
    const { data, count } = await SB.from("movimentos_financeiros")
        .select("valor_total", { count: "exact" })
        .neq("estado_pagamento", "pago").eq("tipo", "saida").eq("ativo", true).limit(200);
    if (!count) return null;
    const soma = (data || []).reduce((s, m) => s + Number(m.valor_total || 0), 0);
    return { icone: "💶", cor: "rgba(165,72,61,.10)",
             titulo: count === 1 ? "1 fatura por pagar" : `${count} faturas por pagar`,
             sub: vgEuros(soma), lista: "porPagar" };
}

async function vgStockAbaixoMinimo() {
    _vgListas.stock = [];
    const [{ data: arts }, { data: movs }] = await Promise.all([
        SB.from("artigos").select("id, descricao, stock_inicial, stock_minimo").eq("ativo", true).gt("stock_minimo", 0),
        SB.from("movimentos_stock").select("artigo_id, tipo_movimento, quantidade"),
    ]);
    if (!arts?.length) return null;

    const saldo = {};
    (movs || []).forEach(m => {
        const q = Number(m.quantidade) || 0;
        const entra = m.tipo_movimento === "entrada" || m.tipo_movimento === "ajuste_entrada";
        saldo[m.artigo_id] = (saldo[m.artigo_id] || 0) + (entra ? q : -q);
    });
    const abaixo = arts.filter(a => (Number(a.stock_inicial) || 0) + (saldo[a.id] || 0) < Number(a.stock_minimo))
        .map(a => ({ ...a, actual: (Number(a.stock_inicial) || 0) + (saldo[a.id] || 0) }));
    if (!abaixo.length) return null;
    _vgListas.stock = abaixo;

    return { icone: "📦", cor: "rgba(0,0,0,.06)",
             titulo: abaixo.length === 1 ? "1 artigo abaixo do mínimo" : `${abaixo.length} artigos abaixo do mínimo`,
             sub: abaixo.slice(0, 3).map(a => a.descricao).join(", ") + (abaixo.length > 3 ? "…" : ""),
             lista: "stock" };
}

async function vgTarefasAtrasadas() {
    const hoje = new Date().toISOString().slice(0, 10);
    const { data, count } = await SB.from("tarefas")
        .select("descricao, obras(nome)", { count: "exact" })
        .lt("data_prevista", hoje).not("estado", "in", "(concluida,cancelada)").limit(5);
    if (!count) return null;
    return { icone: "⏰", cor: "rgba(181,136,99,.22)",
             titulo: count === 1 ? "1 tarefa atrasada" : `${count} tarefas atrasadas`,
             sub: data?.[0]?.obras?.nome || "sem obra", lista: "tarefas" };
}

// Marcações de ponto por ver ou corrigir, neste mês e no anterior (no
// início do mês as do mês passado ainda contam para os ordenados).
async function vgPontoParaCorrigir() {
    if (typeof itensParaCorrigir !== "function") return null;
    const hoje = new Date();
    const meses = [[hoje.getFullYear(), hoje.getMonth() + 1],
                   [new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1).getFullYear(),
                    new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1).getMonth() + 1]];
    const listas = await Promise.all(meses.map(([a, m]) => itensParaCorrigir(a, m)));
    const itens = listas.flatMap(l => l || []);
    if (!itens.length) return null;
    const maisRecente = itens.reduce((x, y) => (y.dia > x.dia ? y : x));
    const nomes = [...new Set(itens.map(i => i.nome))];
    // Com dias nos dois meses, diz quantos são de cada (a caixa mostra um mês de cada vez)
    const nomeMes = ([a, m]) => new Date(a, m - 1, 1).toLocaleDateString("pt-PT", { month: "long" });
    const porMes = listas.every(l => l?.length)
        ? " · " + listas.map((l, i) => `${l.length} em ${nomeMes(meses[i])}`).join(", ") : "";
    return { icone: "🕐", cor: "rgba(181,136,99,.22)",
             titulo: itens.length === 1 ? "1 dia de ponto para corrigir" : `${itens.length} dias de ponto para corrigir`,
             sub: nomes.slice(0, 3).join(", ") + (nomes.length > 3 ? "…" : "") + porMes,
             accao: { fn: "abrirPontoParaCorrigir", arg: maisRecente.dia } };
}

// Abre os Registos de ponto no mês do dia pedido, já na caixa "Para corrigir"
function abrirPontoParaCorrigir(dia) {
    if (dia) currentDate = new Date(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, 1);
    abrirTab("funcionarios", "registos");
    const caixa = document.getElementById("pontoParaCorrigir");
    let tentativas = 0;
    const ir = () => {
        if (caixa && caixa.style.display !== "none" && caixa.innerHTML) {
            caixa.scrollIntoView({ behavior: "smooth", block: "start" });
        } else if (++tentativas < 20) setTimeout(ir, 250);
    };
    ir();
}

// =======================================================
// LISTA RÁPIDA — o "Ver" dos avisos abre aqui só as linhas do aviso,
// com a acção à mão (marcar como paga, escolher a obra, concluir a
// tarefa), sem ir a outro separador procurar no meio de tudo.
// =======================================================
let _listaRapidaTipo = null;

function fecharListaRapida() {
    document.getElementById("modalLista")?.remove();
    _listaRapidaTipo = null;
}

async function abrirListaRapida(tipo) {
    _listaRapidaTipo = tipo;
    document.getElementById("modalLista")?.remove();
    document.getElementById("notifPainel") && (document.getElementById("notifPainel").style.display = "none");
    const m = document.createElement("div");
    m.id = "modalLista";
    m.innerHTML = `<div class="card lista-caixa" role="dialog">
        <div class="lista-topo">
            <h3 id="listaTitulo">A ler…</h3>
            <button type="button" class="btn-secondary" style="padding:2px 10px" onclick="fecharListaRapida()" aria-label="Fechar">×</button>
        </div>
        <div id="listaSub" class="lista-sub"></div>
        <div id="listaCorpo"><div style="opacity:.6;font-size:13px;padding:10px 0">A ler…</div></div>
        <div id="listaRodape" class="lista-rodape"></div>
    </div>`;
    m.onclick = e => { if (e.target === m) fecharListaRapida(); };
    document.body.appendChild(m);
    try { await LISTAS_RAPIDAS[tipo](); }
    catch (e) {
        console.error("abrirListaRapida", tipo, e);
        const c = document.getElementById("listaCorpo");
        if (c) c.innerHTML = '<div style="opacity:.7;font-size:13px">Não foi possível ler a lista.</div>';
    }
}

// Escreve título, subtítulo, linhas e rodapé da janela
function listaPreencher(titulo, sub, linhasHtml, rodape = "") {
    const $ = id => document.getElementById(id);
    if (!$("listaCorpo")) return false;
    $("listaTitulo").textContent = titulo;
    $("listaSub").textContent = sub || "";
    $("listaCorpo").innerHTML = linhasHtml || '<div style="opacity:.7;font-size:13px;padding:10px 0">Já não há nada aqui. ✓</div>';
    $("listaRodape").innerHTML = rodape;
    return true;
}

const dataCurta = d => d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(2, 4) : "";
const diasDesde = d => d ? Math.floor((Date.now() - new Date(d + "T00:00:00")) / 86400000) : 0;

// Quando a lista muda, a Visão geral e o sino acompanham
function listaMudou() {
    vgCarregarAlertas();
    if (typeof carregarNotificacoes === "function") carregarNotificacoes();
}

let _equipaBlobs = [];   // fotos da lista "Da equipa" (libertadas ao reabrir)
const TIPO_PEDIDO_CLIENTE = { informacao: "Informação", extra: "Trabalho extra", reclamacao: "Reclamação", sugestao: "Sugestão" };
const LISTAS_RAPIDAS = {
    // ---- Da equipa: problemas em aberto e publicações por ver ----
    async equipa() {
        const { data, error } = await SB.from("obra_publicacoes")
            .select("id, texto, problema, urgente, estado, resolucao, created_at, obra_id, obras(nome), funcionarios(nome), obra_documentos(id, caminho)")
            .or("estado.eq.aberto,and(problema.eq.false,visto_em.is.null)")
            .order("urgente", { ascending: false }).order("created_at");
        if (error) throw error;
        const lista = (data || []).sort((a, b) => (b.estado === "aberto") - (a.estado === "aberto"));
        _vgListas.equipa = lista;
        // Miniaturas: o bucket é privado e a página só mostra imagens locais
        // (blob:), por isso cada foto é descarregada e mostrada daqui
        const caminhos = lista.flatMap(p => (p.obra_documentos || []).map(d => d.caminho));
        _equipaBlobs.forEach(u => URL.revokeObjectURL(u));
        _equipaBlobs = [];
        const urls = {};
        await Promise.all(caminhos.map(async c => {
            const { data: blob, error: e } = await SB.storage.from("obra-documentos").download(c);
            if (e || !blob) { console.warn("foto da equipa", c, e); return; }
            urls[c] = URL.createObjectURL(blob);
            _equipaBlobs.push(urls[c]);
        }));
        const probs = lista.filter(p => p.estado === "aberto").length;
        listaPreencher("Da equipa",
            probs ? "Os problemas ficam aqui até os dares como resolvidos. Quem os publicou vê a tua nota no telemóvel."
                  : "O que a equipa publicou da obra. As fotos já estão nos documentos da obra, escondidas do cliente.",
            lista.map((p, i) => `<div class="lista-linha" style="display:block">
                <div style="font-weight:600">${p.problema ? (p.urgente ? "🔴 Urgente · " : "⚠️ Problema · ") : "📷 "}${esc(p.obras?.nome || "Obra")}</div>
                <div class="lista-det">${esc(p.funcionarios?.nome || "Equipa")} · ${esc(new Date(p.created_at).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</div>
                ${p.texto ? `<div style="white-space:pre-wrap;margin:6px 0;font-size:14px">${esc(p.texto)}</div>` : ""}
                ${(p.obra_documentos || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0">${p.obra_documentos.map(d => urls[d.caminho]
                    ? `<a href="${esc(urls[d.caminho])}" target="_blank" rel="noopener noreferrer"><img src="${esc(urls[d.caminho])}" alt="Foto" style="width:72px;height:72px;object-fit:cover;border-radius:8px"></a>` : "").join("")}</div>` : ""}
                ${p.resolucao ? `<div class="lista-resposta">💬 ${esc(p.resolucao)}</div>` : ""}
                ${p.estado === "aberto" ? `<textarea id="equipaResol-${i}" rows="2" maxlength="2000" placeholder="A tua resposta a quem publicou (vê-a no telemóvel)" style="width:100%"></textarea>` : ""}
                <div class="lista-accoes" style="justify-content:flex-end;margin-top:6px;flex-wrap:wrap;gap:6px">
                    <button type="button" class="btn-secondary" onclick="abrirObraDaEquipa('${esc(p.obra_id)}', '${esc(p.id)}')">Ver na obra</button>
                    ${p.estado === "aberto"
                        ? `<button type="button" class="btn-secondary" onclick="listaEquipaResponder(${i}, this)" title="Manda a resposta sem fechar o problema">💬 Enviar resposta</button>
                           <button type="button" class="btn-primary" onclick="listaEquipaResolver(${i}, this)">✓ Resolvido</button>`
                        : `<button type="button" class="btn-primary" onclick="listaEquipaVisto(${i}, this)">✓ Visto</button>`}
                </div>
            </div>`).join(""));
    },

    // ---- Pedidos dos clientes ----
    async pedidosCliente() {
        const { data, error } = await SB.from("cliente_pedidos")
            .select("id, tipo, mensagem, created_at, obra_id, obras(nome), clientes(nome, email, telefone)")
            .eq("estado", "novo").order("created_at");
        if (error) throw error;
        const lista = data || [];
        _vgListas.pedidosCliente = lista;
        listaPreencher(lista.length === 1 ? "1 pedido de cliente" : `${lista.length} pedidos de clientes`,
            "O que escreveres aparece ao cliente na Área do cliente. Depois podes avisá-lo por WhatsApp ou e-mail.",
            lista.map((p, i) => `<div class="lista-linha" style="display:block">
                <div style="font-weight:600">${esc(p.clientes?.nome || "Cliente")} · ${esc(TIPO_PEDIDO_CLIENTE[p.tipo] || p.tipo)}${p.obras?.nome ? ` · ${esc(p.obras.nome)}` : ""}</div>
                <div class="lista-det">${esc(new Date(p.created_at).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</div>
                <div style="white-space:pre-wrap;margin:6px 0;font-size:14px">${esc(p.mensagem)}</div>
                <textarea id="pedResp-${i}" rows="3" maxlength="4000" placeholder="A tua resposta ao cliente" style="width:100%"></textarea>
                <div class="lista-accoes" style="justify-content:flex-end;margin-top:6px;flex-wrap:wrap;gap:6px">
                    ${p.tipo === "extra" && p.obra_id ? `<button type="button" class="btn-secondary" onclick="listaPedidoParaExtra(${i}, this)" title="Faz o preço deste extra para o cliente aceitar">💶 Fazer preço</button>` : ""}
                    <button type="button" class="btn-secondary" onclick="listaPedidoFechar(${i}, this)">Fechar sem resposta</button>
                    <button type="button" class="btn-primary" onclick="listaPedidoResponder(${i}, this)">Responder</button>
                </div>
            </div>`).join(""));
    },

    // ---- Cortes semanais por aprovar ----
    async cortes() {
        const { data, error } = await SB.from("cortes_semanais")
            .select("id, semana, notas, obra_id, obras(nome), funcionarios(nome), corte_linhas(obra_servico_id, percentagem_antes, percentagem, obra_servicos(nome, zona))")
            .eq("estado", "pendente").order("semana");
        if (error) throw error;
        const lista = data || [];
        listaPreencher(lista.length === 1 ? "1 corte por aprovar" : `${lista.length} cortes por aprovar`,
            "A % que quem está na obra mediu esta semana. Só depois de aprovares é que o cliente a vê.",
            lista.map(c => {
                const servs = Object.fromEntries((c.corte_linhas || []).map(l => [l.obra_servico_id, l.obra_servicos || {}]));
                return `<div class="lista-linha" style="display:block">
                    <div style="font-weight:600;margin-bottom:4px">${esc(c.obras?.nome || "Obra")}</div>
                    ${htmlCortePendente(c, servs).replace(/onclick="(aprovar|rejeitar)Corte\('([^']+)'\)"/g, (m, f, id) => `onclick="listaCorte('${f}', '${id}')"`)}
                </div>`;
            }).join(""));
    },

    // ---- Faturas por pagar (e pagamentos em atraso do sino) ----
    async porPagar() {
        const { data, error } = await SB.from("movimentos_financeiros")
            .select(`id, referencia, data_documento, tipo, valor_base, iva, valor_total, estado_pagamento, observacoes,
                     obra_id, categoria_id, fornecedor_id, cliente_nome, fornecedores(id, nome, nif), obras(id, nome)`)
            .eq("estado_pagamento", "por_pagar").eq("tipo", "saida").eq("ativo", true)
            .order("data_documento");
        if (error) throw error;
        const lista = data || [];
        _vgListas.porPagarMovs = lista;
        const soma = lista.reduce((s, m) => s + Number(m.valor_total || 0), 0);
        listaPreencher(lista.length === 1 ? "1 fatura por pagar" : `${lista.length} faturas por pagar`,
            lista.length ? `${vgEuros(soma)} · as mais antigas primeiro` : "",
            lista.map((m, i) => {
                const dias = diasDesde(m.data_documento);
                return `<div class="lista-linha" data-i="${i}">
                    <div class="lista-txt">
                        <b>${esc(m.fornecedores?.nome || m.cliente_nome || "Sem fornecedor")}</b>
                        <div class="lista-det">${esc(m.referencia || "sem n.º")} · ${dataCurta(m.data_documento)}${m.obras?.nome ? " · " + esc(m.obras.nome) : ""}
                            ${dias > 0 ? `<span class="lista-atraso">${dias} dia${dias === 1 ? "" : "s"}</span>` : ""}</div>
                    </div>
                    <b class="lista-valor">${vgEuros(m.valor_total)}</b>
                    <div class="lista-accoes">
                        <button type="button" class="btn-icone" title="Abrir a fatura" onclick="listaEditarMov(${i})">✏️</button>
                        <button type="button" class="btn-primary lista-ok" onclick="listaMarcarPaga(${i}, this)">✓ Paga</button>
                    </div>
                </div>`;
            }).join(""),
            `<button type="button" class="btn-secondary" onclick="fecharListaRapida();abrirFluxoFiltrado({filtroEstadoPag:'por_pagar',filtroTipo:'saida'})">Ver no Fluxo de caixa</button>`);
    },

    // ---- Despesas sem obra: escolhe-se a obra ali mesmo ----
    async semObra() {
        const [{ data, error }, { data: obras, error: errObras }] = await Promise.all([
            SB.from("movimentos_financeiros")
                .select("id, referencia, data_documento, valor_total, fornecedores(nome)")
                .is("obra_id", null).eq("tipo", "saida").eq("ativo", true).order("data_documento", { ascending: false }),
            SB.from("obras").select("id, nome, estado").order("nome"),
        ]);
        if (error) throw error;
        // Sem a lista de obras não há como escolher: diz-se, em vez de mostrar
        // um seletor vazio que parece não haver obras
        if (errObras) {
            console.error(errObras);
            listaPreencher("Despesas sem obra", "",
                '<div style="opacity:.75;font-size:13px;padding:10px 0">Não foi possível ler as obras. Fecha e volta a abrir a lista.</div>');
            return;
        }
        const lista = data || [];
        // As activas primeiro; as outras ficam para despesas de obras já acabadas
        const ord = [...(obras || [])].sort((a, b) => (a.estado === "ativa" ? 0 : 1) - (b.estado === "ativa" ? 0 : 1));
        const opcoes = '<option value="">— Escolher obra —</option>' +
            ord.map(o => `<option value="${esc(o.id)}">${esc(o.nome)}${o.estado === "ativa" ? "" : " (" + esc(o.estado || "") + ")"}</option>`).join("");
        listaPreencher(lista.length === 1 ? "1 despesa sem obra" : `${lista.length} despesas sem obra`,
            "Escolhe a obra e fica gravado. Sem obra, a despesa não entra no custo de nenhuma.",
            lista.map(m => `<div class="lista-linha">
                <div class="lista-txt">
                    <b>${esc(m.fornecedores?.nome || "Sem fornecedor")}</b>
                    <div class="lista-det">${esc(m.referencia || "sem n.º")} · ${dataCurta(m.data_documento)}</div>
                </div>
                <b class="lista-valor">${vgEuros(m.valor_total)}</b>
                <div class="lista-accoes lista-larga">
                    <select onchange="listaPorObra('${esc(m.id)}', this)">${opcoes}</select>
                </div>
            </div>`).join(""),
            `<button type="button" class="btn-secondary" onclick="fecharListaRapida();abrirFluxoFiltrado({filtroObra:SEM_OBRA,filtroTipo:'saida'})">Ver no Fluxo de caixa</button>`);
    },

    // ---- Preços acima do anterior ----
    async precos() {
        if (!_vgListas.precos) await vgPrecosSubiram();
        const lista = _vgListas.precos || [];
        const pr = v => Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + " €";
        listaPreencher(lista.length === 1 ? "1 preço acima do anterior" : `${lista.length} preços acima do anterior`,
            `Subidas de ${VG_SUBIDA_PC}% ou mais face à compra anterior do mesmo artigo.`,
            lista.map(p => `<div class="lista-linha">
                <div class="lista-txt">
                    <b>${esc(p.nome)}</b>
                    <div class="lista-det">${pr(p.antes)} (${dataCurta(p.dAntes)}) → ${pr(p.agora)} (${dataCurta(p.dAgora)})</div>
                </div>
                <b class="lista-valor lista-sobe">+${p.pc.toFixed(0)}%</b>
                <div class="lista-accoes">
                    <button type="button" class="btn-icone" title="Abrir o artigo" onclick="fecharListaRapida();abrirTab('inventario');abrirModalArtigo({id:'${esc(p.id)}'})">✏️</button>
                </div>
            </div>`).join(""),
            `<button type="button" class="btn-secondary" onclick="fecharListaRapida();abrirTab('inventario')">Ver o Stock</button>`);
    },

    // ---- Artigos abaixo do mínimo ----
    async stock() {
        await vgStockAbaixoMinimo();
        const lista = _vgListas.stock || [];
        listaPreencher(lista.length === 1 ? "1 artigo abaixo do mínimo" : `${lista.length} artigos abaixo do mínimo`,
            "Quanto há, o mínimo que definiste e quanto falta para lá chegar.",
            lista.map(a => `<div class="lista-linha">
                <div class="lista-txt">
                    <b>${esc(a.descricao)}</b>
                    <div class="lista-det">Há ${esc(a.actual)} · mínimo ${esc(a.stock_minimo)}</div>
                </div>
                <b class="lista-valor lista-sobe">faltam ${esc(Number(a.stock_minimo) - a.actual)}</b>
                <div class="lista-accoes">
                    <button type="button" class="btn-icone" title="Abrir o artigo" onclick="fecharListaRapida();abrirTab('inventario');abrirModalArtigo({id:'${esc(a.id)}'})">✏️</button>
                </div>
            </div>`).join(""),
            `<button type="button" class="btn-secondary" onclick="fecharListaRapida();abrirTab('inventario')">Ver o Stock</button>`);
    },

    // ---- Tarefas atrasadas ----
    async tarefas() {
        const hoje = new Date().toISOString().slice(0, 10);
        const { data, error } = await SB.from("tarefas")
            .select("id, descricao, data_prevista, estado, obras(nome)")
            .lt("data_prevista", hoje).not("estado", "in", "(concluida,cancelada)").order("data_prevista");
        if (error) throw error;
        const lista = data || [];
        listaPreencher(lista.length === 1 ? "1 tarefa atrasada" : `${lista.length} tarefas atrasadas`,
            "Tarefas com data já passada e ainda não concluídas.",
            lista.map(t => {
                const dias = diasDesde(t.data_prevista);
                return `<div class="lista-linha">
                    <div class="lista-txt">
                        <b>${esc(t.descricao || "Tarefa")}</b>
                        <div class="lista-det">${esc(t.obras?.nome || "sem obra")} · era para ${dataCurta(t.data_prevista)}
                            <span class="lista-atraso">${dias} dia${dias === 1 ? "" : "s"}</span></div>
                    </div>
                    <div class="lista-accoes">
                        <button type="button" class="btn-primary lista-ok" onclick="listaTarefaFeita('${esc(t.id)}', this)">✓ Feita</button>
                    </div>
                </div>`;
            }).join(""),
            `<button type="button" class="btn-secondary" onclick="fecharListaRapida();abrirTab('planeamento')">Ver o Planeamento</button>`);
    },
};

// ✓ Paga: grava logo e deixa desfazer. Fica uma nota nas observações
// para se saber depois que foi dada como paga daqui.
async function listaMarcarPaga(i, btn) {
    const m = _vgListas.porPagarMovs?.[i];
    if (!m) return;
    btn.disabled = true;
    const nota = `Dada como paga a ${new Date().toLocaleDateString("pt-PT")}`;
    const obs = m.observacoes ? `${m.observacoes} · ${nota}` : nota;
    const { error } = await SB.from("movimentos_financeiros")
        .update({ estado_pagamento: "pago", observacoes: obs }).eq("id", m.id);
    if (error) { console.error(error); alert("Não foi possível marcar como paga."); btn.disabled = false; return; }
    const linha = btn.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML =
        `<span class="lista-feito">Paga ✓</span><button type="button" class="btn-secondary lista-desfazer">Desfazer</button>`;
    linha.querySelector(".lista-desfazer").onclick = async (e) => {
        e.target.disabled = true;
        // Desfaz só o que este botão fez: volta a "por pagar" e tira a nota.
        // Se as observações mudaram entretanto, mantém-se o que lá está agora.
        const { data: atual } = await SB.from("movimentos_financeiros").select("observacoes").eq("id", m.id).maybeSingle();
        const agora = atual?.observacoes ?? "";
        const semNota = agora === obs ? (m.observacoes ?? null)
            : agora.includes(nota) ? (agora.replace(" · " + nota, "").replace(nota, "").trim() || null)
            : (agora || null);
        const { error: err } = await SB.from("movimentos_financeiros")
            .update({ estado_pagamento: "por_pagar", observacoes: semNota }).eq("id", m.id).eq("estado_pagamento", "pago");
        if (err) { console.error(err); alert("Não foi possível desfazer."); e.target.disabled = false; return; }
        await LISTAS_RAPIDAS.porPagar();
        listaMudou();
    };
    listaMudou();
}

// Do sino: abre a ficha do trabalhador já no separador Documentos
async function abrirDocsFuncionario(id) {
    document.getElementById("notifPainel") && (document.getElementById("notifPainel").style.display = "none");
    abrirTab("funcionarios");
    const { data: f, error } = await SB.from("funcionarios").select("*").eq("id", id).maybeSingle();
    if (error || !f) { console.error(error); return; }
    abrirModalFuncionario(f);
    if (typeof rhMostrarFichaTab === "function") rhMostrarFichaTab("documentos");
}

function listaEditarMov(i) {
    const m = _vgListas.porPagarMovs?.[i];
    if (!m) return;
    fecharListaRapida();
    abrirModalMovimento(m);
}

async function listaPorObra(movId, sel) {
    if (!sel.value) return;
    const nome = sel.options[sel.selectedIndex].text;
    sel.disabled = true;
    const { error } = await SB.from("movimentos_financeiros").update({ obra_id: sel.value }).eq("id", movId);
    if (error) { console.error(error); alert("Não foi possível gravar a obra."); sel.disabled = false; sel.value = ""; return; }
    const linha = sel.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML = `<span class="lista-feito">${esc(nome)} ✓</span>`;
    listaMudou();
}

// "Ver na obra": abre o Andamento da obra no cartão "Da equipa", onde a
// publicação fica com a foto, a resposta e o histórico
async function abrirObraDaEquipa(obraId, pubId) {
    const { data: obra, error } = await SB.from("obras").select("*").eq("id", obraId).maybeSingle();
    if (error || !obra) { console.error(error); alert("Não foi possível abrir a obra."); return; }
    fecharListaRapida();
    _pubDestacada = pubId || null;
    abrirPainelObra(obra, "andamento");
}

// A resposta a quem publicou vai no mesmo campo da resolução: é o que ele vê
// no telemóvel. Sem texto novo mantém-se a resposta anterior, para resolver
// um problema já respondido não a apagar.
async function publicacaoResponder(id, texto, resolver) {
    const agora = new Date().toISOString();
    const dados = { visto_em: agora };
    if (texto) dados.resolucao = texto;
    if (resolver) { dados.estado = "resolvido"; dados.resolvido_em = agora; }
    const { error } = await SB.from("obra_publicacoes").update(dados).eq("id", id);
    if (error) throw error;
}

// Enviar a resposta sem fechar o problema: quem publicou lê-a no telemóvel e
// o problema fica em aberto até estar mesmo resolvido
async function listaEquipaResponder(i, btn) {
    const p = _vgListas.equipa?.[i];
    const txt = document.getElementById("equipaResol-" + i)?.value.trim();
    if (!p) return;
    if (!txt) { alert("Escreve a resposta."); return; }
    btn.disabled = true;
    try { await publicacaoResponder(p.id, txt, false); }
    catch (e) { console.error(e); alert("Não foi possível enviar a resposta."); btn.disabled = false; return; }
    p.resolucao = txt;
    btn.outerHTML = `<span class="lista-feito">Resposta enviada ✓</span>`;
}

async function listaEquipaResolver(i, btn) {
    const p = _vgListas.equipa?.[i];
    if (!p) return;
    btn.disabled = true;
    const resolucao = document.getElementById("equipaResol-" + i)?.value.trim();
    try { await publicacaoResponder(p.id, resolucao, true); }
    catch (e) { console.error(e); alert("Não foi possível gravar."); btn.disabled = false; return; }
    const linha = btn.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML = `<span class="lista-feito">Resolvido ✓</span>`;
    linha.querySelector("textarea")?.remove();
    listaMudou();
}

async function listaEquipaVisto(i, btn) {
    const p = _vgListas.equipa?.[i];
    if (!p) return;
    btn.disabled = true;
    const { error } = await SB.from("obra_publicacoes").update({ visto_em: new Date().toISOString() }).eq("id", p.id);
    if (error) { console.error(error); alert("Não foi possível gravar."); btn.disabled = false; return; }
    const linha = btn.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML = `<span class="lista-feito">Visto ✓</span>`;
    listaMudou();
}

async function listaPedidoResponder(i, btn) {
    const p = _vgListas.pedidosCliente?.[i];
    const txt = document.getElementById("pedResp-" + i)?.value.trim();
    if (!p) return;
    if (!txt) { alert("Escreve a resposta."); return; }
    btn.disabled = true;
    const { error } = await SB.from("cliente_pedidos")
        .update({ resposta: txt, estado: "respondido", respondido_em: new Date().toISOString() }).eq("id", p.id);
    if (error) { console.error(error); alert("Não foi possível gravar a resposta."); btn.disabled = false; return; }
    const c = p.clientes || {}, primeiro = (c.nome || "").trim().split(/\s+/)[0];
    const aviso = `Olá ${primeiro}, respondemos ao seu pedido na Área do cliente da Maia Solutions.`;
    const wa = linkWhatsAppTexto(c.telefone, aviso);
    const mail = linkEmailCliente(c.email, "Resposta ao seu pedido", `${aviso}\n\n${txt}\n\nMaia Solutions`);
    const linha = btn.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML = `<span class="lista-feito">Respondido ✓</span>`
        + (wa ? `<a class="btn-secondary" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">📲 Avisar</a>` : "")
        + (mail ? `<a class="btn-secondary" href="${esc(mail)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">✉️ E-mail</a>` : "");
    listaMudou();
}

// Pedido de extra do cliente → rascunho de trabalho a mais na obra. O pedido
// fica respondido com uma frase a dizer que o preço vem a caminho.
async function listaPedidoParaExtra(i, btn) {
    const p = _vgListas.pedidosCliente?.[i];
    if (!p?.obra_id) return;
    btn.disabled = true;
    const { error } = await SB.from("cliente_pedidos").update({
        resposta: "Vamos preparar o preço deste trabalho. Vai aparecer em «Trabalhos a mais», nesta página, para aceitar.",
        estado: "respondido", respondido_em: new Date().toISOString() }).eq("id", p.id);
    if (error) { console.error(error); alert("Não foi possível gravar."); btn.disabled = false; return; }
    fecharListaRapida();
    listaMudou();
    extraDoPedido(p.id, p.obra_id, p.mensagem);
}

async function listaPedidoFechar(i, btn) {
    const p = _vgListas.pedidosCliente?.[i];
    if (!p) return;
    btn.disabled = true;
    const { error } = await SB.from("cliente_pedidos").update({ estado: "fechado" }).eq("id", p.id);
    if (error) { console.error(error); alert("Não foi possível fechar o pedido."); btn.disabled = false; return; }
    const linha = btn.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML = `<span class="lista-feito">Fechado ✓</span>`;
    listaMudou();
}

async function listaCorte(accao, id) {
    const depois = () => LISTAS_RAPIDAS.cortes();
    if (accao === "aprovar") await aprovarCorte(id, depois);
    else await rejeitarCorte(id, depois);
}

async function listaTarefaFeita(id, btn) {
    btn.disabled = true;
    const { error } = await SB.from("tarefas").update({ estado: "concluida", concluida_em: new Date().toISOString() }).eq("id", id);
    if (error) { console.error(error); alert("Não foi possível concluir a tarefa."); btn.disabled = false; return; }
    const linha = btn.closest(".lista-linha");
    linha.classList.add("feita");
    linha.querySelector(".lista-accoes").innerHTML = `<span class="lista-feito">Feita ✓</span>`;
    listaMudou();
}

// ---------- Números do mês ----------
// Dinheiro que entrou e saiu mesmo neste mês, como no banco:
// - uma fatura com recibos conta cada recibo na data do recibo (um recibo de
//   dezembro de uma fatura de novembro conta em dezembro);
// - um movimento "pago" sem recibos conta na data do documento;
// - o que está por receber ou por pagar não soma: aparece por baixo.
async function caixaDoMes(inicio, fim) {
    const [{ data: movs, error: e1 }, { data: recibos, error: e2 }] = await Promise.all([
        SB.from("movimentos_financeiros")
          .select("id, valor_total, tipo, estado_pagamento, data_documento, referencia, cliente_nome, fornecedores(nome), obras(nome)")
          .gte("data_documento", inicio).lt("data_documento", fim).eq("ativo", true).order("data_documento"),
        SB.from("pagamentos_fatura")
          .select("movimento_id, data, valor, recibo, movimentos_financeiros!inner(tipo, ativo, referencia, cliente_nome, fornecedores(nome), obras(nome))")
          .gte("data", inicio).lt("data", fim).eq("movimentos_financeiros.ativo", true).order("data"),
    ]);
    if (e1) throw e1;
    if (e2) console.warn("pagamentos_fatura:", e2.message);
    const parciais = await lerPagamentosParciais((movs || []).map(m => m.id));
    const dPt = d => d ? d.split("-").reverse().join("/") : "";
    const nome = m => `${m.fornecedores?.nome || m.cliente_nome || m.referencia || "—"}${m.obras?.nome ? " · " + m.obras.nome : ""}`;
    // Para as linhas que já levam a referência à frente
    const quem = m => [m.fornecedores?.nome || m.cliente_nome, m.obras?.nome].filter(Boolean).join(" · ");
    const r = {};
    for (const tipo of ["entrada", "saida"]) {
        const dinheiro = [], pendente = [];
        (movs || []).filter(m => m.tipo === tipo).forEach(m => {
            const total = Number(m.valor_total || 0);
            const pagoRecibos = (parciais[m.id] || []).reduce((s, p) => s + Number(p.valor || 0), 0);
            // Pago sem recibos (ou com recibos que não chegam ao total): o resto
            // entrou ou saiu na data do documento
            if (m.estado_pagamento === "pago" && total - pagoRecibos > 0.004)
                dinheiro.push({ t: `${dPt(m.data_documento)} ${nome(m)}`, v: total - pagoRecibos });
            const falta = total - valorPagoMov(m, parciais);
            if (falta > 0.004) pendente.push({ t: `${dPt(m.data_documento)} ${[m.referencia, quem(m)].filter(Boolean).join(" · ") || "—"}`, v: falta });
        });
        (recibos || []).filter(p => p.movimentos_financeiros?.tipo === tipo).forEach(p => {
            const m = p.movimentos_financeiros;
            dinheiro.push({ t: `${dPt(p.data)} ${p.recibo || "recibo"} de ${m.referencia || "fatura"}${quem(m) ? " · " + quem(m) : ""}`, v: Number(p.valor || 0) });
        });
        dinheiro.sort((a, b) => a.t.split(" ")[0].split("/").reverse().join("").localeCompare(b.t.split(" ")[0].split("/").reverse().join("")));
        const soma = l => l.reduce((s, x) => s + x.v, 0);
        r[tipo] = { valor: soma(dinheiro), itens: dinheiro, pendente: soma(pendente), itensPendente: pendente };
    }
    return r;
}

async function vgCarregarNumeros() {
    const cont = document.getElementById("vgNumeros");
    if (!cont) return;

    const hoje = new Date();
    const mes  = dataLocalIso(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
    const mesSeguinte = dataLocalIso(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1));
    const mesAnterior = dataLocalIso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1));

    let esteMes, anterior, obras, funcs;
    try {
        [esteMes, anterior, { count: obras }, { count: funcs }] = await Promise.all([
            caixaDoMes(mes, mesSeguinte),
            caixaDoMes(mesAnterior, mes),
            SB.from("obras").select("id", { count: "exact", head: true }).eq("estado", "ativa"),
            SB.from("funcionarios").select("id", { count: "exact", head: true }).eq("ativo", true),
        ]);
    } catch (e) {
        console.error(e);
        cont.innerHTML = `<div style="padding:14px 0;font-size:13px;color:#a5483d">${esc(e.message || String(e))}</div>`;
        return;
    }

    const saidas    = esteMes.saida.valor;
    const entradas  = esteMes.entrada.valor;
    const saidasAnt = anterior.saida.valor;

    // A comparação só se mostra quando o mês anterior teve movimento;
    // "subiu infinito por cento" não diz nada a ninguém.
    let variacao = "";
    if (saidasAnt > 0) {
        const pc = ((saidas - saidasAnt) / saidasAnt) * 100;
        if (Math.abs(pc) < 1) {
            variacao = `<div style="font-size:12px;margin-top:4px;opacity:.6">como no mês passado</div>`;
        } else {
            const sobe = pc > 0;
            variacao = `<div style="font-size:12px;margin-top:4px;color:${sobe ? "#b45309" : "#15803d"}">
                ${sobe ? "▲" : "▼"} ${Math.abs(pc).toFixed(0)}% do que no mês passado</div>`;
        }
    }

    const cartao = (titulo, valor, extra = "", contas = "") => `
        <div class="card metric">${contas}
            <h3>${titulo}</h3>
            <div class="value">${valor}</div>
            ${extra}
        </div>`;

    const pendenteTxt = (v, ent) => v > 0.004
        ? `<div style="font-size:12px;margin-top:4px;opacity:.7">+ ${vgEuros(v)} ${ent ? "faturado, por receber" : "por pagar"}</div>` : "";
    const contasMes = (titulo, tipo) => {
        const c = esteMes[tipo], ent = tipo === "entrada";
        return botaoContas(titulo, [
            { t: `${ent ? "Recebido" : "Pago"} este mês (${c.itens.length})`, v: c.valor, itens: c.itens },
            ...(c.pendente > 0.004 ? [{ t: `Documentos deste mês ${ent ? "por receber" : "por pagar"} (${c.itensPendente.length}), não somado`, v: c.pendente, itens: c.itensPendente, info: true }] : []),
            ...(!ent && saidasAnt > 0 ? [{ t: "Pago no mês passado", v: saidasAnt, info: true }] : []),
            { t: ent ? "Recebido" : "Pago", v: c.valor, total: true }],
            "Valores com IVA, como no banco. Um recibo conta na data do recibo, mesmo que a fatura seja de outro mês; um movimento pago sem recibo conta na data do documento. O que ainda não foi pago ou recebido não soma.");
    };

    cont.innerHTML =
        cartao("Pago este mês",     vgEuros(saidas), variacao + pendenteTxt(esteMes.saida.pendente, false), contasMes("Pago este mês", "saida")) +
        cartao("Recebido este mês", vgEuros(entradas), pendenteTxt(esteMes.entrada.pendente, true), contasMes("Recebido este mês", "entrada")) +
        cartao("Obras activas",     obras ?? "–") +
        cartao("Funcionários",      funcs ?? "–");
}

// ---------- Obras ----------
// % concluída: a que se escreveu na obra; se estiver vazia, sai das fases do
// Andamento (concluídas contam inteiras, as a decorrer contam metade)
function pctConclusaoObra(o, fases = []) {
    if (o.percentagem_conclusao != null) return Math.max(0, Math.min(100, Number(o.percentagem_conclusao) || 0));
    if (!fases.length) return 0;
    const feito = fases.reduce((s, f) => s + (f.estado === "concluida" ? 1 : f.estado === "a_decorrer" ? 0.5 : 0), 0);
    return Math.round(feito / fases.length * 100);
}

async function vgCarregarObras() {
    const cont = document.getElementById("vgObras");
    if (!cont) return;

    // Tudo da obra: os atalhos da gaveta abrem o painel, que precisa da
    // ficha inteira (pastas da Drive, datas, GPS).
    const { data: obras } = await SB.from("obras")
        .select("*")
        .eq("estado", "ativa").order("nome");

    if (!obras?.length) {
        cont.innerHTML = '<div style="padding:14px 0;font-size:13px;opacity:.6">Nenhuma obra activa.</div>';
        return;
    }

    const ids = obras.map(o => o.id);
    // Gasto = Custo real do painel (sem IVA, com mão de obra), para a
    // etiqueta comparar coisas iguais com o valor dos serviços (sem IVA)
    let servicos, custos, fases;
    try {
        [{ data: servicos }, custos, { data: fases }] = await Promise.all([
            SB.from("obra_servicos").select("obra_id, nome, valor_orcamento, horas_orcamento, concluido, ordem").in("obra_id", ids),
            custosDasObras(ids),
            SB.from("obra_fases").select("obra_id, estado").in("obra_id", ids),
        ]);
    } catch (e) {
        console.error(e);
        cont.innerHTML = `<div style="padding:14px 0;font-size:13px;color:#a5483d">${esc(e.message)}</div>`;
        return;
    }

    const somar = (lista, campo) => (lista || []).reduce((acc, r) => {
        acc[r.obra_id] = (acc[r.obra_id] || 0) + (Number(r[campo]) || 0); return acc;
    }, {});
    const orcamento  = somar(servicos, "valor_orcamento");
    const horasOrc   = somar(servicos, "horas_orcamento");
    const gasto = {}, horasReais = {};
    Object.entries(custos).forEach(([id, c]) => { gasto[id] = c.total; horasReais[id] = c.horas; });

    const fase = {};
    (servicos || []).slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
        .forEach(s => { if (!s.concluido && !fase[s.obra_id]) fase[s.obra_id] = s.nome; });

    cont.innerHTML = obras.map(o => {
        const pc  = pctConclusaoObra(o, (fases || []).filter(f => f.obra_id === o.id));
        const sub = [fase[o.id] || o.local || o.codigo, pc ? `${pc}%` : null].filter(Boolean).join(" · ");
        const g   = gasto[o.id] || 0, orc = orcamento[o.id] || 0;
        const c   = custos[String(o.id)];
        return `<div class="vg-obra">
            <div class="vg-obra-linha" role="button" tabindex="0" aria-expanded="false" data-id="${esc(o.id)}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                <div class="vg-linha-txt">
                    <div class="vg-linha-tit">${esc(o.nome)}</div>
                    <div class="vg-linha-sub">${esc(sub || "sem fase definida")}</div>
                </div>
                <div style="text-align:right;flex-shrink:0">
                    <div style="font-size:13px;font-weight:600">${vgEuros(g)} ${botaoContas("Custo real de " + o.nome, [
                        ...linhasContasCusto(c),
                        ...(orc > 0 ? [{ t: "Valor dos serviços (sem IVA)", v: orc, info: true }, { t: "Custo ÷ valor", v: (g / orc * 100).toFixed(0) + " %", info: true }] : [])],
                        NOTA_CUSTO_REAL)}</div>
                    ${orc > 0 ? `<div style="font-size:12px;opacity:.6">de ${vgEuros(orc)}</div>` : ""}
                </div>
                ${vgEtiqueta(o.id, orcamento, gasto, horasOrc, horasReais)}
                <span class="vg-obra-seta" aria-hidden="true">▾</span>
            </div>
            <div class="vg-obra-barra">
                <i style="width:${pc}%"></i>
            </div>
            </div>
            <div class="vg-gaveta"><div class="vg-gaveta-dentro">${vgAtalhosObra(o)}</div></div>
        </div>`;
    }).join("");

    const porId = Object.fromEntries(obras.map(o => [String(o.id), o]));
    cont.querySelectorAll(".vg-obra-linha").forEach(linha => {
        const alternar = () => vgAlternarGaveta(linha);
        linha.addEventListener("click", alternar);
        linha.addEventListener("keydown", e => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); alternar(); }
        });
    });
    cont.querySelectorAll(".vg-atalho-obra").forEach(b => {
        b.addEventListener("click", () => vgIrParaObra(b.dataset.acao, porId[b.dataset.id]));
    });
}

// ---------- Gaveta de atalhos de cada obra ----------
// Tocar na linha abre por baixo os caminhos para essa obra. Só uma gaveta
// aberta de cada vez, para a lista não crescer sem se dar por isso.
function vgAlternarGaveta(linha) {
    const abrir = linha.getAttribute("aria-expanded") !== "true";
    document.querySelectorAll("#vgObras .vg-obra-linha[aria-expanded='true']").forEach(l => {
        l.setAttribute("aria-expanded", "false");
        l.parentElement.classList.remove("aberta");
    });
    if (abrir) {
        linha.setAttribute("aria-expanded", "true");
        linha.parentElement.classList.add("aberta");
    }
}

function vgAtalhosObra(o) {
    const temDrive = !!o.drive_pastas?.pasta;
    const temGps   = o.latitude != null && o.longitude != null;
    const atalhos = [
        { acao: "painel",     ic: "📊", nome: "Painel da obra" },
        { acao: "movimentos", ic: "💶", nome: "Movimentos" },
        { acao: "orcamentos", ic: "🧾", nome: "Orçamentos" },
        { acao: "tarefa",     ic: "🗓", nome: "Nova tarefa" },
        { acao: "drive",      ic: "📁", nome: "Pasta Drive", off: !temDrive },
        { acao: "mapa",       ic: "📍", nome: "Ver no mapa", off: !temGps },
    ];
    return atalhos.map(a => `
        <button type="button" class="vg-atalho-obra${a.off ? " off" : ""}" data-acao="${a.acao}" data-id="${esc(o.id)}">
            <span aria-hidden="true">${a.ic}</span>${a.nome}
        </button>`).join("");
}

// Pedidos que outro separador aplica quando acaba de carregar as listas.
let _fluxoObraPedida = null;

async function vgIrParaObra(acao, o) {
    if (!o) return;
    if (acao === "painel") return abrirPainelObra(o);
    if (acao === "drive") {
        if (!o.drive_pastas?.pasta) return alert("Esta obra ainda não tem pasta no Google Drive. Edita a obra e cola o link da pasta.");
        return window.open(urlPastaDrive(o.drive_pastas.pasta), "_blank");
    }
    if (acao === "mapa") {
        if (o.latitude == null || o.longitude == null) return alert("Esta obra ainda não tem localização GPS. Edita a obra para a marcar.");
        return window.open(`https://www.google.com/maps?q=${encodeURIComponent(o.latitude)},${encodeURIComponent(o.longitude)}`, "_blank");
    }
    if (acao === "movimentos") {
        _fluxoObraPedida = String(o.id);
        return abrirTab("financeiro", "fluxo");
    }
    if (acao === "orcamentos") {
        const pesq = document.getElementById("pesquisaOrcamentos");
        if (pesq) pesq.value = o.nome || "";
        abrirTab("orcamentos");
        if (typeof switchOrcSub === "function") switchOrcSub("clientes");
        return;
    }
    if (acao === "tarefa") {
        abrirTab("planeamento");
        if (!_planObras.length) await carregarPlanObras();
        abrirModalTarefa(null);
        const sel = document.getElementById("planObra");
        if (sel) { sel.value = String(o.id); sel.dispatchEvent(new Event("change")); }
    }
}

function vgEtiqueta(id, orcamento, gasto, horasOrc, horasReais) {
    const et = (texto, bg, cor) =>
        `<span style="font-size:12px;font-weight:600;padding:4px 10px;border-radius:20px;white-space:nowrap;background:${bg};color:${cor}">${texto}</span>`;

    const orc = orcamento[id] || 0, g = gasto[id] || 0;
    const ho  = horasOrc[id] || 0, hr = horasReais[id] || 0;

    if (orc > 0) {
        const pc = (g / orc) * 100;
        if (pc > 100) return et(`Acima ${(pc - 100).toFixed(0)}%`, "rgba(165,72,61,.14)", "var(--etq-erro,#a4332a)");
        if (pc >= 90) return et(`Orçamento a ${pc.toFixed(0)}%`, "rgba(181,136,99,.22)", "var(--etq-aviso,#8a5e06)");
    }
    if (ho > 0) {
        const pc = (hr / ho) * 100;
        if (pc >= 80) return et(`Horas a ${pc.toFixed(0)}%`, "rgba(181,136,99,.22)", "var(--etq-aviso,#8a5e06)");
    }
    if (orc > 0) return et("No orçamento", "rgba(79,122,99,.14)", "var(--etq-ok,#1f6b1f)");
    return et("Sem orçamento", "rgba(128,128,128,.14)", "var(--text-muted)");
}

// ---------- Para onde ir ----------
async function vgCarregarAtalhos() {
    const cont = document.getElementById("vgAtalhos");
    if (!cont) return;

    const hoje = new Date().toISOString().slice(0, 10);
    const mes  = hoje.slice(0, 7) + "-01";

    const conta = async (tabela, afinar) => {
        try {
            let q = SB.from(tabela).select("id", { count: "exact", head: true });
            if (afinar) q = afinar(q);
            const { count, error } = await q;
            return error ? null : (count ?? 0);
        } catch { return null; }
    };

    const [docsMes, artigos, tarefas, registosHoje] = await Promise.all([
        conta("movimentos_financeiros", q => q.gte("data_documento", mes).eq("ativo", true)),
        conta("artigos",        q => q.eq("ativo", true)),
        conta("tarefas",        q => q.neq("estado", "concluida")),
        conta("registos_admin", q => q.eq("data", hoje)),
    ]);

    const plural = (n, um, muitos) => n == null ? "ver" : `${n} ${n === 1 ? um : muitos}`;

    const atalhos = [
        { ic: "💶", nome: "Financeiro",  sub: plural(docsMes, "documento este mês", "documentos este mês"), tab: "financeiro" },
        { ic: "📦", nome: "Stock",       sub: plural(artigos, "artigo", "artigos"),                          tab: "inventario" },
        { ic: "🗓", nome: "Planeamento", sub: plural(tarefas, "tarefa por fazer", "tarefas por fazer"),      tab: "planeamento" },
        { ic: "🏗", nome: "Obras",       sub: "fichas e serviços",                                           tab: "obras" },
        { ic: "👷", nome: "Funcionários",sub: "fichas e dispositivos",                                       tab: "funcionarios" },
        { ic: "📊", nome: "Fluxo de caixa", sub: "entradas e saídas",                                        tab: "fluxo" },
        { ic: "📋", nome: "Registo diário", sub: plural(registosHoje, "registo hoje", "registos hoje"),      ir: "registo-admin.html" },
        { ic: "✨", nome: "Assistente",   sub: "faturas, material, planos",                                   ir: "assistente.html" },
    ];

    cont.innerHTML = atalhos.map(a => {
        const accao = a.tab ? `onclick="abrirTab('${a.tab}')"` : `onclick="location.href='${a.ir}'"`;
        return `<button class="card" ${accao}
            style="text-align:left;border:none;cursor:pointer;padding:14px 16px;display:flex;flex-direction:column;gap:4px;font:inherit">
            <span style="font-size:20px;line-height:1;margin-bottom:4px">${a.ic}</span>
            <span style="font-weight:600;font-size:14px">${a.nome}</span>
            <span style="font-size:12px;opacity:.6">${esc(a.sub)}</span>
        </button>`;
    }).join("");
}

// =======================================================
// INVENTÁRIO — CRUD COMPLETO
// =======================================================
async function initInventario() {
    try { await carregarUnidades(); } catch(e) { console.warn("carregarUnidades:", e); }
    // Sub-tabs do inventário
    document.querySelectorAll(".inv-subtab").forEach(btn => {
        btn.onclick = async () => {
            document.querySelectorAll(".inv-subtab").forEach(b => {
                b.classList.remove("active");
                b.style.borderBottomColor = "transparent";
                b.style.color = "var(--text-muted)";
            });
            document.querySelectorAll(".inv-subtab-content").forEach(c => c.style.display = "none");
            btn.classList.add("active");
            btn.style.borderBottomColor = "var(--primary)";
            btn.style.color = "var(--primary)";
            const target = document.getElementById("invTab-" + btn.dataset.invtab);
            if (target) target.style.display = "block";
            guardarSitio({ sub: btn.dataset.invtab });
            if (btn.dataset.invtab === "movimentos") {
                await carregarFiltrosMovStock();
                await carregarMovimentosStock();
            }
            if (btn.dataset.invtab === "precos") await initPrecosCompra();
        };
    });
    await carregarArtigos();
}

async function abrirSubTabMovimentos() {
    document.querySelectorAll(".inv-subtab").forEach(b => {
        b.classList.remove("active");
        b.style.borderBottomColor = "transparent";
        b.style.color = "var(--text-muted)";
    });
    document.querySelectorAll(".inv-subtab-content").forEach(c => c.style.display = "none");
    const btnMov = document.querySelector('.inv-subtab[data-invtab="movimentos"]');
    if (btnMov) {
        btnMov.classList.add("active");
        btnMov.style.borderBottomColor = "var(--primary)";
        btnMov.style.color = "var(--primary)";
    }
    const tabMov = document.getElementById("invTab-movimentos");
    if (tabMov) tabMov.style.display = "block";
    guardarSitio({ sub: "movimentos" });
    await carregarFiltrosMovStock();
    await carregarMovimentosStock();
}

async function carregarUnidades() {
    const { data } = await SB.from("unidades_medida").select("*").order("codigo");
    const sel = document.getElementById("artUnidade");
    if (!sel) return;
    sel.innerHTML = "";
    data?.forEach(u => { sel.innerHTML += `<option value="${esc(u.id)}">${esc(u.codigo)}</option>`; });
}

async function carregarArtigos() {
    // Buscar artigos directamente + movimentos de stock para calcular stock actual
    const [{ data, error }, { data: movs }] = await Promise.all([
        SB.from("artigos").select("id, codigo, descricao, tipo_artigo, preco_atual, stock_inicial, local_armazenamento, ativo, stock_minimo").order("descricao"),
        SB.from("movimentos_stock").select("artigo_id, tipo_movimento, quantidade")
    ]);

    // Calcular stock actual por artigo (e guardar as parcelas para o botão (i))
    const stockPorArtigo = {}, parcelas = {};
    if (movs) {
        movs.forEach(m => {
            if (!stockPorArtigo[m.artigo_id]) stockPorArtigo[m.artigo_id] = 0;
            const p = (parcelas[m.artigo_id] ||= {});
            const q = Number(m.quantidade);
            p[m.tipo_movimento] = (p[m.tipo_movimento] || 0) + q;
            if (m.tipo_movimento === "entrada" || m.tipo_movimento === "ajuste_entrada") {
                stockPorArtigo[m.artigo_id] += q;
            } else {
                stockPorArtigo[m.artigo_id] -= q;
            }
        });
    }
    const NOME_MOV = { entrada: "Entradas", ajuste_entrada: "Acertos para mais", saida: "Saídas para obras",
                       ajuste_saida: "Acertos para menos", transferencia: "Transferências", devolucao: "Devoluções" };
    const contasStock = a => {
        const p = parcelas[a.id] || {};
        const entra = t => t === "entrada" || t === "ajuste_entrada";
        return botaoContas(`Stock: ${a.descricao || ""}`, [
            { t: "Stock inicial", v: String(Number(a.stock_inicial || 0)) },
            ...Object.entries(p).map(([t, q]) => ({ t: (entra(t) ? "+ " : "− ") + (NOME_MOV[t] || t), v: (entra(t) ? "+" : "−") + q })),
            { t: "Stock atual", v: String(a.quantidade ?? 0), total: true },
            ...(a.stock_minimo ? [{ t: "Mínimo definido", v: String(a.stock_minimo), info: true }] : []),
        ], "Stock inicial do artigo mais as entradas e menos as saídas registadas em Movimentos de stock.");
    };

    // Adicionar stock calculado a cada artigo
    const dataComStock = (data || []).filter(a => a.ativo !== false).map(a => ({
        ...a,
        quantidade: (a.stock_inicial || 0) + (stockPorArtigo[a.id] || 0)
    }));

    // Substituir data pela versão calculada para o resto da função usar
    const _data = dataComStock;
    const tbody = document.querySelector("#tabelaArtigos tbody");
    if (!tbody) return;
    if (error) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;color:#e09486">Erro: ${error.message}</td></tr>`;
        return;
    }
    tbody.innerHTML = "";
    if (!_data || _data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;opacity:.6">Sem artigos. Clique + para adicionar.</td></tr>`;
        return;
    }
    _data.forEach(a => {
        const tr = document.createElement("tr");
        const stockBaixo = a.stock_minimo && a.quantidade < a.stock_minimo;
        tr.innerHTML = `
            <td>${esc(a.codigo || "")}</td>
            <td class="largo">${esc(a.descricao || "")}</td>
            <td>${esc(a.tipo_artigo || "")}</td>
            <td>${Number(a.preco_atual || 0).toFixed(2)} €</td>
            <td style="color:${stockBaixo ? "var(--color-warn)" : "inherit"};font-weight:${stockBaixo ? "700" : "400"}">
                <span>${a.quantidade ?? 0}${stockBaixo ? " ⚠️" : ""}${a.stock_minimo ? `<span style="font-size:11px;opacity:.5;margin-left:4px">(mín: ${a.stock_minimo})</span>` : ""}</span>${contasStock(a)}
            </td>
            <td>${esc(a.local_armazenamento || "")}</td>
            <td class="acoes-td">
                <button class="btn-acao" title="Editar">✏️</button>
                <button class="btn-acao" title="Histórico">📋</button>
                <button class="btn-acao" title="Etiqueta QR">🏷️</button>
                <button class="btn-acao btn-apagar-art" title="Apagar">🗑️</button>
            </td>`;
        tr.querySelector("[title='Editar']").onclick      = () => abrirModalArtigo(a);
        tr.querySelector("[title='Histórico']").onclick   = () => abrirHistoricoStock(a.id, a.descricao);
        tr.querySelector("[title='Etiqueta QR']").onclick = () => abrirModalEtiqueta(a);
        tr.querySelector("[title='Apagar']").onclick      = () => apagarArtigo(a.id, a.descricao);
        tbody.appendChild(tr);
    });
}

async function abrirModalArtigo(artigo = null) {
    // Em modo edição, vai buscar os dados COMPLETOS à tabela artigos.
    // A vw_stock_atual só tem campos de stock — não tem taxa_iva, unidade_id, etc.
    let d = null;
    if (artigo?.id) {
        const { data } = await SB.from("artigos").select("*").eq("id", artigo.id).single();
        d = data;
    }

    artigoEditId = artigo?.id || null;

    document.getElementById("modalTitulo").textContent = artigo ? "Editar Artigo" : "Novo Artigo";
    document.getElementById("artCodigo").value         = d?.codigo || "";
    document.getElementById("artDescricao").value      = d?.descricao || "";
    document.getElementById("artPreco").value          = d?.preco_atual ?? "";
    document.getElementById("artIva").value            = d?.taxa_iva ?? 23;
    document.getElementById("artTipo").value           = d?.tipo_artigo || "consumivel";
    document.getElementById("artLocal").value          = d?.local_armazenamento || "";
    document.getElementById("artQtdInicial").value = "";
    const _asm = document.getElementById("artStockMin"); if (_asm) _asm.value = d?.stock_minimo ?? "";

    const selUnidade = document.getElementById("artUnidade");
    if (selUnidade && d?.unidade_id) selUnidade.value = d.unidade_id;

    // Modo edição: esconder qty inicial, mostrar ajuste de stock
    const qtdGrp = document.getElementById("artQtdInicial")?.closest(".form-group");
    if (qtdGrp) qtdGrp.style.display = artigo ? "none" : "";

    const secaoAjuste = document.getElementById("secaoAjusteStock");
    if (secaoAjuste) secaoAjuste.style.display = artigo ? "block" : "none";

    document.getElementById("artAjusteQtd").value    = "";
    document.getElementById("artAjusteMotivo").value = "";
    document.getElementById("artAjusteTipo").value   = "entrada";

    document.getElementById("modalArtigoMsg").textContent = "";
    const _ma = document.getElementById("modalArtigo"); _ma.style.display = ""; _ma.classList.remove("hidden");

    await carregarHistoricoPrecos(artigoEditId);
}

// Preços que este artigo já teve, mais recente primeiro, com a variação
// em relação à compra anterior. Vem do que foi lido nas faturas.
async function carregarHistoricoPrecos(artigoId) {
    const wrap  = document.getElementById("artPrecosWrap");
    const lista = document.getElementById("artPrecosLista");
    if (!wrap || !lista) return;

    if (!artigoId) { wrap.style.display = "none"; lista.innerHTML = ""; return; }

    const { data, error } = await SB.from("precos")
        .select("preco, unidade, data, origem, fornecedores(nome)")
        .eq("artigo_id", artigoId)
        .order("data", { ascending: false })
        .limit(12);

    if (error) { wrap.style.display = "none"; console.warn("histórico de preços:", error); return; }

    if (!data.length) {
        lista.innerHTML = '<div style="font-size:12px;opacity:.6">Ainda sem preços registados. Aparecem aqui à medida que as faturas forem lidas.</div>';
        wrap.style.display = "block";
        return;
    }

    lista.innerHTML = data.map((p, i) => {
        const ant = data[i + 1];                 // a compra anterior (data mais antiga)
        let variacao = "";
        if (ant && Number(ant.preco) > 0) {
            const pc = ((Number(p.preco) - Number(ant.preco)) / Number(ant.preco)) * 100;
            if (Math.abs(pc) >= 1) {
                const sobe = pc > 0;
                variacao = `<span style="color:${sobe ? "#b45309" : "#15803d"};font-weight:600;font-size:11px">
                    ${sobe ? "▲" : "▼"} ${Math.abs(pc).toFixed(0)}%</span>`;
            }
        }
        return `<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-top:${i ? "1px solid rgba(0,0,0,.06)" : "none"};font-size:12px">
            <span style="width:84px;opacity:.7">${p.data}</span>
            <span style="font-weight:600;width:84px">${Number(p.preco).toFixed(2)} €${p.unidade ? "/" + esc(p.unidade) : ""}</span>
            ${variacao}
            <span style="flex:1;text-align:right;opacity:.6">${esc(p.fornecedores?.nome || (p.origem === "manual" ? "manual" : "—"))}</span>
        </div>`;
    }).join("");
    wrap.style.display = "block";
}

// =======================================================
// HISTÓRICO DE STOCK
// =======================================================
async function abrirHistoricoStock(artigoId, descricao) {
    document.getElementById("histNomeArtigo").textContent = descricao;
    document.getElementById("histCorpo").innerHTML =
        `<tr><td colspan="5" style="text-align:center;padding:16px;opacity:.6">A carregar...</td></tr>`;
    document.getElementById("modalHistorico").classList.remove("hidden");

    const [{ data, error }, { data: art }] = await Promise.all([
        SB.from("movimentos_stock")
            .select("tipo_movimento, quantidade, preco_unitario, data_movimento, observacoes")
            .eq("artigo_id", artigoId)
            .order("data_movimento", { ascending: false }),
        SB.from("artigos").select("stock_inicial").eq("id", artigoId).single()
    ]);

    const tbody = document.getElementById("histCorpo");

    if (error || !data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:16px;opacity:.6">Sem movimentos registados.</td></tr>`;
        return;
    }

    // Calcular stock acumulado (do mais antigo para o mais recente)
    // Mesma regra da tabela de artigos: só entrada e ajuste_entrada somam; o saldo parte do stock inicial.
    const deltaStock = m => (m.tipo_movimento === "entrada" || m.tipo_movimento === "ajuste_entrada" ? 1 : -1) * Number(m.quantidade);
    let acumulado = Number(art?.stock_inicial) || 0;
    const comSaldo = [...data].reverse().map(m => {
        acumulado += deltaStock(m);
        return { ...m, saldo: acumulado };
    });
    comSaldo.reverse();

    const labels = { entrada: "Entrada", saida: "Saída", ajuste_entrada: "Ajuste +", ajuste_saida: "Ajuste −" };
    const cores  = { entrada: "#8fbfa0", saida: "#e09486", ajuste_entrada: "#b58863", ajuste_saida: "#b58863" };

    tbody.innerHTML = comSaldo.map(m => {
        const cor   = cores[m.tipo_movimento] || "#888";
        const label = labels[m.tipo_movimento] || m.tipo_movimento;
        const delta = deltaStock(m);
        const sinal = delta >= 0 ? "+" : "";
        return `<tr>
            <td>${esc(m.data_movimento || "—")}</td>
            <td><span style="color:${cor};font-weight:600">${label}</span></td>
            <td style="text-align:right;color:${cor}">${sinal}${delta}</td>
            <td style="text-align:right;font-weight:500">${m.saldo}</td>
            <td style="opacity:.7;font-size:12px">${esc(m.observacoes || "—")}</td>
        </tr>`;
    }).join("");
}

function fecharModalHistorico() {
    document.getElementById("modalHistorico").classList.add("hidden");
}

function fecharModalArtigo() {
    const m = document.getElementById("modalArtigo");
    if (m) { m.style.display = "none"; m.classList.add("hidden"); }
    artigoEditId = null;
}

async function guardarArtigo() {
    const descricao = document.getElementById("artDescricao").value.trim();
    const msg       = document.getElementById("modalArtigoMsg");
    if (!descricao) { msg.textContent = "A descrição é obrigatória."; return; }

    const unidadeVal = document.getElementById("artUnidade").value;

    const payload = {
        codigo:              document.getElementById("artCodigo").value.trim() || null,
        descricao,
        preco_atual:         parseFloat(document.getElementById("artPreco").value) || 0,
        taxa_iva:            parseInt(document.getElementById("artIva").value) || 23,
        tipo_artigo:         document.getElementById("artTipo").value,
        local_armazenamento: document.getElementById("artLocal").value.trim() || null,
        unidade_id:          unidadeVal ? parseInt(unidadeVal) : null,
        stock_minimo:        parseInt(document.getElementById("artStockMin")?.value) || null
    };

    if (artigoEditId) {
        // EDITAR — actualizar dados do artigo
        const { error } = await SB.from("artigos").update(payload).eq("id", artigoEditId);
        if (error) { console.error(error); msg.textContent = "Não foi possível gravar."; return; }

        // Movimento de ajuste de stock (só se quantidade preenchida)
        const qtdAjuste  = parseFloat(document.getElementById("artAjusteQtd").value);
        const tipoAjuste = document.getElementById("artAjusteTipo").value;
        const motivo     = document.getElementById("artAjusteMotivo").value.trim();

        if (!isNaN(qtdAjuste) && qtdAjuste > 0) {
            const { error: errMov } = await SB.from("movimentos_stock").insert({
                artigo_id:      artigoEditId,
                tipo_movimento: tipoAjuste,
                quantidade:     qtdAjuste,
                data_movimento: new Date().toISOString().split("T")[0],
                observacoes:    motivo || null
            });
            if (errMov) {
                msg.textContent = "Artigo guardado, mas erro no ajuste de stock: " + errMov.message;
                // Recarregar mesmo assim para reflectir a edição dos dados
                await carregarArtigos();
                return;
            }
        }

    } else {
        // CRIAR novo artigo
        const qtd = parseInt(document.getElementById("artQtdInicial").value) || 0;
        payload.stock_inicial = qtd;
        payload.ativo = true;

        const { error } = await SB.from("artigos").insert(payload);
        if (error) { console.error(error); msg.textContent = "Não foi possível gravar."; return; }

        // O stock inicial vive só em artigos.stock_inicial: um movimento de entrada
        // por cima contava-o duas vezes (10 un. apareciam como 20).
    }

    fecharModalArtigo();
    // Pequeno delay para garantir que a view do Supabase reflecte o novo movimento
    await new Promise(r => setTimeout(r, 300));
    await carregarArtigos(); // Stock actualizado via vw_stock_atual
}


// =======================================================
// ETIQUETAS QR — IMPRESSÃO
// =======================================================
let loteEtiquetas = []; // Lote de etiquetas acumuladas

function abrirModalEtiqueta(artigo) {
    document.getElementById("etqArtigoNome").textContent  = artigo.descricao;
    document.getElementById("etqArtigoCodigo").textContent = artigo.codigo || "—";
    document.getElementById("etqQuantidade").value        = 1;
    document.getElementById("etqTamanho").value           = "medio";
    document.getElementById("etqMsg").textContent         = "";
    // Guardar artigo no modal para uso posterior
    document.getElementById("modalEtiqueta").dataset.artigoId     = artigo.id;
    document.getElementById("modalEtiqueta").dataset.artigoCodigo = artigo.codigo;
    document.getElementById("modalEtiqueta").dataset.artigoNome   = artigo.descricao;
    document.getElementById("modalEtiqueta").dataset.artigoTipo   = artigo.tipo_artigo;
    document.getElementById("modalEtiqueta").classList.remove("hidden");
    actualizarPreviewLote();
}

function fecharModalEtiqueta() {
    document.getElementById("modalEtiqueta").classList.add("hidden");
}

function actualizarPreviewLote() {
    const n = loteEtiquetas.length;
    const btnLote = document.getElementById("btnImprimirLote");
    if (btnLote) {
        btnLote.textContent = n > 0 ? `🖨️ Imprimir Lote (${n})` : "🖨️ Imprimir Lote";
        btnLote.style.opacity = n > 0 ? "1" : ".4";
    }
}

function adicionarAoLote() {
    const modal = document.getElementById("modalEtiqueta");
    const qtd   = parseInt(document.getElementById("etqQuantidade").value) || 1;
    const tam   = document.getElementById("etqTamanho").value;
    loteEtiquetas.push({
        codigo: modal.dataset.artigoCodigo,
        nome:   modal.dataset.artigoNome,
        tipo:   modal.dataset.artigoTipo,
        qtd,
        tam
    });
    document.getElementById("etqMsg").textContent = `✓ Adicionado ao lote (${loteEtiquetas.length} artigo${loteEtiquetas.length > 1 ? "s" : ""})`;
    document.getElementById("etqMsg").style.color = "var(--color-ok)";
    actualizarPreviewLote();
}

function imprimirEtiquetaDirecta() {
    const modal = document.getElementById("modalEtiqueta");
    const qtd   = parseInt(document.getElementById("etqQuantidade").value) || 1;
    const tam   = document.getElementById("etqTamanho").value;
    const item  = { codigo: modal.dataset.artigoCodigo, nome: modal.dataset.artigoNome, tipo: modal.dataset.artigoTipo, qtd, tam };
    gerarPaginaImpressao([item]);
    fecharModalEtiqueta();
}

function imprimirLote() {
    if (loteEtiquetas.length === 0) { alert("O lote está vazio. Adiciona artigos primeiro."); return; }
    gerarPaginaImpressao(loteEtiquetas);
    loteEtiquetas = [];
    actualizarPreviewLote();
}

function gerarPaginaImpressao(itens) {
    // Tamanhos das etiquetas em mm
    const dims = { pequeno: [50, 30], medio: [90, 50], grande: [140, 90] };

    // Gerar HTML de cada etiqueta
    let etiquetasHTML = "";
    const url_base = "https://alcindomaia.github.io/marcacao-ponto/stock.html?artigo=";

    itens.forEach(item => {
        const [w, h] = dims[item.tam] || dims.medio;
        const url    = url_base + encodeURIComponent(item.codigo);
        const tipoLabel = { consumivel: "Consumível", mercadoria: "Mercadoria", equipamento: "Equipamento", ferramenta: "Ferramenta" }[item.tipo] || item.tipo;

        for (let i = 0; i < item.qtd; i++) {
            etiquetasHTML += `
            <div class="etiqueta etq-${item.tam}" style="width:${w}mm;height:${h}mm">
                <div class="etq-header">
                    <span class="etq-empresa">MAIA SOLUTIONS</span>
                    <span class="etq-tipo">${esc(tipoLabel)}</span>
                </div>
                <div class="etq-body">
                    <canvas class="etq-qr" data-url="${url}" width="100" height="100"></canvas>
                    <div class="etq-info">
                        <div class="etq-codigo">${esc(item.codigo)}</div>
                        <div class="etq-nome">${esc(item.nome)}</div>
                    </div>
                </div>
            </div>`;
        }
    });

    const html = `<!DOCTYPE html>
<html lang="pt">
<head>
<meta charset="UTF-8">
<title>Etiquetas — Maia Solutions</title>
<script src="https://cdn.jsdelivr.net/npm/qrious@4.0.2/dist/qrious.min.js"><\/script>
<style>
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:#fff; font-family:'Inter',system-ui,sans-serif; }
  .pagina { display:flex; flex-wrap:wrap; gap:4mm; padding:8mm; }
  .etiqueta {
    border: 0.5mm solid #ccc;
    border-radius: 2mm;
    display: flex;
    flex-direction: column;
    padding: 2mm;
    page-break-inside: avoid;
    overflow: hidden;
  }
  .etq-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 0.3mm solid #eee;
    padding-bottom: 1mm;
    margin-bottom: 1.5mm;
  }
  .etq-empresa { font-size: 5pt; font-weight: 700; letter-spacing: .5pt; color: #b58863; }
  .etq-tipo    { font-size: 4pt; color: #999; text-transform: uppercase; letter-spacing: .3pt; }
  .etq-body    { display: flex; flex: 1; align-items: center; gap: 2mm; }
  .etq-qr      { flex-shrink: 0; }
  .etq-info    { flex: 1; min-width: 0; }
  .etq-codigo  { font-size: 8pt; font-weight: 800; letter-spacing: .5pt; margin-bottom: 1mm; }
  .etq-nome    { font-size: 7pt; color: #333; line-height: 1.3; word-break: break-word; }

  /* Tamanhos de QR e texto por tamanho de etiqueta */
  .etq-pequeno .etq-qr   { width: 16mm; height: 16mm; }
  .etq-pequeno .etq-codigo { font-size: 6pt; }
  .etq-pequeno .etq-nome   { font-size: 5pt; }

  .etq-medio .etq-qr   { width: 26mm; height: 26mm; }
  .etq-medio .etq-codigo { font-size: 9pt; }
  .etq-medio .etq-nome   { font-size: 8pt; }

  .etq-grande .etq-qr   { width: 42mm; height: 42mm; }
  .etq-grande .etq-codigo { font-size: 12pt; }
  .etq-grande .etq-nome   { font-size: 11pt; }

  @media print {
    body { margin:0; }
    .pagina { gap:2mm; padding:5mm; }
  }
</style>
</head>
<body>
<div class="pagina">${etiquetasHTML}</div>
<script>
  document.querySelectorAll(".etq-qr").forEach(canvas => {
    const size = canvas.offsetWidth || parseInt(canvas.style.width) || 80;
    new QRious({ element: canvas, value: canvas.dataset.url, size: size * 3.78, level: "H", background: "#ffffff", foreground: "#000000" });
  });
  setTimeout(() => window.print(), 600);
<\/script>
</body>
</html>`;

    const win = window.open("", "_blank", "width=900,height=700");
    win.document.write(html);
    win.document.close();
}

// =======================================================
// MOVIMENTOS STOCK — sub-tab do inventário
// =======================================================
async function carregarMovimentosStock() {
    const tbody = document.querySelector("#tabelaMovStock tbody");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:20px;opacity:.6">A carregar…</td></tr>`;

    // Filtros
    const filtroArtigo = document.getElementById("filtroMovArtigo")?.value?.toLowerCase() || "";
    const filtroFunc   = document.getElementById("filtroMovFunc")?.value   || "";
    const filtroObra   = document.getElementById("filtroMovObra")?.value   || "";
    const filtroInicio = document.getElementById("filtroMovInicio")?.value || "";
    const filtroFim    = document.getElementById("filtroMovFim")?.value    || "";

    let query = SB.from("movimentos_stock")
        .select(`id, tipo_movimento, quantidade, data_movimento, observacoes, created_at,
                 artigos(codigo, descricao, tipo_artigo),
                 funcionarios(nome),
                 obra_origem:obras!movimentos_stock_obra_origem_id_fkey(id, nome),
                 obra_destino:obras!movimentos_stock_obra_destino_id_fkey(id, nome)`)
        .order("data_movimento", { ascending: false })
        .order("created_at",     { ascending: false })
        .limit(200);

    if (filtroFunc)   query = query.eq("funcionario_id", filtroFunc);
    if (filtroInicio) query = query.gte("data_movimento", filtroInicio);
    if (filtroFim)    query = query.lte("data_movimento", filtroFim);

    const { data, error } = await query;
    if (error) { tbody.innerHTML = `<tr><td colspan="8" style="color:#e09486;text-align:center;padding:16px">Erro: ${error.message}</td></tr>`; return; }

    let lista = data || [];

    // Filtro de artigo (client-side por texto)
    if (filtroArtigo) {
        lista = lista.filter(m =>
            (m.artigos?.codigo || "").toLowerCase().includes(filtroArtigo) ||
            (m.artigos?.descricao || "").toLowerCase().includes(filtroArtigo)
        );
    }
    // Filtro de obra (client-side)
    if (filtroObra) {
        lista = lista.filter(m => m.obra_origem?.id === filtroObra || m.obra_destino?.id === filtroObra);
    }

    tbody.innerHTML = "";
    if (!lista.length) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:20px;opacity:.6">Sem movimentos com estes filtros.</td></tr>`;
        return;
    }

    const tipoLabel = { entrada: "Entrada", saida: "Saída", ajuste_entrada: "Ajuste +", ajuste_saida: "Ajuste −", inicial: "Inicial" };
    const tipoCor   = { entrada: "#8fbfa0", saida: "#e09486", ajuste_entrada: "#b58863", ajuste_saida: "#b58863", inicial: "#85b7eb" };

    lista.forEach(m => {
        const cor    = tipoCor[m.tipo_movimento]   || "#888";
        const label  = tipoLabel[m.tipo_movimento] || m.tipo_movimento;
        const origem  = m.obra_origem?.nome  || (m.observacoes?.includes("Armazém") ? "Armazém" : "—");
        const destino = m.obra_destino?.nome || (m.observacoes?.includes("Armazém") ? "Armazém" : "—");
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td style="font-size:12px;opacity:.7">${m.data_movimento ? esc(String(m.data_movimento).slice(0, 10).split("-").reverse().join("/")) : "—"}</td>
            <td class="largo"><div>
                <div style="font-weight:600;font-size:13px">${esc(m.artigos?.descricao || "—")}</div>
                <div style="font-size:11px;opacity:.5;font-family:monospace">${esc(m.artigos?.codigo || "")}</div>
            </div></td>
            <td><span style="color:${cor};font-weight:600;font-size:12px">${label}</span></td>
            <td style="text-align:right;font-weight:600">${m.quantidade ?? "—"}</td>
            <td style="font-size:13px">${esc(m.funcionarios?.nome || "—")}</td>
            <td style="font-size:12px;opacity:.8">${esc(origem)}</td>
            <td style="font-size:12px;opacity:.8">${esc(destino)}</td>
            <td class="largo" style="font-size:11px;opacity:.6">${esc(m.observacoes || "")}</td>`;
        tbody.appendChild(tr);
    });
}

async function carregarFiltrosMovStock() {
    // Preencher select de funcionários
    const selFunc = document.getElementById("filtroMovFunc");
    if (selFunc && selFunc.options.length <= 1) {
        const { data } = await SB.from("funcionarios").select("id, nome").order("nome");
        data?.forEach(f => { selFunc.innerHTML += `<option value="${esc(f.id)}">${esc(f.nome)}</option>`; });
    }
    // Preencher select de obras
    const selObra = document.getElementById("filtroMovObra");
    if (selObra && selObra.options.length <= 1) {
        const { data } = await SB.from("obras").select("id, nome, codigo").order("nome");
        data?.forEach(o => {
            const etiqueta = o.codigo ? `${o.codigo} · ${o.nome}` : o.nome;
            selObra.innerHTML += `<option value="${esc(o.id)}">${esc(etiqueta)}</option>`;
        });
    }
}

async function apagarArtigo(id, nome) {
    if (!confirm(`Apagar "${nome}"? Esta ação não pode ser revertida.`)) return;
    const { error } = await SB.from("artigos").delete().eq("id", id);
    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return; }
    await carregarArtigos();
}

// =======================================================

// =======================================================
// PAINEL DE OBRA — modal completo com sub-tabs
// =======================================================
let _painelObraActual = null;
let _servicosPainel = [];   // serviços da obra aberta no painel (gaveta "Custos sem serviço")


function fecharPainelObra() {
    const m = document.getElementById("modalPainelObra");
    // O painel é aberto com style.display = "flex". Um estilo em linha ganha
    // sempre à classe, por isso só acrescentar "hidden" não o fechava.
    if (m) { m.style.display = "none"; m.classList.add("hidden"); }
    _painelObraActual = null;
    guardarSitio({ obra: null });
}

function abrirPainelTab(tab) {
    document.querySelectorAll(".painel-tab").forEach(b => {
        b.classList.remove("active");
        b.style.borderBottomColor = "transparent";
        b.style.color = "var(--text-muted)";
    });
    document.querySelectorAll(".painel-tab-content").forEach(c => c.style.display = "none");
    const btn = document.querySelector(`.painel-tab[data-tab="${tab}"]`);
    if (btn) { btn.classList.add("active"); btn.style.borderBottomColor = "var(--primary)"; btn.style.color = "var(--primary)"; }
    const el = document.getElementById(`painelTab-${tab}`);
    if (el) el.style.display = "block";
    // Os KPIs e a tabela dos serviços só fazem sentido no separador Serviços
    const kp = document.getElementById("painelObraKpis"), sb = document.getElementById("painelServicosBloco");
    if (kp) kp.style.display = tab === "servicos" && kp.innerHTML.trim() ? "grid" : "none";
    if (sb) sb.style.display = tab === "servicos" ? "block" : "none";
    if (_painelObraActual) guardarSitio({ painelTab: tab });
    if (tab === "resumo")     carregarPainelResumo();
    if (tab === "financeiro") carregarPainelFinanceiro();
    if (tab === "ponto")      carregarPainelPonto();
    if (tab === "stock")      carregarPainelStock();
    if (tab === "documentos") carregarPainelDocumentos();
    if (tab === "andamento")  carregarPainelAndamento();
    if (tab === "servicos")   levarServicosParaPainel(_painelObraActual);
}

// ── Documentos da obra (Google Drive) ────────────────────────
// Cada obra tem uma pasta no Google Drive (Maia Solutions › Obras) com
// subpastas por tipo. Guardam-se os IDs em obras.drive_pastas. Os ficheiros
// adicionam-se na própria Drive: no telemóvel o link abre a app Google Drive.
const DRIVE_SUBPASTAS = [
    { chave: "fotos",      icone: "📷", nome: "Fotos",                              dica: "Fotos da obra, por data" },
    { chave: "orcamentos", icone: "🧾", nome: "Orçamentos e mapas de quantidades", dica: "Orçamentos, mapas e comparações de fornecedores" },
    { chave: "projeto",    icone: "📐", nome: "Projeto e desenhos",                 dica: "Projetos, plantas e desenhos" },
    { chave: "faturas",    icone: "💶", nome: "Faturas",                            dica: "Faturas de fornecedores e ao cliente" },
    { chave: "documentos", icone: "📄", nome: "Declarações e outros documentos",    dica: "Declarações, licenças, contratos, autos" },
];

function urlPastaDrive(id) {
    return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
}

// HTML das pastas da obra no Google Drive (ficheiros internos da empresa).
function htmlPastasDrive() {
    const pastas = _painelObraActual?.drive_pastas;
    if (!pastas?.pasta) {
        return `<div style="padding:16px;text-align:center;opacity:.6;font-size:13px">
            Esta obra ainda não tem pasta no Google Drive.<br>
            <span style="font-size:12px">Cria a pasta na Drive e cola o link em ✏️ Editar obra › Pasta no Google Drive.</span></div>`;
    }
    const cartao = (icone, nome, dica, id) => `
        <a href="${urlPastaDrive(id)}" target="_blank" rel="noopener" class="card"
           style="display:flex;align-items:center;gap:12px;padding:14px;text-decoration:none;color:inherit;margin:0">
            <span style="font-size:24px">${icone}</span>
            <span style="flex:1;min-width:0">
                <span style="display:block;font-weight:600;font-size:13px">${nome}</span>
                <span style="display:block;font-size:11px;opacity:.55">${dica}</span>
            </span>
            <span style="font-size:11px;color:var(--primary);white-space:nowrap">Abrir ↗</span>
        </a>`;
    const subs = DRIVE_SUBPASTAS.filter(s => pastas[s.chave]);
    return `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 12px">
            <div style="font-size:12px;opacity:.6">Para adicionar ficheiros, abre a pasta e usa <b>+ Novo › Carregar</b> (computador) ou <b>+</b> (app Google Drive no telemóvel).</div>
            <a href="${urlPastaDrive(pastas.pasta)}" target="_blank" rel="noopener" class="btn-secondary" style="text-decoration:none;white-space:nowrap">📁 Abrir pasta da obra</a>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px">
            ${subs.map(s => cartao(s.icone, s.nome, s.dica, pastas[s.chave])).join("")}
        </div>`;
}

// ── Documentos carregados na obra (Storage do Supabase) ──────
// Os PDFs que saem do TOCONLINE (orçamentos, faturas de venda, recibos),
// fotos e outros documentos. Ficam no bucket privado "obra-documentos", em
// <obra_id>/<ficheiro>. O assistente lê os PDFs e propõe o registo; nada é
// gravado sem confirmação. "Visível ao cliente" marca o que a futura Área do
// cliente vai mostrar.
const BUCKET_DOCS_OBRA = "obra-documentos";
const MAX_DOC_OBRA     = 20 * 1024 * 1024;   // limite do bucket
const MAX_LER_DOC      = 8 * 1024 * 1024;    // limite da leitura pelo assistente

const TIPOS_DOC_OBRA = {
    orcamento: { icone: "🧾", nome: "Orçamento",       ler: true,  visivel: true  },
    fatura:    { icone: "💶", nome: "Fatura de venda", ler: true,  visivel: true  },
    recibo:    { icone: "✅", nome: "Recibo",          ler: true,  visivel: true  },
    foto:      { icone: "📷", nome: "Foto ou vídeo",   ler: false, visivel: false },
    outro:     { icone: "📄", nome: "Outro documento", ler: false, visivel: false },
};

const fmtEurDoc = v => v == null || v === "" ? "—" : Number(v).toFixed(2).replace(".", ",") + " €";
// Quanto um recibo lido paga por uma fatura: o valor dessa fatura no recibo
// ou, quando o recibo só paga uma, o total recebido. null se não se sabe.
function mesmaRef(a, b) { return String(a || "").replace(/\s+/g, "").toUpperCase() === String(b || "").replace(/\s+/g, "").toUpperCase(); }
function valorDoReciboParaFatura(lido, referencia) {
    const liq = Array.isArray(lido?.faturas_liquidadas) ? lido.faturas_liquidadas : [];
    const f = liq.find(x => mesmaRef(x?.numero, referencia));
    if (f && f.valor != null && Number.isFinite(Number(f.valor))) return Number(f.valor);
    if (liq.length <= 1 && lido?.valor_recebido != null) return Number(lido.valor_recebido);
    return null;
}
// Dá uma fatura como paga por um recibo: por inteiro quando o recibo cobre o
// total, ou regista só a parte recebida (fica "por receber" o resto).
async function aplicarReciboAFatura(mov, { valor, data, recibo, obraDocumentoId }) {
    const total = Number(mov.valor_total || 0);
    if (valor != null && valor < total - 0.05) {
        await registarPagamentoFatura(mov, { data, valor, recibo, obraDocumentoId });
        return "parcial";
    }
    const dPt = data ? ` de ${data.split("-").reverse().join("/")}` : "";
    const nota = `Paga pelo recibo ${recibo || "?"}${dPt}`;
    const obs = (mov.observacoes || "").includes(nota) ? mov.observacoes : [mov.observacoes, nota].filter(Boolean).join(" · ");
    const { error } = await SB.from("movimentos_financeiros").update({ estado_pagamento: "pago", observacoes: obs }).eq("id", mov.id);
    if (error) throw new Error(error.message);
    return "pago";
}

function msgDocObra(texto, tipo = "ok") {
    const el = document.getElementById("docObraMsg");
    if (!el) return;
    const cores = { ok: "#8fbfa0", warn: "#fb923c", err: "#e09486" };
    el.style.display = texto ? "block" : "none";
    el.style.color = cores[tipo] || cores.ok;
    el.textContent = texto || "";
}

async function carregarPainelDocumentos() {
    const el = document.getElementById("painelTab-documentos");
    const obra = _painelObraActual;
    el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">A carregar...</div>`;

    const [docsRes, cliRes] = await Promise.all([
        SB.from("obra_documentos").select("*").eq("obra_id", obra.id).order("created_at", { ascending: false }),
        obra.cliente_id
            ? SB.from("clientes").select("*").eq("id", obra.cliente_id).maybeSingle()
            : Promise.resolve({ data: null }),
    ]);
    if (_painelObraActual?.id !== obra.id) return;   // mudou de obra entretanto

    const docs    = docsRes.data || [];
    const cliente = cliRes.data;
    const erroTabela = docsRes.error
        ? `<div style="color:#e09486;font-size:12px;margin-bottom:8px">Não foi possível ler os documentos: ${esc(docsRes.error.message)}</div>` : "";

    const fotosHeic = docs.filter(d => ehHeic({ name: d.nome_ficheiro, type: d.mime }));

    const opcoesTipo = Object.entries(TIPOS_DOC_OBRA)
        .map(([k, t]) => `<option value="${k}">${t.icone} ${t.nome}</option>`).join("");

    const linha = d => {
        const t = TIPOS_DOC_OBRA[d.tipo] || TIPOS_DOC_OBRA.outro;
        const icone = /^video\//i.test(d.mime || "") ? "🎬" : t.icone;
        const estado = d.estado === "registado"
            ? `<span style="color:#8fbfa0;font-size:11px">✓ Registado</span>`
            : d.estado === "por_tratar"
                ? `<button class="btn-secondary" style="font-size:11px;padding:4px 8px" onclick="tratarDocumentoObra('${d.id}')">🤖 Ler e registar</button>`
                : `<span style="opacity:.45;font-size:11px">Guardado</span>`;
        const info = [d.numero_documento, d.data_documento].filter(Boolean).map(esc).join(" · ");
        return `
        <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.06);flex-wrap:wrap">
            <span style="font-size:20px">${icone}</span>
            <span style="flex:1;min-width:160px">
                <a href="#" onclick="abrirDocumentoObra('${d.id}');return false" style="color:inherit;font-weight:600;font-size:13px;word-break:break-all">${esc(d.nome_ficheiro)}</a>
                <span style="display:block;font-size:11px;opacity:.5">${t.nome}${info ? " · " + info : ""} · carregado ${new Date(d.created_at).toLocaleDateString("pt-PT")}</span>
            </span>
            ${estado}
            <label style="font-size:11px;display:flex;align-items:center;gap:4px;cursor:pointer;opacity:.85;color:inherit;text-transform:none;letter-spacing:0;white-space:nowrap;width:auto;margin:0" title="A futura Área do cliente mostra este documento">
                <input type="checkbox" style="width:auto;margin:0" ${d.visivel_cliente ? "checked" : ""} onchange="alternarVisivelDocObra('${d.id}', this.checked)"> Visível ao cliente
            </label>
            ${vistoPeloCliente(d)}
            <button onclick="apagarDocumentoObra('${d.id}')" title="Apagar" style="background:none;border:none;cursor:pointer;font-size:14px;opacity:.6;margin-left:auto">🗑</button>
        </div>`;
    };

    el.innerHTML = `
        <div class="card" style="padding:14px;margin:4px 0 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span style="font-size:20px">👤</span>
            <span style="flex:1;min-width:160px">
                <span style="display:block;font-size:11px;opacity:.5;">Cliente da obra</span>
                ${cliente
                    ? `<span style="font-weight:600">${esc(cliente.nome)}</span>
                       <span style="font-size:12px;opacity:.6">${[cliente.nif && "NIF " + cliente.nif, cliente.email, cliente.telefone].filter(Boolean).map(esc).join(" · ")}</span>
                       <span style="display:block;font-size:11px;margin-top:2px;color:${cliente.acesso_ativo ? "#8fbfa0" : "rgba(255,255,255,.4)"}">🔗 Área do cliente: ${cliente.acesso_ativo ? "ligada" : "sem link"}</span>`
                    : `<span style="opacity:.6;font-size:13px">Sem cliente. Fica ligado ao carregar o primeiro orçamento ou fatura, ou define-o já.</span>`}
            </span>
            <button class="btn-secondary" onclick="abrirFichaClienteObra()">${cliente ? "✏️ Cliente e link" : "+ Definir cliente"}</button>
        </div>

        <div class="card" style="padding:14px;margin:0 0 12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span style="font-size:20px">👷</span>
            <span style="flex:1;min-width:160px">
                <span style="display:block;font-weight:600;font-size:13px">Registo de trabalhadores da obra</span>
                <span style="font-size:11px;opacity:.6">O que a lei pede no estaleiro (DL 273/2003, art. 21.º): quem trabalhou, quando, dados e seguro. Feito a partir do registo diário.</span>
            </span>
            <button class="btn-secondary" onclick="pdfRegistoTrabalhadoresObra()">📄 Gerar PDF</button>
        </div>

        <div class="card doc-carregar">
            <div class="doc-carregar-titulo">⬆ Carregar documento</div>
            <div class="barra-filtros" style="margin:0">
                <select id="docObraTipo" onchange="document.getElementById('docObraVisivel').checked = TIPOS_DOC_OBRA[this.value].visivel">${opcoesTipo}</select>
                <input type="file" id="docObraFicheiro" multiple accept="application/pdf,image/*,video/*,.heic,.heif" hidden onchange="mostrarFicheirosDocObra(this)">
                <label for="docObraFicheiro" class="btn-pequeno doc-escolher" id="docObraEscolhidos">📎 Escolher ficheiro</label>
                <label class="doc-visivel">
                    <input type="checkbox" id="docObraVisivel" checked> Visível ao cliente
                </label>
                <button class="btn-icone" id="btnCarregarDocObra" onclick="carregarDocumentoObra()" title="Carregar">⬆</button>
            </div>
            <div style="font-size:11px;opacity:.5;margin-top:6px">O assistente lê orçamentos, faturas e recibos antes de gravar. Fotos passam a JPG. Vídeos até ${VIDEO_SEG_MAX} s são comprimidos (mantém o ecrã ligado). Máx. 20 MB.</div>
            <div id="docObraMsg" style="display:none;font-size:12px;margin-top:6px"></div>
        </div>
        ${fotosHeic.length ? `
        <div class="card doc-carregar" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span style="flex:1;min-width:180px;font-size:13px">📷 ${fotosHeic.length === 1 ? "1 foto está" : fotosHeic.length + " fotos estão"} em HEIC e não aparece${fotosHeic.length === 1 ? "" : "m"} no Android nem na Área do cliente.</span>
            <button class="btn-pequeno" id="btnConverterHeic" onclick="converterFotosHeicObra()">Converter para JPG</button>
        </div>` : ""}

        ${erroTabela}
        <div class="card" style="padding:0;margin:0 0 20px;overflow:hidden">
            ${docs.length ? docs.map(linha).join("")
                : `<div style="padding:20px;text-align:center;opacity:.5;font-size:13px">Ainda não há documentos carregados nesta obra.</div>`}
        </div>

        <div style="font-family:var(--font-title,sans-serif);font-size:11px;color:rgba(255,255,255,.4);margin-bottom:8px">Pastas da empresa no Google Drive (o cliente não vê)</div>
        ${htmlPastasDrive()}`;
}

// nomeSeguroFicheiro está no fotos.js (também o usa o Registo diário)

function mostrarFicheirosDocObra(inp) {
    const n = inp.files?.length || 0;
    const el = document.getElementById("docObraEscolhidos");
    if (!el) return;
    el.textContent = n === 0 ? "📎 Escolher ficheiro" : n === 1 ? "📎 " + inp.files[0].name : `📎 ${n} ficheiros`;
    el.title = [...(inp.files || [])].map(f => f.name).join("\n");
}

async function carregarDocumentoObra() {
    const obra = _painelObraActual;
    const inp  = document.getElementById("docObraFicheiro");
    const tipo = document.getElementById("docObraTipo").value;
    const visivel = document.getElementById("docObraVisivel").checked;
    let ficheiros = [...(inp.files || [])];
    if (!ficheiros.length) { msgDocObra("Escolhe primeiro o ficheiro.", "warn"); return; }
    const temVideo = ficheiros.some(ehVideo);
    if (temVideo && tipo !== "foto") {
        msgDocObra('Os vídeos carregam-se com o tipo "📷 Foto ou vídeo".', "warn"); return;
    }
    // O som do vídeo só se pode ligar aqui, ainda dentro do clique
    const som = temVideo ? criarSomParaVideo() : null;

    const btn = document.getElementById("btnCarregarDocObra");
    btn.disabled = true; btn.textContent = "⏳";

    // Fotos (e qualquer HEIC) passam a JPEG reduzido e os vídeos a 720p
    // antes de gravar
    try {
        const novos = [];
        for (const f of ficheiros) {
            if (ehVideo(f)) {
                msgDocObra(`A comprimir "${f.name}"… mantém o ecrã ligado.`, "warn");
                try {
                    novos.push(await prepararVideo(f,
                        p => msgDocObra(`A comprimir "${f.name}"… ${Math.round(p * 100)}%. Mantém o ecrã ligado.`, "warn"), som));
                } catch (e) {
                    // Longo de mais: pára. Outra falha: segue o original,
                    // se couber no limite (a verificação dos 20 MB vem abaixo).
                    if (e.longo) throw e;
                    console.warn("prepararVideo:", e);
                    novos.push(f);
                }
            } else if (tipo === "foto" || ehHeic(f)) {
                msgDocObra(`A preparar "${f.name}"…`, "warn");
                novos.push(await prepararFoto(f));
            } else novos.push(f);
        }
        ficheiros = novos;
    } catch (e) {
        console.error("prepararFoto:", e);
        btn.disabled = false; btn.textContent = "⬆";
        som?.close?.();
        msgDocObra(e.longo ? "Não carreguei: " + e.message : "Não foi possível converter a foto: " + e.message, "err");
        return;
    }
    som?.close?.();

    const grandes = ficheiros.filter(f => f.size > MAX_DOC_OBRA);
    if (grandes.length) {
        btn.disabled = false; btn.textContent = "⬆";
        msgDocObra(`"${grandes[0].name}" tem mais de 20 MB.` + (ehVideo(grandes[0])
            ? " Este telemóvel não conseguiu comprimir o vídeo: tenta noutro telemóvel ou com um vídeo mais curto." : ""), "err"); return;
    }

    const { data: { session } } = await SB.auth.getSession();
    const ler = TIPOS_DOC_OBRA[tipo].ler;
    const criados = [];

    try {
        for (const f of ficheiros) {
            msgDocObra(`A carregar "${f.name}"…`, "warn");
            const caminho = `${obra.id}/${Date.now()}-${nomeSeguroFicheiro(f.name)}`;
            const up = await SB.storage.from(BUCKET_DOCS_OBRA).upload(caminho, f, { contentType: f.type || undefined });
            if (up.error) throw new Error(up.error.message);

            const { data: doc, error } = await SB.from("obra_documentos").insert({
                obra_id: obra.id, tipo, nome_ficheiro: f.name, caminho,
                mime: f.type || null, tamanho: f.size, visivel_cliente: visivel,
                estado: ler ? "por_tratar" : "arquivado",
                criado_por: session?.user?.email || null,
            }).select().single();
            if (error) {
                await SB.storage.from(BUCKET_DOCS_OBRA).remove([caminho]);
                throw new Error(error.message);
            }
            criados.push({ doc, ficheiro: f });
        }
    } catch (e) {
        console.error("carregarDocumentoObra:", e);
        await carregarPainelDocumentos();
        msgDocObra("Não foi possível carregar: " + e.message, "err");
        return;
    } finally {
        btn.disabled = false; btn.textContent = "⬆";
    }

    await carregarPainelDocumentos();
    if (ler && criados.length === 1) {
        await tratarDocumentoObra(criados[0].doc.id, criados[0].ficheiro);
    } else {
        msgDocObra(ler
            ? `${criados.length} documentos carregados. Usa "Ler e registar" em cada um.`
            : `${criados.length === 1 ? "Documento carregado" : criados.length + " documentos carregados"}.`);
    }
}

// Fotos antigas em HEIC: troca cada ficheiro por um JPEG no mesmo sítio
// do armazenamento e atualiza a linha. O ficheiro HEIC só se apaga depois
// de o JPEG e a linha estarem gravados.
async function converterFotosHeicObra() {
    const obra = _painelObraActual;
    const btn = document.getElementById("btnConverterHeic");
    const { data: docs, error } = await SB.from("obra_documentos").select("*").eq("obra_id", obra.id);
    if (error) { msgDocObra("Não foi possível ler os documentos: " + error.message, "err"); return; }
    const heic = (docs || []).filter(d => ehHeic({ name: d.nome_ficheiro, type: d.mime }));
    if (!heic.length) return carregarPainelDocumentos();
    if (btn) btn.disabled = true;

    let feitas = 0;
    try {
        for (const d of heic) {
            if (btn) btn.textContent = `⏳ ${feitas + 1}/${heic.length}`;
            const dl = await SB.storage.from(BUCKET_DOCS_OBRA).download(d.caminho);
            if (dl.error) throw new Error(dl.error.message);
            const jpg = await prepararFoto(new File([dl.data], d.nome_ficheiro, { type: d.mime || "image/heic" }));
            const caminho = d.caminho.replace(/\.[^./]+$/, "") + ".jpg";
            const up = await SB.storage.from(BUCKET_DOCS_OBRA).upload(caminho, jpg, { contentType: "image/jpeg", upsert: true });
            if (up.error) throw new Error(up.error.message);
            const { error: e2 } = await SB.from("obra_documentos").update({
                caminho, nome_ficheiro: jpg.name, mime: "image/jpeg", tamanho: jpg.size,
            }).eq("id", d.id);
            if (e2) {
                await SB.storage.from(BUCKET_DOCS_OBRA).remove([caminho]);
                throw new Error(e2.message);
            }
            await SB.storage.from(BUCKET_DOCS_OBRA).remove([d.caminho]);
            feitas++;
        }
    } catch (e) {
        console.error("converterFotosHeicObra:", e);
        await carregarPainelDocumentos();
        msgDocObra(`Converti ${feitas} de ${heic.length}. Falhou: ${e.message}`, "err");
        return;
    }
    await carregarPainelDocumentos();
    msgDocObra(feitas === 1 ? "1 foto convertida para JPG." : `${feitas} fotos convertidas para JPG.`);
}

// Abre já uma janela vazia, ainda dentro do toque: o Safari do iPhone
// bloqueia janelas abertas depois de ir à base de dados. Depois põe-se lá o
// endereço (ou fecha-se, se correr mal).
function janelaParaDepois() {
    const win = window.open("", "_blank");
    if (win) { try { win.opener = null; win.document.write('<p style="font:15px system-ui,sans-serif;padding:24px;opacity:.6">A abrir…</p>'); } catch { /* sem acesso: segue */ } }
    return win;
}
function irParaNaJanela(win, url) {
    if (win && !win.closed) win.location.href = url;
    else window.location.href = url;   // pop-ups bloqueados: abre aqui mesmo
}

async function abrirDocumentoObra(id) {
    const win = janelaParaDepois();
    const { data: doc } = await SB.from("obra_documentos").select("caminho").eq("id", id).single();
    if (!doc) { win?.close(); return; }
    const { data, error } = await SB.storage.from(BUCKET_DOCS_OBRA).createSignedUrl(doc.caminho, 600);
    if (error) { win?.close(); msgDocObra("Não foi possível abrir: " + error.message, "err"); return; }
    irParaNaJanela(win, data.signedUrl);
}

// Se o cliente já carregou em "Tomei conhecimento" (cliente_viu_em) ou se o
// documento ainda está no topo da Área do cliente, em "Novo esta semana"
function vistoPeloCliente(d) {
    if (!d.visivel_cliente) return "";
    if (d.cliente_viu_em) return `<span style="font-size:11px;color:#8fbfa0;white-space:nowrap" title="O cliente carregou em Tomei conhecimento">👁 Cliente viu a ${new Date(d.cliente_viu_em).toLocaleDateString("pt-PT")}</span>`;
    if (d.visivel_desde && Date.now() - new Date(d.visivel_desde).getTime() < 7 * 86400000)
        return `<span style="font-size:11px;color:#e0b07a;white-space:nowrap" title="Está no topo da Área do cliente até ele carregar em Tomei conhecimento ou passar uma semana">🆕 Novo para o cliente</span>`;
    return "";   // passou a semana sem confirmar (ou é de antes deste botão)
}

async function alternarVisivelDocObra(id, visivel) {
    const { error } = await SB.from("obra_documentos").update({ visivel_cliente: visivel }).eq("id", id);
    if (error) { msgDocObra("Não foi possível alterar: " + error.message, "err"); carregarPainelDocumentos(); }
}

async function apagarDocumentoObra(id) {
    const { data: doc } = await SB.from("obra_documentos").select("*").eq("id", id).single();
    if (!doc) return;
    const aviso = doc.estado === "registado"
        ? "\n\nO que já foi registado (orçamento ou movimento no Financeiro) fica como está." : "";
    if (!confirm(`Apagar "${doc.nome_ficheiro}"?${aviso}`)) return;
    const { error } = await SB.from("obra_documentos").delete().eq("id", id);
    if (error) { msgDocObra("Não foi possível apagar: " + error.message, "err"); return; }
    const rm = await SB.storage.from(BUCKET_DOCS_OBRA).remove([doc.caminho]);
    if (rm.error) console.warn("apagarDocumentoObra: ficheiro ficou no bucket:", doc.caminho, rm.error.message);
    await carregarPainelDocumentos();
    msgDocObra("Documento apagado.");
}

function blobParaBase64(blob) {
    return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload  = () => resolve(String(fr.result).split(",")[1]);
        fr.onerror = () => reject(new Error("Não foi possível abrir o ficheiro."));
        fr.readAsDataURL(blob);
    });
}

// Lê o documento com o assistente e abre a proposta para confirmar.
let _lendoDocObra = false;

async function tratarDocumentoObra(id, ficheiro = null) {
    if (_lendoDocObra || _propostaDoc) return;   // um documento de cada vez
    const { data: doc } = await SB.from("obra_documentos").select("*").eq("id", id).single();
    if (!doc) return;

    _lendoDocObra = true;
    try {
        let blob = ficheiro;
        if (!blob) {
            const dl = await SB.storage.from(BUCKET_DOCS_OBRA).download(doc.caminho);
            if (dl.error) throw new Error(dl.error.message);
            blob = dl.data;
        }
        if (blob.size > MAX_LER_DOC) throw new Error("o assistente só lê ficheiros até 8 MB.");

        msgDocObra("🤖 O assistente está a ler o documento… demora alguns segundos.", "warn");
        const base64 = await blobParaBase64(blob);
        const { data: { session } } = await SB.auth.getSession();
        if (!session) throw new Error("Sessão expirada. Volta a entrar.");

        const r = await fetch(`${SUPABASE_URL}/functions/v1/ler-documento-obra`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${session.access_token}` },
            body: JSON.stringify({
                ficheiro_base64: base64,
                tipo: doc.mime || blob.type || "application/pdf",
                tipo_esperado: doc.tipo,
                obra_id: doc.obra_id,
            }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
        msgDocObra("");
        await abrirPropostaDocumento(doc, j.documento);
    } catch (e) {
        console.error("tratarDocumentoObra:", e);
        msgDocObra("Não foi possível ler: " + e.message + ' O documento ficou guardado; podes tentar outra vez em "Ler e registar".', "err");
    } finally {
        _lendoDocObra = false;
    }
}

// ── Proposta: o que o assistente leu, para confirmar e gravar ─
let _propostaDoc = null;

function fecharPropostaDocumento() {
    document.getElementById("modalPropostaDoc")?.remove();
    _propostaDoc = null;
}

async function abrirPropostaDocumento(doc, lido) {
    fecharPropostaDocumento();
    const tipo = ["orcamento", "fatura", "recibo"].includes(lido.tipo) ? lido.tipo : doc.tipo;
    const cli  = lido.cliente_conhecido || lido.cliente_da_obra || {};
    const c    = { ...cli, ...Object.fromEntries(Object.entries(lido.cliente || {}).filter(([, v]) => v)) };
    _propostaDoc = { doc, lido };

    const { data: cats } = await SB.from("categorias_financeiras").select("id, nome").eq("tipo", "entrada").order("nome");
    const catDefeito = (cats || []).find(x => /servi/i.test(x.nome))?.id;
    const ehFR = lido.tipo_documento === "FR";

    const campo = (rot, id, valor, tipoInput = "text", extra = "") => `
        <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;opacity:.9">${rot}
            <input id="${id}" type="${tipoInput}" value="${esc(valor ?? "")}" ${tipoInput === "number" ? 'step="0.01"' : ""} ${extra}>
        </label>`;

    const blocoOrc = `
        <div data-tipo="orcamento" class="prop-bloco" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">
            ${campo("Validade", "propValidade", lido.validade, "date")}
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px">Estado
                <select id="propEstadoOrc"><option value="enviado">Enviado</option><option value="aceite">Aceite</option></select>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;grid-column:1/-1">
                <input type="checkbox" style="width:auto;margin:0" id="propRevisao" ${lido.e_revisao_ou_extra ? "checked" : ""}> É uma revisão ou um extra
            </label>
        </div>`;
    const blocoFat = `
        <div data-tipo="fatura" class="prop-bloco" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px">Categoria
                <select id="propCategoria">${(cats || []).map(x => `<option value="${x.id}" ${x.id === catDefeito ? "selected" : ""}>${esc(x.nome)}</option>`).join("")}</select>
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px">Pagamento
                <select id="propPagamento">
                    <option value="por_pagar" ${ehFR ? "" : "selected"}>Por pagar</option>
                    <option value="pago" ${ehFR ? "selected" : ""}>Pago${ehFR ? " (fatura-recibo)" : ""}</option>
                </select>
            </label>
        </div>`;
    const encontradas = lido.faturas_encontradas || [];
    const blocoRec = `
        <div data-tipo="recibo" class="prop-bloco">
            <div style="font-size:12px;margin-bottom:6px">Valor recebido: <b>${fmtEurDoc(lido.valor_recebido)}</b>. Faturas que este recibo paga:</div>
            ${encontradas.length ? encontradas.map(f => `
                <label style="display:flex;align-items:center;gap:6px;font-size:13px;padding:4px 0">
                    <input type="checkbox" style="width:auto;margin:0" class="propFaturaPaga" value="${f.id}" ${f.estado_pagamento === "pago" ? "" : "checked"}>
                    Fatura ${esc(f.referencia)} de ${esc(f.data_documento)}, ${fmtEurDoc(f.valor_total)}${f.estado_pagamento === "pago" ? " (já paga)" : ""}${(() => {
                        const v = valorDoReciboParaFatura(lido, f.referencia);
                        return v != null && v < Number(f.valor_total) - 0.05
                            ? ` <span style="color:#fb923c">· recebido ${fmtEurDoc(v)}, parcial: fica ${fmtEurDoc(Number(f.valor_total) - v)} por receber</span>` : "";
                    })()}
                </label>`).join("")
                : `<div style="font-size:12px;opacity:.6">Nenhuma das faturas deste recibo está na app. O recibo fica guardado na obra sem marcar nada.</div>`}
        </div>`;

    const avisos = (lido.avisos || []).map(a => `<li>${esc(a)}</li>`).join("");
    const ligarObra = !_painelObraActual?.cliente_id
        ? `<div style="font-size:12px;opacity:.7;margin-top:6px">Ao gravar, esta obra fica ligada a este cliente.</div>` : "";

    const m = document.createElement("div");
    m.id = "modalPropostaDoc";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1300;display:flex;align-items:center;justify-content:center;padding:16px";
    m.innerHTML = `
    <div style="background:#25363f;border-radius:14px;width:100%;max-width:640px;max-height:90vh;overflow-y:auto;padding:22px;border:1px solid rgba(255,255,255,.08)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <div style="font-family:var(--font-title,sans-serif);font-size:18px">🤖 O que o assistente leu</div>
            <button onclick="fecharPropostaDocumento()" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer">×</button>
        </div>
        <div style="font-size:12px;opacity:.55;margin-bottom:14px">${esc(doc.nome_ficheiro)} · confirma ou corrige antes de gravar.</div>
        ${avisos ? `<ul style="background:rgba(251,146,60,.12);border:1px solid rgba(251,146,60,.3);color:#fb923c;border-radius:8px;padding:10px 10px 10px 28px;font-size:12px;margin:0 0 14px">${avisos}</ul>` : ""}

        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin-bottom:14px">
            <label style="display:flex;flex-direction:column;gap:4px;font-size:11px">Tipo
                <select id="propTipo" onchange="mostrarBlocoProposta()">
                    <option value="orcamento" ${tipo === "orcamento" ? "selected" : ""}>🧾 Orçamento</option>
                    <option value="fatura" ${tipo === "fatura" ? "selected" : ""}>💶 Fatura de venda</option>
                    <option value="recibo" ${tipo === "recibo" ? "selected" : ""}>✅ Recibo</option>
                </select>
            </label>
            ${campo("Número", "propNumero", lido.numero_documento)}
            ${campo("Data", "propData", lido.data, "date")}
            ${campo("Descrição", "propDescricao", lido.descricao)}
        </div>

        <div class="prop-totais" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px">
            ${campo("Total sem IVA (€)", "propSemIva", lido.total_sem_iva, "number")}
            ${campo("IVA (€)", "propIva", lido.total_iva, "number")}
            ${campo("Total com IVA (€)", "propComIva", lido.total_com_iva, "number")}
        </div>

        <div style="margin-bottom:14px">${blocoOrc}${blocoFat}${blocoRec}</div>

        <div style="border-top:1px solid rgba(255,255,255,.08);padding-top:12px">
            <div style="font-size:12px;font-weight:600;margin-bottom:8px">👤 Cliente${lido.cliente_conhecido ? ' <span style="opacity:.5;font-weight:400">(já existe na app)</span>' : ""}</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">
                ${campo("Nome", "propCliNome", c.nome)}
                ${campo("NIF", "propCliNif", c.nif)}
                ${campo("Email", "propCliEmail", c.email, "email")}
                ${campo("Telefone", "propCliTel", c.telefone)}
                ${campo("Morada", "propCliMorada", c.morada)}
            </div>
            ${ligarObra}
        </div>

        <div id="propMsg" style="display:none;color:#e09486;font-size:12px;margin-top:10px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
            <button class="btn-secondary" onclick="fecharPropostaDocumento()">Agora não</button>
            <button class="btn-primary" id="btnGravarProposta" onclick="gravarPropostaDocumento()">✓ Gravar</button>
        </div>
    </div>`;
    document.body.appendChild(m);
    mostrarBlocoProposta();
}

function mostrarBlocoProposta() {
    const tipo = document.getElementById("propTipo").value;
    document.querySelectorAll("#modalPropostaDoc .prop-bloco").forEach(b => b.style.display = b.dataset.tipo === tipo ? "" : "none");
    document.querySelector("#modalPropostaDoc .prop-totais").style.display = tipo === "recibo" ? "none" : "grid";
}

// Encontra ou cria o cliente e devolve o id. Atualiza os contactos com o que
// foi confirmado, sem apagar o que já lá estava.
async function guardarClienteDaProposta(v) {
    if (!v.nome) return null;
    const nif = (v.nif || "").replace(/\D/g, "") || null;
    const campos = { nome: v.nome, nif, email: v.email || null, telefone: v.telefone || null, morada: v.morada || null };
    let existente = null, mesmoNif = false;
    if (nif) {
        existente = (await SB.from("clientes").select("*").eq("nif", nif).maybeSingle()).data;
        mesmoNif = !!existente;
    }
    // Sem cliente com este NIF: só se usa o cliente da obra se não houver
    // nada que mostre que é outra pessoa (NIF diferente ou nome diferente).
    if (!existente && _painelObraActual?.cliente_id) {
        const daObra = (await SB.from("clientes").select("*").eq("id", _painelObraActual.cliente_id).maybeSingle()).data;
        const mesmoNome = daObra && daObra.nome.trim().toLowerCase() === v.nome.trim().toLowerCase();
        if (daObra && !(daObra.nif && nif) && (mesmoNome || !nif)) existente = daObra;
    }
    if (existente) {
        // Com o mesmo NIF é a mesma pessoa: atualizam-se os contactos. Pelo
        // cliente da obra só se preenche o que estava vazio, para nunca
        // escrever por cima dos dados de outro cliente.
        const mudar = Object.fromEntries(Object.entries(campos).filter(([k, x]) =>
            x && x !== existente[k] && (mesmoNif ? k !== "nif" : !existente[k])));
        if (Object.keys(mudar).length) {
            const { error } = await SB.from("clientes").update(mudar).eq("id", existente.id);
            if (error) throw new Error("cliente: " + error.message);
        }
        return existente.id;
    }
    const { data, error } = await SB.from("clientes").insert(campos).select("id").single();
    if (error) throw new Error("cliente: " + error.message);
    return data.id;
}

// Um recibo carregado antes da sua fatura ficava registado sem pagar nada.
// Quando a fatura chega, procura-se o recibo à espera na obra e aplica-se.
async function aplicarRecibosAEspera(obraId, mov) {
    const { data: recs } = await SB.from("obra_documentos")
        .select("id, numero_documento, data_documento, dados_lidos")
        .eq("obra_id", obraId).eq("tipo", "recibo").eq("estado", "registado").is("movimento_id", null);
    const espera = (recs || []).filter(r => (r.dados_lidos?.faturas_liquidadas || []).some(f => mesmaRef(f?.numero, mov.referencia)));
    if (!espera.length) return "";
    const partes = [];
    for (const r of espera) {
        const valor = valorDoReciboParaFatura(r.dados_lidos, mov.referencia);
        const res = await aplicarReciboAFatura(mov, { valor, data: r.data_documento, recibo: r.numero_documento, obraDocumentoId: r.id });
        await SB.from("obra_documentos").update({ movimento_id: mov.id }).eq("id", r.id);
        partes.push(`${r.numero_documento || "recibo"} (${res === "parcial" ? "recebido " + fmtEurDoc(valor) + ", resto por receber" : "paga"})`);
        const { data: atual } = await SB.from("movimentos_financeiros").select("observacoes").eq("id", mov.id).single();
        mov.observacoes = atual?.observacoes || mov.observacoes;
    }
    return " Recibo já carregado aplicado: " + partes.join(", ") + ".";
}

async function gravarPropostaDocumento() {
    if (!_propostaDoc) return;
    const { doc, lido } = _propostaDoc;
    const obra = _painelObraActual;
    const val  = id => document.getElementById(id)?.value.trim() || "";
    const num  = id => {
        let x = val(id).replace(/\s/g, "");
        if (x === "") return null;
        if (x.includes(",")) x = x.replace(/\./g, "").replace(",", ".");   // "1.230,50"
        return Number(x);
    };
    const erroEl = document.getElementById("propMsg");
    const falha = t => { erroEl.style.display = "block"; erroEl.textContent = t; };

    const tipo   = val("propTipo");
    const numero = val("propNumero");
    const data   = val("propData") || null;
    const semIva = num("propSemIva"), iva = num("propIva"), comIva = num("propComIva");
    const cli = { nome: val("propCliNome"), nif: val("propCliNif"), email: val("propCliEmail"), telefone: val("propCliTel"), morada: val("propCliMorada") };

    if ([semIva, iva, comIva].some(x => x != null && !Number.isFinite(x))) return falha("Há um valor que não é um número.");
    if (tipo !== "recibo") {
        if (!numero) return falha("Falta o número do documento.");
        if (comIva == null) return falha("Falta o total com IVA.");
        if (!cli.nome) return falha("Falta o nome do cliente.");
    }

    const btn = document.getElementById("btnGravarProposta");
    btn.disabled = true; btn.textContent = "⏳ A gravar…";

    try {
        const clienteId = await guardarClienteDaProposta(cli);
        if (clienteId && !obra.cliente_id) {
            const { error } = await SB.from("obras").update({ cliente_id: clienteId }).eq("id", obra.id);
            if (error) throw new Error("obra: " + error.message);
            obra.cliente_id = clienteId;
        }

        const ligacao = { orcamento_id: null, movimento_id: null };
        let resultadoFatura = "";
        let sugerirFasesDe = null;   // orçamento aceite com pacotes novos: o assistente propõe as fases

        if (tipo === "orcamento") {
            const taxa = semIva && iva != null ? Math.round(iva / semIva * 100) : 23;
            const notas = "Importado do PDF do TOCONLINE" + (document.getElementById("propRevisao").checked ? " · revisão ou extra" : "");
            // Se uma tentativa anterior já lançou o orçamento e falhou depois
            // (ao registar o documento), reaproveita-se, como nas faturas.
            // Antes, tentar outra vez dava "já existe um orçamento com o
            // número" e o documento ficava por registar para sempre.
            // Só se reaproveita se for o mesmo documento (mesmo total): um PDF
            // diferente com o mesmo número continua a ser recusado, em vez de
            // ficar ligado em silêncio ao orçamento antigo.
            const { data: jaOrc } = await SB.from("orcamentos").select("id, total_com_iva")
                .eq("numero", numero).eq("obra_id", obra.id).like("notas", "Importado do PDF%").limit(1);
            const reaproveitar = jaOrc?.[0] && Math.abs(Number(jaOrc[0].total_com_iva) - Number(comIva)) < 0.01 ? jaOrc[0] : null;
            const { data: o, error } = reaproveitar ? { data: reaproveitar, error: null } : await SB.from("orcamentos").insert({
                numero, data: data || undefined, validade: val("propValidade") || null,
                estado: val("propEstadoOrc"),
                cliente_nome: cli.nome, cliente_nif: cli.nif || null, cliente_morada: cli.morada || null,
                cliente_email: cli.email || null, cliente_tel: cli.telefone || null, cliente_id: clienteId,
                obra_id: obra.id, obra_descricao: val("propDescricao") || null, notas,
                taxa_iva: taxa, total_sem_iva: semIva ?? 0, total_iva: iva ?? 0, total_com_iva: comIva,
            }).select("id").single();
            if (error) throw new Error(error.code === "23505" ? `já existe um orçamento com o número ${numero}.` : error.message);
            ligacao.orcamento_id = o.id;
            if (val("propEstadoOrc") === "aceite") {
                const r = await criarServicosDoOrcamento(o.id);
                if (r.aviso) alert(r.aviso);
                else if (r.criados > 0) sugerirFasesDe = o.id;
            }
        }

        if (tipo === "fatura") {
            if (!data) throw new Error("falta a data da fatura.");
            // Se uma tentativa anterior já lançou o movimento e falhou depois,
            // reaproveita-se em vez de o lançar duas vezes.
            const { data: ja } = await SB.from("movimentos_financeiros").select("id")
                .eq("fonte", "documento_obra").eq("fonte_id", doc.id).eq("ativo", true).limit(1);
            const { data: mv, error } = ja?.[0] ? { data: ja[0], error: null } : await SB.from("movimentos_financeiros").insert({
                referencia: numero, data_documento: data, tipo: "entrada",
                cliente_nome: cli.nome, cliente_id: clienteId,
                categoria_id: val("propCategoria") || null, obra_id: obra.id,
                valor_base: semIva ?? comIva, iva: iva ?? 0, valor_total: comIva,
                estado_pagamento: val("propPagamento"),
                observacoes: "Fatura de venda carregada na obra (TOCONLINE)" + (val("propDescricao") ? " · " + val("propDescricao") : ""),
                ativo: true, fonte: "documento_obra", fonte_id: doc.id,
            }).select("id").single();
            if (error) throw new Error(error.message);
            ligacao.movimento_id = mv.id;
            try {
                resultadoFatura = await aplicarRecibosAEspera(obra.id, { id: mv.id, tipo: "entrada", referencia: numero, valor_total: comIva, observacoes: null });
            } catch (e) {
                console.error("aplicarRecibosAEspera:", e);
                resultadoFatura = " Há um recibo desta fatura já carregado mas não consegui aplicá-lo: " + e.message;
            }
        }

        let resultadoRecibo = "";
        if (tipo === "recibo") {
            // Antes dava como pagas por inteiro todas as faturas escolhidas,
            // mesmo com um recibo de metade do valor. Agora cada uma recebe o
            // valor que o recibo diz; se não chega ao total, fica a parte.
            const ids = [...document.querySelectorAll("#modalPropostaDoc .propFaturaPaga:checked")].map(x => x.value);
            if (ids.length) {
                const { data: movs, error } = await SB.from("movimentos_financeiros")
                    .select("id, tipo, referencia, valor_total, observacoes").in("id", ids);
                if (error) throw new Error(error.message);
                const r = [];
                for (const mv of movs || []) {
                    const valor = valorDoReciboParaFatura(lido, mv.referencia);
                    r.push(await aplicarReciboAFatura(mv, { valor, data, recibo: numero, obraDocumentoId: doc.id }));
                }
                ligacao.movimento_id = ids[0];
                resultadoRecibo = r.includes("parcial") ? " Pagamento parcial: o resto fica por receber." : " Fatura marcada como paga.";
            }
        }

        const { error: errDoc } = await SB.from("obra_documentos").update({
            tipo, estado: "registado",
            numero_documento: numero || null, data_documento: data,
            dados_lidos: { ...lido, confirmado: { tipo, numero, data, total_sem_iva: semIva, total_iva: iva, total_com_iva: comIva, cliente: cli } },
            ...ligacao,
        }).eq("id", doc.id);
        if (errDoc) throw new Error(errDoc.message);

        fecharPropostaDocumento();
        await carregarPainelDocumentos();
        msgDocObra({
            orcamento: `Orçamento ${numero} registado na obra` + (val("propEstadoOrc") === "aceite" ? " e serviços criados." : "."),
            fatura:    `Fatura ${numero} lançada no Financeiro.` + resultadoFatura,
            recibo:    "Recibo registado." + resultadoRecibo,
        }[tipo]);
        if (sugerirFasesDe) {
            abrirPainelTab("andamento");
            sugerirFasesDoOrcamento(sugerirFasesDe);
        }
    } catch (e) {
        console.error("gravarPropostaDocumento:", e);
        falha("Não foi possível gravar: " + e.message);
        btn.disabled = false; btn.textContent = "✓ Gravar";
    }
}

// ── Ficha de cliente da obra ─────────────────────────────────
async function abrirFichaClienteObra() {
    const obra = _painelObraActual;
    const { data: todos } = await SB.from("clientes").select("*").order("nome");
    const atual = (todos || []).find(x => x.id === obra.cliente_id) || {};

    document.getElementById("modalFichaCliente")?.remove();
    const m = document.createElement("div");
    m.id = "modalFichaCliente";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1300;display:flex;align-items:center;justify-content:center;padding:16px";
    const campo = (rot, id, v, t = "text") => `
        <label style="display:flex;flex-direction:column;gap:4px;font-size:11px">${rot}<input id="${id}" type="${t}" value="${esc(v ?? "")}"></label>`;
    m.innerHTML = `
    <div style="background:#25363f;border-radius:14px;width:100%;max-width:520px;padding:22px;border:1px solid rgba(255,255,255,.08)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
            <div style="font-family:var(--font-title,sans-serif);font-size:18px">👤 Cliente da obra</div>
            <button onclick="document.getElementById('modalFichaCliente').remove()" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer">×</button>
        </div>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;margin-bottom:12px">Escolher cliente
            <select id="fcEscolha" onchange="preencherFichaCliente(this.value)">
                <option value="">+ Cliente novo</option>
                ${(todos || []).map(x => `<option value="${x.id}" ${x.id === obra.cliente_id ? "selected" : ""}>${esc(x.nome)}${x.nif ? " · " + esc(x.nif) : ""}</option>`).join("")}
            </select>
        </label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            ${campo("Nome", "fcNome", atual.nome)}
            ${campo("NIF", "fcNif", atual.nif)}
            ${campo("Email", "fcEmail", atual.email, "email")}
            ${campo("Telefone", "fcTel", atual.telefone)}
        </div>
        <div style="margin-top:10px">${campo("Morada", "fcMorada", atual.morada)}</div>
        <div id="fcAcesso" style="margin-top:16px;border-top:1px solid rgba(255,255,255,.08);padding-top:14px"></div>
        <div id="fcMsg" style="display:none;color:#e09486;font-size:12px;margin-top:10px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
            <button class="btn-secondary" onclick="document.getElementById('modalFichaCliente').remove()">Cancelar</button>
            <button class="btn-primary" onclick="gravarFichaClienteObra()">Gravar</button>
        </div>
    </div>`;
    m._clientes = todos || [];
    document.body.appendChild(m);
    mostrarAcessoCliente(atual.id ? atual : null);
}

function preencherFichaCliente(id) {
    const c = (document.getElementById("modalFichaCliente")._clientes || []).find(x => x.id === id) || {};
    [["fcNome", "nome"], ["fcNif", "nif"], ["fcEmail", "email"], ["fcTel", "telefone"], ["fcMorada", "morada"]]
        .forEach(([el, k]) => document.getElementById(el).value = c[k] || "");
    mostrarAcessoCliente(c.id ? c : null);
}

// ── Área do cliente: link fixo por cliente ──────────────────
// cliente.html?t=<código>. O código são 24 bytes aleatórios em base64url (32
// caracteres): impossível de adivinhar. Desligar corta o acesso logo; gerar
// novo link invalida o anterior (para quando um link foi reencaminhado).
function novoCodigoAcesso() {
    const b = crypto.getRandomValues(new Uint8Array(24));
    return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function linkAreaCliente(token) {
    return new URL("cliente.html?t=" + encodeURIComponent(token), location.href).href;
}

function telefoneWhatsApp(tel) {
    const d = String(tel || "").replace(/\D/g, "").replace(/^00/, "");
    if (!d) return "";
    return d.length === 9 ? "351" + d : d;   // número português sem indicativo
}

function mostrarAcessoCliente(c) {
    const el = document.getElementById("fcAcesso");
    if (!el) return;
    const titulo = `<div style="font-size:12px;font-weight:600;margin-bottom:8px">🔗 Área do cliente</div>`;
    if (!c) {
        el.innerHTML = titulo + `<div style="font-size:12px;opacity:.6">Grava primeiro o cliente para criar o link de acesso.</div>`;
        return;
    }
    if (!c.acesso_ativo || !c.token_acesso) {
        el.innerHTML = titulo + `
            <div style="font-size:12px;opacity:.6;margin-bottom:8px">${c.token_acesso ? "O acesso está desligado." : "Este cliente ainda não tem link."}
                O cliente vê as obras dele e os documentos marcados "Visível ao cliente".</div>
            <button class="btn-primary" onclick="ativarAcessoCliente('${c.id}', ${c.token_acesso ? "false" : "true"})">${c.token_acesso ? "Voltar a ligar o mesmo link" : "Criar link de acesso"}</button>
            ${c.token_acesso ? `<button class="btn-secondary" onclick="ativarAcessoCliente('${c.id}', true)">Criar link novo</button>` : ""}`;
        return;
    }
    const link = linkAreaCliente(c.token_acesso);
    const tel  = telefoneWhatsApp(c.telefone);
    const ultimo = c.ultimo_acesso ? "Última visita: " + new Date(c.ultimo_acesso).toLocaleString("pt-PT") : "Ainda não abriu o link.";
    el.innerHTML = titulo + `
        <input id="fcLink" readonly value="${esc(link)}" onclick="this.select()" style="width:100%;font-size:12px;margin-bottom:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${tel
                ? `<a class="btn-primary" href="${esc(linkWhatsApp(c))}" ${eTelemovel() ? "" : 'target="_blank" rel="noopener"'} style="text-decoration:none">📲 Enviar por WhatsApp</a>`
                : `<button class="btn-primary" disabled title="Falta o telefone do cliente">📲 Enviar por WhatsApp</button>`}
            ${c.email ? `<a class="btn-secondary" href="${esc(linkEmailCliente(c.email, "A sua Área do cliente Maia Solutions", textoLinkCliente(c)))}" target="_blank" rel="noopener" style="text-decoration:none">✉️ Enviar por e-mail</a>` : ""}
            <button class="btn-secondary" onclick="navigator.clipboard.writeText(document.getElementById('fcLink').value).then(() => this.textContent = '✓ Copiado')">Copiar</button>
            <a class="btn-secondary" href="${esc(link)}" target="_blank" rel="noopener" style="text-decoration:none">Ver como o cliente</a>
            <button class="btn-secondary" onclick="desligarAcessoCliente('${c.id}')">Desligar</button>
            <button class="btn-secondary" onclick="ativarAcessoCliente('${c.id}', true)">Criar link novo</button>
        </div>
        <div style="font-size:11px;opacity:.5;margin-top:8px">${esc(ultimo)}${tel ? "" : " · Para enviar por WhatsApp, preenche o telefone e grava."}</div>`;
}

async function recarregarAcessoCliente(id) {
    const { data } = await SB.from("clientes").select("*").eq("id", id).maybeSingle();
    const m = document.getElementById("modalFichaCliente");
    if (m && data) m._clientes = (m._clientes || []).map(x => x.id === id ? data : x);
    mostrarAcessoCliente(data);
}

function erroFichaCliente(t) {
    const msg = document.getElementById("fcMsg");
    if (msg) { msg.style.display = "block"; msg.textContent = t; }
}

async function ativarAcessoCliente(id, novo) {
    if (novo) {
        // Só se pergunta quando já havia um link, que deixa de funcionar.
        const { data } = await SB.from("clientes").select("token_acesso").eq("id", id).single();
        if (data?.token_acesso && !confirm("Criar um link novo? O link anterior deixa de funcionar.")) return;
    }
    const mudar = { acesso_ativo: true };
    if (novo) { mudar.token_acesso = novoCodigoAcesso(); mudar.acesso_criado_em = new Date().toISOString(); }
    const { error } = await SB.from("clientes").update(mudar).eq("id", id);
    if (error) { erroFichaCliente("Não foi possível criar o link: " + error.message); return; }
    await recarregarAcessoCliente(id);
}

async function desligarAcessoCliente(id) {
    if (!confirm("Desligar o acesso? O cliente deixa de conseguir abrir a Área do cliente até voltares a ligar.")) return;
    const { error } = await SB.from("clientes").update({ acesso_ativo: false }).eq("id", id);
    if (error) { erroFichaCliente("Não foi possível desligar: " + error.message); return; }
    await recarregarAcessoCliente(id);
}

const eTelemovel = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// Link para o WhatsApp com a mensagem pronta. É um link normal (<a href>) e
// não um window.open depois de ir à base de dados: o browser do telemóvel
// bloqueia janelas abertas fora do toque do utilizador. No telemóvel usa-se
// whatsapp://, que abre logo a app; o wa.me ficava na página do WhatsApp com
// um botão "Abrir app". No computador fica o wa.me (WhatsApp Web).
function textoLinkCliente(c) {
    const primeiro = (c.nome || "").trim().split(/\s+/)[0];
    return `Olá ${primeiro}, a Maia Solutions criou a sua Área do cliente. ` +
        `Pode acompanhar a sua obra e consultar orçamentos, faturas, recibos e fotografias neste link:\n` +
        `${linkAreaCliente(c.token_acesso)}\n\nGuarde esta mensagem: o link é pessoal, por favor não o partilhe.`;
}

function linkWhatsApp(c) {
    const texto = textoLinkCliente(c);
    const tel = telefoneWhatsApp(c.telefone), msg = encodeURIComponent(texto);
    return eTelemovel()
        ? `whatsapp://send?phone=${tel}&text=${msg}`
        : `https://wa.me/${tel}?text=${msg}`;
}

async function gravarFichaClienteObra() {
    const obra = _painelObraActual;
    const v = id => document.getElementById(id).value.trim();
    const msg = document.getElementById("fcMsg");
    const campos = {
        nome: v("fcNome"), nif: v("fcNif").replace(/\D/g, "") || null,
        email: v("fcEmail") || null, telefone: v("fcTel") || null, morada: v("fcMorada") || null,
    };
    if (!campos.nome) { msg.style.display = "block"; msg.textContent = "Falta o nome."; return; }

    let id = v("fcEscolha");
    const r = id
        ? await SB.from("clientes").update(campos).eq("id", id).select("id").single()
        : await SB.from("clientes").insert(campos).select("id").single();
    if (r.error) {
        msg.style.display = "block";
        msg.textContent = r.error.code === "23505" ? "Já existe um cliente com este NIF: escolhe-o na lista." : r.error.message;
        return;
    }
    id = r.data.id;
    if (obra.cliente_id !== id) {
        const { error } = await SB.from("obras").update({ cliente_id: id }).eq("id", obra.id);
        if (error) { msg.style.display = "block"; msg.textContent = error.message; return; }
        obra.cliente_id = id;
    }
    document.getElementById("modalFichaCliente").remove();
    await carregarPainelDocumentos();
}

async function carregarPainelResumo() {
    const obraId = _painelObraActual.id;
    const el = document.getElementById("painelTab-resumo");
    el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">A carregar...</div>`;

    let movsRes, orcRes, pontoRes, servRes, custos;
    try { [movsRes, orcRes, pontoRes, servRes, custos] = await Promise.all([
        SB.from("movimentos_financeiros").select("id, tipo, valor_base, valor_total, estado_pagamento, referencia, data_documento, fornecedores(nome), categorias_financeiras(nome)").eq("obra_id", obraId).eq("tipo", "entrada").eq("ativo", true).order("data_documento"),
        SB.from("orcamentos").select("id, numero, estado, taxa_iva, total_com_iva, total_sem_iva, subtotal_mao_obra, subtotal_materiais").eq("obra_id", obraId),
        SB.from("vw_registos_ponto").select("funcionario, horas, dia").eq("obra", _painelObraActual.nome),
        SB.from("obra_servicos").select("orcamento_id, valor_orcamento").eq("obra_id", obraId),
        // O gasto é o mesmo Custo real do separador Serviços e da Visão geral
        custosDasObras([obraId]),
    ]); } catch (e) {
        console.error(e);
        el.innerHTML = `<div style="padding:24px;text-align:center;color:#e09486;font-size:13px">${esc(e.message)}</div>`;
        return;
    }

    const movs  = movsRes.data  || [];
    const orcs  = orcRes.data   || [];
    _painelOrcs = orcs;   // o botão "Tirar aceite" lê daqui
    const ponto = pontoRes.data || [];
    const custo = custos[String(obraId)];
    // Valor de cada orçamento aceite: o dos serviços que vieram dele (têm os
    // ajustes feitos depois), ou o total do orçamento quando ainda não tem
    const servPorOrc = {};
    (servRes.data || []).forEach(s => { if (s.orcamento_id) servPorOrc[s.orcamento_id] = (servPorOrc[s.orcamento_id] || 0) + Number(s.valor_orcamento || 0); });
    const valorOrc = o => servPorOrc[o.id] > 0 ? servPorOrc[o.id] : orcSemIva(o);

    // Tudo sem IVA (ver semIva): recebido, faturas de compra e orçamento.
    // Só conta como recebido o que entrou mesmo: uma fatura emitida "por
    // receber" não conta, e uma com recibo parcial conta só a parte recebida.
    const parciais = await lerPagamentosParciais(movs.filter(m => m.estado_pagamento !== "pago").map(m => m.id));
    const totalEntradas = movs.reduce((s,m) => s + semIvaPago(m, parciais), 0);
    const porReceber    = movs.reduce((s,m) => s + semIva(m) - semIvaPago(m, parciais), 0);
    const totalFaturas  = custo.mat;
    const horasRegistos = custo.horas;
    const custoMaoObra  = custo.mo;
    const totalSaidas   = custo.total;
    const margem        = totalEntradas - totalSaidas;
    const margemPct     = totalEntradas > 0 ? ((margem / totalEntradas) * 100).toFixed(1) : null;
    const orcAceite     = orcs.filter(o => o.estado === "aceite");
    const totalOrc      = orcAceite.reduce((s,o) => s + valorOrc(o), 0);
    const desvio        = totalOrc > 0 ? totalOrc - totalSaidas : null;
    let horasPonto = 0;
    ponto.forEach(r => {
        if (r.horas && r.horas.includes(":")) { const [h,m] = r.horas.split(":").map(Number); horasPonto += h + m/60; }
    });
    const totalHoras = horasRegistos || horasPonto;

    const fmt = v => Number(v).toFixed(2) + " €";
    const corMargem = margem >= 0 ? "#8fbfa0" : "#e09486";

    // As contas de cada número (botão ⓘ)
    const dataPt = d => d ? d.split("-").reverse().join("/") : "";
    const eurPt = v => Number(v).toFixed(2).replace(".", ",") + " €";
    const itRec = movs.filter(m => semIvaPago(m, parciais) > 0.004).map(m => {
        const parcial = m.estado_pagamento !== "pago";
        const recibos = (parciais[m.id] || []).map(p => `${p.recibo || "sem recibo"} ${eurPt(p.valor)}`).join(", ");
        return { t: `${dataPt(m.data_documento)} ${m.referencia || m.categorias_financeiras?.nome || ""}${parcial ? ` (parte recebida: ${recibos} com IVA)` : ""}`, v: semIvaPago(m, parciais) };
    });
    const itPorRec = movs.filter(m => semIva(m) - semIvaPago(m, parciais) > 0.004)
        .map(m => ({ t: `${dataPt(m.data_documento)} ${m.referencia || ""}`, v: semIva(m) - semIvaPago(m, parciais) }));
    const cRecebido = botaoContas("Recebido sem IVA", [
        ...itRec, { t: `Total recebido (${itRec.length})`, v: totalEntradas, total: true },
        ...(itPorRec.length ? [{ t: `Faturado e ainda por receber (${itPorRec.length}), não somado`, v: porReceber, itens: itPorRec, info: true }] : [])],
        "Soma do que o cliente já pagou nesta obra, sem IVA (valor base). Uma fatura por receber não conta; com um recibo parcial conta só a parte recebida.");
    const cGasto = botaoContas("Gasto sem IVA", linhasContasCusto(custo),
        NOTA_CUSTO_REAL + " É o mesmo Custo real do separador Serviços.");
    const cMargem = botaoContas("Margem bruta", [
        { t: "Recebido sem IVA", v: totalEntradas }, { t: "− Gasto sem IVA", v: -totalSaidas },
        { t: "Margem bruta", v: margem, total: true },
        ...(margemPct ? [{ t: "Margem ÷ recebido", v: margemPct + " %" }] : [])],
        "Compara o dinheiro que já entrou com o que já se gastou. É diferente da Margem dos serviços, que compara o valor orçamentado com o custo.");
    const cHoras = botaoContas("Horas da obra", [
        { t: "Horas no Registo diário", v: horasRegistos.toFixed(1) + " h" },
        { t: "Horas no ponto (marcações)", v: horasPonto.toFixed(1) + " h" },
        { t: "Mostrado", v: (horasRegistos ? "Registo diário" : "Ponto"), total: true }],
        "Mostra as horas do Registo diário, que são as que se pagam. Só usa o ponto quando a obra não tem nenhum registo.");

    el.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px">
            <div class="card card-kpi-contas" style="padding:16px;text-align:center">${cRecebido}
                <div style="font-size:11px;opacity:.5;margin-bottom:6px;font-family:var(--font-title);">RECEBIDO S/ IVA</div>
                <div style="font-size:20px;font-weight:600;color:#8fbfa0">${fmt(totalEntradas)}</div>
                ${porReceber > 0.004 ? `<div style="font-size:11px;color:#fb923c;margin-top:4px">+ ${fmt(porReceber)} por receber</div>` : ""}
            </div>
            <div class="card card-kpi-contas" style="padding:16px;text-align:center">${cGasto}
                <div style="font-size:11px;opacity:.5;margin-bottom:6px;font-family:var(--font-title);">GASTO S/ IVA</div>
                <div style="font-size:20px;font-weight:600;color:#e09486">${fmt(totalSaidas)}</div>
                <div style="font-size:11px;opacity:.55;margin-top:4px">${fmt(totalFaturas)} material · ${fmt(custoMaoObra)} mão de obra</div>
            </div>
            <div class="card card-kpi-contas" style="padding:16px;text-align:center">${cMargem}
                <div style="font-size:11px;opacity:.5;margin-bottom:6px;font-family:var(--font-title);">Margem bruta</div>
                <div style="font-size:20px;font-weight:600;color:${corMargem}">${fmt(margem)}</div>
                ${margemPct ? `<div style="font-size:12px;color:${corMargem};opacity:.8">${margemPct}%</div>` : ""}
            </div>
            <div class="card card-kpi-contas" style="padding:16px;text-align:center">${cHoras}
                <div style="font-size:11px;opacity:.5;margin-bottom:6px;font-family:var(--font-title);">Horas da obra</div>
                <div style="font-size:20px;font-weight:600;color:var(--primary)">${totalHoras.toFixed(1)}h</div>
                <div style="font-size:11px;opacity:.55;margin-top:4px">${horasRegistos ? `registos · ${horasPonto.toFixed(1)}h no ponto` : "do ponto"}</div>
            </div>
        </div>
        ${totalOrc > 0 ? `
        <div class="card card-kpi-contas" style="padding:16px;margin-bottom:12px">${botaoContas("Orçamento vs real", [
                ...orcAceite.map(o => ({ t: servPorOrc[o.id] > 0 && Math.abs(servPorOrc[o.id] - orcSemIva(o)) > 0.01
                    ? `Orçamento ${o.numero}: valor dos serviços (o orçamento dizia ${fmt(orcSemIva(o))})`
                    : `Orçamento ${o.numero} aceite, sem IVA`, v: valorOrc(o) })),
                { t: "− Gasto sem IVA (faturas + mão de obra)", v: -totalSaidas },
                { t: "Desvio (o que ainda sobra do orçamento)", v: desvio, total: true }],
                "Soma dos orçamentos aceites desta obra, sem IVA, menos o que já se gastou nela. Quando o orçamento já tem serviços no painel, conta o valor dos serviços, que tem os ajustes feitos depois. Positivo: ainda há margem; negativo: já se gastou mais do que o orçado.")}
            <div style="font-size:11px;opacity:.5;margin-bottom:12px;font-family:var(--font-title);">Orçamento vs real</div>
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px"><span style="opacity:.7">Orçamento aceite (s/ IVA)</span><span style="font-weight:600">${fmt(totalOrc)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px"><span style="opacity:.7">Material e faturas (s/ IVA)</span><span style="font-weight:600">${fmt(totalFaturas)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px"><span style="opacity:.7">Mão de obra (${horasRegistos.toFixed(0)}h)</span><span style="font-weight:600">${fmt(custoMaoObra)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:13px"><span style="opacity:.7">Gasto real</span><span style="font-weight:600;color:#e09486">${fmt(totalSaidas)}</span></div>
            <div style="border-top:1px solid var(--border);margin:8px 0;padding-top:8px;display:flex;justify-content:space-between;font-size:14px">
                <span style="font-weight:600">Desvio</span>
                <span style="font-weight:600;color:${desvio >= 0 ? "#8fbfa0" : "#e09486"}">${desvio >= 0 ? "+" : ""}${fmt(desvio)}</span>
            </div>
            <div style="background:rgba(255,255,255,.08);border-radius:4px;height:8px;margin-top:10px;overflow:hidden">
                <div style="height:100%;border-radius:4px;background:${totalSaidas <= totalOrc ? "#8fbfa0" : "#e09486"};width:${Math.min((totalSaidas/totalOrc)*100,100).toFixed(0)}%"></div>
            </div>
            <div style="font-size:11px;opacity:.5;margin-top:4px;text-align:right">${((totalSaidas/totalOrc)*100).toFixed(0)}% do orçamento utilizado</div>
        </div>` : `<div class="card" style="padding:14px;opacity:.5;font-size:13px;text-align:center;margin-bottom:12px">Sem orçamento aceite associado.</div>`}
        ${orcs.length > 0 ? `<div class="card" style="padding:14px"><div style="font-size:11px;opacity:.5;margin-bottom:10px;font-family:var(--font-title);">ORÇAMENTOS</div>${orcs.map((o, i) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border)"><span style="font-size:12px;font-family:monospace">${esc(o.numero || "—")}</span><span class="badge-estado ${o.estado === "aceite" ? "pago" : "por_pagar"}" style="font-size:11px">${esc(o.estado)}</span><span style="font-size:13px;font-weight:600" title="${fmt(o.total_com_iva)} com IVA">${fmt(valorOrc(o))} <span style="font-size:11px;font-weight:400;opacity:.6">s/ IVA</span></span>${o.estado === "aceite" && !(servPorOrc[o.id] > 0) ? `<button class="btn-secondary" style="font-size:11px;padding:4px 8px;white-space:nowrap" onclick="criarServicosDoPainel(_painelOrcs[${i}].id)" title="Este orçamento ainda não tem serviços no painel">＋ Criar serviços</button>` : ""}${o.estado === "aceite" ? `<button class="btn-secondary" style="font-size:11px;padding:4px 8px;white-space:nowrap" onclick="reverterAceiteOrcamento(_painelOrcs[${i}])" title="Cancelar o aceite deste orçamento">↩ Tirar aceite</button>` : ""}</div>`).join("")}</div>` : ""}`;
}

// Orçamentos aceites antes de haver serviços automáticos: cria-os agora
async function criarServicosDoPainel(orcId) {
    const r = await criarServicosDoOrcamento(orcId);
    if (r.aviso) { alert(r.aviso); return; }
    if (!_painelObraActual) return;
    // Serviços acabados de criar: o assistente propõe logo as fases
    if (r.criados > 0) {
        await abrirPainelObra(_painelObraActual, "andamento");
        sugerirFasesDoOrcamento(orcId);
    } else abrirPainelObra(_painelObraActual, "resumo");
}

// Mão de obra das horas do Registo diário, para o separador Financeiro da
// obra. Não é um movimento do banco — os ordenados pagam-se à empresa e não
// à obra — mas sem isto o Financeiro mostra só o material e a obra parece
// custar muito menos do que custou. Horas não levam IVA, por isso o valor
// serve tal e qual num ecrã que mostra tudo com IVA.
// A conta completa, com as faturas de ordenados e as horas trocadas entre
// obras, é a do Resumo (custosDasObras). Aqui estão as horas marcadas nesta
// obra, que é o que falta a este ecrã.
// shortcut: horas marcadas nesta obra mas ligadas a um serviço de outra contam
// aqui e também na outra, no Resumo; juntar as duas contas no dia em que este
// ecrã passar a ser o oficial do custo da obra.
async function cartaoMaoDeObra(obraId) {
    const { data, error } = await lerTudo(() => SB.from("registos_admin")
        .select("horas, data, funcionarios(nome, valor_dia, salario_mensal)")
        .eq("obra_id", obraId).eq("tipo", "presenca").order("data").order("id"));
    // Falhar calado seria pior: o ecrã ficava com o material todo e sem a mão
    // de obra, e a obra parecia custar menos do que custa
    if (error) { console.error(error); return `<div class="card" style="margin-bottom:10px;padding:10px 14px;font-size:12px;color:#e0b486">⚠️ Não foi possível ler as horas desta obra: a mão de obra não entra nos números em baixo.</div>`; }
    const regs = data || [];
    if (!regs.length) return "";
    const dPt = d => d ? d.split("-").reverse().join("/") : "";
    let horas = 0, custo = 0;
    const itens = regs.map(x => {
        const h = Number(x.horas || 0), cd = custoDiaFunc(x.funcionarios), v = custoHoras(x.funcionarios, h);
        horas += h; custo += v;
        return { t: `${dPt(x.data)} ${x.funcionarios?.nome || "—"}: ${h} h × ${cd.toFixed(2)} €/dia ÷ 8`, v };
    });
    const contas = botaoContas("Mão de obra desta obra",
        [{ t: `Horas do Registo diário (${horas.toLocaleString("pt-PT")} h × custo/dia ÷ 8)`, v: custo, itens, total: true }],
        "Quem tem salário custa 14 meses mais a TSU da empresa (23,75 %) a dividir por 220 dias úteis; os temporários custam o valor/dia combinado. Horas não levam IVA. As horas marcadas nesta obra mas ligadas a um serviço de outra obra contam na outra: essa conta está no Resumo.");
    return `<div class="card" style="margin-bottom:10px;padding:0;overflow:hidden">
        <div style="padding:10px 14px;background:rgba(181,136,99,.08);display:flex;justify-content:space-between;align-items:center">
            <span style="font-family:var(--font-title);font-size:11px;">Mão de obra (horas registadas)</span>
            <span style="font-size:13px;font-weight:600;color:#e09486">−${custo.toFixed(2)} €</span>
        </div>
        <div style="padding:8px 14px;display:flex;justify-content:space-between;align-items:center;font-size:12px">
            <div><div style="opacity:.6">${regs.length} dia${regs.length !== 1 ? "s" : ""} de registo</div>
                <div style="font-weight:500">${horas.toLocaleString("pt-PT")} h do Registo diário</div></div>
            <div style="display:flex;align-items:center;gap:8px">
                <span style="font-size:11px;opacity:.55">não passa pelo banco</span>${contas}
            </div>
        </div>
    </div>`;
}

// Os recibos de uma fatura, debaixo dela. O valor da linha de cima é o da
// fatura; estes são o dinheiro que entrou (ou saiu) e as datas em que o fez,
// que podem não ser a data da fatura. Sem sinal, para não parecer que somam
// ao total.
function linhasDeRecibos(m, parciais) {
    const recibos = parciais?.[m.id] || [];
    if (!recibos.length) return "";
    const ent = m.tipo === "entrada";
    return recibos.map(p => `<div style="padding:3px 14px 3px 30px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:11px;opacity:.7">
        <span>↳ ${ent ? "Recebido" : "Pago"} ${esc((p.data || "").split("-").reverse().join("/"))} · ${esc(p.recibo || "recibo sem número")}</span>
        <span style="font-weight:600;color:${ent ? "#8fbfa0" : "#e09486"}">${Number(p.valor || 0).toFixed(2)} €</span>
    </div>`).join("");
}

async function carregarPainelFinanceiro() {
    const el = document.getElementById("painelTab-financeiro");
    el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">A carregar...</div>`;
    // A obra fixa-se aqui: são três leituras seguidas e pelo meio o
    // utilizador pode trocar de obra, ficando o ecrã com as faturas de uma e
    // a mão de obra da outra
    const obraId = _painelObraActual.id;
    const { data } = await SB.from("movimentos_financeiros")
        .select("id, data_documento, tipo, referencia, valor_total, estado_pagamento, observacoes, fornecedores(nome), categorias_financeiras(nome)")
        .eq("obra_id", obraId).eq("ativo", true)
        .order("data_documento", { ascending: false });
    // Também as faturas já pagas: uma fatura paga em duas fases tem dois
    // recibos, e é aqui que se vê quando é que o dinheiro entrou mesmo.
    const parciais = await lerPagamentosParciais((data || []).map(m => m.id));
    const maoDeObra = await cartaoMaoDeObra(obraId);
    // O ?. é para o painel fechado a meio do carregamento: aí não há obra
    // nenhuma e não há nada para desenhar
    if (_painelObraActual?.id !== obraId) return;
    // Registar um pagamento sem ir ao Fluxo de caixa: o movimento abre já com esta obra
    const barra = `<div class="painel-fin-barra"><button class="btn-icone painel-fin-novo" onclick="novoMovimentoDaObra()"
        title="Registar um pagamento ou recebimento desta obra">＋ Registar pagamento</button>
        <span style="font-size:11px;opacity:.6">Valores com IVA, como no banco. O Resumo mostra-os sem IVA.</span></div>`;
    // Uma obra pode ainda não ter faturas nenhumas e já ter horas marcadas
    if (!data?.length) {
        el.innerHTML = barra + maoDeObra +
            `<div style="padding:24px;text-align:center;opacity:.5">Sem movimentos financeiros.</div>`;
        return;
    }
    // Entradas todas juntas (adjudicação, reforços, pagamentos parciais…),
    // em primeiro lugar; as saídas ficam agrupadas por categoria
    const ENTRADAS = "Recebido do cliente";
    const porCat = { [ENTRADAS]: { entradas:0, saidas:0, items:[] } };
    data.forEach(m => {
        const cat = m.tipo === "entrada" ? ENTRADAS : (m.categorias_financeiras?.nome || "Sem categoria");
        if (!porCat[cat]) porCat[cat] = { entradas:0, saidas:0, items:[] };
        // O total do grupo é o que entrou ou saiu mesmo; o pendente fica à parte
        if (m.tipo === "entrada") porCat[cat].entradas += valorPagoMov(m, parciais);
        else porCat[cat].saidas += valorPagoMov(m, parciais);
        porCat[cat].pendente = (porCat[cat].pendente || 0) + Number(m.valor_total) - valorPagoMov(m, parciais);
        porCat[cat].items.push(m);
    });
    if (!porCat[ENTRADAS].items.length) delete porCat[ENTRADAS];
    el.innerHTML = barra + maoDeObra + Object.entries(porCat).map(([cat, d]) => `
        <div class="card" style="margin-bottom:10px;padding:0;overflow:hidden">
            <div style="padding:10px 14px;background:rgba(181,136,99,.08);display:flex;justify-content:space-between;align-items:center">
                <span style="font-family:var(--font-title);font-size:11px;">${cat}</span>
                <span style="font-size:13px;font-weight:600;color:${d.saidas > 0 ? "#e09486" : "#8fbfa0"}">
                    ${d.entradas > 0 ? "+" + d.entradas.toFixed(2) + " € " : ""}${d.saidas > 0 ? "−" + d.saidas.toFixed(2) + " €" : ""}
                    ${d.pendente > 0.004 ? `<span style="font-size:11px;font-weight:500;color:#fb923c;margin-left:6px">${d.pendente.toFixed(2)} € ${cat === ENTRADAS ? "por receber" : "por pagar"}</span>` : ""}
                </span>
            </div>
            ${d.items.map(m => `<div style="padding:8px 14px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:12px">
                <div><div style="opacity:.6">${esc(m.data_documento)}${m.tipo === "entrada" && m.categorias_financeiras?.nome
                        ? ` · <span style="color:var(--primary)">${esc(m.categorias_financeiras.nome)}</span>` : ""}</div>
                    <div style="font-weight:500">${esc(m.tipo === "entrada"
                        ? (m.referencia || m.observacoes || "—")
                        : (m.fornecedores?.nome || m.observacoes || m.referencia || "—"))}</div></div>
                <div style="display:flex;align-items:center;gap:8px">
                    <div style="text-align:right"><div style="font-weight:600;color:${m.tipo === "entrada" ? "#8fbfa0" : "#e09486"}">${m.tipo === "entrada" ? "+" : "−"}${Number(m.valor_total).toFixed(2)} €</div>
                        ${estadoPagamentoCurto(m, parciais)}</div>
                    ${m.tipo === "entrada" ? `<button class="btn-icone" title="Gerar declaração de valores" onclick="abrirDeclaracaoValores('${m.id}')">📄</button>` : ""}
                </div>
            </div>` + linhasDeRecibos(m, parciais)).join("")}
        </div>`).join("");
}

async function novoMovimentoDaObra() {
    const obra = _painelObraActual;
    if (!obra) return;
    await abrirModalMovimento();
    const sel = document.getElementById("movObra");
    if (!sel) return;
    const id = String(obra.id);
    if (![...sel.options].some(o => o.value === id)) sel.add(new Option(obra.nome, id));
    sel.value = id;
    sel.dispatchEvent(new Event("change"));   // mostra os serviços da obra para imputar
}

async function carregarPainelPonto() {
    const el = document.getElementById("painelTab-ponto");
    el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">A carregar...</div>`;
    const { data } = await SB.from("vw_registos_ponto")
        .select("funcionario, dia, horas, entrada, saida, estado")
        .eq("obra", _painelObraActual.nome)
        .order("dia", { ascending: false });
    if (!data?.length) { el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">Sem registos de ponto.</div>`; return; }
    const porFunc = {};
    data.forEach(r => {
        if (!porFunc[r.funcionario]) porFunc[r.funcionario] = { horas:0, dias:0 };
        if (r.horas?.includes(":")) { const [h,m] = r.horas.split(":").map(Number); porFunc[r.funcionario].horas += h + m/60; }
        porFunc[r.funcionario].dias++;
    });
    const fmt = iso => iso ? iso.substring(11,16) : "—";
    el.innerHTML = `
        <div class="card" style="margin-bottom:12px;padding:0;overflow:hidden">
            <div style="padding:10px 14px;background:rgba(181,136,99,.08);font-family:var(--font-title);font-size:11px;">Por Funcionário</div>
            ${Object.entries(porFunc).sort((a,b) => b[1].horas - a[1].horas).map(([nome, d]) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 14px;border-bottom:1px solid var(--border)">
                <span style="font-weight:600;font-size:13px">${nome}</span>
                <div style="text-align:right"><div style="font-weight:600;color:var(--primary)">${d.horas.toFixed(1)}h</div><div style="font-size:11px;opacity:.5">${d.dias} dia${d.dias!==1?"s":""}</div></div>
            </div>`).join("")}
        </div>
        <div class="card" style="overflow-x:auto;padding:0">
            <table class="display" style="margin:0">
                <thead><tr><th>Data</th><th>Funcionário</th><th>Entrada</th><th>Saída</th><th>Horas</th><th>Estado</th></tr></thead>
                <tbody>${data.slice(0,100).map(r => `<tr>
                    <td style="font-size:12px;opacity:.7">${r.dia}</td>
                    <td style="font-weight:500">${r.funcionario}</td>
                    <td>${fmt(r.entrada)}</td><td>${fmt(r.saida)}</td>
                    <td style="font-weight:600;color:var(--primary)">${r.horas||"—"}</td>
                    <td><span class="badge-estado ${r.estado==="OK"?"pago":"por_pagar"}" style="font-size:11px">${r.estado}</span></td>
                </tr>`).join("")}</tbody>
            </table>
            ${data.length > 100 ? `<div style="padding:8px 14px;font-size:11px;opacity:.55">A mostrar os 100 dias mais recentes de ${data.length}. Os totais por funcionário, em cima, contam todos.</div>` : ""}
        </div>`;
}

async function carregarPainelStock() {
    const el = document.getElementById("painelTab-stock");
    el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">A carregar...</div>`;
    const { data } = await SB.from("movimentos_stock")
        .select("data_movimento, tipo_movimento, quantidade, observacoes, artigos(codigo, descricao), funcionarios(nome)")
        .or(`obra_origem_id.eq.${_painelObraActual.id},obra_destino_id.eq.${_painelObraActual.id}`)
        .order("data_movimento", { ascending: false });
    if (!data?.length) { el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">Sem movimentos de stock.</div>`; return; }
    const tipoCor = { entrada:"#8fbfa0", saida:"#e09486", ajuste_entrada:"#b58863", ajuste_saida:"#b58863" };
    const tipoLabel = { entrada:"Entrada", saida:"Saída", ajuste_entrada:"Ajuste +", ajuste_saida:"Ajuste −" };
    el.innerHTML = `<div class="card" style="overflow-x:auto;padding:0">
        <table class="display" style="margin:0">
            <thead><tr><th>Data</th><th>Artigo</th><th>Tipo</th><th style="text-align:right">Qtd</th><th>Funcionário</th><th>Obs</th></tr></thead>
            <tbody>${data.map(m => `<tr>
                <td style="font-size:12px;opacity:.7">${esc(m.data_movimento)}</td>
                <td><div style="font-weight:600;font-size:13px">${esc(m.artigos?.descricao||"—")}</div><div style="font-size:11px;opacity:.5;font-family:monospace">${esc(m.artigos?.codigo||"")}</div></td>
                <td><span style="color:${tipoCor[m.tipo_movimento]||"#888"};font-weight:600;font-size:12px">${esc(tipoLabel[m.tipo_movimento]||m.tipo_movimento)}</span></td>
                <td style="text-align:right;font-weight:600">${m.quantidade}</td>
                <td style="font-size:12px">${esc(m.funcionarios?.nome||"—")}</td>
                <td style="font-size:11px;opacity:.6">${esc(m.observacoes||"—")}</td>
            </tr>`).join("")}</tbody>
        </table>
    </div>`;
}

// FLUXO DE CAIXA — COMPLETO
// =======================================================
async function initFluxo() {
    preencherAnosFluxo();
    await Promise.all([carregarCategoriasFinanceiras(), carregarObrasFluxo()]);
    ligarFiltrosFluxo();
    // Vindo de uma obra da Visão geral: só essa obra, de todos os anos.
    if (_fluxoObraPedida) {
        const sel = document.getElementById("filtroObra");
        if (sel) sel.value = _fluxoObraPedida;
        const ano = document.getElementById("filtroAnoFluxo");
        if (ano) ano.value = "";
        _fluxoObraPedida = null;
    }
    // Vindo de um aviso da Visão geral (faturas por pagar, despesas sem obra):
    // limpa os outros filtros, mostra todos os anos e aplica só o pedido.
    if (_fluxoFiltroPedido) {
        ["filtroObra","filtroCategoria","filtroTipo","filtroEstadoPag","filtroDataInicio","filtroDataFim","filtroAnoFluxo"]
            .forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
        Object.entries(_fluxoFiltroPedido).forEach(([id, v]) => {
            const el = document.getElementById(id); if (el) el.value = v;
        });
        _fluxoFiltroPedido = null;
    }
    await carregarMovimentos();
}

let _fluxoFiltroPedido = null;
function abrirFluxoFiltrado(filtro) {
    _fluxoFiltroPedido = filtro;
    abrirTab("financeiro", "fluxo");
}

// O filtro de ano é lido pelo carregarMovimentos, mas ninguém o preenchia.
// Mostra o ano actual e os quatro anteriores, começando no ano actual.
function preencherAnosFluxo() {
    const sel = document.getElementById("filtroAnoFluxo");
    if (!sel || sel.options.length) return;
    const atual = new Date().getFullYear();
    sel.innerHTML = `<option value="">— Todos —</option>`;
    for (let a = atual; a >= atual - 4; a--) {
        sel.innerHTML += `<option value="${esc(a)}">${esc(a)}</option>`;
    }
    sel.value = String(atual);
}

async function carregarCategoriasFinanceiras() {
    const { data } = await SB.from("categorias_financeiras").select("*").order("nome");
    ["movCategoria", "filtroCategoria"].forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        const placeholder = id.startsWith("filtro") ? "— Todas —" : "— Selecionar —";
        sel.innerHTML = `<option value="">${placeholder}</option>`;
        data?.forEach(c => { sel.innerHTML += `<option value="${esc(c.id)}">${esc(c.nome)}</option>`; });
    });
}

// Valor do filtro de obra para as despesas que ainda não têm obra.
const SEM_OBRA = "sem_obra";

async function carregarObrasFluxo() {
    const { data } = await SB.from("obras").select("id, nome").order("nome");
    ["movObra", "filtroObra"].forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        // No movimento a obra é obrigatória (a base recusa-o sem obra); para
        // despesas da empresa há a obra GERAL / EMPRESA.
        const placeholder = id.startsWith("filtro") ? "— Todas —" : "— Escolher obra —";
        sel.innerHTML = `<option value="">${placeholder}</option>`;
        if (id === "filtroObra") sel.innerHTML += `<option value="${SEM_OBRA}">— Sem obra —</option>`;
        data?.forEach(o => { sel.innerHTML += `<option value="${esc(o.id)}">${esc(o.nome)}</option>`; });
    });
}

let _todosMovimentos = []; // cache dos movimentos já filtrados (por ano/datas/obra/etc)
let _parciaisFluxo = {};   // pagamentos parciais das faturas por pagar da lista

function filtrarPorEstado(estado) {
    const hoje  = new Date().toISOString().split("T")[0];
    const lista = estado === ""
        ? _todosMovimentos
        : estado === "atrasado"
            ? _todosMovimentos.filter(m => m.estado_pagamento === "por_pagar" && m.data_documento < hoje)
            : _todosMovimentos.filter(m => m.estado_pagamento === estado);

    // Actualizar KPIs com base na lista filtrada
    actualizarKpisFluxo(lista);

    // Re-renderizar tabela
    movimentos = lista;
    renderMovimentos();
}

// Põe o botão ⓘ dentro de <span class="kpi-contas" id="...">
function porContas(id, titulo, linhas, nota) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = botaoContas(titulo, linhas, nota);
}

function actualizarKpisFluxo(lista) {
    lista = lista || movimentos || [];
    // O saldo é o dinheiro que passou mesmo pelo banco: só o pago e o
    // recebido. O que está por pagar ou por receber aparece por baixo.
    // Uma fatura com recibo parcial conta a parte paga aqui e o resto como pendente.
    const jaPago = m => valorPagoMov(m, _parciaisFluxo);
    const falta  = m => Number(m.valor_total || 0) - jaPago(m);
    const pago = m => jaPago(m) > 0.004, pendente = m => falta(m) > 0.004;
    const somaPago = l => l.reduce((s,m) => s + jaPago(m), 0);
    const somaFalta = l => l.reduce((s,m) => s + falta(m), 0);
    const entL = lista.filter(m => m.tipo === "entrada"), saiL = lista.filter(m => m.tipo === "saida");
    const entradas = somaPago(entL), porReceber = somaFalta(entL);
    const saidas   = somaPago(saiL), porPagar   = somaFalta(saiL);
    const saldo    = entradas - saidas;
    const f2 = v => v.toFixed(2) + " €";
    const sub = (id, txt) => { const e = document.getElementById(id); if (e) e.textContent = txt; };
    sub("totalEntradasSub", porReceber ? `+ ${f2(porReceber)} por receber` : "");
    sub("totalSaidasSub",   porPagar   ? `+ ${f2(porPagar)} por pagar` : "");
    sub("saldoFluxoSub",    porReceber || porPagar ? `Contando o pendente: ${f2(entradas + porReceber - saidas - porPagar)}` : "");
    const dPt = d => d ? d.split("-").reverse().join("/") : "";
    const nomeIt = m => `${dPt(m.data_documento)} ${m.fornecedores?.nome || m.cliente_nome || m.referencia || "—"}`;
    const it   = l => l.map(m => ({ t: nomeIt(m) + (pendente(m) ? " (parte)" : ""), v: jaPago(m) }));
    const itF  = l => l.map(m => ({ t: nomeIt(m) + (pago(m) ? " (o que falta)" : ""), v: falta(m) }));
    const NOTA_FILTROS = "Conta os movimentos da lista, com os filtros escolhidos. Valores com IVA, como no banco.";
    porContas("totalEntradasContas", "Recebido", [
        { t: `Recebido (${entL.filter(pago).length})`, v: entradas, itens: it(entL.filter(pago)) },
        { t: `Por receber (${entL.filter(pendente).length}), não somado`, v: porReceber, itens: itF(entL.filter(pendente)), info: true },
        { t: "Recebido", v: entradas, total: true }], NOTA_FILTROS);
    porContas("totalSaidasContas", "Pago", [
        { t: `Pago (${saiL.filter(pago).length})`, v: saidas, itens: it(saiL.filter(pago)) },
        { t: `Por pagar (${saiL.filter(pendente).length}), não somado`, v: porPagar, itens: itF(saiL.filter(pendente)), info: true },
        { t: "Pago", v: saidas, total: true }], NOTA_FILTROS);
    porContas("saldoFluxoContas", "Saldo", [
        { t: "Recebido", v: entradas }, { t: "− Pago", v: -saidas }, { t: "Saldo", v: saldo, total: true },
        { t: "+ Por receber", v: porReceber, info: true }, { t: "− Por pagar", v: -porPagar, info: true },
        { t: "Saldo contando o pendente", v: entradas + porReceber - saidas - porPagar, info: true }],
        NOTA_FILTROS + " O saldo só conta o que já foi pago e recebido.");
    // IVA a pôr de parte: o das faturas da Maia Solutions menos o das compras.
    // As notas de crédito entram com o sinal certo por serem do tipo contrário.
    const ivaVendas  = lista.filter(m => m.tipo === "entrada").reduce((s,m) => s + ivaMov(m), 0);
    const ivaCompras = lista.filter(m => m.tipo === "saida").reduce((s,m)   => s + ivaMov(m), 0);
    const ivaParte   = ivaVendas - ivaCompras;
    const ivaEl = document.getElementById("ivaPorDeParte");
    if (ivaEl) {
        ivaEl.textContent = Math.max(ivaParte, 0).toFixed(2) + " €";
        const sub = document.getElementById("ivaPorDeParteSub");
        if (sub) sub.textContent = ivaParte < 0
            ? `IVA a recuperar: ${(-ivaParte).toFixed(2)} €`
            : `${ivaVendas.toFixed(2)} € nas vendas − ${ivaCompras.toFixed(2)} € nas compras`;
    }
    porContas("ivaPorDeParteContas", "IVA a pôr de parte", [
        { t: "IVA das faturas da Maia Solutions (entradas)", v: ivaVendas },
        { t: "− IVA das faturas de compra (saídas)", v: -ivaCompras },
        { t: ivaParte < 0 ? "IVA a recuperar" : "IVA a pôr de parte", v: Math.abs(ivaParte), total: true }],
        "IVA de cada movimento = valor total − valor sem IVA. Conta todos os movimentos da lista, pagos ou não, porque o IVA deve-se pela data da fatura.");
    document.getElementById("totalEntradas").textContent = entradas.toFixed(2) + " €";
    document.getElementById("totalSaidas").textContent   = saidas.toFixed(2) + " €";
    const sEl = document.getElementById("saldoFluxo");
    if (sEl) { sEl.textContent = saldo.toFixed(2) + " €"; sEl.style.color = saldo >= 0 ? "#8fbfa0" : "#e09486"; }
}

let _pedidoFluxo = 0;
async function carregarMovimentos() {
    carregarPorValidar();   // a lista de cima, em paralelo
    const obra       = document.getElementById("filtroObra")?.value || "";
    const categoria  = document.getElementById("filtroCategoria")?.value || "";
    const tipo       = document.getElementById("filtroTipo")?.value || "";
    const estadoPag  = document.getElementById("filtroEstadoPag")?.value || "";
    const dataInicio = document.getElementById("filtroDataInicio")?.value || "";
    const dataFim    = document.getElementById("filtroDataFim")?.value || "";
    const anoFiltro  = document.getElementById("filtroAnoFluxo")?.value || "";

    let dInicio = dataInicio;
    let dFim    = dataFim;
    if (!dInicio && !dFim && anoFiltro) {
        dInicio = `${anoFiltro}-01-01`;
        dFim    = `${anoFiltro}-12-31`;
    }

    const montarPedido = () => {
        let query = SB.from("movimentos_financeiros")
            // "*" em vez da lista de colunas: traz o talao_caminho se o
            // talao_despesa.sql já foi corrido, e não falha se ainda não foi
            .select(`*,
                     fornecedores(id, nome, nif), categorias_financeiras(id, nome), obras(id, nome)`)
            .eq("ativo", true)   // os inativos são duplicados retirados; o DRE e o painel já os ignoravam
            .order("data_documento", { ascending: false });
        if (obra === SEM_OBRA) query = query.is("obra_id", null);
        else if (obra) query = query.eq("obra_id", obra);
        if (categoria) query = query.eq("categoria_id", categoria);
        if (tipo)      query = query.eq("tipo", tipo);
        if (estadoPag) query = query.eq("estado_pagamento", estadoPag);
        if (dInicio)   query = query.gte("data_documento", dInicio);
        if (dFim)      query = query.lte("data_documento", dFim);
        return query;
    };

    // Em blocos de 1000: com "todos os anos" a lista passa do limite do
    // Supabase. Se entretanto se mudou um filtro, esta resposta já não conta.
    const pedido = ++_pedidoFluxo;
    const { data, error } = await lerTudo(() => montarPedido().order("id"));
    if (pedido !== _pedidoFluxo) return;
    if (error) { console.error(error); return; }
    _parciaisFluxo = await lerPagamentosParciais((data || []).filter(m => m.estado_pagamento !== "pago").map(m => m.id));
    if (pedido !== _pedidoFluxo) return;
    movimentos = data || [];
    _todosMovimentos = data || [];
    actualizarKpisFluxo(movimentos);
    _paginaFluxo = 0;
    renderMovimentos();
}

// O fluxo abre sempre que se entra na sub-tab: liga os filtros só uma vez.
let _filtrosFluxoLigados = false;
function ligarFiltrosFluxo() {
    if (_filtrosFluxoLigados) return;
    _filtrosFluxoLigados = true;
    ["filtroObra","filtroCategoria","filtroTipo","filtroEstadoPag","filtroDataInicio","filtroDataFim","filtroAnoFluxo"].forEach(id => {
        document.getElementById(id)?.addEventListener("change", carregarMovimentos);
        document.getElementById(id)?.addEventListener("input",  carregarMovimentos);
    });
    document.getElementById("btnLimparFiltros")?.addEventListener("click", () => {
        ["filtroObra","filtroCategoria","filtroTipo","filtroEstadoPag","filtroDataInicio","filtroDataFim"]
            .forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
        const anoEl = document.getElementById("filtroAnoFluxo");
        if (anoEl) anoEl.value = new Date().getFullYear().toString();
        carregarMovimentos();
    });
}


function renderMovimentos() {
    const tbody = document.querySelector("#tabelaMovimentos tbody");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (movimentos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:20px;opacity:.6">Sem movimentos com estes filtros.</td></tr>`;
        return;
    }
    // Paginação — max 50 registos por página
    const fim = (_paginaFluxo + 1) * _PAGINA_FLUXO_TAM;
    const visiveis = movimentos.slice(0, fim);
    const temMais = movimentos.length > fim;
    visiveis.forEach(m => {
        const ent = m.tipo === "entrada";
        const tr  = document.createElement("tr");
        // O recibo não é movimento (contava o dinheiro duas vezes): identifica-se
        // na fatura que pagou, pela nota que gravarReciboPagamento lhe deixou.
        const recibo = (m.observacoes || "").match(/(?:Paga|(?:Recebido|Pago) [\d.,]+ €) pelo recibo (.+?)(?: de \d{2}\/\d{2}\/\d{4})?(?: · |$)/);
        tr.innerHTML = `
            <td>${esc(m.data_documento || "")}</td>
            <td>${esc(m.referencia || "—")}${recibo ? `<div style="font-size:11px;color:#8fbfa0">🧾 Recibo ${esc(recibo[1])}</div>` : ""}</td>
            <td><span class="badge-tipo ${ent ? "entrada" : "saida"}">${ent ? "Entrada" : "Saída"}</span></td>
            <td>${esc(m.fornecedores?.nome || m.cliente_nome || "—")}</td>
            <td>${esc(m.categorias_financeiras?.nome || "—")}</td>
            <td>${esc(m.obras?.nome || "—")}</td>
            <td style="text-align:right;font-weight:500;color:${ent ? "#8fbfa0" : "#e09486"}">${ent ? "+" : "–"}${Number(m.valor_total).toFixed(2)} €</td>
            <td><span class="badge-estado ${m.estado_pagamento}">${m.estado_pagamento === "pago" ? (ent ? "Recebido" : "Pago") : (ent ? "Por receber" : "Por pagar")}</span>${m.estado_pagamento !== "pago" && valorPagoMov(m, _parciaisFluxo) > 0.004 ? estadoPagamentoCurto(m, _parciaisFluxo) : ""}</td>
            <td class="acoes-td">
                <button class="btn-acao" title="Editar">✏️</button>
                <button class="btn-acao" title="Apagar">🗑️</button>
                ${ent ? `<button class="btn-acao btn-declaracao" title="Gerar declaração de valores">📄</button>` : ""}
                ${m.talao_caminho ? `<button class="btn-acao btn-talao" title="Ver foto do talão" aria-label="Ver foto do talão">📎</button>` : ""}
            </td>`;
        const btnTalao = tr.querySelector(".btn-talao");
        if (btnTalao) btnTalao.onclick = () => abrirTalao(m.talao_caminho);
        tr.querySelectorAll(".btn-acao")[0].onclick = () => abrirModalMovimento(m);
        tr.querySelectorAll(".btn-acao")[1].onclick = () => apagarMovimento(m.id, m.referencia);
        const btnDecl = tr.querySelector(".btn-declaracao");
        if (btnDecl) btnDecl.onclick = () => abrirDeclaracaoValores(m.id);
        tbody.appendChild(tr);
    });
    // Botão "Ver mais" se houver mais registos
    if (temMais) {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td colspan="9" style="text-align:center;padding:12px">
            <button onclick="_paginaFluxo++;renderMovimentos()" 
                style="background:rgba(181,136,99,.15);color:var(--primary,#b8860b);border:1px solid rgba(181,136,99,.3);
                       border-radius:20px;padding:8px 20px;cursor:pointer;font-size:13px;font-weight:600">
                Ver mais (${movimentos.length - fim} restantes)
            </button>
        </td>`;
        tbody.appendChild(tr);
    } else if (movimentos.length > _PAGINA_FLUXO_TAM) {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td colspan="9" style="text-align:center;padding:8px;opacity:.4;font-size:12px">
            ${movimentos.length} registos carregados
        </td>`;
        tbody.appendChild(tr);
    }
}

// movId opcional: em edição, repõe as imputações já gravadas. Sem isto,
// guardar um movimento editado apagava as imputações existentes, porque o
// guardarMovimento apaga as antigas e volta a inserir o que estiver no ecrã.
async function carregarServicosImputacao(obraId, movId = null) {
    let wrap = document.getElementById("imputacaoServicosWrap");
    if (!wrap) return;
    if (!obraId) { wrap.style.display = "none"; return; }

    const { data: servs } = await SB.from("obra_servicos")
        .select("id, nome, extra").eq("obra_id", obraId).order("ordem").order("created_at");

    if (!servs?.length) { wrap.style.display = "none"; return; }

    let guardadas = [];
    if (movId) {
        const { data } = await SB.from("movimento_servicos")
            .select("obra_servico_id, valor").eq("movimento_id", movId);
        guardadas = data || [];
    }

    wrap.style.display = "block";
    const linhasDiv = document.getElementById("imputacaoLinhas");
    if (linhasDiv) linhasDiv.innerHTML = `
        <div style="font-size:11px;opacity:.5;margin-bottom:8px">
            Ligar a serviço(s) desta obra
        </div>
        <div style="font-size:11px;opacity:.5;margin:-4px 0 8px">Com um só serviço e o valor vazio, liga o total sem IVA.</div>
        <div id="imputLinhasInner"></div>
        <button type="button" id="btnAddImput"
            style="background:rgba(181,136,99,.1);border:1px solid rgba(181,136,99,.2);color:var(--primary,#b58863);border-radius:6px;padding:4px 12px;cursor:pointer;font-size:12px;margin-top:6px">
            + Adicionar serviço
        </button>`;

    const btnAddImput = document.getElementById("btnAddImput");
    if (btnAddImput) btnAddImput.addEventListener("click", () => adicionarLinhaImput(servs));

    if (guardadas.length) {
        // Repor o que já estava imputado a este movimento
        guardadas.forEach(g => adicionarLinhaImput(servs, g.obra_servico_id, g.valor));
    } else {
        // uma linha por defeito; com um só serviço já vem escolhido
        adicionarLinhaImput(servs, servs.length === 1 ? servs[0].id : null);
    }
}

function adicionarLinhaImput(servs, servicoId = null, valor = null) {
    const inner = document.getElementById("imputLinhasInner");
    if (!inner) return;
    const opts = servs.map(s => `<option value="${s.id}">${s.nome}${s.extra?" [Extra]":""}</option>`).join("");
    const div = document.createElement("div");
    div.className = "linha-imput-serv";
    div.style.cssText = "display:flex;gap:8px;align-items:center;margin-bottom:6px";
    div.innerHTML = `
        <select class="imput-serv-sel" style="flex:1;min-width:0;padding:6px 8px;font-size:13px">
            <option value="">— Serviço —</option>${opts}
        </select>
        <input class="imput-serv-val" type="number" step="0.01" min="0" placeholder="€ s/ IVA"
            style="width:100px;padding:6px 8px;font-size:13px">
        <button type="button" onclick="this.parentElement.remove()" style="background:rgba(224,148,134,.1);border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px;flex-shrink:0">✕</button>`;
    inner.appendChild(div);

    if (servicoId) div.querySelector(".imput-serv-sel").value = servicoId;
    if (valor != null) div.querySelector(".imput-serv-val").value = valor;
}

function fecharModalMovimento() {
    const modal = document.getElementById("modalMovimento");
    if (modal) {
        modal.style.display = "none";
        modal.classList.add("hidden");
    }
    limparLinhasFatura();   // não deixar linhas de uma fatura anterior
    limparFilaFaturas();    // fechar à mão desiste do lote que estava a meio
    _validacaoActual = null;
    movEditId = null;
    // Remover listener de barcode
    if (window._barcodeListener) {
        document.removeEventListener("keydown", window._barcodeListener);
        window._barcodeListener = null;
    }
}


// =======================================================
// MODAL MOVIMENTOS FINANCEIROS
// =======================================================

let _barcodeBuffer = "";
let _barcodeTimer  = null;

async function abrirModalMovimento(mov = null, { escondido = false } = {}) {
    const modal = document.getElementById("modalMovimento");
    if (!modal) return;

    // As listas de Categoria e Obra só se enchiam ao abrir a sub-tab Fluxo.
    // Vindo do "Hoje" (Ler fatura) abre-se o Financeiro noutra sub-tab, e as
    // caixas ficavam vazias: não abriam e a gravação falhava sem obra.
    const semOpcoes = id => (document.getElementById(id)?.options.length || 0) < 2;
    if (semOpcoes("movCategoria") || semOpcoes("movObra")) {
        await Promise.all([carregarCategoriasFinanceiras(), carregarObrasFluxo()]);
    }

    movEditId = mov?.id || null;
    _validacaoActual = null;   // abrirPorValidar volta a pô-la depois de abrir
    modoFaturaNossa(!!(mov && mov.tipo === "entrada" && !mov.fornecedor_id && mov.cliente_nome));

    // Título
    const titulo = modal.querySelector("h2, .modal-title, [id*='titulo'], [id*='Titulo']");
    if (titulo) titulo.textContent = mov ? "✏️ Editar Movimento" : "＋ Novo Movimento";

    // Reset dos campos
    const campos = ["movReferencia","movData","movNif","movFornecedor","movTotal","movIva","movBase","movObs"];
    campos.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });
    const movNifInfo = document.getElementById("movNifInfo");
    if (movNifInfo) movNifInfo.textContent = "";
    const movMsg = document.getElementById("movMsg");
    if (movMsg) movMsg.textContent = "";

    // Defaults para novo
    if (!mov) {
        const hoje = new Date().toISOString().split("T")[0];
        const dataEl = document.getElementById("movData");
        if (dataEl) dataEl.value = hoje;
        const tipoEl = document.getElementById("movTipo");
        if (tipoEl) tipoEl.value = "saida";
        const ivaEl = document.getElementById("movIva");
        if (ivaEl) ivaEl.value = "23";
        const estadoEl = document.getElementById("movEstado");
        if (estadoEl) estadoEl.value = "pago";
    } else {
        // Modo edição — preencher campos
        const set = (id, val) => { const el = document.getElementById(id); if (el && val != null) el.value = val; };
        set("movReferencia", mov.referencia);
        set("movData",       mov.data_documento);
        set("movTipo",       mov.tipo);
        set("movTotal",      mov.valor_total);
        // O campo mostra a taxa; a coluna iva guarda o valor em euros
        set("movIva",        taxaIvaMov(mov));
        set("movBase",       mov.valor_base);
        set("movEstado",     mov.estado_pagamento);
        set("movCategoria",  mov.categoria_id);
        set("movObra",       mov.obra_id);
        set("movObs",        mov.observacoes);
        if (_movEmitidaPorNos) set("movFornecedor", mov.cliente_nome);

        // Preencher fornecedor
        if (mov.fornecedor_id) {
            const { data: forn } = await SB.from("fornecedores").select("nif, nome").eq("id", mov.fornecedor_id).maybeSingle();
            if (forn) {
                set("movNif",        forn.nif || "");
                set("movFornecedor", forn.nome || "");
            }
        }

        // Carregar imputações de serviços
        const contImput = document.getElementById("imputacaoServicosContainer");
        if (contImput && mov.obra_id) {
            await carregarServicosImputacao(mov.obra_id, mov.id);
        }

        // Linhas da fatura já gravadas, para poderem ser revistas
        const [{ data: linhasGravadas }, { data: stockDaFatura }] = await Promise.all([
            SB.from("fatura_linhas")
              .select("id, descricao_original, artigo_id, quantidade, unidade, preco_unitario, valor_total")
              .eq("movimento_id", mov.id).order("ordem"),
            SB.from("movimentos_stock").select("fatura_linha_id").eq("movimento_id", mov.id),
        ]);
        // Linhas que já deram entrada em inventário aparecem marcadas
        const comStock = new Set((stockDaFatura || []).map(s => s.fatura_linha_id).filter(Boolean));

        if (linhasGravadas?.length) {
            await mostrarLinhasFatura({
                linhas: linhasGravadas.map(l => ({
                    descricao: l.descricao_original,
                    artigo_id: l.artigo_id,
                    stock: comStock.has(l.id),
                    quantidade: l.quantidade,
                    unidade: l.unidade,
                    preco_unitario: l.preco_unitario,
                    valor_total: l.valor_total,
                })),
                avisos: [],
            });
        }
    }

    const declEl = document.getElementById("movDeclaracao");
    if (declEl) declEl.checked = false;
    atualizarOpcaoDeclaracao();
    await prepararCampoTalao(mov?.id || null);

    // "Aceitar" da lista Por validar: enche-se o formulário sem o mostrar
    if (escondido) return;

    // Mostrar modal — igual ao padrão dos outros modais
    // Limpar display inline (pode ter ficado de um fechar anterior)
    modal.style.display = "";
    modal.classList.remove("hidden");

    // Focar referência para o leitor de barras
    setTimeout(() => {
        const refEl = document.getElementById("movReferencia");
        if (refEl) {
            refEl.focus();
            refEl.select();
        }
    }, 100);

    // ── Leitor de código de barras (USB/Bluetooth — funciona como teclado) ──
    // O leitor escreve os caracteres muito rápido e faz Enter no fim
    // Detectamos isso pelo intervalo entre keystrokes (< 50ms = leitor, > 100ms = humano)
    activarLeituraBarcode();
}

function activarLeituraBarcode() {
    // Limpar listener anterior se existir
    if (window._barcodeListener) {
        document.removeEventListener("keydown", window._barcodeListener);
    }

    const THRESHOLD_MS = 80; // keystroke mais rápido que isto = leitor

    window._barcodeListener = function(e) {
        // Só activo quando o modal está aberto
        const modal = document.getElementById("modalMovimento");
        if (!modal || modal.style.display === "none" || modal.classList.contains("hidden")) {
            document.removeEventListener("keydown", window._barcodeListener);
            window._barcodeListener = null;
            return;
        }

        // Ignorar se o foco está num input que não é a referência
        const active = document.activeElement;
        const isRefInput = active?.id === "movReferencia";

        // Enter = possível fim de scan
        if (e.key === "Enter" && _barcodeBuffer.length > 3) {
            e.preventDefault();
            const codigo = _barcodeBuffer.trim();
            _barcodeBuffer = "";

            // Detectar se é um QR AT de fatura (tem * e : no formato AT)
            const isQrAT = codigo.includes('*') && codigo.includes(':') &&
                           (codigo.startsWith('A:') || codigo.includes('*A:'));

            if (isQrAT) {
                // Parser completo AT — preenche todos os campos
                parsearQRFatura(codigo);
            } else {
                // Código simples (barras 1D, EAN, etc.) — vai para referência
                const refEl = document.getElementById("movReferencia");
                if (refEl) {
                    refEl.value = codigo;
                    refEl.style.background = "rgba(143,191,160,.1)";
                    refEl.style.borderColor = "rgba(143,191,160,.4)";
                    setTimeout(() => { refEl.style.background = ""; refEl.style.borderColor = ""; }, 1500);
                }
                setTimeout(() => document.getElementById("movNif")?.focus(), 50);
            }
            return;
        }

        // Acumular caracteres com timing rápido
        if (_barcodeTimer) clearTimeout(_barcodeTimer);

        if (e.key.length === 1 || e.key === "Shift") {
            if (e.key !== "Shift") _barcodeBuffer += e.key;
            _barcodeTimer = setTimeout(() => {
                // Se passou tempo suficiente sem novo caractere, era digitação humana
                _barcodeBuffer = "";
            }, THRESHOLD_MS * 3);
        } else if (e.key !== "Enter") {
            // Tecla especial que não é Enter — reset
            _barcodeBuffer = "";
        }
    };

    document.addEventListener("keydown", window._barcodeListener);
}

// Badge visual no campo referência para indicar que aceita barcode
function mostrarBadgeBarcode() {
    const refEl = document.getElementById("movReferencia");
    if (!refEl) return;
    const wrap = refEl.parentElement;
    if (!wrap || wrap.querySelector(".barcode-badge")) return;

    const badge = document.createElement("div");
    badge.className = "barcode-badge";
    badge.style.cssText = "font-size:11px;color:var(--text-muted,#888);margin-top:4px;display:flex;align-items:center;gap:4px";
    badge.innerHTML = `<span style="font-size:14px">📷</span> Aponta o leitor de barras para preencher automaticamente`;
    wrap.appendChild(badge);
}

// Chamar mostrarBadgeBarcode sempre que o modal abre (patch no abrirModalMovimento)
const _abrirModalMovOrig = abrirModalMovimento;

// =======================================================
async function guardarMovimento() {
    const dataDoc    = document.getElementById("movData")?.value;
    const valor_total = Number(document.getElementById("movTotal")?.value);
    const movMsg     = document.getElementById("movMsg");

    if (!dataDoc || isNaN(valor_total) || valor_total === 0) {
        movMsg.textContent = "Data e valor total são obrigatórios.";
        return;
    }
    if (!document.getElementById("movObra")?.value) {
        movMsg.textContent = "Escolha a obra. Para despesas da empresa use GERAL / EMPRESA.";
        document.getElementById("movObra")?.focus();
        return;
    }

    const nif  = document.getElementById("movNif")?.value?.trim();
    const nome = document.getElementById("movFornecedor")?.value?.trim();
    let fornecedor_id = null;

    // Na fatura nossa o NIF e o nome são do cliente: não é fornecedor
    if (nif && !_movEmitidaPorNos) {
        const { data: ex } = await SB.from("fornecedores").select("id").eq("nif", nif).maybeSingle();
        if (ex) {
            fornecedor_id = ex.id;
        } else {
            // Um fornecedor novo era criado em silêncio ao gravar. Juntando isso
            // ao aviso de IBAN, que só disparava quando o NIF casava, bastava
            // uma fatura com um dígito trocado no NIF para passar sem nada:
            // nenhum aviso, e um fornecedor novo parecido com o verdadeiro.
            // Criar um fornecedor passa a ser uma decisão, não um efeito.
            if (!confirm(
                `Não conheço o NIF ${nif}.\n\n` +
                `Criar o fornecedor "${nome || "(sem nome)"}" com este NIF?\n\n` +
                `Se esperavas que já existisse, cancela e confirma o NIF e o ` +
                `IBAN da fatura — uma fatura falsa imita um fornecedor ` +
                `conhecido com um dígito trocado.`
            )) {
                movMsg.textContent = "Gravação cancelada. Confirme o fornecedor.";
                return;
            }
            const { data: novo, error: ef } = await SB.from("fornecedores")
                .insert({ nif, nome }).select("id").single();
            if (ef) {
                console.error(ef);
                movMsg.textContent = "Não foi possível criar o fornecedor.";
                return;
            }
            fornecedor_id = novo.id;
        }
    }

    const payload = {
        referencia:       document.getElementById("movReferencia")?.value?.trim() || null,
        data_documento:   dataDoc,
        tipo:             document.getElementById("movTipo")?.value,
        fornecedor_id,
        categoria_id:     document.getElementById("movCategoria")?.value || null,
        obra_id:          document.getElementById("movObra")?.value || null,
        valor_base:       baseDoMovimento(document.getElementById("movBase")?.value, valor_total),
        valor_total,
        estado_pagamento: document.getElementById("movEstado")?.value,
        observacoes:      document.getElementById("movObs")?.value?.trim() || null
    };
    // O campo IVA do ecrã é a taxa (%). Gravava-se a taxa na coluna iva, que
    // nos outros registos é o valor em euros: grava-se agora o valor.
    payload.iva = Math.round(((Number(valor_total) || 0) - payload.valor_base) * 100) / 100;
    if (_movEmitidaPorNos) {
        payload.cliente_nome = nome || null;
        // Não há coluna para o NIF do cliente: fica nas observações
        if (nif && !(payload.observacoes || "").includes(nif)) {
            payload.observacoes = [`NIF cliente: ${nif}`, payload.observacoes].filter(Boolean).join(" · ");
        }
        if (!movEditId) payload.fonte = "fatura_emitida";
    }
    // Veio da lista "Por validar": fica a saber-se de onde veio
    const validacao = movEditId ? null : _validacaoActual;
    if (validacao) {
        payload.fonte    = validacao.documento?.fonte || "email_faturas";
        payload.fonte_id = payload.referencia;
    }

    const { data: movSalvo, error } = movEditId
        ? await SB.from("movimentos_financeiros").update(payload).eq("id", movEditId).select("id").single()
        : await SB.from("movimentos_financeiros").insert(payload).select("id").single();

    if (error) {
        console.error(error);
        // 23505: o índice movimentos_financeiros_ref_unica recusa a mesma
        // referência duas vezes para o mesmo fornecedor.
        movMsg.textContent = error.code === "23505"
            ? `Já existe um movimento com a referência ${payload.referencia} deste fornecedor. Não foi gravado outra vez.`
            : "Não foi possível gravar o movimento.";
        return;
    }

    if (validacao && movSalvo?.id) {
        const { error: errVal } = await SB.from("faturas_por_validar")
            .update({ estado: "validada", movimento_id: movSalvo.id, decidido_em: new Date().toISOString() })
            .eq("id", validacao.id);
        if (errVal) console.error("faturas_por_validar:", errVal);
    }

    // Linhas da fatura lidas pelo assistente
    const movIdLinhas = movSalvo?.id || movEditId;
    const linhasFatura = linhasFaturaDoEcra();
    if (movIdLinhas && linhasFatura.length) {
        // Linhas, preços e entradas em stock gravam-se numa só transacção.
        // Em edição, as linhas lidas antes (as manuais ficam), os preços
        // delas e as entradas em stock desta fatura saem na mesma
        // transacção: se falhar, a fatura fica como estava, em vez de sem
        // linhas e com o inventário em baixo. O que vendemos não é preço de
        // compra nem entra no inventário (p_compra).
        const compra = !_movEmitidaPorNos;
        const { data: gravadas, error: errLinhas } = await SB.rpc("gravar_linhas_fatura", {
            p_movimento:  movIdLinhas,
            p_substituir: !!movEditId,
            p_linhas:     linhasFatura,
            p_compra:     compra,
            p_fornecedor: fornecedor_id || null,
            p_data:       dataDoc,
            p_referencia: payload.referencia || null,
        });

        if (errLinhas) {
            console.error("gravar_linhas_fatura:", errLinhas);
            alert(movEditId
                ? "O movimento foi guardado, mas as linhas da fatura não: ficaram as que já lá estavam."
                : "O movimento foi guardado, mas as linhas da fatura não. Abre-o e grava outra vez.");
        } else if (compra) {
            await aprenderDaFatura(gravadas);
        }
    }

    // Imputar a serviços se existirem linhas de imputação
    const movId = movSalvo?.id || movEditId;
    const linhasImput = document.querySelectorAll(".linha-imput-serv");
    if (movId && linhasImput.length) {
        const imputacoes = [];
        const comServico = [...linhasImput].filter(l => l.querySelector(".imput-serv-sel")?.value);
        linhasImput.forEach(linha => {
            const sid = linha.querySelector(".imput-serv-sel")?.value;
            let val = parseFloat(linha.querySelector(".imput-serv-val")?.value);
            // Um só serviço e sem valor: leva o movimento todo, sem IVA (é assim
            // que o painel da obra conta os custos)
            if (sid && !(val > 0) && comServico.length === 1) val = payload.valor_base;
            if (sid && val > 0) imputacoes.push({ movimento_id: movId, obra_servico_id: sid, valor: val });
        });
        // As anteriores saem e as novas entram na mesma transacção
        const { error: errImp } = await SB.rpc("substituir_imputacoes", {
            p_movimento:  movId,
            p_imputacoes: imputacoes.map(({ obra_servico_id, valor }) => ({ obra_servico_id, valor })),
        });
        if (errImp) {
            console.error("substituir_imputacoes:", errImp);
            alert("O movimento foi guardado, mas a divisão pelos serviços da obra não: ficou a que já lá estava.");
        }
    }

    // Foto do talão: só nas despesas, e só se foi escolhida uma
    if (payload.tipo === "saida") {
        const erroTalao = await guardarTalaoMovimento(movId);
        if (erroTalao) alert("O movimento foi guardado, mas a foto do talão não: " + erroTalao);
    }

    // Lote em curso: guardar esta não fecha, abre a seguinte já preenchida
    const restantes = _filaFaturas.slice();
    const totalLote = _filaTotal;
    const gerarDeclaracao = payload.tipo === "entrada" && document.getElementById("movDeclaracao")?.checked;

    fecharModalMovimento();
    await carregarMovimentos();
    if (_painelObraActual) carregarPainelFinanceiro();   // veio do painel da obra

    if (restantes.length) {
        _filaFaturas = restantes;
        _filaTotal   = totalLote;
        await abrirModalMovimento();
        await proximaFaturaDaFila();
    } else if (gerarDeclaracao && movId) {
        abrirDeclaracaoValores(movId);
    }
}

async function apagarMovimento(id, ref) {
    if (!confirm(`Apagar movimento "${ref || id}"?`)) return;
    const talao = movimentos.find(m => m.id === id)?.talao_caminho;
    const { error } = await SB.from("movimentos_financeiros").delete().eq("id", id);
    if (error) { { console.error(error); alert("Não foi possível concluir a operação."); }; return; }
    if (talao) await SB.storage.from(BUCKET_TALOES).remove([talao]);   // a foto sai com o movimento
    await carregarMovimentos();
}

// =======================================================
// EVENTOS GLOBAIS
// =======================================================
function ligarEventosGlobais() {
    // Pesquisa inventário
    document.getElementById("pesquisaInventario")?.addEventListener("input", function () {
        const f = this.value.toLowerCase();
        document.querySelectorAll("#tabelaArtigos tbody tr")
            .forEach(tr => { tr.style.display = tr.innerText.toLowerCase().includes(f) ? "" : "none"; });
    });

    // Funcionários — modal
    document.getElementById("btnNovoFuncionario")?.addEventListener("click", () => abrirModalFuncionario());
    document.getElementById("guardarFuncionarioBtn")?.addEventListener("click", guardarFuncionario);
    document.getElementById("btnRevogarDispositivo")?.addEventListener("click", () => revogarDispositivoFuncionario());
    document.getElementById("btnTrocarTelemovel")?.addEventListener("click", trocarTelemovelFuncionario);
    document.getElementById("btnGerarCodigo")?.addEventListener("click", gerarCodigoInscricao);
    document.getElementById("modalFuncionario")?.addEventListener("click", e => {
        if (e.target.id === "modalFuncionario") fecharModalFuncionario();
    });

    // Pesquisa funcionários
    document.getElementById("pesquisaFuncionarios")?.addEventListener("input", filtrarFuncionarios);
    document.querySelectorAll("#chipsEstadoFunc .chip-estado").forEach(b => b.onclick = () => {
        document.querySelectorAll("#chipsEstadoFunc .chip-estado").forEach(c => c.classList.toggle("ativo", c === b));
        filtrarFuncionarios();
    });

    // Obras — filtro e eventos
    document.getElementById("pesquisaObras")?.addEventListener("input", filtrarObras);
    document.getElementById("filtroEstadoObras")?.addEventListener("change", filtrarObras);
    document.getElementById("btnNovaObra")?.addEventListener("click", () => editarObra(null));
    document.getElementById("modalQR")?.addEventListener("click", e => {
        if (e.target.id === "modalQR") fecharModalQR();
    });

    // Inventário — modal
    document.getElementById("btnNovoArtigo")?.addEventListener("click", () => abrirModalArtigo());
    document.getElementById("guardarArtigoBtn")?.addEventListener("click", guardarArtigo);
    document.getElementById("fecharModalBtn")?.addEventListener("click", fecharModalArtigo);

    // Etiquetas QR
    document.getElementById("btnImprimirDirecto")?.addEventListener("click", imprimirEtiquetaDirecta);
    document.getElementById("btnAdicionarLote")?.addEventListener("click", adicionarAoLote);
    document.getElementById("btnImprimirLote")?.addEventListener("click", imprimirLote);
    document.getElementById("fecharModalEtiquetaBtn")?.addEventListener("click", fecharModalEtiqueta);
    document.getElementById("modalEtiqueta")?.addEventListener("click", e => {
        if (e.target.id === "modalEtiqueta") fecharModalEtiqueta();
    });

    // Ler fatura em PDF ou foto — mesmo destino do QR
    document.getElementById("btnLerFatura")?.addEventListener("click", () => {
        document.getElementById("ficheiroFatura")?.click();
    });
    document.getElementById("ficheiroFatura")?.addEventListener("change", function () {
        lerFicheirosFatura(this.files);
    });
    document.getElementById("btnLimparLinhasFatura")?.addEventListener("click", limparLinhasFatura);

    // Fluxo de caixa — ao escolher a obra, mostrar os serviços dela para
    // imputação. Num movimento novo não há mais nada que dispare isto.
    document.getElementById("movObra")?.addEventListener("change", function () {
        carregarServicosImputacao(this.value || null, movEditId);
    });
    document.getElementById("movTipo")?.addEventListener("change", atualizarOpcaoDeclaracao);

    // Movimentos stock — filtros
    ["filtroMovArtigo","filtroMovFunc","filtroMovObra","filtroMovInicio","filtroMovFim"].forEach(id => {
        document.getElementById(id)?.addEventListener("change", carregarMovimentosStock);
        document.getElementById(id)?.addEventListener("input",  carregarMovimentosStock);
    });
    document.getElementById("btnLimparFiltrosMov")?.addEventListener("click", () => {
        ["filtroMovArtigo","filtroMovFunc","filtroMovObra","filtroMovInicio","filtroMovFim"]
            .forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
        carregarMovimentosStock();
    });
    document.getElementById("modalArtigo")?.addEventListener("click", e => {
        if (e.target.id === "modalArtigo") fecharModalArtigo();
    });

    document.getElementById("modalHistorico")?.addEventListener("click", e => {
        if (e.target.id === "modalHistorico") fecharModalHistorico();
    });

    // Fluxo — modal
    document.getElementById("btnNovoMovimento")?.addEventListener("click", () => abrirModalMovimento());

    // Filtros rápidos de estado (Fluxo de Caixa)
    document.querySelectorAll(".btn-filtro-estado").forEach(btn => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".btn-filtro-estado").forEach(b => {
                b.style.background = "rgba(255,255,255,.06)";
                b.style.color = "var(--text-muted)";
                b.style.borderColor = "rgba(255,255,255,.1)";
            });
            btn.style.background = "rgba(181,136,99,.15)";
            btn.style.color = "var(--primary)";
            btn.style.borderColor = "rgba(181,136,99,.4)";
            const estado = btn.dataset.estado;
            filtrarPorEstado(estado);
        });
    });
    document.getElementById("btnScanQR")?.addEventListener("click", iniciarScanQR);
    document.getElementById("btnGuardarMov")?.addEventListener("click", guardarMovimento);
    document.getElementById("fecharModalMovBtn")?.addEventListener("click", fecharModalMovimento);
    document.getElementById("modalMovimento")?.addEventListener("click", e => {
        if (e.target.id === "modalMovimento") fecharModalMovimento();
    });

    // Cálculo automático base
    function calcularBase() {
        const total = Number(document.getElementById("movTotal")?.value);
        const iva   = Number(document.getElementById("movIva")?.value);
        const base  = document.getElementById("movBase");
        if (base && !isNaN(total) && iva >= 0) base.value = (total / (1 + iva / 100)).toFixed(2);
    }
    document.getElementById("movTotal")?.addEventListener("input", calcularBase);
    document.getElementById("movIva")?.addEventListener("input", calcularBase);

    // Financeiro
    document.getElementById("btnRefreshFinanceiro")?.addEventListener("click", carregarFinanceiro);
    document.getElementById("filtroMesFinanceiro")?.addEventListener("change", carregarFinanceiro);
    document.getElementById("btnExportExcel")?.addEventListener("click", exportarOrdenadosExcel);

    // Sub-tabs Financeiro: o onclick do HTML chama switchFinTab (havia aqui
    // um segundo ouvinte que carregava o DRE duas vezes)
    // Definir mês actual por defeito
    const hoje2 = new Date();
    const mesDefault = `${hoje2.getFullYear()}-${String(hoje2.getMonth()+1).padStart(2,"0")}`;
    const filtroMesEl = document.getElementById("filtroMesFinanceiro");
    if (filtroMesEl) filtroMesEl.value = mesDefault;
}

// =======================================================
// ORÇAMENTOS — CRUD + PDF
// =======================================================

let _orcamentos      = [];
let _respostasOrc    = {};   // orcamento_id -> resposta do cliente por tratar
let _orcObras        = [];
let _orcEditId       = null;
let _catCounter      = 0;

const CATEGORIAS_DEFAULT = [
    'Demolição e Preparação',
    'Fundações e Estrutura',
    'Alvenaria e Rebocos',
    'Pavimentos e Revestimentos',
    'Carpintaria / Caixilharia',
    'Instalações Eléctricas',
    'Instalações Hidráulicas / AVAC',
    'Pladur',
    'Pintura e Acabamentos',
    'Outros Trabalhos',
];

async function initOrcamentos() {
    document.querySelectorAll(".orc-subtab").forEach(b => b.onclick = () => switchOrcSub(b.dataset.orcsub));
    await carregarOrcamentos();

    // Ligar eventos
    document.getElementById('pesquisaOrcamentos')?.addEventListener('input', filtrarTabelaOrc);
    document.querySelectorAll('#chipsEstadoOrc .chip-estado').forEach(b => b.onclick = () => {
        document.getElementById('filtroEstadoOrc').value = b.dataset.estado;
        document.querySelectorAll('#chipsEstadoOrc .chip-estado').forEach(c => c.classList.toggle('ativo', c === b));
        filtrarTabelaOrc();
    });
    document.getElementById('btnNovoOrcamento')?.addEventListener('click', () => abrirModalOrcamento());
}

// Botões rápidos ✓ / ✕ do cartão: marcam o orçamento como aceite ou
// não aceite (recusado). Carregar outra vez no mesmo botão volta a "enviado".
async function mudarEstadoOrcamento(o, novo) {
    const estado = o.estado === novo ? 'enviado' : novo;
    // Tirar o aceite mexe nos serviços da obra e na área do cliente:
    // mostra-se antes o que muda
    if (o.estado === 'aceite' && estado !== 'aceite') return reverterAceiteOrcamento(o, estado);
    const { error } = await SB.from('orcamentos').update({ estado }).eq('id', o.id);
    if (error) { alert('Não foi possível mudar o estado: ' + error.message); return; }
    // Uma resposta do cliente por tratar fica tratada com a decisão tomada aqui
    const r = _respostasOrc[o.id];
    if (r && estado !== 'enviado') await tratarRespostaCliente(r,
        r.resposta === 'aceite' && estado === 'aceite' ? 'confirmada' : 'vista');
    if (estado === 'aceite') {
        const r = await criarServicosDoOrcamento(o.id);
        if (r.aviso) alert(r.aviso);
    } else if (o.estado === 'aceite') {
        await retirarServicosDoOrcamento(o.id);
    }
    await carregarOrcamentos();
}

// =======================================================
// TIRAR O ACEITE A UM ORÇAMENTO
// Na lista (✓ ou ✕ num aceite) ou no resumo do painel da obra. Antes de
// mudar, mostra o que isso afeta: serviços da obra, valores, área do
// cliente. Escolhe-se para onde vai: Enviado (o cliente pode voltar a
// responder), Não aceite ou Cancelado.
// =======================================================
let _painelOrcs = [];

async function reverterAceiteOrcamento(o, destino = 'enviado') {
    if (!o?.id) return;
    const eur = v => (Number(v) || 0).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

    const [{ data: servs, error: e1 }, { data: docs, error: e2 }, { data: orc, error: e3 }] = await Promise.all([
        SB.from('obra_servicos').select('id, nome, valor_orcamento').eq('orcamento_id', o.id),
        SB.from('obra_documentos').select('id').eq('orcamento_id', o.id).eq('visivel_cliente', true),
        SB.from('orcamentos').select('id, numero, estado, total_com_iva, total_sem_iva, taxa_iva, obras(nome)').eq('id', o.id).single(),
    ]);
    // Sem a lista certa, o resumo do que muda estaria errado: não se avança
    if (e1 || e2 || e3 || !orc) { console.error(e1 || e2 || e3); return alert('Não foi possível ler o orçamento e os seus serviços. Tenta outra vez.'); }
    if (orc.estado !== 'aceite') { await carregarOrcamentos(); return alert(`O orçamento ${orc.numero} já não está aceite.`); }

    const ids = (servs || []).map(x => x.id);
    const [{ data: mv, error: e4 }, { data: rg, error: e5 }] = ids.length ? await Promise.all([
        SB.from('movimento_servicos').select('obra_servico_id').in('obra_servico_id', ids),
        SB.from('registo_servicos').select('obra_servico_id').in('obra_servico_id', ids),
    ]) : [{ data: [] }, { data: [] }];
    if (e4 || e5) { console.error(e4 || e5); return alert('Não foi possível ver que serviços têm faturas ou horas ligadas. Tenta outra vez.'); }
    const usados = new Set([...(mv || []), ...(rg || [])].map(r => r.obra_servico_id));
    const saem  = (servs || []).filter(x => !usados.has(x.id));
    const ficam = (servs || []).filter(x => usados.has(x.id));
    const somaSaem = saem.reduce((t, x) => t + Number(x.valor_orcamento || 0), 0);
    const visivel = (docs || []).length > 0;

    const li = t => `<li style="margin:4px 0">${t}</li>`;
    const efeitos = d => [
        li(`<b>Serviços da obra:</b> ` + (!servs?.length ? 'este orçamento não tinha serviços criados.'
            : (saem.length ? `saem ${saem.length} (${esc(saem.map(x => x.nome).join(', '))}), ${eur(somaSaem)} sem IVA.` : '')
              + (ficam.length ? ` Ficam ${ficam.length} (${esc(ficam.map(x => x.nome).join(', '))}) porque já têm faturas ou horas ligadas; apaga-os à mão se já não fizerem sentido.` : ''))),
        li(`<b>Valores:</b> o valor dos serviços e a margem no painel da obra descem ${eur(somaSaem)}; o "Orçamento aceite" do resumo da obra e o valor aceite em Orçamentos deixam de contar ${eur(orc.total_com_iva)} com IVA.`),
        li(`<b>Área do cliente:</b> ` + (!visivel ? 'o orçamento não está visível ao cliente, nada muda lá.'
            : d === 'enviado' ? 'o cliente volta a ver "A aguardar a sua resposta" e os botões para aceitar ou pedir alterações.'
            : 'o cliente deixa de ver "Aceite" e fica sem botões para responder.')),
        li(`<b>Obra:</b> continua no estado em que está (não é concluída nem apagada). Faturas, recibos e o link do cliente não mudam.`),
    ].join('');

    document.getElementById('modalReverterOrc')?.remove();
    const m = document.createElement('div');
    m.id = 'modalReverterOrc';
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:1300;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = `<div class="card" style="max-width:520px;width:100%;max-height:90vh;overflow-y:auto;padding:20px 22px">
        <h3 style="margin:0 0 4px">Tirar o aceite ao orçamento ${esc(orc.numero || '')}</h3>
        <div style="font-size:12px;opacity:.6;margin-bottom:12px">${esc(orc.obras?.nome || '')} · ${eur(orc.total_com_iva)} com IVA</div>
        <label style="font-size:12px;opacity:.75;display:block;margin-bottom:4px">Passa a</label>
        <select id="revOrcDestino" style="width:100%;margin-bottom:12px">
            <option value="enviado">Enviado: à espera de resposta do cliente</option>
            <option value="recusado">Não aceite: o cliente recusou</option>
            <option value="cancelado">Cancelado: já não vai avançar</option>
        </select>
        <div style="font-size:12px;opacity:.75;margin-bottom:2px">O que isto muda:</div>
        <ul id="revOrcEfeitos" style="font-size:13px;line-height:1.45;padding-left:18px;margin:0 0 16px"></ul>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
            <button class="btn-secondary" id="revOrcNao">Não mexer</button>
            <button class="btn-primary" id="revOrcSim">Tirar o aceite</button>
        </div>
    </div>`;
    document.body.appendChild(m);
    const sel = m.querySelector('#revOrcDestino');
    sel.value = ['enviado', 'recusado', 'cancelado'].includes(destino) ? destino : 'enviado';
    const desenhar = () => { m.querySelector('#revOrcEfeitos').innerHTML = efeitos(sel.value); };
    sel.onchange = desenhar;
    desenhar();
    const fechar = () => m.remove();
    m.querySelector('#revOrcNao').onclick = fechar;
    m.onclick = e => { if (e.target === m) fechar(); };
    m.querySelector('#revOrcSim').onclick = async () => {
        const btn = m.querySelector('#revOrcSim');
        btn.disabled = true; btn.textContent = 'A mudar…';
        const estado = sel.value;
        const { data: mudou, error } = await SB.from('orcamentos').update({ estado, updated_at: new Date().toISOString() })
            .eq('id', orc.id).eq('estado', 'aceite').select('id');
        if (error) { btn.disabled = false; btn.textContent = 'Tirar o aceite'; return alert('Não foi possível mudar o estado: ' + error.message); }
        // Se entretanto deixou de estar aceite (outra janela), não se mexe nos serviços
        if (!mudou?.length) { fechar(); await carregarOrcamentos(); return alert(`O orçamento ${orc.numero} já não estava aceite. Nada foi mudado.`); }
        await retirarServicosDoOrcamento(orc.id);
        fechar();
        await carregarOrcamentos();
        if (_painelObraActual && document.getElementById('modalPainelObra')?.style.display === 'flex') {
            const tab = document.querySelector('.painel-tab.active')?.dataset.tab || 'resumo';
            await abrirPainelObra(_painelObraActual, tab);
        }
    };
}

// =======================================================
// SERVIÇOS A PARTIR DO ORÇAMENTO ACEITE
// Quando o Alcindo marca um orçamento como aceite (na lista, ao carregar o
// PDF do TOCONLINE ou ao confirmar a aceitação feita pelo cliente na Área do
// cliente), a obra ganha os serviços desse orçamento, com o valor sem IVA.
// - orçamento feito na app: um serviço por categoria;
// - orçamento de PDF: um serviço com o total (o PDF só dá totais).
// obra_servicos.orcamento_id guarda a origem: não se cria duas vezes e,
// ao tirar o aceite, sabe-se o que retirar.
// =======================================================
async function criarServicosDoOrcamento(orcId) {
    const { data: o, error } = await SB.from('orcamentos')
        .select('id, numero, obra_id, obra_descricao, notas, taxa_iva, total_sem_iva, total_com_iva')
        .eq('id', orcId).single();
    if (error || !o) return { aviso: 'Não foi possível ler o orçamento para criar os serviços.' };
    if (!o.obra_id) return { aviso: `O orçamento ${o.numero} não tem obra: escolhe a obra no orçamento para os serviços aparecerem no painel.` };

    const { data: daObra } = await SB.from('obra_servicos')
        .select('id, orcamento_id, ordem').eq('obra_id', o.obra_id);
    if ((daObra || []).some(s => s.orcamento_id === o.id)) return { criados: 0 };   // já criados antes

    // Extra só quando o PDF veio marcado como revisão ou extra: uma obra pode
    // ter vários orçamentos normais (ex.: telhado e capoto em separado)
    const extra = /revisão ou extra/.test(o.notas || '');
    let ordem = Math.max(0, ...(daObra || []).map(s => s.ordem || 0)) + 1;

    const { data: cats } = await SB.from('orcamento_categorias')
        .select('nome, ordem, orcamento_linhas(tipo, quantidade, preco_unitario, n_pessoas)')
        .eq('orcamento_id', o.id).order('ordem');

    const novos = (cats || []).map(c => ({
        nome: c.nome,
        valor: (c.orcamento_linhas || []).reduce((s, l) => s + Number(l.quantidade || 0) * Number(l.preco_unitario || 0)
            * (l.tipo === 'mao_obra' ? (Number(l.n_pessoas) || 1) : 1), 0),
    })).filter(c => c.valor > 0);

    if (!novos.length) {
        const desc = (o.obra_descricao || '').trim();
        novos.push({ nome: desc ? `${desc} (${o.numero})` : `Orçamento ${o.numero}`, valor: orcSemIva(o) });
    }

    const { error: errIns } = await SB.from('obra_servicos').insert(novos.map(n => ({
        obra_id: o.obra_id, orcamento_id: o.id, nome: n.nome,
        valor_orcamento: Math.round(n.valor * 100) / 100, extra, ordem: ordem++,
    })));
    if (errIns) { console.error(errIns); return { aviso: 'O orçamento ficou aceite, mas não foi possível criar os serviços: ' + errIns.message }; }
    return { criados: novos.length };
}

// Ao tirar o aceite: os serviços que vieram do orçamento saem, a não ser que
// já tenham faturas ou horas ligadas (aí ficam, para não perder a ligação).
async function retirarServicosDoOrcamento(orcId) {
    const { data: servs } = await SB.from('obra_servicos').select('id, nome').eq('orcamento_id', orcId);
    if (!servs?.length) return;
    const ids = servs.map(s => s.id);
    const [{ data: mv }, { data: rg }] = await Promise.all([
        SB.from('movimento_servicos').select('obra_servico_id').in('obra_servico_id', ids),
        SB.from('registo_servicos').select('obra_servico_id').in('obra_servico_id', ids),
    ]);
    const usados = new Set([...(mv || []), ...(rg || [])].map(r => r.obra_servico_id));
    const livres = ids.filter(id => !usados.has(id));
    if (livres.length) await SB.from('obra_servicos').delete().in('id', livres);
    if (usados.size) alert(`${usados.size} serviço(s) deste orçamento já têm faturas ou horas ligadas e ficaram na obra. Apaga-os à mão se já não fizerem sentido.`);
}

// =======================================================
// RESPOSTAS DO CLIENTE (Área do cliente)
// O cliente carrega em "Aceito" ou "Pedir alterações" num orçamento enviado.
// Nada muda no orçamento até o Alcindo confirmar aqui; "Confirmar" faz o
// mesmo que o ✓ (fica aceite e cria os serviços da obra).
// =======================================================
async function tratarRespostaCliente(r, decisao) {
    const { error } = await SB.from('orcamento_respostas')
        .update({ tratada_em: new Date().toISOString(), decisao }).eq('id', r.id);
    if (error) alert('Não foi possível marcar a resposta do cliente como tratada: ' + error.message);
    delete _respostasOrc[r.orcamento_id];
}

async function confirmarRespostaCliente(o) {
    const r = _respostasOrc[o.id];
    if (!r) return;
    if (r.resposta === 'aceite') {
        if (o.estado !== 'aceite') return mudarEstadoOrcamento(o, 'aceite');   // também trata a resposta
        await tratarRespostaCliente(r, 'confirmada');
    } else if (r.resposta === 'recusa') {
        // Confirmar a recusa: o orçamento passa a recusado
        if (o.estado !== 'recusado') {
            if (o.estado === 'aceite') return mudarEstadoOrcamento(o, 'recusado');
            const { error } = await SB.from('orcamentos').update({ estado: 'recusado' }).eq('id', o.id);
            if (error) { alert('Não foi possível marcar o orçamento como recusado: ' + error.message); return; }
        }
        await tratarRespostaCliente(r, 'confirmada');
    } else {
        await tratarRespostaCliente(r, 'vista');
    }
    await carregarOrcamentos();
    carregarNotificacoes();
}

async function ignorarRespostaCliente(o) {
    const r = _respostasOrc[o.id];
    if (!r || !confirm(`Ignorar a resposta do cliente ao orçamento ${o.numero || ''}? O orçamento fica como está e o cliente volta a poder responder.`)) return;
    await tratarRespostaCliente(r, 'ignorada');
    await carregarOrcamentos();
    carregarNotificacoes();
}

function htmlRespostaCliente(r) {
    const quando = new Date(r.created_at).toLocaleString('pt-PT', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
    const aceite = r.resposta === 'aceite', recusa = r.resposta === 'recusa';
    return `<div class="resp-cliente" style="margin-top:6px;padding:6px 8px;border-radius:8px;background:rgba(181,136,99,.12);font-size:11px;line-height:1.4">
        <div style="font-weight:600">${aceite ? '👤 Cliente aceitou' : recusa ? '❌ Cliente recusou' : '✏️ Cliente pede alterações'} · ${esc(quando)}</div>
        ${r.comentario ? `<div style="opacity:.8;white-space:pre-wrap;margin-top:2px">${esc(r.comentario)}</div>` : ''}
        <div style="display:flex;gap:6px;margin-top:4px">
            <button class="btn-resp-ok btn-primary" style="padding:4px 10px;font-size:11px">${aceite ? 'Confirmar aceite' : recusa ? 'Confirmar recusa' : 'Visto'}</button>
            ${aceite || recusa ? '<button class="btn-resp-nao btn-secondary" style="padding:4px 10px;font-size:11px">Ignorar</button>' : ''}
        </div>
    </div>`;
}

// Sub-separadores: orçamentos a clientes · comparar fornecedores (cotacoes.js)
function switchOrcSub(sub) {
    document.querySelectorAll(".orc-subtab").forEach(b => b.classList.toggle("active", b.dataset.orcsub === sub));
    document.querySelectorAll(".orc-sub").forEach(d => d.style.display = d.id === "orcSub-" + sub ? "" : "none");
    guardarSitio({ sub });
    if (sub === "fornecedores") initCotacoes();
}

// ── Carregar lista ──────────────────────────────────────────
async function carregarOrcamentos() {
    const [{ data, error }, { data: resps }] = await Promise.all([
        SB.from('orcamentos').select('*, obras(nome)').order('created_at', { ascending: false }),
        SB.from('orcamento_respostas').select('id, orcamento_id, resposta, comentario, created_at').is('tratada_em', null),
    ]);
    _respostasOrc = {};
    (resps || []).forEach(r => { _respostasOrc[r.orcamento_id] = r; });

    const tbody = document.querySelector('#tabelaOrcamentos tbody');
    if (!tbody) return;

    if (error) { tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:red">Erro: ${error.message}</td></tr>`; return; }

    _orcamentos = data || [];

    // KPIs
    const total     = _orcamentos.length;
    const aceites   = _orcamentos.filter(o => o.estado === 'aceite').length;
    const pendentes = _orcamentos.filter(o => ['rascunho','enviado'].includes(o.estado)).length;
    const valor     = _orcamentos.filter(o => o.estado === 'aceite').reduce((s,o) => s + Number(o.total_com_iva||0), 0);

    document.getElementById('orcKpiTotal').textContent    = total;
    document.getElementById('orcKpiAceites').textContent  = aceites;
    document.getElementById('orcKpiPendentes').textContent= pendentes;
    document.getElementById('orcKpiValor').textContent    = Math.round(valor).toLocaleString('pt-PT') + ' €';
    const ct = document.getElementById('orcKpiValorContas');
    if (ct) ct.outerHTML = `<span id="orcKpiValorContas">${botaoContas('Valor aceite', [
        ..._orcamentos.filter(o => o.estado === 'aceite').map(o => ({ t: `${o.numero || '—'} ${o.cliente_nome || ''}${o.obras?.nome ? ' · ' + o.obras.nome : ''}`, v: Number(o.total_com_iva || 0) })),
        { t: `Total (${aceites} aceites)`, v: valor, total: true }],
        'Soma dos orçamentos com estado Aceite, com IVA, de todas as obras e de sempre (não só deste ano).')}</span>`;

    // Respeita a pesquisa já escrita (a Visão geral escreve o nome da obra)
    filtrarTabelaOrc();
}

function renderTabelaOrc(lista) {
    const tbody = document.querySelector('#tabelaOrcamentos tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!lista.length) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:32px;opacity:.4"><div style="font-size:28px;margin-bottom:8px">\u{1F4CB}</div><div>Sem orçamentos. Clique + para criar.</div></td></tr>';
        return;
    }

    const estadoStyle = {
        rascunho: { bg:'rgba(180,180,180,.12)', cor:'#999',    label:'Rascunho' },
        enviado:  { bg:'rgba(181,136,99,.15)',  cor:'#c8901e', label:'Enviado'  },
        aceite:   { bg:'rgba(79,122,99,.12)',   cor:'#4f7a63', label:'Aceite'   },
        recusado: { bg:'rgba(229,92,92,.12)',   cor:'#a5483d', label:'Recusado' },
        cancelado:{ bg:'rgba(229,92,92,.08)',   cor:'#999',    label:'Cancelado'},
    };

    lista.forEach(o => {
        const hoje    = new Date().toISOString().split('T')[0];
        const vencido = o.validade && o.validade < hoje && o.estado === 'enviado';
        const est     = estadoStyle[o.estado] || estadoStyle.rascunho;
        const total   = Number(o.total_com_iva||0);
        const nomeObra= o.obras?.nome || o.obra_descricao || '';
        const dataFmt = d => d ? d.split('-').reverse().join('/') : '—';

        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        tr.onmouseenter = () => tr.style.background = 'rgba(181,136,99,.04)';
        tr.onmouseleave = () => tr.style.background = '';
        tr.innerHTML =
            `<td style="font-family:monospace;font-size:12px;font-weight:600;white-space:nowrap;width:100px;padding:10px 12px">${o.numero || '—'}</td>` +
            `<td style="font-size:12px;opacity:.65;white-space:nowrap;width:90px;padding:10px 12px">${dataFmt(o.data)}</td>` +
            `<td class="largo" style="padding:10px 12px"><div>
                <div style="font-weight:600;font-size:13px;margin-bottom:2px">${esc(o.cliente_nome || '—')}</div>
                ${nomeObra ? `<div style="font-size:11px;opacity:.45;margin-top:1px">🏗 ${esc(nomeObra)}</div>` : ''}
            </div></td>` +
            `<td style="text-align:right;font-weight:600;font-size:14px;white-space:nowrap;width:120px;padding:10px 12px">
                ${total > 0 ? total.toLocaleString('pt-PT', {minimumFractionDigits:2}) + ' €' : '—'}
            </td>` +
            `<td class="largo" style="width:170px;padding:10px 12px">
                <div class="orc-estado">
                    <span style="background:${est.bg};color:${est.cor};padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600">${est.label}</span>
                    <button class="btn-estado-rapido sim${o.estado === 'aceite' ? ' ativo' : ''}" title="${o.estado === 'aceite' ? 'Tirar aceite' : 'Marcar como aceite'}">✓</button>
                    <button class="btn-estado-rapido nao${o.estado === 'recusado' ? ' ativo' : ''}" title="${o.estado === 'recusado' ? 'Tirar não aceite' : 'Marcar como não aceite'}">✕</button>
                </div>
                ${vencido ? '<div style="font-size:11px;color:#a5483d;margin-top:4px">⚠ Vencido</div>' : ''}
                ${_respostasOrc[o.id] ? htmlRespostaCliente(_respostasOrc[o.id]) : ''}
            </td>` +
            `<td style="font-size:12px;white-space:nowrap;width:90px;padding:10px 12px;${vencido ? 'color:#a5483d' : 'opacity:.5'}">${dataFmt(o.validade)}</td>` +
            `<td class="acoes-td" style="white-space:nowrap;width:120px;padding:8px 12px">
                <div style="display:flex;gap:4px;justify-content:flex-end">
                    <button class="btn-acao btn-e" title="Editar">✏️</button>
                    <button class="btn-acao btn-d" title="Duplicar">📋</button>
                    <button class="btn-acao btn-p" title="PDF">📄</button>
                    <button class="btn-acao btn-x" title="Apagar" style="opacity:.4">🗑️</button>
                </div>
            </td>`;
        tr.querySelector('.btn-e').onclick = e => { e.stopPropagation(); abrirModalOrcamento(o.id); };
        tr.querySelector('.btn-d').onclick = e => { e.stopPropagation(); duplicarOrcamento(o.id); };
        tr.querySelector('.btn-p').onclick = e => { e.stopPropagation(); exportarPDFOrcamento(o.id); };
        tr.querySelector('.btn-x').onclick = e => { e.stopPropagation(); apagarOrcamento(o.id, o.numero); };
        tr.querySelector('.btn-estado-rapido.sim').onclick = e => { e.stopPropagation(); mudarEstadoOrcamento(o, 'aceite'); };
        tr.querySelector('.btn-estado-rapido.nao').onclick = e => { e.stopPropagation(); mudarEstadoOrcamento(o, 'recusado'); };
        const bOk = tr.querySelector('.btn-resp-ok'), bNao = tr.querySelector('.btn-resp-nao');
        if (bOk)  bOk.onclick  = e => { e.stopPropagation(); confirmarRespostaCliente(o); };
        if (bNao) bNao.onclick = e => { e.stopPropagation(); ignorarRespostaCliente(o); };
        tr.ondblclick = () => abrirModalOrcamento(o.id);
        tbody.appendChild(tr);
    });
;
}
function filtrarTabelaOrc() {
    const q      = document.getElementById('pesquisaOrcamentos')?.value.toLowerCase() || '';
    const estado = document.getElementById('filtroEstadoOrc')?.value || '';
    const filtrado = _orcamentos.filter(o =>
        (!q || (o.numero||'').toLowerCase().includes(q) || (o.cliente_nome||'').toLowerCase().includes(q) || (o.obra_descricao||'').toLowerCase().includes(q) || (o.obras?.nome||'').toLowerCase().includes(q)) &&
        (!estado || o.estado === estado || (estado === 'pendentes' && ['rascunho','enviado'].includes(o.estado)))
    );
    renderTabelaOrc(filtrado);
}

// ── Modal ───────────────────────────────────────────────────
async function abrirModalOrcamento(id = null) {
    _orcEditId = id;
    _catCounter = 0;
    document.getElementById('orcCategorias').innerHTML = '';
    document.getElementById('orcMsg').textContent = '';

    // Carregar obras para o select
    if (_orcObras.length === 0) {
        const { data } = await SB.from('obras').select('id, nome').order('nome');
        _orcObras = data || [];
    }
    const selObra = document.getElementById('orcObra');
    selObra.innerHTML = '<option value="">— Sem obra —</option>' +
        _orcObras.map(o => `<option value="${esc(o.id)}">${esc(o.nome)}</option>`).join('');

    if (id) {
        // Carregar dados do orçamento
        document.getElementById('modalOrcTitulo').textContent = 'Editar Orçamento';
        const [orcRes, catRes] = await Promise.all([
            SB.from('orcamentos').select('*').eq('id', id).single(),
            SB.from('orcamento_categorias').select('*, orcamento_linhas(*)').eq('orcamento_id', id).order('ordem'),
        ]);
        const o = orcRes.data;
        if (!o) return;

        document.getElementById('orcNumero').value    = o.numero || '';
        document.getElementById('orcData').value      = o.data || '';
        document.getElementById('orcValidade').value  = o.validade || '';
        document.getElementById('orcIva').value       = taxaIvaOrc(o.taxa_iva);
        document.getElementById('orcObra').value      = o.obra_id || '';
        document.getElementById('orcObraDesc').value  = o.obra_descricao || '';
        document.getElementById('orcClienteNome').value   = o.cliente_nome || '';
        document.getElementById('orcClienteNif').value    = o.cliente_nif || '';
        document.getElementById('orcClienteNifInfo').textContent = '';
        document.getElementById('orcClienteMorada').value = o.cliente_morada || '';
        document.getElementById('orcClienteEmail').value  = o.cliente_email || '';
        document.getElementById('orcClienteTel').value    = o.cliente_tel || '';
        document.getElementById('orcPrazo').value     = o.prazo_obra || '';
        document.getElementById('orcCondicoes').value = o.condicoes_pag || '';
        document.getElementById('orcNotas').value     = o.notas || '';

        // Carregar categorias e linhas
        (catRes.data || []).forEach(cat => {
            const linhas = (cat.orcamento_linhas || []).sort((a,b) => a.ordem - b.ordem);
            adicionarCategoria(cat.nome, linhas, cat.id);
        });
    } else {
        document.getElementById('modalOrcTitulo').textContent = 'Novo Orçamento';
        document.getElementById('orcNumero').value    = '';
        document.getElementById('orcData').value      = new Date().toISOString().split('T')[0];
        document.getElementById('orcValidade').value  = '';
        document.getElementById('orcIva').value       = 23;
        document.getElementById('orcObra').value      = '';
        document.getElementById('orcObraDesc').value  = '';
        ['orcClienteNome','orcClienteNif','orcClienteMorada','orcClienteEmail','orcClienteTel','orcPrazo','orcCondicoes','orcNotas']
            .forEach(id => { document.getElementById(id).value = ''; });
        document.getElementById('orcClienteNifInfo').textContent = '';

        // Adicionar categorias default
        CATEGORIAS_DEFAULT.forEach(nome => adicionarCategoria(nome, []));
    }

    prepararImprevistosOrc();   // calculadoras.js: repõe a % de imprevistos
    actualizarTotaisOrc();
    document.getElementById('modalOrcamento').classList.remove('hidden');
}

function fecharModalOrcamento() {
    document.getElementById('modalOrcamento').classList.add('hidden');
    _orcEditId = null;
}

// ── Categorias e Linhas ─────────────────────────────────────
function adicionarCategoria(nome = '', linhas = [], catDbId = null) {
    const cid = ++_catCounter;
    const container = document.getElementById('orcCategorias');
    const div = document.createElement('div');
    div.className = 'orc-categoria';
    div.dataset.cid = cid;
    if (catDbId) div.dataset.dbId = catDbId;
    div.style.cssText = 'border:1px solid rgba(0,0,0,.1);border-radius:var(--radius-sm);margin-bottom:12px;overflow:hidden';

    const nomeEsc = nome.replace(/"/g, '&quot;');
    div.innerHTML =
        '<div style="background:rgba(181,136,99,.12);padding:10px 14px;display:flex;align-items:center;gap:10px">' +
            '<input value="' + nomeEsc + '" placeholder="Nome da categoria" data-cid="' + cid + '" ' +
                'style="flex:1;border:none;background:transparent;font-family:var(--font-title);font-size:13px;font-weight:500;outline:none;color:var(--text-dark)">' +
            '<span class="cat-subtotal" style="font-family:var(--font-title);font-size:13px;font-weight:600;color:var(--primary-dk,#c8901e);white-space:nowrap;min-width:80px;text-align:right"></span>' +
            '<button onclick="adicionarLinha(' + cid + ',\'mao_obra\')" class="btn-secondary" style="font-size:11px;padding:4px 10px">+ M.O.</button>' +
            '<button onclick="adicionarLinha(' + cid + ',\'material\')" class="btn-secondary" style="font-size:11px;padding:4px 10px">+ Mat.</button>' +
            '<button onclick="adicionarLinha(' + cid + ',\'outro\')" class="btn-secondary" style="font-size:11px;padding:4px 10px">+ Outro</button>' +
            '<button onclick="abrirCalculadora(' + cid + ')" class="btn-secondary" style="font-size:11px;padding:4px 10px" title="Calculadora de materiais: pintura, pladur, cerâmico (latas, placas e sacos inteiros)">🧮</button>' +
            '<button onclick="this.closest(\'.orc-categoria\').remove();actualizarTotaisOrc()" style="background:none;border:none;cursor:pointer;opacity:.4;font-size:18px;padding:0 4px">×</button>' +
        '</div>' +
        '<div class="orc-linhas" data-cid="' + cid + '" style="padding:0"></div>';

    container.appendChild(div);
    linhas.forEach(l => adicionarLinha(cid, l.tipo, l));
    if (linhas.length === 0) {
        adicionarLinha(cid, 'mao_obra');
        adicionarLinha(cid, 'material');
    }
}
let _linhaCounter = 0;

function adicionarLinha(cid, tipo = 'material', dados = null) {
    const linhasDiv = document.querySelector(`.orc-linhas[data-cid="${cid}"]`);
    if (!linhasDiv) return;
    const lid = ++_linhaCounter;

    const tipoCor = {
        mao_obra: 'rgba(79,122,99,.07)',
        material: 'rgba(74,144,226,.07)',
        outro:    'rgba(181,136,99,.07)'
    };
    const tipoBadge = {
        mao_obra: { label:'Mão Obra', cor:'#8fbfa0' },
        material: { label:'Material', cor:'#60a5fa' },
        outro:    { label:'Outro',    cor:'#b58863' }
    };

    const div = document.createElement('div');
    div.className = 'orc-linha';
    div.dataset.lid  = lid;
    div.dataset.tipo = tipo;
    if (dados?.id) div.dataset.dbId = dados.id;

    if (tipo === 'mao_obra') {
        // MO: Descrição | Nº Pessoas | Horas | €/hora | = Subtotal linha
        const nPessoas = dados?.n_pessoas || 1;
        const horas    = dados?.horas     || (dados?.quantidade || 1);
        const vHora    = dados?.preco_unitario || '';
        div.style.cssText = `background:${tipoCor.mao_obra};border-bottom:1px solid rgba(0,0,0,.04)`;
        div.innerHTML = `
        <div style="display:grid;grid-template-columns:24px 1fr 70px 70px 90px 100px 28px;gap:0;align-items:center;padding:4px 14px">
            <span style="font-size:11px;opacity:.3">${lid}</span>
            <input value="${esc(dados?.descricao||'')}" placeholder="Descrição do trabalho" data-field="descricao"
                style="border:none;background:transparent;font-size:13px;padding:4px 6px;outline:none">
            <input value="${nPessoas}" type="number" min="1" step="1" data-field="n_pessoas" placeholder="Pess."
                style="border:none;background:rgba(0,0,0,.06);border-radius:4px;font-size:12px;padding:4px 4px;text-align:center;outline:none;width:100%"
                oninput="calcLinhaMO(this)" title="Nº de pessoas">
            <input value="${horas}" type="number" min="0" step="0.5" data-field="quantidade" placeholder="Horas"
                style="border:none;background:rgba(0,0,0,.06);border-radius:4px;font-size:12px;padding:4px 4px;text-align:center;outline:none;width:100%"
                oninput="calcLinhaMO(this)" title="Nº de horas">
            <input value="${vHora}" type="number" min="0" step="0.01" data-field="preco_unitario" placeholder="€/hora"
                style="border:none;background:rgba(0,0,0,.06);border-radius:4px;font-size:12px;padding:4px 4px;text-align:right;outline:none;width:100%"
                oninput="calcLinhaMO(this)" title="Valor por hora">
            <div data-subtotal class="linha-subtotal"
                style="font-family:var(--font-title);font-size:13px;font-weight:500;text-align:right;padding:4px 6px;color:var(--primary-dk,#c8901e)">
                ${nPessoas && horas && vHora ? (nPessoas*horas*vHora).toFixed(2)+' €' : '—'}
            </div>
            <button onclick="this.closest('.orc-linha').remove();actualizarTotaisOrc()"
                style="background:none;border:none;cursor:pointer;opacity:.25;font-size:16px;padding:0;text-align:center">×</button>
        </div>
        <div style="padding:1px 14px 4px 48px;display:flex;gap:6px;align-items:center">
            <span style="font-size:11px;background:rgba(143,191,160,.15);color:#8fbfa0;padding:1px 8px;border-radius:6px;font-weight:600;">MO</span>
            <span style="font-size:11px;color:rgba(0,0,0,.3)">Pessoas × Horas × €/hora</span>
        </div>`;
    } else {
        // Material / Outro: Descrição | Unidade | Qtd | €/un | = Subtotal linha
        const qtd = dados?.quantidade || 1;
        const pu  = dados?.preco_unitario || '';
        const sub = qtd && pu ? (qtd * pu).toFixed(2)+' €' : '—';
        const badge = tipoBadge[tipo];
        div.style.cssText = `background:${tipoCor[tipo]||''};border-bottom:1px solid rgba(0,0,0,.04)`;
        div.innerHTML = `
        <div style="display:grid;grid-template-columns:24px 1fr 60px 80px 90px 100px 28px;gap:0;align-items:center;padding:4px 14px">
            <span style="font-size:11px;opacity:.3">${lid}</span>
            <input value="${esc(dados?.descricao||'')}" placeholder="Descrição do artigo / trabalho" data-field="descricao"
                style="border:none;background:transparent;font-size:13px;padding:4px 6px;outline:none">
            <input value="${esc(dados?.unidade||'un')}" data-field="unidade"
                style="border:none;background:rgba(0,0,0,.06);border-radius:4px;font-size:12px;padding:4px 4px;text-align:center;outline:none;width:100%">
            <input value="${qtd}" type="number" min="0" step="0.01" data-field="quantidade"
                style="border:none;background:rgba(0,0,0,.06);border-radius:4px;font-size:12px;padding:4px 6px;text-align:right;outline:none;width:100%"
                oninput="calcLinhaMatOuOutro(this)">
            <input value="${pu}" type="number" min="0" step="0.01" placeholder="0.00" data-field="preco_unitario"
                style="border:none;background:rgba(0,0,0,.06);border-radius:4px;font-size:12px;padding:4px 6px;text-align:right;outline:none;width:100%"
                oninput="calcLinhaMatOuOutro(this)">
            <div data-subtotal class="linha-subtotal"
                style="font-family:var(--font-title);font-size:13px;font-weight:500;text-align:right;padding:4px 6px;color:var(--primary-dk,#c8901e)">
                ${sub}
            </div>
            <button onclick="this.closest('.orc-linha').remove();actualizarTotaisOrc()"
                style="background:none;border:none;cursor:pointer;opacity:.25;font-size:16px;padding:0;text-align:center">×</button>
        </div>
        <div style="padding:1px 14px 4px 48px">
            <span style="font-size:11px;background:rgba(${tipo==='material'?'74,144,226':'244,185,66'},.15);color:${badge.cor};padding:1px 8px;border-radius:6px;font-weight:600;">${badge.label.toUpperCase()}</span>
        </div>`;
    }

    linhasDiv.appendChild(div);
    // Ligar autocomplete da biblioteca ao input de descrição
    const descInput = div.querySelector('[data-field="descricao"]');
    if (descInput) ligarAutocompleteBiblioteca(descInput, cid);
    actualizarTotaisOrc();
}

// Nº de pessoas de uma linha de mão de obra: vazio ou 0 conta como 1, como ao guardar e no PDF
function orcNPessoas(v) { return parseInt(v, 10) || 1; }

// Calcular subtotal linha Mão de Obra
function calcLinhaMO(input) {
    const linha = input.closest('.orc-linha');
    if (!linha) return;
    const n = orcNPessoas(linha.querySelector('[data-field="n_pessoas"]')?.value);
    const h = parseFloat(linha.querySelector('[data-field="quantidade"]')?.value) || 0;
    const v = parseFloat(linha.querySelector('[data-field="preco_unitario"]')?.value) || 0;
    const sub = linha.querySelector('[data-subtotal]');
    if (sub) sub.textContent = (n > 0 && h > 0 && v > 0) ? (n*h*v).toFixed(2)+' €' : '—';
    actualizarTotaisOrc();
}

// Calcular subtotal linha Material/Outro
function calcLinhaMatOuOutro(input) {
    const linha = input.closest('.orc-linha');
    if (!linha) return;
    const q = parseFloat(linha.querySelector('[data-field="quantidade"]')?.value) || 0;
    const p = parseFloat(linha.querySelector('[data-field="preco_unitario"]')?.value) || 0;
    const sub = linha.querySelector('[data-subtotal]');
    if (sub) sub.textContent = (q > 0 && p > 0) ? (q*p).toFixed(2)+' €' : '—';
    actualizarTotaisOrc();
}

// ── Totais ──────────────────────────────────────────────────
// Cada linha arredonda-se ao cêntimo (é o que se imprime e se guarda) e o IVA
// também: o total c/ IVA é sempre sem IVA + IVA, como nos documentos.
function orcTotais(linhas, taxa) {
    const r2 = x => Math.round(x * 100) / 100;
    const t = { mao_obra: 0, material: 0, outro: 0 };
    for (const l of linhas) t[l.tipo in t ? l.tipo : 'outro'] += r2(l.qtd * l.preco * (l.tipo === 'mao_obra' ? l.n : 1));
    const maoObra = r2(t.mao_obra), materiais = r2(t.material), outros = r2(t.outro);
    const semIva = r2(maoObra + materiais + outros), iva = r2(semIva * taxa / 100);
    return { maoObra, materiais, outros, semIva, iva, comIva: r2(semIva + iva) };
}
function orcLerLinhas(raiz = document) {
    return [...raiz.querySelectorAll('.orc-linha')].map(l => ({
        tipo: l.dataset.tipo,
        qtd: parseFloat(l.querySelector('[data-field="quantidade"]')?.value) || 0,
        preco: parseFloat(l.querySelector('[data-field="preco_unitario"]')?.value) || 0,
        n: orcNPessoas(l.querySelector('[data-field="n_pessoas"]')?.value),
    }));
}
function actualizarTotaisOrc() {
    recalcularLinhaImprevistos();   // calculadoras.js: a linha de imprevistos segue o resto
    const { maoObra, materiais, outros, semIva, iva, comIva } =
        orcTotais(orcLerLinhas(), taxaIvaOrc(document.getElementById('orcIva')?.value));

    const fmt = v => v.toFixed(2) + ' €';
    document.getElementById('totalMaoObra').textContent   = fmt(maoObra);
    document.getElementById('totalMateriais').textContent = fmt(materiais);
    document.getElementById('totalOutros').textContent    = fmt(outros);
    document.getElementById('totalSemIva').textContent    = fmt(semIva);
    document.getElementById('totalIva').textContent       = fmt(iva);
    document.getElementById('totalComIva').textContent    = fmt(comIva);

    // Subtotal por categoria
    document.querySelectorAll('.orc-categoria').forEach(cat => {
        let subCat = 0;
        cat.querySelectorAll('.orc-linha').forEach(linha => {
            if (linha.dataset.tipo === 'mao_obra') {
                const n = orcNPessoas(linha.querySelector('[data-field="n_pessoas"]')?.value);
                const h = parseFloat(linha.querySelector('[data-field="quantidade"]')?.value) || 0;
                const v = parseFloat(linha.querySelector('[data-field="preco_unitario"]')?.value) || 0;
                subCat += n * h * v;
            } else {
                const q = parseFloat(linha.querySelector('[data-field="quantidade"]')?.value) || 0;
                const p = parseFloat(linha.querySelector('[data-field="preco_unitario"]')?.value) || 0;
                subCat += q * p;
            }
        });
        const el = cat.querySelector('.cat-subtotal');
        if (el) el.textContent = subCat > 0 ? subCat.toFixed(2) + ' €' : '';
    });
}

document.getElementById('orcIva')?.addEventListener('input', actualizarTotaisOrc);

// ── Guardar ─────────────────────────────────────────────────
async function guardarOrcamento(estado = 'rascunho') {
    const msg = document.getElementById('orcMsg');
    const clienteNome = document.getElementById('orcClienteNome').value.trim();
    if (!clienteNome) { msg.textContent = 'O nome do cliente é obrigatório.'; msg.style.color='var(--color-err)'; return; }

    msg.textContent = 'A guardar...'; msg.style.color = '';

    // Calcular totais
    const ivaP = taxaIvaOrc(document.getElementById('orcIva').value);
    const { maoObra, materiais, outros, semIva, iva: totalI, comIva } = orcTotais(orcLerLinhas(), ivaP);

    // Editar um orçamento já decidido (aceite, não aceite, cancelado) não lhe
    // muda o estado: antes, "Guardar" punha um aceite em rascunho e os
    // serviços da obra ficavam lá sem orçamento aceite por trás.
    const estadoActual = _orcEditId ? _orcamentos.find(x => x.id === _orcEditId)?.estado : null;
    if (['aceite', 'recusado', 'cancelado'].includes(estadoActual)) estado = estadoActual;

    const payload = {
        estado,
        cliente_nome:    clienteNome,
        cliente_nif:     document.getElementById('orcClienteNif').value.trim()||null,
        cliente_morada:  document.getElementById('orcClienteMorada').value.trim()||null,
        cliente_email:   document.getElementById('orcClienteEmail').value.trim()||null,
        cliente_tel:     document.getElementById('orcClienteTel').value.trim()||null,
        data:            document.getElementById('orcData').value||null,
        validade:        document.getElementById('orcValidade').value||null,
        taxa_iva:        ivaP,
        obra_id:         document.getElementById('orcObra').value||null,
        obra_descricao:  document.getElementById('orcObraDesc').value.trim()||null,
        prazo_obra:      document.getElementById('orcPrazo').value.trim()||null,
        condicoes_pag:   document.getElementById('orcCondicoes').value.trim()||null,
        notas:           document.getElementById('orcNotas').value.trim()||null,
        subtotal_mao_obra:  maoObra,
        subtotal_materiais: materiais,
        subtotal_outros:    outros,
        total_sem_iva:   semIva,
        total_iva:       totalI,
        total_com_iva:   comIva,
        updated_at:      new Date().toISOString(),
    };

    let orcId = _orcEditId;

    if (orcId) {
        const { error } = await SB.from('orcamentos').update(payload).eq('id', orcId);
        if (error) { msg.textContent = (console.error(error), "Não foi possível concluir."); msg.style.color='var(--color-err)'; return; }
    } else {
        // Gerar número
        const { data: numData } = await SB.rpc('gerar_numero_orcamento');
        payload.numero = numData || ('ORC-' + Date.now());
        const { data: novo, error } = await SB.from('orcamentos').insert(payload).select('id').single();
        if (error) { msg.textContent = (console.error(error), "Não foi possível concluir."); msg.style.color='var(--color-err)'; return; }
        orcId = novo.id;
        _orcEditId = orcId;
        document.getElementById('orcNumero').value = payload.numero;
    }

    // Guardar categorias e linhas
    // Apagar categorias existentes e reinserir
    if (_orcEditId) {
        const { error: delErr } = await SB.from('orcamento_categorias').delete().eq('orcamento_id', orcId);
        if (delErr) { msg.textContent = (console.error(delErr), "Não foi possível concluir: as linhas ficaram como estavam."); msg.style.color='var(--color-err)'; return; }
    }
    let linhasFalharam = false;   // categoria ou linhas que a base recusou: não dizer «guardado»

    const cats = document.querySelectorAll('.orc-categoria');
    for (let i = 0; i < cats.length; i++) {
        const cat = cats[i];
        const nomeInput = cat.querySelector('input[data-cid]');
        const nomeCat = nomeInput?.value.trim() || 'Categoria';

        const { data: catData, error: catErr } = await SB.from('orcamento_categorias')
            .insert({ orcamento_id: orcId, nome: nomeCat, ordem: i })
            .select('id').single();
        if (catErr) { console.error(catErr); linhasFalharam = true; continue; }
        const catId = catData.id;

        const linhas = cat.querySelectorAll('.orc-linha');
        const linhasPayload = [];
        for (let j = 0; j < linhas.length; j++) {
            const l = linhas[j];
            const desc = l.querySelector('[data-field="descricao"]')?.value.trim();
            const qtd  = parseFloat(l.querySelector('[data-field="quantidade"]')?.value)||0;   // como nos totais: vazio não vira 1
            const pu   = parseFloat(l.querySelector('[data-field="preco_unitario"]')?.value)||0;
            const nPes = orcNPessoas(l.querySelector('[data-field="n_pessoas"]')?.value);
            if (!desc) continue;
            linhasPayload.push({
                orcamento_id: orcId, categoria_id: catId,
                tipo: l.dataset.tipo, descricao: desc,
                unidade: l.querySelector('[data-field="unidade"]')?.value || 'un',
                n_pessoas: nPes,
                quantidade: qtd, preco_unitario: pu, ordem: j
            });
        }
        if (linhasPayload.length) {
            const { error: linErr } = await SB.from('orcamento_linhas').insert(linhasPayload);
            if (linErr) { console.error(linErr); linhasFalharam = true; }
        }
    }

    if (linhasFalharam) { msg.textContent = 'Atenção: algumas linhas não ficaram guardadas. Guarda outra vez antes de sair.'; msg.style.color='var(--color-err)'; }
    else { msg.textContent = '✓ Orçamento guardado'; msg.style.color='var(--color-ok)'; }
    await carregarOrcamentos();
    // Não fechar — o utilizador permanece no orçamento para continuar a editar
    // Actualizar número se foi criado agora
    if (!_orcEditId && orcId) _orcEditId = orcId;
}

// ── Duplicar ────────────────────────────────────────────────
async function duplicarOrcamento(id) {
    if (!confirm('Duplicar este orçamento?')) return;
    const [orcRes, catRes] = await Promise.all([
        SB.from('orcamentos').select('*').eq('id', id).single(),
        SB.from('orcamento_categorias').select('*, orcamento_linhas(*)').eq('orcamento_id', id).order('ordem'),
    ]);
    const o = orcRes.data;
    if (!o) return;

    const { data: numData } = await SB.rpc('gerar_numero_orcamento');
    const novoPayload = { ...o, id: undefined, numero: numData, estado:'rascunho', duplicado_de: id, created_at: undefined, updated_at: undefined };
    const { data: novo } = await SB.from('orcamentos').insert(novoPayload).select('id').single();
    if (!novo) return;

    for (const cat of (catRes.data || [])) {
        const { data: newCat } = await SB.from('orcamento_categorias')
            .insert({ orcamento_id: novo.id, nome: cat.nome, ordem: cat.ordem }).select('id').single();
        if (!newCat) continue;
        const linhas = (cat.orcamento_linhas || []).map(l => ({
            orcamento_id: novo.id, categoria_id: newCat.id,
            tipo: l.tipo, descricao: l.descricao, unidade: l.unidade,
            quantidade: l.quantidade, preco_unitario: l.preco_unitario, ordem: l.ordem
        }));
        if (linhas.length) await SB.from('orcamento_linhas').insert(linhas);
    }

    await carregarOrcamentos();
}

// ── Apagar ──────────────────────────────────────────────────
async function apagarOrcamento(id, numero) {
    if (!confirm(`Apagar o orçamento ${numero}? Esta acção não pode ser revertida.`)) return;
    await SB.from('orcamentos').delete().eq('id', id);
    await carregarOrcamentos();
}

// ── Exportar PDF ────────────────────────────────────────────
// O HTML deste PDF leva dados da base de dados. São escritos por quem já é
// administrador, pelo que não há caminho de terceiro até aqui — mas o PDF
// abre numa janela da mesma origem, e um nome de cliente com marcação lá
// dentro corria no contexto do painel. Escapa-se por igual.
async function exportarPDFOrcamento(id) {
    // A janela abre já, dentro do toque (o Safari do iPhone bloqueia-a se
    // abrir depois de ir à base de dados); o orçamento escreve-se lá a seguir
    const win = window.open('', '_blank');
    if (!win) {
        alert('Não foi possível abrir o PDF. Permite janelas de pop-up para este site e tenta novamente.');
        return;
    }
    win.document.write('<p style="font:15px system-ui,sans-serif;padding:24px;opacity:.6">A preparar o orçamento…</p>');
    // Buscar todos os dados
    const [orcRes, catRes] = await Promise.all([
        SB.from('orcamentos').select('*, obras(nome)').eq('id', id).single(),
        SB.from('orcamento_categorias').select('*, orcamento_linhas(*)').eq('orcamento_id', id).order('ordem'),
    ]);
    const o   = orcRes.data;
    const cats = (catRes.data || []).map(c => ({
        ...c,
        linhas: (c.orcamento_linhas || []).sort((a,b) => a.ordem-b.ordem)
    }));

    if (!o) { win.close(); return; }

    const fmt  = v => Number(v||0).toFixed(2);
    const ivaP = taxaIvaOrc(o.taxa_iva);


    // Gerar HTML do PDF
    let tabelaHTML = '';
    cats.forEach(cat => {
        if (!cat.linhas.length) return;
        tabelaHTML += `
            <tr class="cat-header">
                <td colspan="6">${esc(cat.nome.toUpperCase())}</td>
            </tr>`;
        cat.linhas.forEach(l => {
            const nPes  = l.tipo==='mao_obra' ? (Number(l.n_pessoas)||1) : 1;
            const total = Number(l.quantidade) * Number(l.preco_unitario) * nPes;
            const tipoLabel = { mao_obra:'M.O.', material:'Mat.', outro:'Outro' }[l.tipo] || '';
            const descExtra = (l.tipo==='mao_obra' && nPes>1) ? ` <span style="opacity:.55">(${nPes} pessoas × ${Number(l.quantidade).toFixed(1)}h)</span>` : '';
            tabelaHTML += `
            <tr>
                <td class="tipo-badge tipo-${esc(l.tipo)}">${esc(tipoLabel)}</td>
                <td>${esc(l.descricao)}${descExtra}</td>
                <td class="num">${esc(l.unidade||'vg')}</td>
                <td class="num">${Number(l.quantidade).toFixed(2)}</td>
                <td class="num">${fmt(l.preco_unitario)} €</td>
                <td class="num">${fmt(total)} €</td>
            </tr>`;
        });
    });

    // Totais pela mesma conta do editor (linha a linha ao cêntimo): o PDF não pode diferir do guardado
    const { maoObra: pdfMaoObra, materiais: pdfMateriais, outros: pdfOutros, semIva: pdfSemIva, iva: pdfIva, comIva: pdfComIva } =
        orcTotais(cats.flatMap(c => c.linhas.map(l => ({ tipo: l.tipo, qtd: Number(l.quantidade), preco: Number(l.preco_unitario), n: orcNPessoas(l.n_pessoas) }))), ivaP);

    const htmlContent = `<!DOCTYPE html>
<html lang="pt">
<head>
<meta charset="utf-8">
<title>Orçamento ${esc(o.numero)}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@300;400;500;600&family=Inter:wght@300;400;500;600&display=swap');
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:'Inter',sans-serif; font-size:11px; color:#222; background:#fff; padding:28px 32px; }

  /* Header */
  .header { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:28px; padding-bottom:20px; border-bottom:2px solid #b58863; }
  .logo-area { }
  .empresa-nome { font-family:'Oswald',sans-serif; font-size:22px; font-weight:500; letter-spacing:2px; text-transform:uppercase; color:#1a1a1a; }
  .empresa-sub  { font-size:10px; color:#888; letter-spacing:1px; text-transform:uppercase; margin-top:2px; }
  .orc-info { text-align:right; }
  .orc-numero { font-family:'Oswald',sans-serif; font-size:20px; font-weight:600; color:#b58863; letter-spacing:1px; }
  .orc-estado { display:inline-block; padding:2px 10px; border-radius:4px; font-size:10px; font-weight:600; letter-spacing:1px; text-transform:uppercase; margin-top:4px; background:rgba(181,136,99,.15); color:#9a7150; }
  .orc-datas  { font-size:10px; color:#888; margin-top:6px; line-height:1.6; }

  /* Cliente + Obra */
  .info-grid { display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:24px; }
  .info-box  { background:#f4f1ec; border-radius:6px; padding:12px 16px; }
  .info-box h3 { font-family:'Oswald',sans-serif; font-size:10px; letter-spacing:1.5px; text-transform:uppercase; color:#9a7150; margin-bottom:8px; }
  .info-box p  { font-size:11px; line-height:1.7; color:#333; }
  .info-box .destaque { font-weight:600; font-size:12px; color:#1a1a1a; }

  /* Tabela de trabalhos */
  .tabela-titulo { font-family:'Oswald',sans-serif; font-size:11px; letter-spacing:1.5px; text-transform:uppercase; color:#888; margin-bottom:8px; }
  table { width:100%; border-collapse:collapse; margin-bottom:20px; }
  thead th { font-family:'Oswald',sans-serif; font-size:10px; letter-spacing:1px; text-transform:uppercase; background:#b58863; color:#ffffff; padding:7px 10px; text-align:left; }
  thead th.num { text-align:right; }
  .cat-header td { font-family:'Oswald',sans-serif; font-size:11px; font-weight:500; letter-spacing:.8px; background:#f5f2ed; color:#9a7150; padding:6px 10px; border-bottom:1px solid rgba(0,0,0,.06); }
  tbody tr td { padding:5px 10px; border-bottom:1px solid rgba(0,0,0,.05); font-size:11px; vertical-align:middle; }
  tbody tr:last-child td { border-bottom:none; }
  .num { text-align:right; }
  .tipo-badge { font-size:9px; font-weight:600; letter-spacing:.5px; text-transform:uppercase; padding:1px 5px; border-radius:3px; white-space:nowrap; }
  .tipo-mao_obra  { background:rgba(79,122,99,.12);  color:#4f7a63; }
  .tipo-material  { background:rgba(74,144,226,.12); color:#2a5eb0; }
  .tipo-outro     { background:rgba(181,136,99,.15); color:#9a7150; }

  /* Totais */
  .totais-wrap { display:grid; grid-template-columns:1fr 280px; gap:20px; margin-bottom:24px; }
  .condicoes { background:#f4f1ec; border-radius:6px; padding:14px 16px; }
  .condicoes h3 { font-family:'Oswald',sans-serif; font-size:10px; letter-spacing:1.5px; text-transform:uppercase; color:#9a7150; margin-bottom:8px; }
  .condicoes p { font-size:11px; line-height:1.7; color:#333; margin-bottom:6px; }
  .totais-box { }
  .totais-linha { display:flex; justify-content:space-between; padding:5px 0; border-bottom:1px solid rgba(0,0,0,.06); font-size:11px; }
  .totais-linha.final { border-bottom:none; border-top:2px solid #b58863; margin-top:4px; padding-top:8px; }
  .totais-linha.final .label { font-family:'Oswald',sans-serif; font-size:14px; font-weight:600; letter-spacing:.5px; }
  .totais-linha.final .valor { font-family:'Oswald',sans-serif; font-size:16px; font-weight:600; color:#9a7150; }
  .totais-linha .label { color:#555; }
  .totais-linha .valor { font-weight:600; }

  /* Assinatura */
  .assinatura-grid { display:grid; grid-template-columns:1fr 1fr; gap:40px; margin-top:32px; padding-top:20px; border-top:1px solid rgba(0,0,0,.1); }
  .assin-box h3 { font-family:'Oswald',sans-serif; font-size:10px; letter-spacing:1.5px; text-transform:uppercase; color:#888; margin-bottom:16px; }
  .assin-linha { border-bottom:1px solid #999; height:36px; margin-bottom:6px; }
  .assin-legenda { font-size:9px; color:#aaa; }

  /* Footer */
  .footer { text-align:center; font-size:9px; color:#aaa; margin-top:24px; padding-top:12px; border-top:1px solid rgba(0,0,0,.06); }

  @media print { body { padding:12px 16px; } }
</style>
</head>
<body>

<!-- HEADER -->
<div class="header">
    <div class="logo-area">
        <div class="empresa-nome">Maia Solutions</div>
        <div class="empresa-sub">Construção Civil &amp; Remodelações</div>
    </div>
    <div class="orc-info">
        <div class="orc-numero">${esc(o.numero)}</div>
        <div class="orc-estado">${{rascunho:'Rascunho',enviado:'Enviado',aceite:'Aceite',recusado:'Recusado'}[o.estado]||o.estado}</div>
        <div class="orc-datas">
            Data: ${esc(o.data || '—')}<br>
            ${o.validade ? 'Válido até: ' + esc(o.validade) : ''}
        </div>
    </div>
</div>

<!-- CLIENTE + OBRA -->
<div class="info-grid">
    <div class="info-box">
        <h3>Cliente</h3>
        <p class="destaque">${esc(o.cliente_nome)}</p>
        ${o.cliente_nif    ? `<p>NIF: ${esc(o.cliente_nif)}</p>` : ''}
        ${o.cliente_morada ? `<p>${esc(o.cliente_morada)}</p>` : ''}
        ${o.cliente_email  ? `<p>${esc(o.cliente_email)}</p>` : ''}
        ${o.cliente_tel    ? `<p>${esc(o.cliente_tel)}</p>` : ''}
    </div>
    <div class="info-box">
        <h3>Obra / Trabalho</h3>
        <p class="destaque">${esc(o.obras?.nome || o.obra_descricao || '—')}</p>
        ${o.prazo_obra ? `<p>Prazo: ${esc(o.prazo_obra)}</p>` : ''}
    </div>
</div>

<!-- TABELA DE TRABALHOS -->
<div class="tabela-titulo">Discriminação dos Trabalhos</div>
<table>
    <thead>
        <tr>
            <th style="width:40px">Tipo</th>
            <th>Descrição</th>
            <th class="num" style="width:40px">Un</th>
            <th class="num" style="width:60px">Qtd</th>
            <th class="num" style="width:80px">Preço Un.</th>
            <th class="num" style="width:80px">Total</th>
        </tr>
    </thead>
    <tbody>${tabelaHTML}</tbody>
</table>

<!-- TOTAIS + CONDIÇÕES -->
<div class="totais-wrap">
    <div class="condicoes">
        ${o.condicoes_pag ? `<h3>Condições de Pagamento</h3><p>${esc(o.condicoes_pag)}</p>` : ''}
        ${o.notas ? `<h3 style="margin-top:10px">Notas</h3><p>${esc(o.notas)}</p>` : ''}
    </div>
    <div class="totais-box">
        <div class="totais-linha"><span class="label">Mão de Obra</span><span class="valor">${fmt(pdfMaoObra)} €</span></div>
        <div class="totais-linha"><span class="label">Materiais</span><span class="valor">${fmt(pdfMateriais)} €</span></div>
        ${pdfOutros>0 ? `<div class="totais-linha"><span class="label">Outros</span><span class="valor">${fmt(pdfOutros)} €</span></div>` : ''}
        <div class="totais-linha"><span class="label">Subtotal s/ IVA</span><span class="valor">${fmt(pdfSemIva)} €</span></div>
        <div class="totais-linha"><span class="label">IVA ${ivaP}%</span><span class="valor">${fmt(pdfIva)} €</span></div>
        <div class="totais-linha final"><span class="label">Total</span><span class="valor">${fmt(pdfComIva)} €</span></div>
    </div>
</div>

<!-- ASSINATURAS -->
<div class="assinatura-grid">
    <div class="assin-box">
        <h3>Maia Solutions</h3>
        <div class="assin-linha"></div>
        <div class="assin-legenda">Assinatura e carimbo</div>
    </div>
    <div class="assin-box">
        <h3>Cliente — ${esc(o.cliente_nome)}</h3>
        <div class="assin-linha"></div>
        <div class="assin-legenda">Assinatura (aceite do orçamento)</div>
    </div>
</div>

<div class="footer">
    Maia Solutions — Construção Civil &amp; Remodelações · ${esc(o.numero)} · ${esc(o.data || '')}
</div>

<div class="barra-imprimir"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
<style>
  .barra-imprimir { position: fixed; top: 12px; right: 12px; }
  .barra-imprimir button { font: 600 14px system-ui, sans-serif; padding: 8px 14px; border-radius: 8px; border: 0; background: #1C2B3A; color: #fff; cursor: pointer; }
  @media print { .barra-imprimir { display: none; } }
</style>
</body>
</html>`;

    win.document.open();
    win.document.write(htmlContent);
    win.document.close();
}


// =======================================================
// CONFIG TAB
// =======================================================

// =======================================================
// GERAR QR — inicializar select de obras
// =======================================================

function gerarQrTab() {
    const sel = document.getElementById("selectObraQrTab");
    const obraId = sel?.value;
    const obraNome = sel?.options[sel.selectedIndex]?.text || "";
    const output = document.getElementById("qrTabOutput");
    const btnImprimir = document.getElementById("btnImprimirQrTab");
    if (!obraId || !output) return;

    output.innerHTML = "";
    const canvas = document.createElement("canvas");
    canvas.id = "qrTabCanvas";
    canvas.style.cssText = "border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.3)";
    output.appendChild(canvas);

    const label = document.createElement("div");
    label.style.cssText = "font-size:14px;font-weight:600;opacity:.8;margin-top:8px";
    label.textContent = obraNome;
    output.appendChild(label);

    try {
        new QRious({
            element: canvas,
            value: obraId,
            size: 200,
            background: "#ffffff",
            foreground: "#1a1a1a",
            padding: 10
        });
        if (btnImprimir) btnImprimir.disabled = false;
    } catch(e) {
        output.innerHTML = '<div style="color:#e09486;font-size:13px">Erro ao gerar QR. Tenta o gerador avançado.</div>';
    }
}

function imprimirQrTab() {
    const canvas = document.getElementById("qrTabCanvas");
    const sel = document.getElementById("selectObraQrTab");
    if (!canvas || !sel) return;
    const nome = sel.options[sel.selectedIndex]?.text || "QR";
    const win = window.open("", "_blank");
    win.document.write(`<html><head><title>QR — ${nome}</title>
        <style>body{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;gap:16px}
        h2{font-size:18px;font-weight:600}@media print{button{display:none}}</style></head>
        <body><h2>${nome}</h2><img src="${canvas.toDataURL()}" style="width:250px;height:250px">
        <button onclick="window.print()">🖨️ Imprimir</button></body></html>`);
    win.document.close();
}

async function initGerarQr() {
    // Preencher select de obras no tab gerar QR (se existir)
    const sel = document.getElementById("selectObraQrTab");
    if (!sel || sel.dataset.loaded) return;
    const { data } = await SB.from("obras").select("id,nome,codigo").eq("estado","ativa").order("nome");
    sel.innerHTML = '<option value="">— Seleccionar obra —</option>' +
        (data||[]).map(o => `<option value="${o.id}" data-codigo="${o.codigo||''}">${o.codigo ? o.codigo+' — ' : ''}${o.nome}</option>`).join("");
    sel.dataset.loaded = "1";
}




// =======================================================


// =======================================================
// DRE — DEMONSTRAÇÃO DE RESULTADOS
// =======================================================
// Recibos de vencimento e pagamentos marcados nos Ordenados: o custo desses
// salários já entra pela mão de obra (horas × custo/dia), por isso não se
// somam outra vez (ePagamentoOrdenado, em rh.js)
const eReciboVencimento = ePagamentoOrdenado;

// DRE de uma obra: tem de dar o mesmo Custo real do painel (custosDasObras),
// com o material do armazém, e a lista por categoria não leva os ordenados
function custosDreObra(c, movs) {
    return {
        custosFat: movs.filter(m => m.tipo === "saida" && !eReciboVencimento(m)),
        totalCus: c.matFat + c.moFat + c.matStock,
        ajusteObras: (c.moEntrou + c.matEntrou) - (c.moSaiu + c.matSaiu),
    };
}

let _pedidoDRE = 0;
async function carregarDRE() {
    const periodo = document.getElementById("drePeriodo")?.value || "ano";
    const obraId  = document.getElementById("dreObra")?.value || "";
    const hoje = new Date(), ano = hoje.getFullYear(), mesAct = hoje.getMonth() + 1;
    let inicio, fim;
    if (periodo === "mes") {
        inicio = `${ano}-${String(mesAct).padStart(2,"0")}-01`;
        fim    = ultimoDiaMes(ano, mesAct);
    } else if (periodo === "trimestre") {
        const tri = Math.floor((mesAct - 1) / 3);
        inicio = `${ano}-${String(tri*3+1).padStart(2,"0")}-01`;
        fim    = ultimoDiaMes(ano, tri*3+3);
    } else if (periodo === "ano") {
        inicio = `${ano}-01-01`;
        fim    = `${ano}-12-31`;
    } else { inicio = "2000-01-01"; fim = "2099-12-31"; }

    const pedido = ++_pedidoDRE;
    const montar = () => {
        let q = SB.from("movimentos_financeiros")
            .select("id, tipo, valor_base, valor_total, referencia, fonte, data_documento, categoria_id, categorias_financeiras(nome), estado_pagamento, fornecedores(nome)")
            .eq("ativo", true).gte("data_documento", inicio).lte("data_documento", fim);
        if (obraId) q = q.eq("obra_id", obraId);
        return q.order("data_documento").order("id");
    };
    let movRes, regRes, custos;
    try { [movRes, regRes, custos] = await Promise.all([
        lerTudo(montar),
        obraId ? Promise.resolve({ data: [] }) : lerTudo(() => SB.from("registos_admin")
            .select("horas, data, funcionarios(nome, valor_dia, salario_mensal)")
            .eq("tipo", "presenca").gte("data", inicio).lte("data", fim).order("data").order("id")),
        obraId ? custosDasObras([obraId], { inicio, fim }) : Promise.resolve(null),
    ]);
        const falhou = movRes.error || regRes.error;
        if (falhou) throw new Error("Não foi possível ler os dados do DRE (" + falhou.message + "). Atualiza a página.");
    } catch (e) {
        if (pedido !== _pedidoDRE) return;
        console.error(e);
        ["dreReceitas", "dreCustos", "dreResultado", "dreMargem"].forEach(id => document.getElementById(id).textContent = "–");
        document.getElementById("dreDetalheCustos").innerHTML = `<p style="color:#e09486;font-size:13px">${esc(e.message)}</p>`;
        document.getElementById("dreDetalheReceitas").innerHTML = "";
        return;
    }
    if (pedido !== _pedidoDRE) return;   // entretanto mudou o período
    const data = movRes.data;

    const dPt = d => d ? d.split("-").reverse().join("/") : "";
    const it  = l => l.map(m => ({ t: `${dPt(m.data_documento)} ${m.fornecedores?.nome || m.referencia || "—"}`, v: semIva(m) }));
    const receitas = data.filter(m => m.tipo === "entrada");
    const recibos  = data.filter(m => m.tipo === "saida" && eReciboVencimento(m));
    const totalRec = receitas.reduce((s,m) => s + semIva(m), 0);

    // Custos: com uma obra escolhida, o mesmo Custo real do painel da obra
    // (no período); com todas, todas as faturas mais a mão de obra estimada
    let custosFat, totalCus, custoMO, linhasCusto, ajusteObras = 0;
    if (obraId) {
        const c = custos[String(obraId)];
        ({ custosFat, totalCus, ajusteObras } = custosDreObra(c, data));
        custoMO     = c.moHoras;
        linhasCusto = linhasContasCusto(c);
    } else {
        custosFat = data.filter(m => m.tipo === "saida" && !eReciboVencimento(m));
        totalCus  = custosFat.reduce((s,m) => s + semIva(m), 0);
        const regs = regRes.data || [];
        custoMO   = regs.reduce((s,r) => s + custoHoras(r.funcionarios, r.horas), 0);
        const horas = regs.reduce((s,r) => s + Number(r.horas||0), 0);
        linhasCusto = [
            { t: `Faturas e despesas (${custosFat.length})`, v: totalCus, itens: it(custosFat) },
            { t: `Mão de obra: ${horas.toLocaleString("pt-PT")} h do Registo diário × custo/dia ÷ 8`, v: custoMO,
              itens: regs.map(r => ({ t: `${dPt(r.data)} ${r.funcionarios?.nome || ""}: ${Number(r.horas||0)} h × ${custoDiaFunc(r.funcionarios).toFixed(2)} €/dia ÷ 8`, v: custoHoras(r.funcionarios, r.horas) })) },
            ...(recibos.length ? [{ t: `Ordenados pagos (${recibos.length}): recibos e pagamentos dos Ordenados, não somados: já estão na mão de obra`, v: recibos.reduce((s,m) => s + semIva(m), 0), itens: it(recibos), info: true }] : []),
            { t: "Custos", v: totalCus + custoMO, total: true },
        ];
    }

    const custoTotal = totalCus + custoMO + ajusteObras;
    const resultado  = totalRec - custoTotal;
    const margem     = totalRec > 0 ? (resultado / totalRec * 100) : 0;

    document.getElementById("dreReceitas").textContent = totalRec.toFixed(2) + " €";
    document.getElementById("dreCustos").textContent   = custoTotal.toFixed(2) + " €";
    document.getElementById("dreCustos").title         = "";
    const resEl = document.getElementById("dreResultado");
    resEl.textContent = resultado.toFixed(2) + " €";
    resEl.style.color = resultado >= 0 ? "#8fbfa0" : "#e09486";
    document.getElementById("dreMargem").textContent = margem.toFixed(1) + "%";

    const NOTA_DRE = `Período de ${dPt(inicio)} a ${dPt(fim)}${obraId ? ", só esta obra" : ", todas as obras e a empresa"}. Tudo sem IVA.`;
    porContas("dreReceitasContas", "Receitas sem IVA", [...it(receitas), { t: `Total (${receitas.length} entradas)`, v: totalRec, total: true }],
        NOTA_DRE + " Soma das entradas pela data do documento, recebidas ou não.");
    porContas("dreCustosContas", "Custos sem IVA", linhasCusto,
        NOTA_DRE + " A mão de obra é horas × custo/dia ÷ 8: quem tem salário custa 14 meses mais a TSU (23,75 %) a dividir por 220 dias úteis; os temporários custam o valor/dia combinado.");
    porContas("dreResultadoContas", "Resultado", [{ t: "Receitas", v: totalRec }, { t: "− Custos", v: -custoTotal }, { t: "Resultado", v: resultado, total: true }], NOTA_DRE);
    porContas("dreMargemContas", "Margem", [{ t: "Resultado", v: resultado }, { t: "÷ Receitas", v: totalRec }, { t: "Margem", v: margem.toFixed(1) + " %", total: true }],
        NOTA_DRE + " Sem receitas no período, a margem fica 0 %.");

    const recByCat = {};
    receitas.forEach(m => { const c = m.categorias_financeiras?.nome || "Sem categoria"; recByCat[c] = (recByCat[c]||0) + semIva(m); });
    document.getElementById("dreDetalheReceitas").innerHTML = Object.entries(recByCat).sort((a,b)=>b[1]-a[1]).map(([cat,val]) =>
        `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:13px">
            <span style="opacity:.8">${esc(cat)}</span><span style="color:#8fbfa0;font-weight:600">${val.toFixed(2)} €</span></div>`
    ).join("") || "<p style='opacity:.4;font-size:13px'>Sem receitas no período</p>";

    const cusByCat = {};
    custosFat.forEach(m => { const c = m.categorias_financeiras?.nome || "Sem categoria"; cusByCat[c] = (cusByCat[c]||0) + semIva(m); });
    if (custoMO > 0) cusByCat["Mão de obra (Registo diário)"] = custoMO;
    if (obraId && Math.abs(custos[String(obraId)].matStock) > 0.005) cusByCat["Material do armazém"] = custos[String(obraId)].matStock;
    if (Math.abs(ajusteObras) > 0.005) cusByCat[ajusteObras > 0 ? "Ligado a serviços desta obra, lançado noutra" : "Lançado aqui, ligado a outra obra"] = ajusteObras;
    document.getElementById("dreDetalheCustos").innerHTML = Object.entries(cusByCat).sort((a,b)=>b[1]-a[1]).map(([cat,val]) =>
        `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:13px">
            <span style="opacity:.8">${esc(cat)}</span><span style="color:#e09486;font-weight:600">${val.toFixed(2)} €</span></div>`
    ).join("") || "<p style='opacity:.4;font-size:13px'>Sem custos no período</p>";

    desenharCurvaABC(custosFat, custoMO);

    // Lista de obras do filtro (todas: o DRE serve também para obras acabadas)
    const dreObraEl = document.getElementById("dreObra");
    if (dreObraEl && dreObraEl.options.length <= 1) {
        const { data: obras } = await SB.from("obras").select("id, nome, estado").order("nome");
        (obras||[]).forEach(o => { const opt = document.createElement("option"); opt.value=o.id; opt.textContent=o.nome + (o.estado === "concluida" ? " (concluída)" : ""); dreObraEl.appendChild(opt); });
    }
}

// Curva ABC dos custos do período: os poucos fornecedores (e a mão de obra
// da equipa) que levam a maior parte do dinheiro. A = até 80% do custo
// acumulado, B = até 95%, C = o resto. Serve para saber onde negociar.
function desenharCurvaABC(custos, custoMO) {
    const el = document.getElementById("dreAbc");
    if (!el) return;
    const por = {};
    custos.forEach(m => {
        const nome = m.fornecedores?.nome || "Sem fornecedor";
        por[nome] = (por[nome] || 0) + semIva(m);
    });
    if (custoMO > 0) por["Mão de obra da equipa"] = custoMO;
    const itens = Object.entries(por).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const total = itens.reduce((s, [, v]) => s + v, 0);
    if (!total) { el.innerHTML = "<p style='opacity:.4;font-size:13px'>Sem custos no período</p>"; return; }

    let acum = 0;
    const linhas = itens.map(([nome, v]) => {
        const antes = acum / total;
        acum += v;
        // A classe decide-se pelo ponto onde o item começa: o primeiro é sempre A
        const classe = antes < 0.8 ? "A" : antes < 0.95 ? "B" : "C";
        return { nome, v, pct: v / total * 100, acum: acum / total * 100, classe };
    });
    const cor = { A: "#e09486", B: "#e0b07a", C: "rgba(255,255,255,.45)" };
    const resumo = ["A", "B", "C"].map(c => {
        const l = linhas.filter(x => x.classe === c);
        return l.length ? `<span style="color:${cor[c]}"><b>${c}</b>: ${l.length} · ${Math.round(l.reduce((s, x) => s + x.pct, 0))}% do custo</span>` : "";
    }).filter(Boolean).join(" &nbsp; ");
    const linhaHtml = x => `<div style="display:grid;grid-template-columns:22px 1fr auto 46px;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:13px">
        <span style="font-weight:600;color:${cor[x.classe]}">${x.classe}</span>
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(x.nome)}">${esc(x.nome)}</span>
        <span style="font-weight:600;white-space:nowrap">${x.v.toFixed(2)} €</span>
        <span style="opacity:.55;text-align:right">${x.pct.toFixed(0)}%</span>
    </div>`;
    const ab = linhas.filter(x => x.classe !== "C"), c = linhas.filter(x => x.classe === "C");
    el.innerHTML = `<div style="font-size:12px;margin-bottom:8px">${resumo}</div>
        ${ab.map(linhaHtml).join("")}
        ${c.length ? `<details style="margin-top:6px"><summary style="cursor:pointer;font-size:12px;opacity:.6">Classe C: mais ${c.length} com ${c.reduce((s, x) => s + x.v, 0).toFixed(2)} €</summary>${c.map(linhaHtml).join("")}</details>` : ""}`;
}

// =======================================================
// NOTIFICAÇÕES — Alertas de pagamentos em atraso + stock baixo
// =======================================================
async function carregarNotificacoes() {
    const hoje = new Date().toISOString().split("T")[0];

    const [atrasadosRes, stockRes, respostasRes] = await Promise.all([
        SB.from("movimentos_financeiros")
            .select("id, tipo, valor_total, data_documento, fornecedores(nome), obras(nome), observacoes")
            .eq("estado_pagamento", "por_pagar")
            .eq("ativo", true)
            .lt("data_documento", hoje)
            .order("data_documento"),
        SB.from("artigos")
            .select("id, descricao, stock_minimo, stock_inicial")
            .not("stock_minimo", "is", null)
            .gt("stock_minimo", 0),
        SB.from("orcamento_respostas")
            .select("id, resposta, created_at, orcamentos(numero, cliente_nome)")
            .is("tratada_em", null)
            .order("created_at"),
    ]);

    const atrasados = atrasadosRes.data || [];
    const artigos   = stockRes.data    || [];
    const respostas = respostasRes.data || [];

    // Calcular stock actual para artigos com mínimo
    let stockAlertas = [];
    if (artigos.length > 0) {
        const { data: movs } = await SB.from("movimentos_stock")
            .select("artigo_id, tipo_movimento, quantidade")
            .in("artigo_id", artigos.map(a => a.id));
        const stockPor = {};
        (movs || []).forEach(m => {
            if (!stockPor[m.artigo_id]) stockPor[m.artigo_id] = 0;
            if (m.tipo_movimento === "entrada" || m.tipo_movimento === "ajuste_entrada")
                stockPor[m.artigo_id] += Number(m.quantidade);
            else stockPor[m.artigo_id] -= Number(m.quantidade);
        });
        stockAlertas = artigos.filter(a => {
            const actual = (a.stock_inicial || 0) + (stockPor[a.id] || 0);
            return actual < (a.stock_minimo || 0);
        });
    }

    // Recursos humanos: validades, dias sem registo, ausências (rh.js)
    const rh = await rhAlertas().catch(e => { console.error("rhAlertas:", e); return { total: 0, html: "" }; });

    // Problemas da obra publicados pela equipa, ainda em aberto
    const { data: probsObra } = await SB.from("obra_publicacoes")
        .select("id, texto, urgente, obras(nome), funcionarios(nome)").eq("estado", "aberto")
        .order("urgente", { ascending: false }).order("created_at");
    const problemas = probsObra || [];   // sem o SQL novo vem vazio

    const total = atrasados.length + stockAlertas.length + respostas.length + rh.total + problemas.length;
    const badge = document.getElementById("notifBadge");
    const painel = document.getElementById("notifPainel");
    if (!badge || !painel) return;

    if (total === 0) {
        badge.style.display = "none";
        painel.innerHTML = linhaAvisosSino() + `<div style="padding:20px;text-align:center;opacity:.5;font-size:13px">Sem alertas 👍</div>`;
        return;
    }

    badge.style.display = "flex";
    badge.textContent   = total > 9 ? "9+" : total;

    let html = rh.html;

    if (problemas.length > 0) {
        html += `<div style="padding:12px 16px;border-bottom:1px solid rgba(0,0,0,.08);font-size:11px;font-weight:600;opacity:.5;">
            ⚠️ ${problemas.length} Problema(s) da obra em aberto</div>`;
        problemas.forEach(p => {
            html += `<div style="padding:10px 16px;border-bottom:1px solid rgba(0,0,0,.06);cursor:pointer" onclick="abrirListaRapida('equipa')">
                <div style="font-size:13px;font-weight:500;color:var(--text-dark)">${p.urgente ? "🔴 " : ""}${esc(p.obras?.nome || "Obra")} · ${esc(p.funcionarios?.nome || "Equipa")}</div>
                <div style="font-size:11px;color:${p.urgente ? "var(--color-err)" : "var(--primary)"};margin-top:2px">${esc((p.texto || "").slice(0, 90))}</div>
            </div>`;
        });
    }

    if (respostas.length > 0) {
        html += `<div style="padding:12px 16px;border-bottom:1px solid rgba(0,0,0,.08);font-size:11px;font-weight:600;opacity:.5;">
            🧾 ${respostas.length} Resposta(s) de clientes a orçamentos</div>`;
        respostas.forEach(r => {
            html += `<div style="padding:10px 16px;border-bottom:1px solid rgba(0,0,0,.06);cursor:pointer" onclick="abrirOrcamentoPeloNumero(${esc(JSON.stringify(r.orcamentos?.numero || ""))})">
                <div style="font-size:13px;font-weight:500;color:var(--text-dark)">${esc(r.orcamentos?.cliente_nome || "Cliente")} · ${esc(r.orcamentos?.numero || "")}</div>
                <div style="font-size:11px;color:var(--primary);margin-top:2px">${r.resposta === "aceite" ? "Aceitou o orçamento: falta confirmares" : r.resposta === "recusa" ? "Recusou o orçamento" : "Pediu alterações"}</div>
            </div>`;
        });
    }

    if (atrasados.length > 0) {
        const totalAtr = atrasados.reduce((s,m) => s + Number(m.valor_total), 0);
        html += `<div style="padding:12px 16px;border-bottom:1px solid rgba(0,0,0,.08);font-size:11px;font-weight:600;opacity:.5;">
            💸 ${atrasados.length} Pagamento(s) em Atraso — ${totalAtr.toFixed(2)} €</div>`;
        atrasados.forEach(m => {
            const desc = m.fornecedores?.nome || m.observacoes || "—";
            const dias = Math.floor((new Date() - new Date(m.data_documento)) / 86400000);
            html += `<div style="padding:10px 16px;border-bottom:1px solid rgba(0,0,0,.06);display:flex;justify-content:space-between;align-items:center;cursor:pointer;transition:background .1s"
                onmouseenter="this.style.background='rgba(0,0,0,.04)'" onmouseleave="this.style.background=''"
                onclick="abrirListaRapida('porPagar')">
                <div>
                    <div style="font-size:13px;font-weight:500;color:var(--text-dark)">${esc(desc)}</div>
                    <div style="font-size:11px;color:var(--color-err);margin-top:2px">${esc(m.data_documento)} · ${dias} dia(s) atraso</div>
                </div>
                <div style="font-size:13px;font-weight:600;color:var(--color-err);white-space:nowrap;margin-left:12px">–${Number(m.valor_total).toFixed(2)} €</div>
            </div>`;
        });
    }

    if (stockAlertas.length > 0) {
        html += `<div style="padding:12px 16px;border-bottom:1px solid rgba(0,0,0,.08);font-size:11px;font-weight:600;opacity:.5;">
            📦 ${stockAlertas.length} Artigo(s) com Stock Baixo</div>`;
        stockAlertas.forEach(a => {
            html += `<div style="padding:10px 16px;border-bottom:1px solid rgba(0,0,0,.06);display:flex;justify-content:space-between;align-items:center;cursor:pointer"
                onclick="abrirListaRapida('stock')">
                <div style="font-size:13px;font-weight:500;color:var(--text-dark)">${esc(a.descricao)}</div>
                <div style="font-size:11px;color:var(--color-warn);white-space:nowrap;margin-left:12px">Abaixo do mínimo (${a.stock_minimo})</div>
            </div>`;
        });
    }

    // Adicionar alerta de funcionários sem registo hoje
    const hojeStr = new Date().toISOString().split("T")[0];
    const { data: funcAtivos }    = await SB.from("funcionarios").select("id, nome").eq("ativo", true);
    const { data: registosHoje }  = await SB.from("vw_registos_ponto").select("funcionario").eq("dia", hojeStr);
    const comRegisto = new Set((registosHoje||[]).map(r => r.funcionario));
    const semRegisto = (funcAtivos||[]).filter(f => !comRegisto.has(f.nome));

    if (semRegisto.length > 0) {
        html += `<div style="padding:12px 16px;border-bottom:1px solid rgba(0,0,0,.08);font-size:11px;font-weight:600;opacity:.5;">
            👷 ${semRegisto.length} Colaborador(es) Sem Registo Hoje</div>`;
        semRegisto.forEach(f => {
            html += `<div style="padding:8px 16px;border-bottom:1px solid rgba(0,0,0,.06);font-size:13px;color:var(--text-dark);opacity:.7">${esc(f.nome)}</div>`;
        });
        badge.style.display = "flex";
        badge.textContent = Math.min(parseInt(badge.textContent||0) + semRegisto.length, 99);
    }

    painel.innerHTML = linhaAvisosSino() + html;
}

// Atalho no topo do sino para ativar/gerir os avisos no telemóvel (push.js)
function linhaAvisosSino() {
    if (typeof abrirAvisosTelemovel !== "function") return "";
    return `<div style="padding:10px 16px;border-bottom:1px solid rgba(0,0,0,.08);font-size:13px;font-weight:600;color:var(--text-dark);cursor:pointer"
                onclick="abrirAvisosTelemovel()">📲 Avisos no telemóvel ›</div>`;
}

function toggleNotificacoes() {
    const painel = document.getElementById("notifPainel");
    if (!painel) return;
    const visivel = painel.style.display !== "none" && painel.style.display !== "";
    painel.style.display = visivel ? "none" : "block";
}

// Fechar painéis ao clicar fora
document.addEventListener("click", e => {
    for (const [wrapId, painelId] of [["notifWrap", "notifPainel"], ["assistWrap", "assistPainel"]]) {
        const wrap = document.getElementById(wrapId);
        if (wrap && !wrap.contains(e.target)) {
            const painel = document.getElementById(painelId);
            if (painel) painel.style.display = "none";
        }
    }
});

// =======================================================
// BOTÃO DO ASSISTENTE (ao lado do sino)
// Atalhos para o que o assistente sabe fazer. Ler fatura faz-se aqui
// mesmo; o resto abre a página do assistente já no sítio certo.
// =======================================================
const ATALHOS_ASSISTENTE = [
    { id: "fatura",   ic: "📷", nome: "Ler documento" },
    { id: "material", ic: "🛒", nome: "Pedir material" },
    { id: "pedidos",  ic: "✅", nome: "Pedidos por validar" },
    { id: "nota",     ic: "📝", nome: "Contar como está uma obra" },
    { id: "plano",    ic: "🗓", nome: "Planear uma obra" },
    { id: "pergunta", ic: "❓", nome: "Perguntar" },
    { id: "obras",    ic: "🏗", nome: "O que sei de cada obra" },
];

function toggleAssistente() {
    const painel = document.getElementById("assistPainel");
    if (!painel) return;
    if (painel.style.display === "block") { painel.style.display = "none"; return; }

    painel.innerHTML = `
        <a class="assist-item assist-abrir" href="assistente.html">
            <span>✨</span><span>Falar com o assistente</span>
        </a>` +
        ATALHOS_ASSISTENTE.map(a => `
        <button class="assist-item" onclick="usarAtalhoAssistente('${a.id}')">
            <span>${a.ic}</span><span>${esc(a.nome)}</span>
        </button>`).join("");
    painel.style.display = "block";
}

function usarAtalhoAssistente(id) {
    document.getElementById("assistPainel").style.display = "none";
    if (id === "fatura") {
        location.hash = "#ler-fatura";
        tratarAccaoNoEndereco();
        return;
    }
    location.href = `assistente.html?f=${encodeURIComponent(id)}`;
}

// =======================================================
// autorizarTOC — versão definitiva (usa Edge Function para obter URL)
// =======================================================


// =======================================================
// CONFIG — sub-tabs
// =======================================================

// =======================================================
// CONFIG
// =======================================================
function initConfig() {
    initBiblioteca();
}

// =======================================================
// BIBLIOTECA DE SERVIÇOS
// =======================================================
let _bibServicos = [];
let _bibMateriais = {};
let _bibArtigos = [];   // artigos do Stock com preço, para as composições de custo

async function initBiblioteca() {
    if (!_bibServicos.length) await lerBiblioteca();
    mostrarBiblioteca();
}

// Lê todos os serviços, activos e inactivos. O ecrã da biblioteca precisa
// dos inactivos (para os reactivar); o autocomplete do orçamento filtra
// pelos activos. Antes havia duas leituras para a mesma variável, e a do
// orçamento só trazia os activos: se corresse primeiro, a biblioteca
// abria sem os inactivos.
async function lerBiblioteca() {
    const [sRes, mRes, aRes] = await Promise.all([
        SB.from("biblioteca_servicos").select("*").order("categoria").order("ordem").order("nome"),
        SB.from("biblioteca_materiais").select("*").order("ordem"),
        SB.from("artigos").select("id, descricao, preco_atual").eq("ativo", true).order("descricao"),
    ]);
    _bibServicos = sRes.data || [];
    _bibArtigos = aRes.data || [];
    _bibMateriais = {};
    (mRes.data||[]).forEach(m => {
        if (!_bibMateriais[m.servico_id]) _bibMateriais[m.servico_id] = [];
        _bibMateriais[m.servico_id].push(m);
    });
}

async function carregarBiblioteca() {
    await lerBiblioteca();
    mostrarBiblioteca();
}

// Preenche o filtro de categorias e desenha a lista.
function mostrarBiblioteca() {
    const cats = [...new Set(_bibServicos.map(s => s.categoria))].sort();
    const sel  = document.getElementById("bibFiltroCategoria");
    if (sel) {
        const atual = sel.value;
        sel.innerHTML = '<option value="">— Todas —</option>' +
            cats.map(c => `<option value="${esc(c)}" ${c===atual?'selected':''}>${esc(c)}</option>`).join("");
    }
    renderBiblioteca();
}

// ── Composição de custo de um serviço (estrutura DDC, preços nossos) ──
// Por unidade do serviço:
//   mão de obra  = custo da equipa por dia ÷ rendimento (unidades por dia)
//   material     = Σ quantidade × (1 + perdas%) × preço (escrito à mão, ou o
//                  preço atual do artigo do Stock)
//   equipamento  = € por unidade
//   preço        = custo × margem
// Devolve também o que falta para a conta ficar completa.
function custoComposicao(s, mats) {
    const faltam = [];
    let mo = null;
    if (Number(s.custo_mo_dia) > 0 && Number(s.rendimento_mo) > 0) mo = Number(s.custo_mo_dia) / Number(s.rendimento_mo);
    else faltam.push(Number(s.rendimento_mo) > 0 ? "custo da equipa por dia" : "rendimento da mão de obra");
    let mat = 0;
    (mats || []).forEach(m => {
        const art = m.artigo_id ? _bibArtigos.find(a => a.id === m.artigo_id) : null;
        const preco = m.preco_manual != null && m.preco_manual !== "" ? Number(m.preco_manual) : Number(art?.preco_atual || 0);
        if (!(preco > 0)) { faltam.push("preço de " + m.descricao); return; }
        mat += Number(m.quantidade || 0) * (1 + Number(m.perdas_pct || 0) / 100) * preco;
    });
    const equip = Number(s.equipamento_unidade || 0);
    const custo = (mo || 0) + mat + equip;
    const margem = Number(s.margem) > 0 ? Number(s.margem) : 1.3;
    const r2 = v => Math.round(v * 100) / 100;
    return { mo: mo == null ? null : r2(mo), mat: r2(mat), equip: r2(equip), custo: r2(custo), preco: r2(custo * margem), margem, faltam };
}

function textoCustoComposicao(s, mats) {
    const c = custoComposicao(s, mats);
    const eur = v => Number(v || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
    if (!c.custo) return `<span style="color:#e0b07a">💶 sem preços: falta ${esc(c.faltam.slice(0, 2).join(", "))}${c.faltam.length > 2 ? "…" : ""}</span>`;
    return `💶 custo <b>${eur(c.custo)}</b>/${esc(s.unidade)} · preço <b>${eur(c.preco)}</b>/${esc(s.unidade)} (×${c.margem})`
        + (c.faltam.length ? ` <span style="color:#e0b07a">· incompleto: falta ${esc(c.faltam.slice(0, 2).join(", "))}${c.faltam.length > 2 ? "…" : ""}</span>` : "");
}

function renderBiblioteca() {
    const filtro = document.getElementById("bibFiltroCategoria")?.value || "";
    const lista  = filtro ? _bibServicos.filter(s => s.categoria === filtro) : _bibServicos;
    const porCat = {};
    lista.forEach(s => { if (!porCat[s.categoria]) porCat[s.categoria] = []; porCat[s.categoria].push(s); });
    const div = document.getElementById("bibLista");
    if (!div) return;
    if (!lista.length) { div.innerHTML = `<div style="padding:32px;text-align:center;opacity:.4">Sem serviços.</div>`; return; }
    div.innerHTML = Object.entries(porCat).map(([cat, servs]) => `
        <div style="margin-bottom:20px">
            <div style="font-family:var(--font-title);font-size:11px;opacity:.5;margin-bottom:8px;padding-left:4px">${cat}</div>
            <div style="display:flex;flex-direction:column;gap:4px">
                ${servs.map(s => {
                    const mats = _bibMateriais[s.id] || [];
                    const op   = !s.ativo ? 'opacity:.4;' : '';
                    return `<div style="${op}background:var(--panel);border:1px solid rgba(0,0,0,.08);border-radius:10px;padding:12px 16px;display:flex;align-items:center;gap:12px">
                        <div style="flex:1;min-width:0">
                            <div style="font-weight:600;font-size:13px;margin-bottom:4px;display:flex;align-items:center;gap:8px">
                                ${s.nome}
                                <span style="font-size:11px;background:rgba(0,0,0,.06);padding:1px 8px;border-radius:8px;color:var(--text-muted);font-weight:400">${s.unidade}</span>
                                ${!s.ativo ? '<span style="font-size:11px;color:#a5483d;background:rgba(224,148,134,.1);padding:1px 8px;border-radius:8px">Inactivo</span>' : ''}
                            </div>
                            <div style="font-size:11px;opacity:.5">
                                ${s.rendimento_mo ? `⚡ ${s.rendimento_mo} ${s.unidade}/dia · ` : ''}
                                ${mats.length ? mats.slice(0,3).map(m=>`${m.descricao} ${m.quantidade}${m.unidade}`).join(' · ')+(mats.length>3?'…':'') : 'Sem materiais'}
                            </div>
                            <div style="font-size:12px;margin-top:4px">${textoCustoComposicao(s, mats)}</div>
                        </div>
                        <div style="display:flex;gap:4px;flex-shrink:0">
                            <button onclick="abrirModalBibServico('${s.id}')" style="background:rgba(0,0,0,.06);border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px">✏️</button>
                            <button onclick="toggleBibAtivo('${s.id}',${s.ativo})" style="background:rgba(0,0,0,.05);border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px;opacity:.6" title="${s.ativo?'Desactivar':'Activar'}">${s.ativo?'🔕':'🔔'}</button>
                        </div>
                    </div>`;
                }).join("")}
            </div>
        </div>`).join("");
}

function abrirModalBibServico(id) {
    const modal = document.getElementById("modalBibServico");
    const s = id ? _bibServicos.find(s => s.id === id) : null;
    document.getElementById("bibServId").value         = s?.id || "";
    document.getElementById("bibServNome").value       = s?.nome || "";
    document.getElementById("bibServCategoria").value  = s?.categoria || "";
    document.getElementById("bibServUnidade").value    = s?.unidade || "m²";
    document.getElementById("bibServRendimento").value = s?.rendimento_mo || "";
    document.getElementById("bibServCustoDia").value   = s?.custo_mo_dia ?? "";
    document.getElementById("bibServEquip").value      = s?.equipamento_unidade || "";
    document.getElementById("bibServMargem").value     = s?.margem ?? 1.3;
    document.getElementById("modalBibTitulo").textContent = s ? `✏️ ${s.nome}` : "Novo Serviço";
    const cats = [...new Set(_bibServicos.map(s => s.categoria))].sort();
    const dl = document.getElementById("bibCatList");
    if (dl) dl.innerHTML = cats.map(c => `<option value="${c}">`).join("");
    const mats = s ? (_bibMateriais[s.id] || []) : [];
    document.getElementById("bibMatLinhas").innerHTML = "";
    if (mats.length) mats.forEach(m => adicionarLinhaBibMat(m));
    else adicionarLinhaBibMat();
    atualizarResumoCustoBib();
    modal.style.display = "flex";
}

function fecharModalBibServico() {
    document.getElementById("modalBibServico").style.display = "none";
}

function adicionarLinhaBibMat(mat = null) {
    const cont = document.getElementById("bibMatLinhas");
    const div  = document.createElement("div");
    div.className = "bib-mat-linha";
    div.style.cssText = "display:grid;grid-template-columns:1fr 80px 70px 28px;gap:6px;align-items:center;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.06)";
    if (mat?.id) div.dataset.id = mat.id;
    const est = "padding:6px 8px;border-radius:6px;font-size:12px;outline:none";
    div.innerHTML = `
        <input value="${esc(mat?.descricao||'')}" placeholder="Nome do material" data-field="descricao" style="${est}">
        <input value="${mat?.quantidade||''}" type="number" step="0.001" min="0" placeholder="Qtd" data-field="quantidade" style="${est};text-align:right">
        <select data-field="unidade" style="padding:6px 4px;border-radius:6px;font-size:12px">
            ${["kg","L","m²","ml","m³","un","saco","rolo","cx"].map(u=>`<option ${u===(mat?.unidade||'un')?'selected':''}>${u}</option>`).join("")}
        </select>
        <button onclick="this.closest('.bib-mat-linha').remove();atualizarResumoCustoBib()" style="background:rgba(165,72,61,.1);border:none;border-radius:6px;padding:4px;cursor:pointer;font-size:14px;opacity:.7">×</button>
        <select data-field="artigo_id" style="grid-column:1/2;padding:6px 4px;border-radius:6px;font-size:12px" title="Artigo do Stock (usa o preço atual)">
            <option value="">— Artigo do Stock (opcional) —</option>
            ${_bibArtigos.map(a => `<option value="${a.id}"${a.id === mat?.artigo_id ? " selected" : ""}>${esc(a.descricao)}${Number(a.preco_atual) > 0 ? " · " + Number(a.preco_atual).toFixed(2) + " €" : " · sem preço"}</option>`).join("")}
        </select>
        <input value="${mat?.preco_manual ?? ''}" type="number" step="0.01" min="0" placeholder="€/un" data-field="preco_manual" title="Preço por unidade do material. Vazio = preço atual do artigo" style="${est};text-align:right">
        <input value="${mat?.perdas_pct || ''}" type="number" step="1" min="0" max="100" placeholder="% perdas" data-field="perdas_pct" title="Perdas e desperdício (%)" style="${est};text-align:right">
        <span></span>`;
    div.querySelectorAll("input,select").forEach(e => e.addEventListener("input", atualizarResumoCustoBib));
    cont.appendChild(div);
}

// Lê o formulário aberto como um serviço + materiais (para a conta ao vivo e para gravar)
function lerFormBib() {
    const num = id => { const v = document.getElementById(id)?.value; return v === "" || v == null ? null : parseFloat(v); };
    const s = { unidade: document.getElementById("bibServUnidade").value, rendimento_mo: num("bibServRendimento"),
                custo_mo_dia: num("bibServCustoDia"), equipamento_unidade: num("bibServEquip") || 0, margem: num("bibServMargem") || 1.3 };
    const mats = [];
    document.querySelectorAll(".bib-mat-linha").forEach(l => {
        const v = f => l.querySelector(`[data-field="${f}"]`)?.value;
        const desc = v("descricao")?.trim(), qtd = parseFloat(v("quantidade"));
        if (!desc || !(qtd > 0)) return;
        mats.push({ descricao: desc, quantidade: qtd, unidade: v("unidade"), artigo_id: v("artigo_id") || null,
                    preco_manual: v("preco_manual") === "" ? null : parseFloat(v("preco_manual")),
                    perdas_pct: parseFloat(v("perdas_pct")) || 0 });
    });
    return { s, mats };
}

function atualizarResumoCustoBib() {
    const el = document.getElementById("bibResumoCusto");
    if (!el) return;
    const { s, mats } = lerFormBib();
    const c = custoComposicao(s, mats);
    const eur = v => v == null ? "—" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
    el.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px">
        <div>Mão de obra<br><b>${eur(c.mo)}</b></div><div>Material<br><b>${eur(c.mat)}</b></div>
        <div>Equipamento<br><b>${eur(c.equip)}</b></div><div>Custo<br><b>${eur(c.custo)}</b></div>
        <div style="color:var(--primary,#b58863)">Preço (×${c.margem})<br><b>${eur(c.preco)}</b></div></div>
        <div style="opacity:.6;margin-top:4px">por ${esc(s.unidade)}${c.faltam.length ? ` · <span style="color:#e0b07a">falta: ${esc(c.faltam.join(", "))}</span>` : ""}</div>`;
}

async function guardarBibServico() {
    const id        = document.getElementById("bibServId").value;
    const nome      = document.getElementById("bibServNome").value.trim();
    const categoria = document.getElementById("bibServCategoria").value.trim();
    const unidade   = document.getElementById("bibServUnidade").value;
    const rend      = parseFloat(document.getElementById("bibServRendimento").value) || null;
    if (!nome || !categoria) { alert("Nome e categoria são obrigatórios."); return; }
    const { s: custos, mats: lidos } = lerFormBib();
    const payload = { nome, categoria, unidade, rendimento_mo: rend,
                      custo_mo_dia: custos.custo_mo_dia, equipamento_unidade: custos.equipamento_unidade, margem: custos.margem };
    const avisoSQL = e => /custo_mo_dia|equipamento_unidade|margem|artigo_id|preco_manual|perdas_pct/.test(e?.message || "")
        ? "Falta correr o ficheiro planear.sql no SQL Editor do Supabase." : "Erro ao guardar: " + (e?.message || e);
    let servId = id;
    if (id) {
        const { error } = await SB.from("biblioteca_servicos").update(payload).eq("id", id);
        if (error) { alert(avisoSQL(error)); return; }
    } else {
        const { data, error } = await SB.from("biblioteca_servicos").insert(payload).select("id").single();
        if (error) { alert(avisoSQL(error)); return; }
        servId = data?.id;
    }
    if (!servId) { alert("Erro ao guardar."); return; }
    const mats = lidos.map((m, i) => ({ servico_id: servId, ...m, ordem: i + 1 }));
    // Apaga e volta a escrever; se a escrita falhar, repõe os de antes
    const antes = _bibMateriais[servId] || [];
    await SB.from("biblioteca_materiais").delete().eq("servico_id", servId);
    if (mats.length) {
        const { error } = await SB.from("biblioteca_materiais").insert(mats);
        if (error) {
            if (antes.length) await SB.from("biblioteca_materiais").insert(antes.map(({ id: _i, created_at: _c, ...m }) => m));
            alert(avisoSQL(error));
            return;
        }
    }
    fecharModalBibServico();
    _bibServicos = [];
    await carregarBiblioteca();
}

async function toggleBibAtivo(id, ativo) {
    await SB.from("biblioteca_servicos").update({ ativo: !ativo }).eq("id", id);
    _bibServicos = [];
    await carregarBiblioteca();
}

// =======================================================
// INTEGRAÇÃO NO ORÇAMENTO — autocomplete biblioteca
// =======================================================
async function garantirBibliotecaCarregada() {
    if (!_bibServicos.length) await lerBiblioteca();
}

function ligarAutocompleteBiblioteca(inputEl, cid) {
    let popup = null;
    const removePopup = () => { if (popup) { popup.remove(); popup = null; } };

    inputEl.addEventListener("input", async () => {
        const q = inputEl.value.trim().toLowerCase();
        if (q.length < 2) { removePopup(); return; }
        await garantirBibliotecaCarregada();
        const matches = _bibServicos.filter(s => s.ativo && (s.nome.toLowerCase().includes(q) || s.categoria.toLowerCase().includes(q))).slice(0, 8);
        if (!matches.length) { removePopup(); return; }
        removePopup();
        popup = document.createElement("div");
        popup.style.cssText = "position:fixed;z-index:9999;background:#25363f;border:1px solid rgba(255,255,255,.12);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.6);min-width:320px;max-width:420px;overflow:hidden";
        const rect = inputEl.getBoundingClientRect();
        popup.style.top  = (rect.bottom + 4) + "px";
        popup.style.left = rect.left + "px";
        popup.innerHTML =
            '<div style="padding:6px 12px;font-size:11px;opacity:.4;border-bottom:1px solid rgba(255,255,255,.06)">🔧 Biblioteca</div>' +
            matches.map(s => `<div class="bib-pp" data-id="${s.id}" style="padding:10px 14px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,.04)" onmouseenter="this.style.background='rgba(181,136,99,.1)'" onmouseleave="this.style.background=''"><div><div style="font-size:13px;font-weight:500">${s.nome}</div><div style="font-size:11px;opacity:.4">${s.categoria}${s.rendimento_mo?' · '+s.rendimento_mo+' '+s.unidade+'/dia':''}</div></div><span style="font-size:11px;background:rgba(255,255,255,.08);padding:2px 8px;border-radius:8px;color:rgba(255,255,255,.5);margin-left:8px;flex-shrink:0">${s.unidade}</span></div>`).join("");
        document.body.appendChild(popup);
        popup.querySelectorAll(".bib-pp").forEach(el => {
            el.addEventListener("mousedown", e => {
                e.preventDefault();
                aplicarServicoBiblioteca(el.dataset.id, inputEl, cid);
                removePopup();
            });
        });
    });
    inputEl.addEventListener("blur", () => setTimeout(removePopup, 200));
}

async function aplicarServicoBiblioteca(servicoId, inputDescricao, cid) {
    await garantirBibliotecaCarregada();
    const serv = _bibServicos.find(s => s.id === servicoId);
    if (!serv) return;
    inputDescricao.value = serv.nome;
    const linha = inputDescricao.closest(".orc-linha");
    if (linha) {
        const unInput = linha.querySelector('[data-field="unidade"]');
        if (unInput) unInput.value = serv.unidade;
    }
    const mats = _bibMateriais[servicoId] || [];
    if (!mats.length) return;
    const linhasDiv = document.querySelector(`.orc-linhas[data-cid="${cid}"]`);
    if (!linhasDiv) return;
    // Preço do material: o escrito na composição, senão o preço atual do artigo
    const precoMat = m => {
        if (m.preco_manual != null) return Number(m.preco_manual);
        const a = m.artigo_id ? _bibArtigos.find(x => x.id === m.artigo_id) : null;
        return Number(a?.preco_atual) > 0 ? Number(a.preco_atual) : "";
    };
    mats.forEach(m => adicionarLinha(cid, "material", { descricao: `${m.descricao}  [${m.quantidade} ${m.unidade}/un]`, unidade: m.unidade, quantidade: 1, preco_unitario: precoMat(m) }));
    const info = document.createElement("div");
    info.style.cssText = "background:rgba(143,191,160,.1);border:1px solid rgba(143,191,160,.2);border-radius:8px;padding:8px 14px;font-size:12px;color:#8fbfa0;margin:6px 0";
    info.innerHTML = `✓ <strong>${mats.length} material${mats.length>1?'is':''}</strong> adicionado${mats.length>1?'s':''} da biblioteca. Ajusta a quantidade total do serviço.`;
    linhasDiv.insertBefore(info, linhasDiv.firstChild);
    setTimeout(() => info.remove(), 5000);
}


// ── Declaração de valores ──────────────────────────────────────────────
// O papel que o cliente recebe quando paga uma parte da obra. Reproduz o
// modelo "Declaração de valores - steel frame" (Word, A4, Aptos 11):
// as posições abaixo vêm das medidas desse PDF, em pontos.

const DECLARACAO_EMPRESA = {
    representante: "Alcindo Maia",
    empresa:       "Alcindo Maia – Steelframe Uni. Lda",
    nif:           "518392074",
};
let _declaracaoMov = null;

// Os dados da empresa podem ser corrigidos no formulário; ficam lembrados
// neste navegador para a próxima declaração.
function dadosEmpresaDeclaracao() {
    try {
        return { ...DECLARACAO_EMPRESA, ...JSON.parse(localStorage.getItem("declaracaoEmpresa") || "{}") };
    } catch { return { ...DECLARACAO_EMPRESA }; }
}

function atualizarOpcaoDeclaracao() {
    const entrada = document.getElementById("movTipo")?.value === "entrada";
    const wrap = document.getElementById("movDeclaracaoWrap");
    if (wrap) wrap.style.display = entrada ? "" : "none";
    const talao = document.getElementById("movTalaoWrap");   // a foto do talão é só das despesas
    if (talao) talao.style.display = entrada ? "none" : "";
}

// =======================================================
// FOTO DO TALÃO JUNTO DA DESPESA (coluna talao_caminho, talao_despesa.sql)
// A foto é reduzida como as fotos de obra (fotos.js) e fica na pasta
// "taloes/" do armazenamento privado dos documentos de obra, que só os
// administradores abrem. Na lista do Fluxo aparece um 📎 para a ver.
// =======================================================
const BUCKET_TALOES = "obra-documentos";
let _movTalaoAtual = null;   // caminho da foto que o movimento aberto já tem

async function prepararCampoTalao(movId) {
    const input = document.getElementById("movTalao");
    const info  = document.getElementById("movTalaoAtual");
    if (input) input.value = "";
    _movTalaoAtual = null;
    if (movId) {
        // Lê-se à parte: se o talao_despesa.sql ainda não foi corrido, dá erro e segue sem foto
        const { data } = await SB.from("movimentos_financeiros").select("talao_caminho").eq("id", movId).maybeSingle();
        _movTalaoAtual = data?.talao_caminho || null;
    }
    if (info) info.innerHTML = _movTalaoAtual
        ? `Já tem foto: <a href="#" onclick="abrirTalao(_movTalaoAtual);return false">ver</a>. Escolher outra substitui esta.`
        : "";
}

// Chamada depois de gravar o movimento. Devolve uma mensagem de erro, ou null.
async function guardarTalaoMovimento(movId) {
    const escolhido = document.getElementById("movTalao")?.files?.[0];
    if (!escolhido || !movId) return null;
    try {
        const f = await prepararFoto(escolhido);
        const caminho = `taloes/${movId}/${Date.now()}_${nomeSeguroFicheiro(f.name)}`;
        const up = await SB.storage.from(BUCKET_TALOES).upload(caminho, f, { contentType: f.type || "image/jpeg" });
        if (up.error) throw new Error(up.error.message);
        const { error } = await SB.from("movimentos_financeiros").update({ talao_caminho: caminho }).eq("id", movId);
        if (error) {
            await SB.storage.from(BUCKET_TALOES).remove([caminho]);
            throw new Error(/talao_caminho/.test(error.message)
                ? "falta correr o ficheiro talao_despesa.sql no Supabase (SQL Editor)." : error.message);
        }
        if (_movTalaoAtual) await SB.storage.from(BUCKET_TALOES).remove([_movTalaoAtual]);
        return null;
    } catch (e) {
        console.error("guardarTalaoMovimento:", e);
        return e.message || String(e);
    }
}

async function abrirTalao(caminho) {
    if (!caminho) return;
    const win = janelaParaDepois();
    const { data, error } = await SB.storage.from(BUCKET_TALOES).createSignedUrl(caminho, 600);
    if (error) { win?.close(); alert("Não foi possível abrir a foto: " + error.message); return; }
    irParaNaJanela(win, data.signedUrl);
}

// "2026-05-19" → "19 de maio de 2026"
function dataPorExtenso(iso) {
    const meses = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
    const [a, m, d] = String(iso || "").split("-").map(Number);
    if (!a || !m || !d) return "";
    return `${d} de ${meses[m - 1]} de ${a}`;
}

// 10000 → "10 000€" (como no modelo); os cêntimos só aparecem se houver
function valorDeclaracao(v) {
    const n = Math.round(Number(v || 0) * 100) / 100;
    const [int, dec] = n.toFixed(2).split(".");
    const milhares = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return (dec === "00" ? milhares : `${milhares},${dec}`) + "€";
}

function lerCamposDeclaracao() {
    const v = id => document.getElementById(id)?.value?.trim() || "";
    return {
        data: v("declData"), valor: v("declValor"),
        proprietarios: v("declProprietarios"), morada: v("declMorada"),
        representante: v("declRepresentante"), empresa: v("declEmpresa"), nif: v("declNif"),
    };
}

function textoDeclaracao(c) {
    return `Declaro para os devidos efeitos que no dia ${dataPorExtenso(c.data) || "___"}, contribuinte n.º ` +
        `${c.nif || "___"} que recebi o valor de ${c.valor ? valorDeclaracao(c.valor) : "___"} por conta de ` +
        `trabalhos a efetuar na obra da ${c.morada || "___"}, pertencente a ${c.proprietarios || "___"}.`;
}

function atualizarPreviaDeclaracao() {
    const el = document.getElementById("declPrevia");
    if (el) el.textContent = textoDeclaracao(lerCamposDeclaracao());
}

async function abrirDeclaracaoValores(movId) {
    const { data: mov, error } = await SB.from("movimentos_financeiros")
        .select("id, obra_id, data_documento, valor_total, cliente_nome, clientes(nome), obras(nome, morada, local, clientes(nome, morada))")
        .eq("id", movId).maybeSingle();
    if (error || !mov) { console.error(error); alert("Não foi possível abrir este movimento."); return; }
    _declaracaoMov = mov;

    const emp  = dadosEmpresaDeclaracao();
    const obra = mov.obras || {};
    const set  = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ""; };
    set("declData",          mov.data_documento);
    set("declValor",         mov.valor_total);
    set("declProprietarios", obra.clientes?.nome || mov.clientes?.nome || mov.cliente_nome || "");
    set("declMorada",        obra.morada || obra.local || "");
    set("declRepresentante", emp.representante);
    set("declEmpresa",       emp.empresa);
    set("declNif",           emp.nif);
    document.getElementById("declMsg").textContent = "";
    atualizarPreviaDeclaracao();

    const modal = document.getElementById("modalDeclaracao");
    modal.querySelectorAll("input").forEach(i => i.oninput = atualizarPreviaDeclaracao);
    modal.style.display = "";
    modal.classList.remove("hidden");
}

function fecharDeclaracaoValores() {
    document.getElementById("modalDeclaracao")?.classList.add("hidden");
    _declaracaoMov = null;
}

async function gerarDeclaracaoValores() {
    const c   = lerCamposDeclaracao();
    const msg = document.getElementById("declMsg");
    if (!c.data || !Number(c.valor) || !c.morada || !c.proprietarios) {
        msg.textContent = "Preencha a data, o valor, a morada e o(s) proprietário(s).";
        return;
    }
    try {
        localStorage.setItem("declaracaoEmpresa",
            JSON.stringify({ representante: c.representante, empresa: c.empresa, nif: c.nif }));
    } catch { /* sem armazenamento: usa os dados de origem da próxima vez */ }

    // O título é o nome que o navegador propõe ao guardar em PDF
    const nomeObra = _declaracaoMov?.obras?.nome || c.proprietarios;
    const titulo   = `Declaração de valores - ${nomeObra} - ${c.data}`;
    const logo     = new URL("declaracao-logo.png?v=1", location.href).href;

    const html = `<!DOCTYPE html><html lang="pt"><head><meta charset="utf-8">
<title>${esc(titulo)}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #e5e5e5; }
  body { font-family: Aptos, Calibri, Carlito, "Segoe UI", Arial, sans-serif; font-size: 11pt; color: #000;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .folha { position: relative; width: 595.3pt; height: 841.9pt; margin: 20px auto; background: #fff;
           box-shadow: 0 2px 12px rgba(0,0,0,.25); overflow: hidden; }
  .logo  { position: absolute; left: 16pt; top: 21pt; width: 189pt; }
  .linha1, .linha2 { position: absolute; left: 85.1pt; line-height: 14.65pt; white-space: nowrap; }
  .linha1 { top: 170.8pt; }
  .linha2 { top: 207.4pt; }
  .regua { position: absolute; left: 84pt; top: 244.5pt; width: 427pt; border-top: 1.5pt solid #000; }
  .corpo { position: absolute; left: 85.1pt; top: 288.1pt; width: 426pt; }
  .corpo p { margin: 0; line-height: 36.6pt; min-height: 146.4pt; }   /* 4 linhas, como no modelo */
  .assinatura { margin-top: 121.1pt; text-align: center; line-height: 14.65pt; }
  .traco { margin: 70.8pt 0 0 68.2pt; width: 325.8pt; border-top: .75pt solid #000; }
  .barra { position: fixed; top: 12px; right: 12px; }
  .barra button { font: 600 14px system-ui, sans-serif; padding: 8px 14px; border-radius: 8px; border: 0;
                  background: #1C2B3A; color: #fff; cursor: pointer; }
  @media print {
    html, body { background: #fff; }
    .folha { margin: 0; box-shadow: none; }
    .barra { display: none; }
  }
</style></head><body>
<div class="barra"><button onclick="window.print()">🖨️ Imprimir / Guardar PDF</button></div>
<div class="folha">
  <img class="logo" src="${esc(logo)}" alt="Maia Solutions">
  <div class="linha1">Eu abaixo-assinado,</div>
  <div class="linha2">${esc(c.representante)}, representante da empresa, ${esc(c.empresa)}</div>
  <div class="regua"></div>
  <div class="corpo">
    <p>${esc(textoDeclaracao(c))}</p>
    <div class="assinatura">Assinatura</div>
    <div class="traco"></div>
  </div>
</div>
<script>window.onload = () => setTimeout(() => window.print(), 300);<\/script>
</body></html>`;

    const win = window.open("", "_blank");
    if (!win) { msg.textContent = "O navegador bloqueou a janela. Permita pop-ups para esta página."; return; }
    win.document.write(html);
    win.document.close();

    const mov = _declaracaoMov;
    const guardar = document.getElementById("declGuardarObra")?.checked;
    fecharDeclaracaoValores();
    if (!guardar || !mov?.obra_id) return;

    // Aviso na própria janela da declaração, que é onde o Alcindo está a olhar
    const aviso = (texto, erro) => {
        const barra = win.document?.querySelector(".barra");
        if (!barra) { if (erro) alert(texto); return; }
        const s = win.document.createElement("span");
        s.textContent = texto;
        s.style.cssText = `margin-right:10px;font:13px system-ui,sans-serif;padding:6px 10px;border-radius:6px;background:${erro ? "#f6d6d0" : "#dcefe2"}`;
        barra.prepend(s);
    };
    try {
        await guardarDeclaracaoNaObra(mov, c, titulo);
        aviso("✓ Guardada nos documentos da obra, visível ao cliente");
    } catch (e) {
        console.error("guardarDeclaracaoNaObra:", e);
        aviso("Não foi possível guardar na obra: " + e.message, true);
    }
}

// O PDF que o cliente vê na Área do cliente. Desenhado com o jsPDF nas
// mesmas posições do modelo (em pontos); a letra é Helvetica, porque o PDF
// não pode levar a Aptos. Gerar outra vez a declaração do mesmo movimento
// substitui a anterior.
const JSPDF_URL = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js";
const JSPDF_SRI = "sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk";
function carregarJsPDF() {
    if (window.jspdf) return Promise.resolve(window.jspdf);
    return new Promise((ok, falha) => {
        const sc = document.createElement("script");
        sc.src = JSPDF_URL; sc.integrity = JSPDF_SRI; sc.crossOrigin = "anonymous";
        sc.onload = () => ok(window.jspdf);
        sc.onerror = () => falha(new Error("não foi possível carregar o gerador de PDF"));
        document.head.appendChild(sc);
    });
}

async function imagemParaDataUrl(url) {
    const blob = await (await fetch(url)).blob();
    const dataUrl = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
    const img = new Image();
    await new Promise((ok, falha) => { img.onload = ok; img.onerror = falha; img.src = dataUrl; });
    return { dataUrl, w: img.naturalWidth, h: img.naturalHeight };
}

async function pdfDeclaracao(c) {
    const { jsPDF } = await carregarJsPDF();
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const logo = await imagemParaDataUrl("declaracao-logo.png?v=1");
    pdf.addImage(logo.dataUrl, "PNG", 16, 21, 189, 189 * logo.h / logo.w);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.text("Eu abaixo-assinado,", 85.1, 170.8, { baseline: "top" });
    pdf.text(`${c.representante}, representante da empresa, ${c.empresa}`, 85.1, 207.4, { baseline: "top" });
    pdf.setLineWidth(1.5);
    pdf.line(84, 244.5, 511, 244.5);
    pdf.splitTextToSize(textoDeclaracao(c), 426).forEach((l, i) =>
        pdf.text(l, 85.1, 288.1 + 11 + i * 36.6, { baseline: "top" }));
    const yAssin = 288.1 + 146.4 + 121.1;
    pdf.text("Assinatura", 85.1 + 213, yAssin, { baseline: "top", align: "center" });
    pdf.setLineWidth(0.75);
    pdf.line(153.3, yAssin + 14.65 + 70.8, 479.1, yAssin + 14.65 + 70.8);
    return pdf.output("blob");
}

async function guardarDeclaracaoNaObra(mov, c, titulo) {
    const blob = await pdfDeclaracao(c);
    const nome = `${titulo}.pdf`;
    const caminho = `${mov.obra_id}/${Date.now()}-${nomeSeguroFicheiro(nome)}`;
    const { data: { session } } = await SB.auth.getSession();

    const { data: antigas } = await SB.from("obra_documentos").select("id, caminho")
        .eq("movimento_id", mov.id).like("nome_ficheiro", "Declaração de valores%");

    const up = await SB.storage.from(BUCKET_DOCS_OBRA).upload(caminho, blob, { contentType: "application/pdf" });
    if (up.error) throw new Error(up.error.message);
    const { error } = await SB.from("obra_documentos").insert({
        obra_id: mov.obra_id, tipo: "recibo", nome_ficheiro: nome, caminho,
        mime: "application/pdf", tamanho: blob.size, visivel_cliente: true,
        estado: "registado", data_documento: c.data || null, movimento_id: mov.id,
        criado_por: session?.user?.email || null,
    });
    if (error) {
        await SB.storage.from(BUCKET_DOCS_OBRA).remove([caminho]);
        throw new Error(error.message);
    }
    // Só depois de a nova estar gravada sai a anterior
    if (antigas?.length) {
        await SB.storage.from(BUCKET_DOCS_OBRA).remove(antigas.map(a => a.caminho));
        await SB.from("obra_documentos").delete().in("id", antigas.map(a => a.id));
    }
    if (_painelObraActual?.id === mov.obra_id && typeof carregarPainelDocumentos === "function"
        && document.getElementById("painelTab-documentos")?.offsetParent) carregarPainelDocumentos();
}
