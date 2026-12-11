// =======================================================
// CRONOGRAMA DA OBRA E CURVA ABC (Andamento, 2026-12-09)
// Põe os pacotes da obra (obra_servicos) no tempo e mostra-os em barras,
// fase a fase:
//   - dias de cada pacote: os que o pacote tem (dias_previstos) ou, sem
//     eles, as horas previstas ÷ 8 ÷ pessoas da equipa. As horas vêm da
//     sugestão de fases (quantidade ÷ rendimento da Biblioteca, ou
//     estimativa do assistente) e corrigem-se aqui antes de aprovar;
//   - os pacotes seguem-se pela ordem das fases, em dias úteis (sem fins de
//     semana nem feriados); um pacote "ao mesmo tempo que o anterior"
//     começa com ele (ex.: redes por subempreiteiros);
//   - nada se grava até "Aprovar": aí ficam as datas dos pacotes e, de cada
//     fase, o início do primeiro pacote e o fim do último;
//   - um pacote por acabar com a data de fim já passada dá o aviso de
//     atraso, com a proposta de empurrar o que vem depois;
//   - "Gerar tarefas" põe no Planeamento as próximas 3 semanas, um cartão
//     por pacote e dia útil, a tracejado (proposta) até serem aprovadas;
//   - um pacote pode ficar "à espera de" uma data de fora (entrega de um
//     material, licença, subempreiteiro): não começa antes dela. A data
//     muda-se no próprio cartão do cronograma, sem abrir o formulário, e o
//     que vem depois recalcula-se (vê-se a nova entrega antes de gravar).
//     Precisa do cronograma_esperas.sql; sem ele o resto funciona;
//   - curva ABC do orçamento: os pacotes do maior para o menor valor, com o
//     que já se gastou em cada um (faturas ligadas + horas da equipa).
// Precisa do cronograma.sql. Usa do andamento.js: _andamento, pctPacoteAnd,
// pctFase, eurAnd, dataAnd, msgAndamento, htmlBaseDias; do admin.js/rh.js:
// SB, esc, hojeISO, custoHoras; do dados-publicos.js: carregarFeriados,
// FERIADOS.
// =======================================================

let _crono = { obraId: null, pacotes: [], gasto: {}, semSQL: false, semEsperas: false, form: null, previa: null, espera: null };
const CRONO_DIAS_TAREFAS = 21;
const CRONO_CAMPOS = "id, nome, ordem, fase_id, valor_orcamento, percentagem, concluido, horas_orcamento, "
    + "data_inicio_prevista, data_fim_prevista, dias_previstos, base_dias, em_paralelo";
const CRONO_CAMPOS_ESPERA = ", espera_por, espera_data, espera_confirmada";

// ── Datas em dias úteis (funções puras, testadas) ───────────
const cronoIso = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const cronoData = iso => new Date(iso + "T00:00:00Z");
function cronoMaisDias(iso, n) { const d = cronoData(iso); d.setUTCDate(d.getUTCDate() + n); return cronoIso(d); }

function ehDiaUtil(iso, feriados = {}) {
    const dia = cronoData(iso).getUTCDay();
    return dia !== 0 && dia !== 6 && !feriados[iso];
}

// O próprio dia, se for útil; senão o útil seguinte
function proximoDiaUtil(iso, feriados = {}) {
    let d = iso;
    for (let i = 0; i < 30 && !ehDiaUtil(d, feriados); i++) d = cronoMaisDias(d, 1);
    return d;
}

// Último dia de um trabalho de n dias úteis que começa em iso (útil)
function fimDiasUteis(iso, n, feriados = {}) {
    let d = proximoDiaUtil(iso, feriados);
    for (let k = 1; k < Math.max(1, Math.ceil(n)); k++) d = proximoDiaUtil(cronoMaisDias(d, 1), feriados);
    return d;
}

// Avança n dias úteis (n = 0: o mesmo dia)
function deslocarDiasUteis(iso, n, feriados = {}) {
    let d = iso;
    for (let k = 0; k < n; k++) d = proximoDiaUtil(cronoMaisDias(d, 1), feriados);
    return d;
}

// Dias úteis depois de a, até b inclusive (0 se b <= a)
function diasUteisEntre(a, b, feriados = {}) {
    let n = 0;
    for (let d = cronoMaisDias(a, 1), i = 0; d <= b && i < 3000; d = cronoMaisDias(d, 1), i++) if (ehDiaUtil(d, feriados)) n++;
    return n;
}

// Dias da equipa de um pacote: os escritos, ou horas ÷ 8 ÷ pessoas
function diasDaEquipa(p, pessoas) {
    if (p.dias_previstos != null && Number(p.dias_previstos) >= 0) return Number(p.dias_previstos);
    const h = Number(p.horas_orcamento || 0);
    if (h > 0) return Math.max(0.5, Math.ceil(h / 8 / Math.max(1, pessoas) * 2) / 2);
    return null;
}

// Pacotes pela ordem do cronograma: pela ordem das fases, depois os sem fase
function ordenarPacotes(fases, pacotes) {
    const ordemFase = new Map(fases.map((f, i) => [f.id, i]));
    return [...pacotes].sort((a, b) =>
        (ordemFase.get(a.fase_id) ?? 1e6) - (ordemFase.get(b.fase_id) ?? 1e6) || (a.ordem || 0) - (b.ordem || 0));
}

// Início de um pacote que está à espera de uma data: nunca antes dela
function depoisDaEspera(ini, espera, feriados = {}) {
    if (!espera) return ini;
    const e = proximoDiaUtil(espera, feriados);
    return e > ini ? e : ini;
}

// linhas: [{ id, dias, paralelo, espera }] pela ordem do cronograma. Pacotes
// concluídos (dias null) ficam de fora e não ocupam tempo. espera: a data
// de que o pacote depende (ex.: entrega do painel); começa nesse dia útil
// ou depois.
function calcularCronograma(linhas, inicio, feriados = {}) {
    let cursor = proximoDiaUtil(inicio, feriados), anterior = null;
    const res = [];
    for (const l of linhas) {
        if (l.dias == null || l.saltar) continue;
        const dias = Math.max(0, Number(l.dias) || 0);
        const ini = depoisDaEspera(l.paralelo && anterior ? anterior.inicio : cursor, l.espera, feriados);
        if (dias === 0) { res.push({ id: l.id, inicio: ini, fim: ini, dias: 0 }); continue; }
        const fim = fimDiasUteis(ini, dias, feriados);
        const r = { id: l.id, inicio: ini, fim, dias };
        res.push(r);
        anterior = r;
        const seguinte = proximoDiaUtil(cronoMaisDias(fim, 1), feriados);
        if (seguinte > cursor) cursor = seguinte;
    }
    return res;
}

// De cada fase: início do primeiro pacote e fim do último
function datasDasFases(pacotes) {
    const f = {};
    pacotes.forEach(p => {
        if (!p.fase_id || !p.inicio || !p.fim) return;
        const x = f[p.fase_id] || (f[p.fase_id] = { inicio: p.inicio, fim: p.fim });
        if (p.inicio < x.inicio) x.inicio = p.inicio;
        if (p.fim > x.fim) x.fim = p.fim;
    });
    return f;
}

// Mudou a data de espera de um ou mais pacotes: recalcula do primeiro deles
// para a frente, com os dias que cada pacote já tinha. O que está antes fica
// como está (incluindo o que já foi empurrado). pacotes: pela ordem do
// cronograma, com data_inicio_prevista/data_fim_prevista/dias_previstos/
// em_paralelo/espera_data. novas: { id: data ou null }. Devolve só os
// pacotes cujas datas mudam: [{ id, fase_id, inicio, fim }].
function recalcularDesde(pacotes, novas, feriados = {}) {
    const lista = pacotes.filter(p => !p.concluido && p.data_inicio_prevista && p.data_fim_prevista);
    const k = lista.findIndex(p => p.id in novas);
    if (k < 0) return [];
    const dias = p => p.dias_previstos != null ? Math.max(0, Number(p.dias_previstos))
        : diasUteisEntre(cronoMaisDias(p.data_inicio_prevista, -1), p.data_fim_prevista, feriados);
    let cursor = null, anterior = k > 0 ? { inicio: lista[k - 1].data_inicio_prevista } : null;
    lista.slice(0, k).forEach(p => {
        const seg = proximoDiaUtil(cronoMaisDias(p.data_fim_prevista, 1), feriados);
        if (!cursor || seg > cursor) cursor = seg;
    });
    const mud = [];
    lista.slice(k).forEach((p, i) => {
        const espera = p.id in novas ? novas[p.id] : p.espera_data;
        // O primeiro da lista não tem anterior: parte da espera ou do início que tinha
        let base = p.em_paralelo && anterior ? anterior.inicio : cursor;
        if (!base) base = espera ? proximoDiaUtil(espera, feriados) : p.data_inicio_prevista;
        const ini = depoisDaEspera(base, espera, feriados);
        const d = dias(p);
        const fim = d === 0 ? ini : fimDiasUteis(ini, d, feriados);
        if (ini !== p.data_inicio_prevista || fim !== p.data_fim_prevista) mud.push({ id: p.id, fase_id: p.fase_id, inicio: ini, fim });
        anterior = { inicio: ini };
        const seg = proximoDiaUtil(cronoMaisDias(fim, 1), feriados);
        if (!cursor || seg > cursor) cursor = seg;
    });
    return mud;
}

// Atraso: pacotes por acabar com o fim já passado. Empurra-se o que acaba
// a partir do mais antigo deles tantos dias úteis quantos passaram.
function atrasoCronograma(pacotes, hoje, feriados = {}) {
    const atrasados = pacotes.filter(p => !p.concluido && Number(p.percentagem || 0) < 100 && p.data_fim_prevista && p.data_fim_prevista < hoje);
    if (!atrasados.length) return null;
    const ancora = atrasados.map(p => p.data_fim_prevista).sort()[0];
    const dias = diasUteisEntre(ancora, hoje, feriados);
    return dias > 0 ? { dias, ancora, pacotes: atrasados } : null;
}

// O que muda ao empurrar n dias úteis tudo o que acaba a partir da âncora.
// Um pacote que já começou (início até à âncora) mantém o início.
function empurrarCronograma(pacotes, ancora, n, feriados = {}) {
    return pacotes
        .filter(p => !p.concluido && p.data_fim_prevista && p.data_fim_prevista >= ancora)
        .map(p => ({
            id: p.id, fase_id: p.fase_id,
            inicio: p.data_inicio_prevista && p.data_inicio_prevista > ancora
                ? deslocarDiasUteis(p.data_inicio_prevista, n, feriados) : p.data_inicio_prevista,
            fim: deslocarDiasUteis(p.data_fim_prevista, n, feriados),
        }));
}

// Avanço previsto para hoje (0–100): cada pacote conta a parte dos seus dias
// úteis que já passou, pesada pelo valor (por igual sem valores)
function avancoPrevisto(pacotes, hoje, feriados = {}) {
    const comDatas = pacotes.filter(p => p.data_inicio_prevista && p.data_fim_prevista);
    if (!comDatas.length) return null;
    const total = comDatas.reduce((t, p) => t + Number(p.valor_orcamento || 0), 0);
    const peso = p => total > 0 ? Number(p.valor_orcamento || 0) / total : 1 / comDatas.length;
    return comDatas.reduce((t, p) => {
        let f;
        if (hoje < p.data_inicio_prevista) f = 0;
        else if (hoje >= p.data_fim_prevista) f = 1;
        else {
            const antes = cronoMaisDias(p.data_inicio_prevista, -1);
            f = diasUteisEntre(antes, hoje, feriados) / Math.max(1, diasUteisEntre(antes, p.data_fim_prevista, feriados));
        }
        return t + peso(p) * f * 100;
    }, 0);
}

// Curva ABC: A até 80% do valor acumulado, B até 95%, C o resto. A classe
// decide-se pelo ponto onde o item começa (a mesma regra do DRE).
function curvaABC(itens) {
    const lista = itens.filter(x => Number(x.valor) > 0).sort((a, b) => b.valor - a.valor);
    const total = lista.reduce((t, x) => t + Number(x.valor), 0);
    let acum = 0;
    return lista.map(x => {
        const antes = acum / total;
        acum += Number(x.valor);
        return { ...x, classe: antes < 0.8 ? "A" : antes < 0.95 ? "B" : "C", pct: x.valor / total * 100, acum: acum / total * 100 };
    });
}

// Cartões a propor no Planeamento: um por pacote e dia útil entre de e ate,
// sem repetir os que já existem (chave "pacote|dia")
function tarefasPropostas(pacotes, de, ate, feriados = {}, existentes = new Set()) {
    const res = [];
    pacotes.forEach(p => {
        if (p.concluido || !p.data_inicio_prevista || !p.data_fim_prevista) return;
        let d = p.data_inicio_prevista > de ? p.data_inicio_prevista : de;
        const fim = p.data_fim_prevista < ate ? p.data_fim_prevista : ate;
        for (let i = 0; d <= fim && i < 400; d = cronoMaisDias(d, 1), i++) {
            if (ehDiaUtil(d, feriados) && !existentes.has(`${p.id}|${d}`)) res.push({ obra_servico_id: p.id, nome: p.nome, data: d });
        }
    });
    return res.sort((a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
}

// ── Carregar ─────────────────────────────────────────────────
async function carregarCronograma(obraId) {
    _crono = { ..._crono, obraId, pacotes: [], gasto: {}, semSQL: false };
    if (_crono.form?.obraId !== obraId) { _crono.form = null; _crono.previa = null; }
    _crono.semEsperas = false;
    if (_crono.espera?.obraId !== obraId) _crono.espera = null;
    let r = await SB.from("obra_servicos").select(CRONO_CAMPOS + CRONO_CAMPOS_ESPERA).eq("obra_id", obraId).order("ordem").order("created_at");
    if (r.error) {
        // cronograma_esperas.sql por correr: o cronograma funciona sem as esperas
        _crono.semEsperas = true;
        r = await SB.from("obra_servicos").select(CRONO_CAMPOS).eq("obra_id", obraId).order("ordem").order("created_at");
    }
    if (r.error) {
        _crono.semSQL = true;
        r = await SB.from("obra_servicos").select("id, nome, ordem, fase_id, valor_orcamento, percentagem, concluido, horas_orcamento, data_fim_prevista")
            .eq("obra_id", obraId).order("ordem").order("created_at");
        if (r.error) return;
    }
    _crono.pacotes = r.data || [];
    const ids = _crono.pacotes.map(p => p.id);
    const hoje = hojeISO();
    const anos = new Set([hoje.slice(0, 4)]);
    _crono.pacotes.forEach(p => [p.data_inicio_prevista, p.data_fim_prevista].forEach(d => d && anos.add(d.slice(0, 4))));
    anos.add(String(Number(hoje.slice(0, 4)) + 1));
    const [reg, mov] = ids.length ? await Promise.all([
        SB.from("registo_servicos").select("obra_servico_id, horas, registos_admin(funcionarios(valor_dia, salario_mensal))").in("obra_servico_id", ids),
        SB.from("movimento_servicos").select("obra_servico_id, valor, movimentos_financeiros(tipo, ativo)").in("obra_servico_id", ids),
        carregarFeriados(...anos),
    ]) : [{ data: [] }, { data: [] }, await carregarFeriados(...anos)];
    const g = {};
    const de = id => g[id] || (g[id] = { mat: 0, mo: 0, horas: 0 });
    (reg?.data || []).forEach(x => {
        const h = Number(x.horas || 0);
        de(x.obra_servico_id).horas += h;
        if (typeof custoHoras === "function") de(x.obra_servico_id).mo += custoHoras(x.registos_admin?.funcionarios, h);
    });
    (mov?.data || []).forEach(x => {
        const m = x.movimentos_financeiros;
        if (m?.ativo === false || m?.tipo === "entrada") return;   // entradas são o que o cliente pagou
        de(x.obra_servico_id).mat += Number(x.valor || 0);
    });
    _crono.gasto = g;
}

// ── Desenhar ─────────────────────────────────────────────────
function htmlCronograma() {
    if (_crono.obraId !== _andamento.obraId) return "";
    const pac = _crono.pacotes;
    const btn = (txt, fn, primario = false, dica = "") =>
        `<button class="${primario ? "btn-primary" : "btn-secondary"}" style="padding:4px 12px;font-size:12px" onclick="${fn}"${dica ? ` title="${esc(dica)}"` : ""}>${txt}</button>`;
    const comDatas = pac.filter(p => p.data_inicio_prevista && p.data_fim_prevista);
    const titulo = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6">Cronograma</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${!_crono.semSQL && pac.length && !_crono.form ? btn(comDatas.length ? "Recalcular" : "Calcular cronograma", "abrirFormCronograma()", !comDatas.length) : ""}
            ${!_crono.semSQL && comDatas.length && !_crono.form ? btn("Gerar tarefas das próximas 3 semanas", "gerarTarefasCronograma()", false,
                "Um cartão por pacote e dia útil nos próximos 21 dias, a tracejado no Planeamento até os aprovares") : ""}
        </div>
    </div>`;
    if (_crono.semSQL) return titulo + `<div style="font-size:12px;color:#e0b07a">Falta correr o cronograma.sql no Supabase para pôr os pacotes no tempo.</div>`;
    if (!pac.length) return titulo + `<div style="font-size:13px;opacity:.6">Sem pacotes. Começa pelas fases sugeridas do orçamento.</div>`;
    if (_crono.form) return titulo + htmlFormCronograma();

    const hoje = hojeISO();
    const fim = comDatas.map(p => p.data_fim_prevista).sort().pop();
    const ini = comDatas.map(p => p.data_inicio_prevista).sort()[0];
    const real = pctFase(pac);
    const prev = avancoPrevisto(pac, hoje, FERIADOS);
    const porBase = pac.filter(p => !p.concluido);
    const comBase = porBase.filter(p => p.base_dias === "biblioteca" || p.base_dias === "manual").length;
    const kpi = (r, v, extra = "") => `<div style="flex:1 1 130px;background:rgba(255,255,255,.04);border-radius:8px;padding:8px 10px">
        <div style="font-size:11px;opacity:.6">${r}</div><div style="font-size:16px;font-weight:600">${v}${extra ? ` <span style="font-size:12px;opacity:.6;font-weight:400">${extra}</span>` : ""}</div></div>`;
    const kpis = comDatas.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        ${kpi("Início", dataAnd(ini))}${kpi("Entrega prevista", dataAnd(fim))}
        ${kpi("Feito vs previsto", `${Math.round(real ?? 0)}%`, prev != null ? `de ${Math.round(prev)}%` : "")}
        ${kpi("Dias com base", `${comBase} de ${porBase.length}`, "pacotes")}
    </div>` : `<div style="font-size:13px;opacity:.7;margin-bottom:10px">Os pacotes ainda não têm datas. Carrega em «Calcular cronograma»: escolhes o dia de início e as pessoas da equipa, vês as barras e só depois aprovas.</div>`;

    return titulo + kpis + htmlEsperasCronograma() + htmlAtrasoCronograma(hoje) + (comDatas.length ? htmlBarrasCronograma(pac, hoje) : "") + htmlCurvaABCObra();
}

// ── À espera de uma data (entrega de material, licença, subempreiteiro) ──
function htmlEsperasCronograma() {
    const pac = ordenarPacotes(_andamento.fases, _crono.pacotes).filter(p => !p.concluido);
    if (!pac.length) return "";
    if (_crono.semEsperas) return `<div style="font-size:12px;opacity:.7;margin-bottom:10px">Para pôr um pacote à espera de uma data (ex.: entrega do painel), falta correr o cronograma_esperas.sql no Supabase.</div>`;
    const e = _crono.espera;
    const comEspera = pac.filter(p => p.espera_por);
    const estado = p => !p.espera_data ? `<span style="color:#e09486">sem data</span>`
        : p.espera_confirmada ? `<span style="color:#8fc79a">confirmada</span>` : `<span style="color:#e0b07a">por confirmar</span>`;
    const linhas = comEspera.map(p => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-top:1px solid rgba(255,255,255,.05);font-size:12px">
        <div style="flex:1 1 200px;min-width:0"><b>⏳ ${esc(p.espera_por)}</b> · ${estado(p)}
            <div style="opacity:.6;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">antes de: ${esc(p.nome)}</div></div>
        <input type="date" value="${p.espera_data || ""}" title="Dia em que chega / fica resolvido" onchange="mudarEsperaCronograma('${p.id}', { data: this.value || null })" style="font-size:12px">
        <label style="font-size:11px;display:flex;gap:4px;align-items:center;white-space:nowrap" title="O fornecedor confirmou esta data">
            <input type="checkbox" ${p.espera_confirmada ? "checked" : ""} ${p.espera_data ? "" : "disabled"} onchange="mudarEsperaCronograma('${p.id}', { confirmada: this.checked })"> confirmada</label>
        <button class="btn-icone" title="Já não está à espera" onclick="mudarEsperaCronograma('${p.id}', { por: null, data: null, confirmada: false })">✕</button>
    </div>`).join("");
    const nova = e?.nova ? `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:6px 0;border-top:1px solid rgba(255,255,255,.05);font-size:12px">
        <select id="cronoEsperaPacote" style="font-size:12px;flex:1 1 180px;min-width:0">
            ${pac.filter(p => !p.espera_por).map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join("")}</select>
        <input id="cronoEsperaPor" placeholder="À espera de… (ex.: entrega do painel)" style="font-size:12px;flex:1 1 180px">
        <input id="cronoEsperaData" type="date" style="font-size:12px" title="Vazio se ainda não sabes">
        <button class="btn-primary" style="font-size:12px" onclick="novaEsperaCronograma()">Ver efeito</button>
        <button class="btn-secondary" style="font-size:12px" onclick="_crono.espera=null;desenharAndamento()">Cancelar</button>
    </div>` : "";
    const previa = e?.mud ? `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:8px 10px;margin-top:6px;border-radius:8px;background:rgba(181,136,99,.12);border:1px solid rgba(181,136,99,.35);font-size:13px">
        <div style="flex:1 1 260px">${e.mud.length
            ? `${e.mud.length} pacote(s) mudam de datas. ${e.fimDepois && e.fimDepois !== e.fimAntes ? `A entrega passa de <b>${dataAnd(e.fimAntes)}</b> para <b>${dataAnd(e.fimDepois)}</b>.` : "A entrega fica igual."}`
            : "As datas dos pacotes não mudam."}
            ${e.propostas ? `<div style="font-size:11px;opacity:.75">As ${e.propostas} tarefa(s) a tracejado desses pacotes saem do Planeamento; gera-as outra vez depois.</div>` : ""}
            ${e.aprovadas ? `<div style="font-size:11px;color:#e0b07a">${e.aprovadas} tarefa(s) já aprovada(s) desses pacotes ficam nas datas antigas: muda-as no Planeamento.</div>` : ""}</div>
        <div style="display:flex;gap:6px"><button class="btn-secondary" style="font-size:12px" onclick="_crono.espera=null;carregarPainelAndamento()">Cancelar</button>
            <button class="btn-primary" style="font-size:12px" id="btnGravarEspera" onclick="gravarEsperaCronograma()">Gravar</button></div>
    </div>` : "";
    if (!comEspera.length && !nova && !previa) return `<div style="margin-bottom:10px"><button class="btn-secondary" style="padding:4px 12px;font-size:12px"
        title="Um pacote que não pode começar antes de uma data de fora: entrega de material, licença, subempreiteiro"
        onclick="_crono.espera={obraId:_crono.obraId,nova:true};desenharAndamento()">⏳ Pôr um pacote à espera de uma data</button></div>`;
    return `<div style="margin-bottom:12px;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.03)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:2px">
            <div style="font-size:12px;opacity:.7">À espera de</div>
            ${!nova && !previa ? `<button class="btn-secondary" style="padding:2px 10px;font-size:11px" onclick="_crono.espera={obraId:_crono.obraId,nova:true};desenharAndamento()">+ Nova</button>` : ""}
        </div>${linhas}${nova}${previa}</div>`;
}

function novaEsperaCronograma() {
    const id = document.getElementById("cronoEsperaPacote")?.value;
    const por = document.getElementById("cronoEsperaPor")?.value.trim();
    const data = document.getElementById("cronoEsperaData")?.value || null;
    if (!id || !por) return msgAndamento("Escolhe o pacote e escreve de que está à espera.", "err");
    mudarEsperaCronograma(id, { por, data, confirmada: false });
}

// Mudança numa espera: calcula o efeito e mostra-o; só grava em "Gravar".
// Confirmar/desconfirmar não mexe em datas e grava logo.
async function mudarEsperaCronograma(id, mudanca) {
    const p = _crono.pacotes.find(x => x.id === id);
    if (!p) return;
    const nova = { por: p.espera_por, data: p.espera_data || null, confirmada: !!p.espera_confirmada, ...mudanca };
    if (!nova.data) nova.confirmada = false;
    if (Object.keys(mudanca).length === 1 && "confirmada" in mudanca) {
        const { error } = await SB.from("obra_servicos").update({ espera_confirmada: nova.confirmada }).eq("id", id);
        if (error) return msgAndamento("Não foi possível gravar: " + error.message, "err");
        p.espera_confirmada = nova.confirmada;
        return desenharAndamento();
    }
    const anos = new Set([hojeISO().slice(0, 4)]);
    [nova.data, ..._crono.pacotes.map(x => x.data_fim_prevista)].forEach(d => d && anos.add(d.slice(0, 4)));
    [...anos].forEach(a => anos.add(String(Number(a) + 1)));
    await carregarFeriados(...anos);
    const ord = ordenarPacotes(_andamento.fases, _crono.pacotes);
    const mud = recalcularDesde(ord, { [id]: nova.data }, FERIADOS);
    const fins = ps => ps.map(x => x.data_fim_prevista).filter(Boolean).sort().pop() || null;
    const porId = Object.fromEntries(mud.map(m => [m.id, m]));
    const fimDepois = _crono.pacotes.map(x => porId[x.id]?.fim ?? x.data_fim_prevista).filter(Boolean).sort().pop() || null;
    let propostas = 0, aprovadas = 0;
    if (mud.length) {
        const conta = proposta => SB.from("tarefas").select("id", { count: "exact", head: true })
            .in("obra_servico_id", mud.map(m => m.id)).eq("proposta", proposta).gte("data_prevista", hojeISO());
        const [r1, r2] = await Promise.all([conta(true), conta(false)]);
        propostas = r1.count || 0;
        aprovadas = r2.count || 0;
    }
    _crono.espera = { obraId: _crono.obraId, id, nova, mud, fimAntes: fins(_crono.pacotes), fimDepois, propostas, aprovadas };
    desenharAndamento();
}

async function gravarEsperaCronograma() {
    const e = _crono.espera;
    if (!e?.mud) return;
    const btn = document.getElementById("btnGravarEspera");
    if (btn) { btn.disabled = true; btn.textContent = "A gravar…"; }
    try {
        const r1 = await SB.from("obra_servicos").update({ espera_por: e.nova.por || null, espera_data: e.nova.por ? e.nova.data : null,
            espera_confirmada: !!(e.nova.por && e.nova.data && e.nova.confirmada) }).eq("id", e.id);
        if (r1.error) throw new Error(r1.error.message);
        const res = await Promise.all(e.mud.map(m => SB.from("obra_servicos")
            .update({ data_inicio_prevista: m.inicio, data_fim_prevista: m.fim }).eq("id", m.id)));
        const e2 = res.find(r => r.error)?.error;
        if (e2) throw new Error(e2.message);
        // As fases tiram as datas de todos os pacotes, já com as novas
        const novas = Object.fromEntries(e.mud.map(m => [m.id, m]));
        const todos = _crono.pacotes.map(p => ({ fase_id: p.fase_id, inicio: novas[p.id]?.inicio ?? p.data_inicio_prevista, fim: novas[p.id]?.fim ?? p.data_fim_prevista }));
        const fd = datasDasFases(todos);
        const fasesMudadas = [...new Set(e.mud.map(m => m.fase_id).filter(Boolean))].filter(id => fd[id]);
        const res3 = await Promise.all(fasesMudadas.map(id => SB.from("obra_fases").update({ data_inicio: fd[id].inicio, data_fim: fd[id].fim }).eq("id", id)));
        const e3 = res3.find(r => r.error)?.error;
        if (e3) throw new Error("fases: " + e3.message);
        // Cartões a tracejado dos pacotes que mudaram já não batem certo
        if (e.mud.length && e.propostas) {
            const r4 = await SB.from("tarefas").delete().in("obra_servico_id", e.mud.map(m => m.id)).eq("proposta", true).gte("data_prevista", hojeISO());
            if (r4.error) throw new Error("tarefas propostas: " + r4.error.message);
        }
        _crono.espera = null;
        await carregarPainelAndamento();
        msgAndamento(e.mud.length ? `Gravado. ${e.mud.length} pacote(s) com datas novas${e.fimDepois ? `; entrega a ${dataAnd(e.fimDepois)}` : ""}.` : "Gravado.");
    } catch (err) {
        console.error("gravarEsperaCronograma:", err);
        msgAndamento("Não foi possível gravar: " + err.message, "err");
        if (btn) { btn.disabled = false; btn.textContent = "Gravar"; }
    }
}

function htmlAtrasoCronograma(hoje) {
    const a = atrasoCronograma(_crono.pacotes, hoje, FERIADOS);
    if (!a) return "";
    const nomes = a.pacotes.slice(0, 3).map(p => p.nome).join(", ") + (a.pacotes.length > 3 ? ` e mais ${a.pacotes.length - 3}` : "");
    const novoFim = empurrarCronograma(_crono.pacotes, a.ancora, a.dias, FERIADOS).map(p => p.fim).sort().pop();
    return `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 12px;margin-bottom:10px;border-radius:8px;background:rgba(224,176,122,.12);border:1px solid rgba(224,176,122,.35)">
        <div style="font-size:13px;line-height:1.45;flex:1 1 300px"><b>Atraso:</b> ${esc(nomes)} devia${a.pacotes.length > 1 ? "m" : ""} ter acabado a ${dataAnd(a.ancora)}.
            <span style="opacity:.8">Proposta: empurrar o que vem depois ${a.dias} dia${a.dias > 1 ? "s" : ""} út${a.dias > 1 ? "eis" : "il"}${novoFim ? `; a entrega passa para ${dataAnd(novoFim)}` : ""}.</span></div>
        <button class="btn-primary" style="font-size:12px" onclick="empurrarCronogramaObra('${a.ancora}', ${a.dias})">Empurrar ${a.dias} dia${a.dias > 1 ? "s" : ""}</button>
    </div>`;
}

// Barras por fase (e uma linha para os pacotes sem fase), em semanas
function htmlBarrasCronograma(pac, hoje, previa = null) {
    const datas = p => previa ? previa[p.id] : (p.data_inicio_prevista && p.data_fim_prevista ? { inicio: p.data_inicio_prevista, fim: p.data_fim_prevista } : null);
    const fases = _andamento.fases;
    const grupos = fases.map(f => ({ nome: f.nome, pac: pac.filter(p => p.fase_id === f.id), estado: f.estado }))
        .concat([{ nome: "Sem fase", pac: pac.filter(p => !p.fase_id || !fases.some(f => f.id === p.fase_id)) }])
        .map(g => {
            const ds = g.pac.map(datas).filter(Boolean);
            return ds.length ? { ...g, inicio: ds.map(d => d.inicio).sort()[0], fim: ds.map(d => d.fim).sort().pop(), pct: pctFase(g.pac) } : null;
        }).filter(Boolean);
    if (!grupos.length) return "";
    const seg = iso => { const d = cronoData(iso); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return cronoIso(d); };
    const primeira = seg(grupos.map(g => g.inicio).sort()[0]);
    const ultima = seg(grupos.map(g => g.fim).sort().pop());
    const semanas = [];
    for (let d = primeira, i = 0; d <= ultima && i < 160; d = cronoMaisDias(d, 7), i++) semanas.push(d);
    const col = iso => semanas.indexOf(seg(iso));
    const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const grade = `grid-template-columns:minmax(120px,190px) repeat(${semanas.length},minmax(14px,1fr))`;
    const cab = semanas.map((s, i) => {
        const mes = s.slice(5, 7), novoMes = !i || semanas[i - 1].slice(5, 7) !== mes;
        return `<div style="font-size:10px;opacity:.6;white-space:nowrap;overflow:visible">${novoMes ? MESES[Number(mes) - 1] : ""}</div>`;
    }).join("");
    const iHoje = hoje >= semanas[0] && hoje <= cronoMaisDias(semanas[semanas.length - 1], 6) ? col(hoje) : -1;
    const linhas = grupos.map(g => {
        const c0 = col(g.inicio), c1 = col(g.fim);
        const pct = Math.round(g.pct ?? 0);
        return `<div style="display:grid;${grade};align-items:center;min-height:30px;border-top:1px solid rgba(255,255,255,.05)">
            <div style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:8px" title="${esc(g.nome)}: ${dataAnd(g.inicio)} → ${dataAnd(g.fim)} · ${pct}% feito">${esc(g.nome)}</div>
            <div style="grid-column:${c0 + 2} / span ${c1 - c0 + 1};height:14px;border-radius:4px;background:rgba(181,136,99,.3);overflow:hidden" title="${dataAnd(g.inicio)} → ${dataAnd(g.fim)} · ${pct}% feito">
                <div style="width:${pct}%;height:100%;background:var(--primary,#b58863)"></div>
            </div>
        </div>`;
    }).join("");
    return `<div style="overflow-x:auto;margin-bottom:12px"><div style="min-width:${Math.max(420, 190 + semanas.length * 16)}px;position:relative">
        <div style="display:grid;${grade};padding-bottom:4px"><div></div>${cab}</div>
        ${linhas}
        ${iHoje >= 0 ? `<div style="display:grid;${grade};font-size:10px;opacity:.7;margin-top:4px"><div></div><div style="grid-column:${iHoje + 2}">▲ hoje</div></div>` : ""}
    </div></div>`;
}

function htmlCurvaABCObra() {
    const linhas = curvaABC(_crono.pacotes.map(p => ({ id: p.id, nome: p.nome, valor: Number(p.valor_orcamento || 0),
        horasPrev: Number(p.horas_orcamento || 0), ..._crono.gasto[p.id] || { mat: 0, mo: 0, horas: 0 } })));
    if (linhas.length < 2) return "";
    const cor = { A: "#e09486", B: "#e0b07a", C: "rgba(255,255,255,.55)" };
    const resumo = ["A", "B", "C"].map(c => {
        const l = linhas.filter(x => x.classe === c);
        return l.length ? `<span style="color:${cor[c]}"><b>${c}</b>: ${l.length} · ${Math.round(l.reduce((s, x) => s + x.pct, 0))}%</span>` : "";
    }).filter(Boolean).join(" &nbsp; ");
    const maior = linhas[0].valor;
    const linha = x => {
        const gasto = x.mat + x.mo;
        const horas = x.horas || x.horasPrev ? `${Math.round(x.horas)} h${x.horasPrev ? ` de ${Math.round(x.horasPrev)}` : ""}` : "";
        return `<div style="display:grid;grid-template-columns:18px minmax(0,1fr) 84px 60px 84px;gap:8px;align-items:center;padding:5px 0;border-top:1px solid rgba(255,255,255,.05);font-size:12px">
            <b style="color:${cor[x.classe]}">${x.classe}</b>
            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(x.nome)}">${esc(x.nome)}</span>
            <span style="text-align:right;font-weight:600">${eurAnd(x.valor)}</span>
            <span style="height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden"><span style="display:block;height:100%;width:${Math.round(x.valor / maior * 100)}%;background:${cor[x.classe]}"></span></span>
            <span style="text-align:right;opacity:${gasto ? 1 : .5}" title="${esc(`Faturas ligadas ${eurAnd(x.mat)} + mão de obra ${eurAnd(x.mo)}${horas ? ` · ${horas}` : ""}`)}">${gasto ? eurAnd(gasto) : "—"}</span>
        </div>`;
    };
    const ab = linhas.filter(x => x.classe !== "C"), c = linhas.filter(x => x.classe === "C");
    return `<div style="margin-top:6px">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:baseline">
            <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6">Curva ABC do orçamento</div>
            <div style="font-size:12px">${resumo}</div>
        </div>
        <div style="font-size:11px;opacity:.55;margin:2px 0 6px">A: os poucos pacotes com 80% do valor, para controlar e encomendar primeiro. Última coluna: o gasto (faturas ligadas ao pacote + horas da equipa).</div>
        ${ab.map(linha).join("")}
        ${c.length ? `<details style="margin-top:4px"><summary style="cursor:pointer;font-size:12px;opacity:.6">Classe C: mais ${c.length} com ${eurAnd(c.reduce((s, x) => s + x.valor, 0))}</summary>${c.map(linha).join("")}</details>` : ""}
    </div>`;
}

// ── Calcular e aprovar ───────────────────────────────────────
function abrirFormCronograma() {
    const pac = ordenarPacotes(_andamento.fases, _crono.pacotes);
    const comDatas = pac.find(p => p.data_inicio_prevista);
    const hoje = hojeISO();
    // Por defeito: a segunda-feira seguinte, ou o início que já tinha
    const seg = cronoMaisDias(hoje, ((8 - cronoData(hoje).getUTCDay()) % 7) || 7);
    const pessoas = 3;
    _crono.form = {
        obraId: _crono.obraId, inicio: comDatas?.data_inicio_prevista || seg, pessoas,
        linhas: pac.map(p => ({ id: p.id, nome: p.nome, fase_id: p.fase_id, concluido: !!p.concluido, horas: Number(p.horas_orcamento || 0),
            base: p.base_dias || null, escrito: p.dias_previstos != null, dias: p.concluido ? null : diasDaEquipa(p, pessoas), paralelo: !!p.em_paralelo,
            espera: p.espera_data || null })),
    };
    _crono.previa = null;
    desenharAndamento();
}

function htmlFormCronograma() {
    const f = _crono.form;
    const nomeFase = id => _andamento.fases.find(x => x.id === id)?.nome || "Sem fase";
    const semDias = f.linhas.filter(l => !l.concluido && l.dias == null).length;
    const linhas = f.linhas.map((l, i) => l.concluido ? "" : `<div style="display:grid;grid-template-columns:minmax(0,1fr) 70px auto;gap:4px 8px;align-items:center;padding:5px 0;border-top:1px solid rgba(255,255,255,.05);font-size:12px">
        <div style="min-width:0"><div style="opacity:.55;font-size:11px">${esc(nomeFase(l.fase_id))}</div><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l.nome)}</div></div>
        <input type="number" min="0" step="0.5" value="${l.dias ?? ""}" placeholder="?" title="Dias de trabalho da equipa (dias úteis)" oninput="cronoDias(${i}, this.value)" style="font-size:12px;text-align:right">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            ${l.escrito ? htmlBaseDias("manual") : htmlBaseDias(l.base, l.horas ? `${Math.round(l.horas)} h de uma pessoa` : "")}
            ${l.espera ? `<span style="font-size:11px;color:#e0b07a" title="Não começa antes desta data (muda-se no cartão do cronograma)">⏳ ${dataAnd(l.espera)}</span>` : ""}
            ${i ? `<label style="font-size:11px;opacity:.8;display:flex;gap:4px;align-items:center;white-space:nowrap"><input type="checkbox" ${l.paralelo ? "checked" : ""} onchange="_crono.form.linhas[${i}].paralelo=this.checked"> ao mesmo tempo que o anterior</label>` : ""}
        </div>
    </div>`).join("");
    const previa = _crono.previa;
    return `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
            <label style="font-size:12px;opacity:.8">Início<input type="date" value="${f.inicio}" onchange="_crono.form.inicio=this.value"></label>
            <label style="font-size:12px;opacity:.8">Pessoas na equipa<input type="number" min="1" max="20" value="${f.pessoas}" style="width:80px" onchange="cronoPessoas(this.value)"></label>
            <div style="font-size:11px;opacity:.6;flex:1 1 220px">Os dias de cada pacote vêm das horas previstas ÷ 8 ÷ pessoas. Corrige o que estiver mal: fica «à mão».</div>
        </div>
        ${semDias ? `<div style="font-size:12px;color:#e0b07a;margin-bottom:6px">${semDias} pacote(s) sem horas previstas: escreve os dias (vazio conta 1 dia).</div>` : ""}
        <div style="max-height:360px;overflow-y:auto;margin-bottom:10px">${linhas}</div>
        ${previa ? `<div style="font-size:13px;margin:6px 0">Entrega prevista: <b>${dataAnd(previa.fim)}</b></div>${htmlBarrasCronograma(_crono.pacotes, hojeISO(), previa.porId)}` : ""}
        <div id="cronoMsg" style="font-size:12px;color:#e09486;min-height:16px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
            <button class="btn-secondary" onclick="_crono.form=null;_crono.previa=null;desenharAndamento()">Cancelar</button>
            <button class="btn-secondary" onclick="verCronograma()">Ver as barras</button>
            <button class="btn-primary" id="btnAprovarCrono" onclick="aprovarCronograma()">Aprovar cronograma</button>
        </div>`;
}

function cronoDias(i, v) {
    const l = _crono.form?.linhas[i];
    if (!l) return;
    const n = Number(String(v).replace(",", "."));
    l.dias = v === "" || !Number.isFinite(n) || n < 0 ? null : n;
    l.escrito = true;
}

function cronoPessoas(v) {
    const f = _crono.form;
    f.pessoas = Math.max(1, Math.min(20, Number(v) || 1));
    // Os dias escritos à mão ficam; os outros recalculam-se
    f.linhas.forEach(l => { if (!l.concluido && !l.escrito) l.dias = l.horas > 0 ? Math.max(0.5, Math.ceil(l.horas / 8 / f.pessoas * 2) / 2) : null; });
    _crono.previa = null;
    desenharAndamento();
}

function previaCronograma() {
    const f = _crono.form;
    if (!f?.inicio) return null;
    const res = calcularCronograma(f.linhas.map(l => ({ id: l.id, dias: l.concluido ? null : (l.dias ?? 1), paralelo: l.paralelo, espera: l.espera })), f.inicio, FERIADOS);
    return { lista: res, porId: Object.fromEntries(res.map(r => [r.id, r])), fim: res.map(r => r.fim).sort().pop() };
}

async function verCronograma() {
    const f = _crono.form;
    if (!f?.inicio) return;
    await carregarFeriados(f.inicio.slice(0, 4), String(Number(f.inicio.slice(0, 4)) + 1), String(Number(f.inicio.slice(0, 4)) + 2));
    _crono.previa = previaCronograma();
    desenharAndamento();
}

async function aprovarCronograma() {
    const f = _crono.form;
    if (!f) return;
    const msg = t => { const el = document.getElementById("cronoMsg"); if (el) el.textContent = t; };
    if (!f.inicio) return msg("Escolhe o dia de início.");
    await carregarFeriados(f.inicio.slice(0, 4), String(Number(f.inicio.slice(0, 4)) + 1), String(Number(f.inicio.slice(0, 4)) + 2));
    const previa = previaCronograma();
    if (!previa?.lista.length) return msg("Não há pacotes por fazer para pôr no tempo.");
    const btn = document.getElementById("btnAprovarCrono");
    if (btn) { btn.disabled = true; btn.textContent = "A gravar…"; }
    try {
        const porLinha = Object.fromEntries(f.linhas.map(l => [l.id, l]));
        const res = await Promise.all(previa.lista.map(r => {
            const l = porLinha[r.id];
            const dados = { data_inicio_prevista: r.inicio, data_fim_prevista: r.fim, em_paralelo: !!l.paralelo };
            if (l.escrito) Object.assign(dados, { dias_previstos: l.dias ?? 1, base_dias: "manual" });
            return SB.from("obra_servicos").update(dados).eq("id", r.id);
        }));
        const e1 = res.find(r => r.error)?.error;
        if (e1) throw new Error(e1.message);
        const fasesDatas = datasDasFases(previa.lista.map(r => ({ ...r, fase_id: porLinha[r.id].fase_id })));
        const res2 = await Promise.all(Object.entries(fasesDatas).map(([id, d]) =>
            SB.from("obra_fases").update({ data_inicio: d.inicio, data_fim: d.fim }).eq("id", id)));
        const e2 = res2.find(r => r.error)?.error;
        if (e2) throw new Error("fases: " + e2.message);
        _crono.form = null; _crono.previa = null;
        await carregarPainelAndamento();
        msgAndamento(`Cronograma aprovado: entrega a ${dataAnd(previa.fim)}. O cliente vê as datas das fases visíveis.`);
    } catch (e) {
        console.error("aprovarCronograma:", e);
        // São várias gravações seguidas, sem transacção: a meio do caminho já
        // há pacotes com datas novas. Aprovar outra vez escreve as mesmas
        // datas por cima e acaba o trabalho — por isso o caminho é esse, e não
        // deixar o Alcindo a pensar que não ficou nada gravado.
        msg("Não foi possível gravar tudo (" + e.message + "). Parte das datas pode já estar gravada: carrega outra vez em «Aprovar cronograma» para terminar.");
        if (btn) { btn.disabled = false; btn.textContent = "Aprovar cronograma"; }
    }
}

async function empurrarCronogramaObra(ancora, dias) {
    const mud = empurrarCronograma(_crono.pacotes, ancora, dias, FERIADOS);
    if (!mud.length) return;
    if (!confirm(`Empurrar ${mud.length} pacote(s) ${dias} dia(s) úteis? As datas das fases acompanham.`)) return;
    const res = await Promise.all(mud.map(m => SB.from("obra_servicos")
        .update({ data_inicio_prevista: m.inicio, data_fim_prevista: m.fim }).eq("id", m.id)));
    const e1 = res.find(r => r.error)?.error;
    if (e1) {
        // Empurrar SOMA dias às datas que lá estão: repetir às cegas mexia
        // duas vezes nos pacotes que já andaram. O ecrã passa a mostrar o que
        // ficou mesmo gravado, em vez das datas antigas.
        await carregarPainelAndamento();
        return msgAndamento("Não foi possível empurrar tudo (" + e1.message
            + "). Parte dos pacotes pode já ter andado: confere as datas antes de repetir, senão andam duas vezes.", "err");
    }
    // As fases tiram as datas de todos os pacotes, já com as novas
    const novas = Object.fromEntries(mud.map(m => [m.id, m]));
    const todos = _crono.pacotes.map(p => ({ fase_id: p.fase_id, inicio: novas[p.id]?.inicio ?? p.data_inicio_prevista, fim: novas[p.id]?.fim ?? p.data_fim_prevista }));
    const fasesMudadas = new Set(mud.map(m => m.fase_id).filter(Boolean));
    const fd = datasDasFases(todos);
    const res2 = await Promise.all([...fasesMudadas].filter(id => fd[id]).map(id =>
        SB.from("obra_fases").update({ data_inicio: fd[id].inicio, data_fim: fd[id].fim }).eq("id", id)));
    const e2 = res2.find(r => r.error)?.error;
    await carregarPainelAndamento();
    msgAndamento(e2 ? "Pacotes empurrados, mas as datas das fases falharam: " + e2.message : `${mud.length} pacote(s) empurrados ${dias} dia(s).`, e2 ? "err" : "ok");
}

async function gerarTarefasCronograma() {
    const obraId = _crono.obraId;
    const hoje = hojeISO(), ate = cronoMaisDias(hoje, CRONO_DIAS_TAREFAS - 1);
    await carregarFeriados(hoje.slice(0, 4), ate.slice(0, 4));
    const ids = _crono.pacotes.map(p => p.id);
    const { data: ja, error } = await SB.from("tarefas").select("obra_servico_id, data_prevista")
        .in("obra_servico_id", ids).gte("data_prevista", hoje).lte("data_prevista", ate);
    if (error) return msgAndamento("Não foi possível ver as tarefas que já existem: " + error.message, "err");
    const existentes = new Set((ja || []).map(t => `${t.obra_servico_id}|${t.data_prevista}`));
    const novas = tarefasPropostas(_crono.pacotes, hoje, ate, FERIADOS, existentes);
    if (!novas.length) return msgAndamento("Não há nada a propor: as próximas 3 semanas já têm os cartões do cronograma, ou nenhum pacote cai nelas.");
    if (!confirm(`Propor ${novas.length} tarefa(s) no Planeamento, de ${dataAnd(novas[0].data)} a ${dataAnd(novas[novas.length - 1].data)}?\n\nFicam a tracejado e sem pessoas até as aprovares lá.`)) return;
    const { error: e2 } = await SB.from("tarefas").insert(novas.map(t => ({
        obra_id: obraId, obra_servico_id: t.obra_servico_id, descricao: t.nome.slice(0, 200),
        data_prevista: t.data, duracao_horas: 8, estado: "planeada", proposta: true,
    })));
    if (e2) return msgAndamento("Não foi possível criar as tarefas: " + e2.message, "err");
    msgAndamento(`${novas.length} tarefa(s) propostas no Planeamento. Aprova-as lá e põe as pessoas.`);
}
