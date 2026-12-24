// =======================================================
// ANDAMENTO DA OBRA (separador do painel da obra)
// Três partes, todas visíveis ao cliente na Área do cliente:
//   - Fases: linha do tempo simples com datas e estado (sem percentagens).
//     Uma obra sem fases pode começar com as fases-tipo de cada tipo de obra,
//     ou com a sugestão do assistente a partir do orçamento aceite (função
//     sugerir-fases). Os pacotes da obra (obra_servicos) são as subfases:
//     cada um liga-se a uma fase por fase_id e aparece por baixo dela.
//   - Autos de medição: a % feita (acumulada) de cada serviço da obra; o
//     valor do auto é o que essa % acrescenta ao auto anterior, sem IVA.
//     A fatura continua a sair do TOCONLINE: o auto é o pedido de pagamento.
//   - Diário: monta-se sozinho com as presenças, as tarefas do planeamento e
//     as fotos de cada dia; só a nota do dia se escreve (o cliente vê as
//     notas marcadas como visíveis).
// Tabelas em andamento.sql. Usa _painelObraActual, SB e esc do admin.js /
// config.js.
// =======================================================

// Fases-tipo por tipo de obra: só um ponto de partida, editam-se à vontade
const FASES_TIPO = {
    alvenaria: { nome: "Construção nova (alvenaria)", fases: [
        "Estaleiro e implantação", "Fundações", "Estrutura", "Alvenarias", "Cobertura",
        "Redes (águas, esgotos, eletricidade)", "Caixilharia", "Isolamento e capoto",
        "Rebocos e estuques", "Revestimentos e pavimentos", "Carpintarias e loiças",
        "Pinturas", "Arranjos exteriores e limpeza final"] },
    remodelacao: { nome: "Remodelação", fases: [
        "Demolições e remoções", "Redes (águas, esgotos, eletricidade)", "Paredes e alvenarias",
        "Tetos e estuques", "Revestimentos e pavimentos", "Cozinha e casas de banho",
        "Carpintarias e caixilharia", "Pinturas", "Limpeza e entrega"] },
    steelframe: { nome: "Steel frame", fases: [
        "Fundações / laje", "Estrutura LSF", "Cobertura", "Fechamento exterior (OSB e membrana)",
        "Caixilharia", "Redes (águas, esgotos, eletricidade)", "Isolamento e placas interiores",
        "Capoto / revestimento exterior", "Acabamentos interiores", "Pinturas", "Limpeza e entrega"] },
};

const ESTADOS_FASE = {
    por_fazer:  { nome: "Por fazer",  cor: "rgba(255,255,255,.45)", bg: "rgba(255,255,255,.07)" },
    a_decorrer: { nome: "A decorrer", cor: "var(--primary)",        bg: "rgba(181,136,99,.15)" },
    concluida:  { nome: "Concluída",  cor: "#8fbfa0",               bg: "rgba(143,191,160,.15)" },
};

const ESTADOS_AUTO = {
    rascunho: { nome: "Rascunho", dica: "Só tu vês" },
    enviado:  { nome: "Enviado",  dica: "O cliente vê na Área do cliente" },
    faturado: { nome: "Faturado", dica: "Já tem fatura no TOCONLINE; o cliente continua a ver" },
};

let _andamento = { fases: [], autos: [], servicos: [], diario: [], registos: [], tarefas: [], fotos: [] };
const DIAS_DIARIO = 30;
let _autoEmEdicao = null;   // null, ou { id|null, numero, data, taxa_iva, notas, estado, pct: {servico_id: %} }

// "50/30/20" -> [50, 80, 100] (% acumulada no fim de cada prestação)
const partesPlano = txt => String(txt || "").replace(/,/g, ".").split(/[\/;+ ]+/).map(Number).filter(n => n > 0);
function planoAcumulado(txt) {
    const partes = partesPlano(txt);
    let acum = 0;
    return partes.map(p => (acum = Math.min(100, Math.round((acum + p) * 100) / 100)));
}

const eurAnd = v => Number(v || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const dataAnd = d => d ? d.split("-").reverse().join("/") : "";
const arred2 = v => Math.round(Number(v || 0) * 100) / 100;
// O que um auto cobra de um serviço: o acumulado até esta % menos o acumulado
// até à anterior, cada um arredondado ao cêntimo. Assim os autos somam sempre
// o valor do serviço, sem cêntimos a mais ou a menos.
const valorAutoServico = (valor, pct, ant) => arred2(arred2(Number(valor || 0) * pct / 100) - arred2(Number(valor || 0) * ant / 100));
// Sem plano gravado (null) é "sem plano"; só a coluna em falta (SQL por correr) usa o habitual
const planoDaObra = () => _painelObraActual.plano_pagamentos === undefined ? "50/30/20" : (_painelObraActual.plano_pagamentos || "");

function msgAndamento(texto, tipo = "ok") {
    const el = document.getElementById("andamentoMsg");
    if (!el) return;
    el.textContent = texto;
    el.style.color = tipo === "err" ? "#e09486" : "#8fbfa0";
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.textContent = ""; }, 5000);
}

async function carregarPainelAndamento() {
    const obraId = _painelObraActual?.id;
    const el = document.getElementById("painelTab-andamento");
    if (!obraId || !el) return;
    if (_andamento.obraId !== obraId) _autoEmEdicao = null;   // outra obra: fecha o auto aberto
    el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.5">A carregar...</div>`;

    const desde = new Date(Date.now() - DIAS_DIARIO * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
    const hoje  = hojeISO();
    const servicosDaObra = campos => SB.from("obra_servicos").select(campos).eq("obra_id", obraId).order("ordem").order("created_at");
    const [fasesRes, autosRes, servRes0, diarioRes, regRes, tarRes, fotRes, contasRes, orcsRes, pubsRes] = await Promise.all([
        SB.from("obra_fases").select("*").eq("obra_id", obraId).order("ordem").order("created_at"),
        SB.from("autos_medicao").select("*, auto_linhas(obra_servico_id, percentagem, valor)").eq("obra_id", obraId).order("numero"),
        servicosDaObra("id, nome, valor_orcamento, ordem, percentagem, concluido, fase_id"),
        SB.from("obra_diario").select("*").eq("obra_id", obraId).gte("data", desde),
        SB.from("registos_admin").select("data, horas, observacoes, funcionarios(nome)")
            .eq("obra_id", obraId).eq("tipo", "presenca").gte("data", desde).lte("data", hoje),
        // As propostas do cronograma ainda por aprovar não entram no diário (o cliente vê-o)
        (async () => {
            const q = c => SB.from("tarefas").select(c)
                .eq("obra_id", obraId).gte("data_prevista", desde).lte("data_prevista", hoje).neq("estado", "cancelada");
            const r = await q("data_prevista, descricao, estado, proposta");
            return r.error ? q("data_prevista, descricao, estado") : { ...r, data: (r.data || []).filter(t => !t.proposta) };
        })(),
        SB.from("obra_documentos").select("id, nome_ficheiro, mime, created_at")
            .eq("obra_id", obraId).eq("tipo", "foto").gte("created_at", desde),
        SB.from("obras").select("mostrar_contas_cliente").eq("id", obraId).maybeSingle(),
        SB.from("orcamentos").select("id, numero").eq("obra_id", obraId).eq("estado", "aceite").order("data"),
        SB.from("obra_publicacoes")
            .select("id, texto, problema, urgente, estado, resolucao, created_at, funcionarios(nome), obra_documentos(id, nome_ficheiro, mime)")
            .eq("obra_id", obraId).order("created_at", { ascending: false }),
    ]);
    // Sem o SQL novo não há fase_id: lê os pacotes sem a ligação às fases
    const servRes = servRes0.error ? await servicosDaObra("id, nome, valor_orcamento, ordem") : servRes0;
    const erro = fasesRes.error || autosRes.error || servRes.error || diarioRes.error;
    if (erro) {
        el.innerHTML = `<div style="padding:24px;text-align:center;color:#e09486">Não foi possível carregar o andamento: ${esc(erro.message)}</div>`;
        return;
    }
    _andamento = { obraId, fases: fasesRes.data || [], autos: autosRes.data || [], servicos: servRes.data || [],
        diario: diarioRes.data || [], registos: regRes.data || [], tarefas: tarRes.data || [], fotos: fotRes.data || [],
        // null = a coluna ainda não existe (SQL por correr): não se mostra a opção
        contasCliente: contasRes.error ? null : !!contasRes.data?.mostrar_contas_cliente,
        orcsAceites: orcsRes.data || [], comFaseId: !servRes0.error,
        pubs: pubsRes.error ? [] : (pubsRes.data || []) };
    // Cronograma e curva ABC (cronograma.js)
    if (typeof carregarCronograma === "function") {
        try { await carregarCronograma(obraId); } catch (e) { console.warn("carregarCronograma", e); }
    }
    // Trabalhos a mais e remates (obra-entrega.js)
    if (typeof carregarEntrega === "function") {
        try { await carregarEntrega(obraId); } catch (e) { console.warn("carregarEntrega", e); }
    }
    if (_painelObraActual?.id !== obraId) return;   // mudou de obra entretanto
    desenharAndamento();
}

function desenharAndamento() {
    const el = document.getElementById("painelTab-andamento");
    if (!el) return;
    el.innerHTML = `
        <div id="andamentoMsg" style="font-size:12px;min-height:16px;margin:4px 0"></div>
        ${htmlPublicacoesEquipa()}
        <div class="card" style="margin:0 0 14px">${htmlFases()}</div>
        ${(h => h ? `<div class="card" style="margin:0 0 14px">${h}</div>` : "")(typeof htmlCronograma === "function" ? htmlCronograma() : "")}
        <div class="card" style="margin:0 0 14px">${_autoEmEdicao ? htmlEditorAuto() : htmlAutos()}</div>
        <div class="card" style="margin:0">${htmlDiario()}</div>
        ${typeof htmlCartoesEntrega === "function" ? htmlCartoesEntrega() : ""}`;
    if (_autoEmEdicao) recalcularAuto();
    if (_pubDestacada) document.getElementById("pub-" + _pubDestacada)?.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ── Da equipa ────────────────────────────────────────────────
// O que a equipa publicou desta obra: problemas em aberto primeiro. É aqui
// que o "Ver na obra" dos avisos aterra e onde se responde a quem publicou.
let _pubDestacada = null;

function htmlPublicacoesEquipa() {
    const pubs = _andamento.pubs || [];
    if (!pubs.length) return "";
    const abertos = pubs.filter(p => p.estado === "aberto").length;
    const quando = d => new Date(d).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const linha = p => {
        const aberto = p.estado === "aberto";
        const fotos = (p.obra_documentos || []).map(d =>
            `<a href="#" onclick="abrirDocumentoObra('${d.id}');return false" title="${esc(d.nome_ficheiro || "Foto")}" style="font-size:16px;text-decoration:none">${/^video\//i.test(d.mime || "") ? "🎬" : "📷"}</a>`).join(" ");
        return `<div id="pub-${p.id}" style="padding:8px;border-top:1px solid rgba(255,255,255,.06);font-size:12px${
            _pubDestacada === p.id ? ";background:rgba(181,136,99,.12);border-radius:8px" : ""}">
            <div style="font-weight:600;font-size:13px">${p.problema ? (p.urgente ? "🔴 Urgente" : "⚠️ Problema") : "📷 Publicação"} · ${esc(p.funcionarios?.nome || "Equipa")}</div>
            <div style="opacity:.55">${esc(quando(p.created_at))}${aberto ? " · em aberto" : p.estado === "resolvido" ? " · resolvido ✓" : ""}</div>
            ${p.texto ? `<div style="white-space:pre-wrap;margin:4px 0;font-size:13px">${esc(p.texto)}</div>` : ""}
            ${fotos ? `<div style="margin:4px 0">${fotos}</div>` : ""}
            ${p.resolucao ? `<div style="margin:4px 0;padding:6px 8px;border-radius:6px;background:rgba(181,136,99,.12);white-space:pre-wrap">💬 ${esc(p.resolucao)}</div>` : ""}
            ${aberto ? `<textarea id="pubResp-${p.id}" rows="2" maxlength="2000" placeholder="${
                p.resolucao ? "Outra resposta a quem publicou" : "A tua resposta a quem publicou (vê-a no telemóvel)"}"></textarea>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
                <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="responderPublicacao('${p.id}', false)" title="Manda a resposta sem fechar o problema">💬 Enviar resposta</button>
                <button class="btn-primary" style="padding:4px 12px;font-size:12px" onclick="responderPublicacao('${p.id}', true)">✓ Resolvido</button>
            </div>` : ""}
        </div>`;
    };
    return `<div class="card" style="margin:0 0 14px">
        <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6;margin-bottom:6px">Da equipa${
            abertos ? ` · ${abertos} em aberto` : ""}</div>
        ${pubs.slice().sort((a, b) => (b.estado === "aberto") - (a.estado === "aberto")).map(linha).join("")}
    </div>`;
}

async function responderPublicacao(id, resolver) {
    const txt = document.getElementById("pubResp-" + id)?.value.trim();
    if (!resolver && !txt) return msgAndamento("Escreve a resposta.", "err");
    try { await publicacaoResponder(id, txt, resolver); }
    catch (e) { return msgAndamento("Não foi possível gravar: " + e.message, "err"); }
    _pubDestacada = id;
    if (typeof listaMudou === "function") listaMudou();
    await carregarPainelAndamento();   // redesenha: a mensagem vai depois
    msgAndamento(resolver ? "Resolvido. Quem publicou vê a resposta no telemóvel." : "Resposta enviada. Quem publicou vê-a no telemóvel.");
}

// ── Fases ────────────────────────────────────────────────────
function htmlFases() {
    const titulo = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6">Fases da obra</div>
        ${_andamento.fases.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap">
            ${btnSugerirFases()}
            <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="mostrarTrocaFases()" title="Substituir pelas fases de outro tipo de obra">Trocar fases</button>
            <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="novaFase()">+ Fase</button>
        </div>` : ""}
    </div>
    ${_andamento.fases.length ? `<div id="trocaFases" style="display:none;margin-bottom:10px;padding:10px;border-radius:8px;background:rgba(255,255,255,.04)">
        <div style="font-size:12px;opacity:.75;margin-bottom:8px">Substituir as fases desta obra pelas de:</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${Object.entries(FASES_TIPO).map(([k, t]) =>
                `<button class="btn-secondary" style="font-size:12px" onclick="trocarFasesTipo('${k}')">${esc(t.nome)}</button>`).join("")}
            <button class="btn-secondary" style="font-size:12px;opacity:.7" onclick="desenharAndamento()">Cancelar</button>
        </div>
    </div>` : ""}`;

    if (!_andamento.fases.length) {
        return titulo + (_andamento.orcsAceites?.length ? `<div style="font-size:13px;opacity:.7;margin-bottom:8px">Esta obra ainda não tem fases. O assistente propõe-nas a partir do orçamento aceite:</div>
            <div style="margin-bottom:12px">${btnSugerirFases()}</div>
            <div style="font-size:12px;opacity:.55;margin-bottom:8px">Ou começa com as fases habituais e depois ajusta:</div>`
            : `<div style="font-size:13px;opacity:.7;margin-bottom:10px">Esta obra ainda não tem fases. Começa com as fases habituais e depois ajusta:</div>`) + `
            <div style="display:flex;gap:8px;flex-wrap:wrap">
                ${Object.entries(FASES_TIPO).map(([k, t]) =>
                    `<button class="btn-secondary" style="font-size:12px" onclick="criarFasesTipo('${k}')">${esc(t.nome)}</button>`).join("")}
                <button class="btn-secondary" style="font-size:12px;opacity:.7" onclick="novaFase()">Uma fase de cada vez</button>
            </div>`;
    }

    const linhas = _andamento.fases.map((f, i) => {
        const e = ESTADOS_FASE[f.estado] || ESTADOS_FASE.por_fazer;
        return `<div class="fase-linha" style="display:grid;grid-template-columns:1fr auto;gap:6px 10px;align-items:center;padding:8px 0;border-top:${i ? "1px solid rgba(255,255,255,.06)" : "none"}">
            <div style="min-width:0">
                <div style="font-weight:600;font-size:13px">${esc(f.nome)}${f.visivel_cliente ? "" : ` <span title="O cliente não vê esta fase" style="opacity:.5;font-size:11px">🔒</span>`}</div>
                <div style="font-size:11px;opacity:.55">${f.data_inicio || f.data_fim
                    ? `${dataAnd(f.data_inicio) || "?"} → ${dataAnd(f.data_fim) || "?"}` : "Sem datas"}${resumoPacotesFase(f.id)}</div>
            </div>
            <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
                <select onchange="mudarEstadoFase('${f.id}', this.value)" style="font-size:12px;padding:4px 6px;color:${e.cor};background:${e.bg};border-radius:8px;width:auto">
                    ${Object.entries(ESTADOS_FASE).map(([k, v]) => `<option value="${k}"${k === f.estado ? " selected" : ""}>${v.nome}</option>`).join("")}
                </select>
                <button class="btn-acao" title="Subir" onclick="moverFase('${f.id}', -1)"${i ? "" : " disabled style=\"opacity:.25\""}>↑</button>
                <button class="btn-acao" title="Editar" onclick="editarFase('${f.id}')">✏️</button>
                <button class="btn-acao" title="Apagar" style="opacity:.5" onclick="apagarFase('${f.id}')">🗑️</button>
            </div>
            ${htmlPacotesFase(f.id)}
            <div id="faseEd-${f.id}" style="grid-column:1/-1;display:none"></div>
        </div>`;
    }).join("");
    const semFase = _andamento.comFaseId ? _andamento.servicos.filter(s => !s.fase_id || !_andamento.fases.some(f => f.id === s.fase_id)) : [];
    const avisoSemFase = semFase.length && _andamento.servicos.some(s => s.fase_id)
        ? `<div style="font-size:11px;opacity:.6;margin-top:8px">${semFase.length} pacote(s) sem fase. Liga-os à fase no separador Serviços (✏️ › Fase da obra).</div>` : "";
    return titulo + linhas + avisoSemFase + `<div id="faseEd-nova" style="display:none"></div>`;
}

// ── Pacotes (subfases) de cada fase ──────────────────────────
const pctPacoteAnd = s => s?.concluido ? 100 : Math.max(0, Math.min(100, Number(s?.percentagem || 0)));

function pacotesDaFase(faseId) {
    return _andamento.comFaseId ? _andamento.servicos.filter(s => s.fase_id === faseId) : [];
}

// % da fase pesada pelo valor dos pacotes (por igual se não houver valores)
function pctFase(pacotes) {
    const total = pacotes.reduce((t, s) => t + Number(s.valor_orcamento || 0), 0);
    if (!pacotes.length) return null;
    return total > 0
        ? pacotes.reduce((t, s) => t + Number(s.valor_orcamento || 0) * pctPacoteAnd(s), 0) / total
        : pacotes.reduce((t, s) => t + pctPacoteAnd(s), 0) / pacotes.length;
}

function resumoPacotesFase(faseId) {
    const p = pacotesDaFase(faseId);
    if (!p.length) return "";
    const valor = p.reduce((t, s) => t + Number(s.valor_orcamento || 0), 0);
    return ` · ${p.length} pacote${p.length > 1 ? "s" : ""}${valor ? " · " + eurAnd(valor) : ""} · ${Math.round(pctFase(p))}% feito`;
}

function htmlPacotesFase(faseId) {
    const p = pacotesDaFase(faseId);
    if (!p.length) return "";
    return `<div style="grid-column:1/-1;display:flex;flex-direction:column;gap:2px;padding-left:12px;border-left:2px solid rgba(255,255,255,.08)">
        ${p.map(s => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;opacity:.8">
            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.nome)}</span>
            <span style="white-space:nowrap;opacity:.7">${s.valor_orcamento != null ? eurAnd(s.valor_orcamento) + " · " : ""}${Math.round(pctPacoteAnd(s))}%</span>
        </div>`).join("")}
    </div>`;
}

async function criarFasesTipo(tipo) {
    const t = FASES_TIPO[tipo];
    if (!t || _andamento.fases.length) return;
    const { error } = await SB.from("obra_fases").insert(t.fases.map((nome, i) => ({
        obra_id: _painelObraActual.id, nome, ordem: i + 1,
    })));
    if (error) return msgAndamento("Não foi possível criar as fases: " + error.message, "err");
    await carregarPainelAndamento();
    msgAndamento(`${t.fases.length} fases criadas. Apaga as que não se aplicam e põe as datas.`);
}

function mostrarTrocaFases() {
    const el = document.getElementById("trocaFases");
    if (el) el.style.display = el.style.display === "none" ? "block" : "none";
}

// Escolheu o tipo de obra errado: apaga as fases e cria as do tipo certo
async function trocarFasesTipo(tipo) {
    const t = FASES_TIPO[tipo];
    if (!t) return;
    const n = _andamento.fases.length;
    const mexidas = _andamento.fases.filter(f => f.estado !== "por_fazer" || f.data_inicio || f.data_fim).length;
    if (!confirm(`Trocar as ${n} fases atuais pelas ${t.fases.length} de "${t.nome}"?` +
        (mexidas ? `\n\n${mexidas} fase(s) já têm estado ou datas: perdem-se e tens de as marcar outra vez.` : ""))) return;
    const { error: errDel } = await SB.from("obra_fases").delete().eq("obra_id", _painelObraActual.id);
    if (errDel) return msgAndamento("Não foi possível apagar as fases atuais: " + errDel.message, "err");
    _andamento.fases = [];
    await criarFasesTipo(tipo);
}

function formFase(f) {
    const id = f?.id || "nova";
    return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;padding:10px;margin-top:6px;border-radius:8px;background:rgba(255,255,255,.04)">
        <label style="grid-column:1/-1;font-size:11px;opacity:.7">Nome<input id="faseNome-${id}" value="${esc(f?.nome || "")}" maxlength="120"></label>
        <label style="font-size:11px;opacity:.7">Início<input type="date" id="faseIni-${id}" value="${f?.data_inicio || ""}"></label>
        <label style="font-size:11px;opacity:.7">Fim previsto<input type="date" id="faseFim-${id}" value="${f?.data_fim || ""}"></label>
        <label style="grid-column:1/-1;font-size:12px;display:flex;gap:6px;align-items:center"><input type="checkbox" id="faseVis-${id}" style="width:auto"${f?.visivel_cliente === false ? "" : " checked"}> O cliente vê esta fase</label>
        <div style="grid-column:1/-1;display:flex;gap:6px">
            <button class="btn-primary" style="padding:4px 14px;font-size:12px" onclick="gravarFase('${f?.id || ""}')">Gravar</button>
            <button class="btn-secondary" style="padding:4px 14px;font-size:12px" onclick="desenharAndamento()">Cancelar</button>
        </div>
    </div>`;
}

function novaFase() {
    desenharAndamento();
    const box = document.getElementById("faseEd-nova");
    if (box) {
        box.innerHTML = formFase(null);
        box.style.display = "block";
    } else {
        // Ainda sem fases: o formulário entra no lugar dos botões
        document.querySelector("#painelTab-andamento .card").insertAdjacentHTML("beforeend", formFase(null));
    }
    document.getElementById("faseNome-nova")?.focus();
}

function editarFase(id) {
    desenharAndamento();
    const f = _andamento.fases.find(x => x.id === id);
    const box = document.getElementById("faseEd-" + id);
    if (!f || !box) return;
    box.innerHTML = formFase(f);
    box.style.display = "block";
}

async function gravarFase(id) {
    const k = id || "nova";
    const v = s => document.getElementById(`${s}-${k}`);
    const nome = v("faseNome").value.trim();
    if (!nome) return msgAndamento("Escreve o nome da fase.", "err");
    const ini = v("faseIni").value || null, fim = v("faseFim").value || null;
    if (ini && fim && fim < ini) return msgAndamento("A data de fim é anterior à de início.", "err");
    const dados = { nome, data_inicio: ini, data_fim: fim, visivel_cliente: v("faseVis").checked };
    const { error } = id
        ? await SB.from("obra_fases").update(dados).eq("id", id)
        : await SB.from("obra_fases").insert({ ...dados, obra_id: _painelObraActual.id,
            ordem: Math.max(0, ..._andamento.fases.map(f => f.ordem || 0)) + 1 });
    if (error) return msgAndamento("Não foi possível gravar a fase: " + error.message, "err");
    await carregarPainelAndamento();
}

// O estado da fase e a % dos pacotes andam juntos: "Concluída" põe os
// pacotes da fase a 100%; tirar de "Concluída" pergunta se baixa a % (sem
// confirmar, os pacotes ficam como estão). No sentido contrário (a % dos
// pacotes muda o estado da fase) trata a base de dados (fases_sincronizar.sql).
async function mudarEstadoFase(id, estado) {
    const f = _andamento.fases.find(x => x.id === id);
    const pacotes = pacotesDaFase(id);
    const ids = pacotes.map(s => s.id);
    let updPac = null;
    if (estado === "concluida" && pacotes.some(s => pctPacoteAnd(s) < 100)) {
        updPac = { percentagem: 100, concluido: true, concluido_em: hojeISO() };
    } else if (f?.estado === "concluida" && estado !== "concluida" && pacotes.some(s => pctPacoteAnd(s) >= 100)
        && confirm(`Os pacotes de "${f.nome}" estão a 100%. Pô-los a 0%?\n\nOK: ficam a 0% (o cliente vê 0% nesta fase).\nCancelar: a % fica como está; acertas no separador Serviços.`)) {
        updPac = { percentagem: 0, concluido: false, concluido_em: null };
    }
    if (updPac && ids.length) {
        const { error } = await SB.from("obra_servicos").update(updPac).in("id", ids);
        if (error) return msgAndamento("Não foi possível mudar a % dos pacotes: " + error.message, "err");
    }
    // Depois dos pacotes: a base de dados pode ter mexido no estado ao
    // gravá-los, e o que o Alcindo escolheu aqui é o que fica
    const { error } = await SB.from("obra_fases").update({ estado }).eq("id", id);
    if (error) return msgAndamento("Não foi possível mudar o estado: " + error.message, "err");
    if (updPac) return carregarPainelAndamento();
    if (f) f.estado = estado;
    desenharAndamento();
}

async function moverFase(id, dir) {
    const lista = _andamento.fases;
    const i = lista.findIndex(f => f.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    // Renumera tudo: as fases-tipo e as novas podem ter ordens repetidas
    const res = await Promise.all(lista.map((f, n) => SB.from("obra_fases").update({ ordem: n + 1 }).eq("id", f.id)));
    const erro = res.find(r => r.error)?.error;
    if (erro) msgAndamento("Não foi possível mudar a ordem: " + erro.message, "err");
    await carregarPainelAndamento();
}

async function apagarFase(id) {
    const f = _andamento.fases.find(x => x.id === id);
    if (!f || !confirm(`Apagar a fase "${f.nome}"?`)) return;
    const { error } = await SB.from("obra_fases").delete().eq("id", id);
    if (error) return msgAndamento("Não foi possível apagar: " + error.message, "err");
    await carregarPainelAndamento();
}

// ── Autos de medição ─────────────────────────────────────────
function totaisAuto(a) {
    const base = (a.auto_linhas || []).reduce((s, l) => s + Number(l.valor || 0), 0);
    const iva  = arred2(base * Number(a.taxa_iva || 0) / 100);
    return { base: arred2(base), iva, total: arred2(base + iva) };
}

// % acumulada de cada serviço nos autos antes do número dado
function pctAnteriores(numero) {
    const pct = {};
    _andamento.autos.filter(a => a.numero < numero).forEach(a =>
        (a.auto_linhas || []).forEach(l => {
            pct[l.obra_servico_id] = Math.max(pct[l.obra_servico_id] || 0, Number(l.percentagem || 0));
        }));
    return pct;
}

function htmlAutos() {
    const servs = _andamento.servicos;
    const totalServ = servs.reduce((s, x) => s + Number(x.valor_orcamento || 0), 0);
    const pedido = _andamento.autos.reduce((s, a) => s + totaisAuto(a).base, 0);

    const titulo = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6">Autos de medição</div>
        ${servs.length ? `<button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="novoAuto()">+ Novo auto</button>` : ""}
    </div>`;

    if (!servs.length) {
        return titulo + `<div style="font-size:13px;opacity:.7">Os autos medem os serviços da obra. Esta obra ainda não tem serviços: aceita o orçamento ou cria os serviços em ✏️ Editar obra › Serviços.</div>`;
    }

    const plano = planoDaObra();
    const linhaPlano = `<div style="font-size:12px;margin-bottom:8px;display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <span style="opacity:.7">Plano de pagamentos:</span>
        <input id="planoPag" value="${esc(plano)}" placeholder="ex.: 50/30/20" style="width:120px;padding:4px 8px;font-size:12px"
            onchange="gravarPlanoPagamentos(this.value)" title="% de cada prestação, separadas por /. Vazio = sem plano.">
        <span style="opacity:.5">% de cada prestação</span>
    </div>`;
    const linhaContas = _andamento.contasCliente == null ? "" : `<label style="font-size:12px;margin-bottom:8px;display:flex;gap:6px;align-items:center;cursor:pointer">
        <input type="checkbox" ${_andamento.contasCliente ? "checked" : ""} onchange="gravarContasCliente(this)">
        <span>Mostrar ao cliente quanto vale a obra, quanto já pagou e quanto falta (sem IVA)</span>
    </label>`;
    const resumo = linhaPlano + linhaContas + `<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12px;margin-bottom:10px;opacity:.85">
        <span>Valor dos serviços: <b>${eurAnd(totalServ)}</b></span>
        <span>Já pedido: <b>${eurAnd(pedido)}</b>${totalServ > 0 ? ` (${Math.round(pedido / totalServ * 100)}%)` : ""}</span>
        <span>Falta: <b>${eurAnd(totalServ - pedido)}</b></span>
        <span style="opacity:.6">sem IVA</span>
    </div>`;

    if (!_andamento.autos.length) {
        return titulo + resumo + `<div style="font-size:13px;opacity:.7">Ainda não há autos. Num auto marcas a percentagem feita de cada serviço (ou a mesma % para todos, se cobras por fases) e a app calcula quanto pedir.</div>`;
    }

    return titulo + resumo + _andamento.autos.slice().reverse().map((a, i) => {
        const t = totaisAuto(a);
        const e = ESTADOS_AUTO[a.estado] || ESTADOS_AUTO.rascunho;
        return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 0;border-top:${i ? "1px solid rgba(255,255,255,.06)" : "none"}">
            <div>
                <div style="font-weight:600;font-size:13px">Auto nº ${a.numero} · ${dataAnd(a.data)}</div>
                <div style="font-size:11px;opacity:.6" title="${esc(e.dica)}">${e.nome} · ${eurAnd(t.base)} + IVA ${Number(a.taxa_iva)}% = <b>${eurAnd(t.total)}</b></div>
            </div>
            <div style="display:flex;gap:4px">
                <button class="btn-acao" title="Abrir" onclick="editarAuto('${a.id}')">✏️</button>
                <button class="btn-acao" title="PDF" onclick="pdfAuto('${a.id}')">📄</button>
                <button class="btn-acao" title="Apagar" style="opacity:.5" onclick="apagarAuto('${a.id}')">🗑️</button>
            </div>
        </div>`;
    }).join("");
}

async function gravarPlanoPagamentos(txt) {
    const plano = txt.trim();
    const soma = Math.round(partesPlano(plano).reduce((s, n) => s + n, 0) * 100) / 100;
    if (plano && Math.abs(soma - 100) > 0.01) msgAndamento(`Atenção: as prestações somam ${soma}% em vez de 100%.`, "err");
    const { error } = await SB.from("obras").update({ plano_pagamentos: plano || null }).eq("id", _painelObraActual.id);
    if (error) return msgAndamento("Não foi possível gravar o plano: " + error.message, "err");
    _painelObraActual.plano_pagamentos = plano || null;
}

async function gravarContasCliente(caixa) {
    const { error } = await SB.from("obras").update({ mostrar_contas_cliente: caixa.checked }).eq("id", _painelObraActual.id);
    if (error) { caixa.checked = !caixa.checked; return msgAndamento("Não foi possível gravar: " + error.message, "err"); }
    _andamento.contasCliente = caixa.checked;
    msgAndamento(caixa.checked ? "O cliente passa a ver as contas desta obra na área dele." : "As contas deixaram de aparecer ao cliente.", "ok");
}

function novoAuto() {
    const ultimo = _andamento.autos[_andamento.autos.length - 1];
    const numero = (ultimo?.numero || 0) + 1;
    const ant = pctAnteriores(numero);
    // Com plano, o auto começa na % acumulada da prestação correspondente
    const prest = planoAcumulado(planoDaObra())[numero - 1];
    _autoEmEdicao = {
        id: null, numero, data: hojeISO(), estado: "rascunho",
        taxa_iva: ultimo ? Number(ultimo.taxa_iva) : 23, notas: "",
        pct: Object.fromEntries(_andamento.servicos.map(s => [s.id, Math.max(ant[s.id] || 0, prest || 0)])),
        prestacao: prest ? `Prestação ${numero} do plano: ${prest}% acumulado. Ajusta se o combinado for outro.` : "",
    };
    desenharAndamento();
}

function editarAuto(id) {
    const a = _andamento.autos.find(x => x.id === id);
    if (!a) return;
    const ant = pctAnteriores(a.numero);
    const pct = Object.fromEntries(_andamento.servicos.map(s => [s.id, ant[s.id] || 0]));
    (a.auto_linhas || []).forEach(l => { pct[l.obra_servico_id] = Number(l.percentagem); });
    // Com autos seguintes, as % ficam fechadas: os seguintes contam a partir destas
    const fechado = _andamento.autos.some(x => x.numero > a.numero);
    _autoEmEdicao = { id: a.id, numero: a.numero, data: a.data, estado: a.estado,
        taxa_iva: Number(a.taxa_iva), notas: a.notas || "", pct, fechado };
    desenharAndamento();
}

function fecharEditorAuto() {
    _autoEmEdicao = null;
    desenharAndamento();
}

function htmlEditorAuto() {
    const a = _autoEmEdicao;
    const ant = pctAnteriores(a.numero);
    const linhas = _andamento.servicos.map(s => `
        <tr data-serv="${s.id}">
            <td style="padding:6px 4px;font-size:13px">${esc(s.nome)}<div style="font-size:11px;opacity:.5">${eurAnd(s.valor_orcamento)}</div></td>
            <td style="padding:6px 4px;font-size:12px;text-align:right;opacity:.6">${Number(ant[s.id] || 0)}%</td>
            <td style="padding:6px 4px;text-align:right"><input type="number" class="auto-pct" min="${Number(ant[s.id] || 0)}" max="100" step="1"
                value="${Number(a.pct[s.id] || 0)}" style="width:72px;text-align:right" oninput="recalcularAuto()"${a.fechado ? " disabled" : ""}></td>
            <td class="auto-valor" style="padding:6px 4px;font-size:13px;text-align:right;white-space:nowrap"></td>
        </tr>`).join("");

    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px">
            <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6">Auto de medição nº ${a.numero}</div>
            <button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="fecharEditorAuto()">Fechar</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:10px">
            <label style="font-size:11px;opacity:.7">Data<input type="date" id="autoData" value="${a.data}"></label>
            <label style="font-size:11px;opacity:.7">IVA %<input type="number" id="autoIva" value="${a.taxa_iva}" min="0" max="23" step="1" oninput="recalcularAuto()"${a.fechado ? " disabled" : ""}></label>
            <label style="font-size:11px;opacity:.7">Estado<select id="autoEstado">
                ${Object.entries(ESTADOS_AUTO).map(([k, v]) => `<option value="${k}"${k === a.estado ? " selected" : ""} title="${esc(v.dica)}">${v.nome}</option>`).join("")}
            </select></label>
            ${a.fechado ? `<div style="font-size:11px;opacity:.6;align-self:end">Já há autos depois deste: só a data, o estado e as notas se podem mudar.</div>` : `<label style="font-size:11px;opacity:.7">Mesma % para todos
                <div style="display:flex;gap:4px"><input type="number" id="autoPctTodos" min="0" max="100" step="1" placeholder="ex.: 30">
                <button class="btn-secondary" style="padding:4px 10px;font-size:12px" onclick="aplicarPctTodos()">Aplicar</button></div></label>`}
        </div>
        ${a.prestacao ? `<div style="font-size:12px;opacity:.7;margin-bottom:8px">${esc(a.prestacao)}</div>` : ""}
        <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse">
            <thead><tr style="font-size:11px;opacity:.55;text-align:right">
                <th style="text-align:left;padding:4px">Serviço</th><th style="padding:4px">Até agora</th><th style="padding:4px">Feito (acumulado)</th><th style="padding:4px">Este auto</th>
            </tr></thead>
            <tbody>${linhas}</tbody>
        </table></div>
        <div id="autoTotais" style="text-align:right;font-size:13px;margin:10px 0"></div>
        <label style="font-size:11px;opacity:.7;display:block">Notas para o cliente<textarea id="autoNotas" rows="2" maxlength="1000">${esc(a.notas)}</textarea></label>
        <div style="font-size:11px;opacity:.55;margin:6px 0 10px">Em "Rascunho" só tu vês. Em "Enviado" ou "Faturado" o cliente vê o auto na Área do cliente.</div>
        <button class="btn-primary" onclick="gravarAuto()">Gravar auto</button>`;
}

function aplicarPctTodos() {
    const v = Number(document.getElementById("autoPctTodos").value);
    if (!(v >= 0 && v <= 100)) return msgAndamento("A percentagem tem de estar entre 0 e 100.", "err");
    document.querySelectorAll("#painelTab-andamento .auto-pct").forEach(inp => {
        inp.value = Math.max(v, Number(inp.min || 0));   // nunca abaixo do que já foi pedido
    });
    recalcularAuto();
}

function recalcularAuto() {
    if (!_autoEmEdicao) return;
    const ant = pctAnteriores(_autoEmEdicao.numero);
    let base = 0;
    document.querySelectorAll("#painelTab-andamento tr[data-serv]").forEach(tr => {
        const s = _andamento.servicos.find(x => x.id === tr.dataset.serv);
        const pct = Math.min(100, Math.max(0, Number(tr.querySelector(".auto-pct").value) || 0));
        _autoEmEdicao.pct[s.id] = pct;
        const valor = valorAutoServico(s.valor_orcamento, pct, ant[s.id] || 0);
        base += valor;
        const td = tr.querySelector(".auto-valor");
        td.textContent = eurAnd(valor);
        td.style.color = valor < 0 ? "#e09486" : "";
    });
    const taxa = Number(document.getElementById("autoIva")?.value) || 0;
    const iva = arred2(base * taxa / 100);
    const el = document.getElementById("autoTotais");
    if (el) el.innerHTML = `${eurAnd(base)} + IVA ${taxa}% ${eurAnd(iva)} = <b style="font-size:16px">${eurAnd(base + iva)}</b>`;
}

async function gravarAuto() {
    const a = _autoEmEdicao;
    if (!a) return;
    recalcularAuto();
    const ant = pctAnteriores(a.numero);
    const baixou = _andamento.servicos.find(s => (a.pct[s.id] || 0) < (ant[s.id] || 0));
    if (baixou) return msgAndamento(`"${baixou.nome}" fica abaixo do que já foi pedido em autos anteriores.`, "err");

    const linhas = _andamento.servicos
        .filter(s => (a.pct[s.id] || 0) > 0)
        .map(s => ({ obra_servico_id: s.id, percentagem: a.pct[s.id],
            valor: valorAutoServico(s.valor_orcamento, a.pct[s.id], ant[s.id] || 0) }));
    if (!linhas.some(l => l.valor !== 0)) return msgAndamento("Este auto não acrescenta nada aos anteriores.", "err");

    const taxa = Number(document.getElementById("autoIva").value) || 0;
    if (taxa < 0 || taxa > 23) return msgAndamento("O IVA tem de estar entre 0 e 23%.", "err");

    const dados = {
        data: document.getElementById("autoData").value || hojeISO(),
        taxa_iva: taxa,
        estado: document.getElementById("autoEstado").value,
        notas: document.getElementById("autoNotas").value.trim() || null,
    };

    if (a.fechado) {
        const { error } = await SB.from("autos_medicao").update({ data: dados.data, estado: dados.estado, notas: dados.notas }).eq("id", a.id);
        if (error) return msgAndamento("Não foi possível gravar: " + error.message, "err");
        _autoEmEdicao = null;
        await carregarPainelAndamento();
        return msgAndamento(`Auto nº ${a.numero} gravado.`);
    }

    // O auto e as linhas gravam-se juntos, numa só transacção. Antes as
    // linhas eram apagadas e inseridas em pedidos separados: se o segundo
    // falhasse, o auto ficava sem linhas e o seguinte voltava a cobrar o
    // que este já tinha cobrado.
    const { error } = await SB.rpc("gravar_auto_medicao", {
        p_auto_id: a.id || null,
        p_obra_id: _painelObraActual.id,
        p_numero:  a.numero,
        p_dados:   dados,
        p_linhas:  linhas,
    });
    if (error) {
        console.error("gravar_auto_medicao:", error);
        return msgAndamento("Não foi possível gravar o auto. Ficou como estava: tenta outra vez.", "err");
    }

    _autoEmEdicao = null;
    await carregarPainelAndamento();
    msgAndamento(`Auto nº ${a.numero} gravado.`);
}

async function apagarAuto(id) {
    const a = _andamento.autos.find(x => x.id === id);
    if (!a) return;
    if (_andamento.autos.some(x => x.numero > a.numero))
        return msgAndamento("Só se pode apagar o último auto: os seguintes contam a partir deste.", "err");
    if (!confirm(`Apagar o auto nº ${a.numero}?${a.estado !== "rascunho" ? " O cliente deixa de o ver." : ""}`)) return;
    const { error } = await SB.from("autos_medicao").delete().eq("id", id);
    if (error) return msgAndamento("Não foi possível apagar: " + error.message, "err");
    await carregarPainelAndamento();
}

// ── Diário de obra ───────────────────────────────────────────
function diasDoDiario() {
    const dias = {};
    const dia = d => (dias[d] ??= { data: d, equipa: {}, obs: [], tarefas: [], fotos: [], nota: null });
    _andamento.registos.forEach(r => {
        const d = dia(r.data), nome = r.funcionarios?.nome || "?";
        d.equipa[nome] = (d.equipa[nome] || 0) + Number(r.horas || 0);
        if (r.observacoes) d.obs.push(r.observacoes);
    });
    _andamento.tarefas.forEach(t => dia(t.data_prevista).tarefas.push(t));
    _andamento.fotos.forEach(f => dia(new Date(f.created_at).toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" })).fotos.push(f));
    _andamento.diario.forEach(n => { dia(n.data).nota = n; });
    return Object.values(dias).sort((a, b) => b.data.localeCompare(a.data));
}

function htmlDiario() {
    const dias = diasDoDiario();
    const hoje = hojeISO();
    const titulo = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <div style="font-family:var(--font-title,sans-serif);font-size:12px;opacity:.6">Diário de obra · últimos ${DIAS_DIARIO} dias</div>
        ${dias.some(d => d.data === hoje) ? "" : `<button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="editarNotaDia('${hoje}')">+ Nota de hoje</button>`}
    </div>
    <div id="diarioEd-${hoje}-novo"></div>`;
    if (!dias.length) {
        return titulo + `<div style="font-size:13px;opacity:.7">Nada registado nesta obra nos últimos ${DIAS_DIARIO} dias. O diário enche-se sozinho com as presenças do registo diário, as tarefas do planeamento e as fotos carregadas na obra.</div>`;
    }
    const sem = d => new Date(d + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "short", day: "2-digit", month: "2-digit" });
    return titulo + dias.map((d, i) => {
        const equipa = Object.entries(d.equipa).map(([n, h]) => `${esc(n)} ${Number(h.toFixed(1))}h`).join(", ");
        const tar = d.tarefas.map(t => `${t.estado === "concluida" ? "✓" : "•"} ${esc(t.descricao)}`).join("<br>");
        const fotos = d.fotos.map(f => `<a href="#" onclick="abrirDocumentoObra('${f.id}');return false" title="${esc(f.nome_ficheiro)}">${/^video\//i.test(f.mime || "") ? "🎬" : "📷"}</a>`).join(" ");
        const nota = d.nota;
        return `<div style="padding:8px 0;border-top:${i ? "1px solid rgba(255,255,255,.06)" : "none"};font-size:12px">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
                <b style="font-size:13px;text-transform:capitalize">${sem(d.data)}</b>
                <button class="btn-acao" title="${nota ? "Editar a nota" : "Escrever nota"}" onclick="editarNotaDia('${d.data}')">✏️</button>
            </div>
            ${equipa ? `<div style="opacity:.75">👷 ${equipa}</div>` : ""}
            ${tar ? `<div style="opacity:.75;margin-top:2px">${tar}</div>` : ""}
            ${d.obs.length ? `<div style="opacity:.6;margin-top:2px">${d.obs.map(esc).join(" · ")}</div>` : ""}
            ${fotos ? `<div style="margin-top:2px">${fotos}</div>` : ""}
            ${nota ? `<div style="margin-top:4px;padding:6px 8px;border-radius:6px;background:rgba(181,136,99,.1);white-space:pre-wrap">${esc(nota.notas)}${nota.visivel_cliente ? "" : ` <span title="O cliente não vê esta nota" style="opacity:.5">🔒</span>`}</div>` : ""}
            <div id="diarioEd-${d.data}"></div>
        </div>`;
    }).join("");
}

function editarNotaDia(data) {
    desenharAndamento();
    const box = document.getElementById("diarioEd-" + data) || document.getElementById(`diarioEd-${data}-novo`);
    if (!box) return;
    const n = _andamento.diario.find(x => x.data === data);
    box.innerHTML = `<div style="padding:8px;margin-top:6px;border-radius:8px;background:rgba(255,255,255,.04)">
        <textarea id="diarioTxt" rows="3" maxlength="4000" placeholder="Ocorrências, atrasos, visitas, o que ficou feito…">${esc(n?.notas || "")}</textarea>
        <label style="font-size:12px;display:flex;gap:6px;align-items:center;margin:6px 0"><input type="checkbox" id="diarioVis" style="width:auto"${n?.visivel_cliente ? " checked" : ""}> O cliente vê esta nota</label>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="btn-primary" style="padding:4px 14px;font-size:12px" onclick="gravarNotaDia('${data}')">Gravar</button>
            <button class="btn-secondary" style="padding:4px 14px;font-size:12px" onclick="desenharAndamento()">Cancelar</button>
            <button type="button" class="btn-secondary" id="diarioMic" style="padding:4px 14px;font-size:12px;display:none">🎤 Ditar</button>
            <button type="button" class="btn-secondary" style="padding:4px 14px;font-size:12px" onclick="arrumarNotaDia(this)">✨ Arrumar</button>
        </div></div>`;
    if (typeof ligarDitado === "function") ligarDitado(document.getElementById("diarioMic"), document.getElementById("diarioTxt"));
    document.getElementById("diarioTxt").focus();
}

// Arruma o texto ditado em trabalho feito / problemas / material (voz.js)
async function arrumarNotaDia(btn) {
    const caixa = document.getElementById("diarioTxt");
    if (!caixa?.value.trim()) return msgAndamento("Dita ou escreve primeiro a nota.", "err");
    btn.disabled = true;
    try {
        caixa.value = await arrumarRelatorioDia(caixa.value.trim(), _painelObraActual?.nome);
        msgAndamento("Arrumado. Confere antes de gravar.");
    } catch (e) { msgAndamento("Não deu para arrumar: " + e.message, "err"); }
    finally { btn.disabled = false; }
}

async function gravarNotaDia(data) {
    const notas = document.getElementById("diarioTxt").value.trim();
    const visivel_cliente = document.getElementById("diarioVis").checked;
    const n = _andamento.diario.find(x => x.data === data);
    let error;
    if (!notas) {
        if (n) ({ error } = await SB.from("obra_diario").delete().eq("id", n.id));
    } else if (n) {
        ({ error } = await SB.from("obra_diario").update({ notas, visivel_cliente }).eq("id", n.id));
    } else {
        ({ error } = await SB.from("obra_diario").insert({ obra_id: _painelObraActual.id, data, notas, visivel_cliente }));
    }
    if (error) return msgAndamento("Não foi possível gravar a nota: " + error.message, "err");
    await carregarPainelAndamento();
}

// PDF do auto para enviar ao cliente (jsPDF, carregado pelo admin.js)
async function pdfAuto(id) {
    const a = _andamento.autos.find(x => x.id === id);
    if (!a) return;
    let jsPDF;
    try { ({ jsPDF } = await carregarJsPDF()); }
    catch (e) { return msgAndamento("Não foi possível preparar o PDF: " + e.message, "err"); }

    const obra = _painelObraActual;
    const ant = pctAnteriores(a.numero);
    const t = totaisAuto(a);
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const W = pdf.internal.pageSize.getWidth(), M = 48;
    let y = 60;
    const eur = v => Number(v || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " €";

    const emp = dadosEmpresaDeclaracao();
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(9);
    pdf.text(`${emp.empresa} · NIF ${emp.nif}`, M, y); y += 24;
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(16);
    pdf.text(`Auto de medição nº ${a.numero}`, M, y); y += 20;
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(10);
    pdf.text(`Obra: ${obra.nome}${obra.local ? " · " + obra.local : ""}`, M, y); y += 14;
    pdf.text(`Data: ${dataAnd(a.data)}`, M, y); y += 26;

    const col = [M, W - M - 250, W - M - 170, W - M - 90, W - M];
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(9);
    pdf.text("Serviço", col[0], y);
    pdf.text("Valor", col[1], y, { align: "right" });
    pdf.text("Anterior", col[2], y, { align: "right" });
    pdf.text("Acumulado", col[3], y, { align: "right" });
    pdf.text("Este auto", col[4], y, { align: "right" });
    y += 6; pdf.line(M, y, W - M, y); y += 14;
    pdf.setFont("helvetica", "normal");

    const porServ = Object.fromEntries((a.auto_linhas || []).map(l => [l.obra_servico_id, l]));
    _andamento.servicos.filter(s => porServ[s.id]).forEach(s => {
        const l = porServ[s.id];
        const nome = pdf.splitTextToSize(s.nome, col[1] - col[0] - 60);
        if (y + nome.length * 12 > 760) { pdf.addPage(); y = 60; }
        pdf.text(nome, col[0], y);
        pdf.text(eur(s.valor_orcamento), col[1], y, { align: "right" });
        pdf.text(`${Number(ant[s.id] || 0)}%`, col[2], y, { align: "right" });
        pdf.text(`${Number(l.percentagem)}%`, col[3], y, { align: "right" });
        pdf.text(eur(l.valor), col[4], y, { align: "right" });
        y += nome.length * 12 + 4;
    });

    y += 4; pdf.line(M, y, W - M, y); y += 18;
    pdf.text("Total sem IVA", col[3], y, { align: "right" }); pdf.text(eur(t.base), col[4], y, { align: "right" }); y += 14;
    pdf.text(`IVA ${Number(a.taxa_iva)}%`, col[3], y, { align: "right" }); pdf.text(eur(t.iva), col[4], y, { align: "right" }); y += 16;
    pdf.setFont("helvetica", "bold");
    pdf.text("Total a pagar", col[3], y, { align: "right" }); pdf.text(eur(t.total), col[4], y, { align: "right" }); y += 30;
    pdf.setFont("helvetica", "normal");
    if (a.notas) { pdf.text(pdf.splitTextToSize(a.notas, W - 2 * M), M, y); y += 30; }
    pdf.setFontSize(8);
    pdf.text("Este auto não é uma fatura. A fatura correspondente é emitida em separado.", M, Math.max(y, 780));

    pdf.save(`Auto ${a.numero} - ${obra.nome}.pdf`);
}

// =======================================================
// SUGESTÃO DE FASES A PARTIR DO ORÇAMENTO (assistente)
// A função sugerir-fases lê o orçamento aceite (linhas da app ou o PDF
// guardado na obra) e propõe fases e, em cada uma, os pacotes com as
// linhas que lhes cabem. Os valores são somados pelo código. Aqui o
// Alcindo corrige nomes, muda pacotes de fase e só depois aceita.
// Ao aceitar: as fases novas juntam-se às que já existem (mesmo nome =
// mesma fase) e os pacotes desse orçamento são trocados pelos sugeridos,
// a não ser que já tenham horas, faturas, cortes ou autos ligados.
// =======================================================
let _sugFases = null;   // { obraId, orcamento, fases: [{ nome, fase_id, pacotes: [...] }], linhas, avisos, notas }
let _sugFasesEmCurso = false;

function btnSugerirFases() {
    if (!_andamento.orcsAceites?.length) return "";
    return `<button class="btn-secondary" style="padding:4px 12px;font-size:12px" onclick="sugerirFasesDoOrcamento()"
        title="O assistente lê o orçamento aceite e propõe as fases e os pacotes de cada uma">✨ Sugerir do orçamento</button>`;
}

async function sugerirFasesDoOrcamento(orcId = null) {
    const obra = _painelObraActual;
    if (!obra || _sugFasesEmCurso) return;
    _sugFasesEmCurso = true;   // antes de qualquer espera: um duplo clique não pede duas sugestões
    try {
        if (!orcId) {
            let orcs = _andamento.obraId === obra.id ? _andamento.orcsAceites : null;
            if (!orcs) {
                const r = await SB.from("orcamentos").select("id, numero").eq("obra_id", obra.id).eq("estado", "aceite").order("data");
                if (r.error) return alert("Não foi possível ler os orçamentos: " + r.error.message);
                orcs = r.data || [];
            }
            if (!orcs.length) return alert("Esta obra não tem nenhum orçamento aceite.");
            if (orcs.length === 1) orcId = orcs[0].id;
            else return abrirEscolhaOrcamentoFases(orcs);
        }
        await pedirSugestaoFases(obra, orcId);
    } finally {
        _sugFasesEmCurso = false;
    }
}

async function pedirSugestaoFases(obra, orcId) {
    document.getElementById("modalEscolhaOrcFases")?.remove();
    abrirModalSugestaoFases(`<div style="padding:30px 10px;text-align:center;opacity:.8">✨ O assistente está a ler o orçamento e a organizar as fases…<br><span style="font-size:12px;opacity:.6">Demora uns 20 a 40 segundos.</span></div>`);
    try {
        const { data: { session } } = await SB.auth.getSession();
        if (!session) throw new Error("Sessão expirada. Volta a entrar.");
        const r = await fetch(`${SUPABASE_URL}/functions/v1/sugerir-fases`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${session.access_token}` },
            body: JSON.stringify({ obra_id: obra.id, orcamento_id: orcId }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
        if (!document.getElementById("modalSugFases")) return;   // fechou entretanto
        _sugFases = {
            obraId: obra.id, orcamento: j.orcamento, linhas: j.linhas || [], avisos: j.avisos || [], notas: j.notas || [],
            fases: (j.fases || []).map(f => ({ nome: f.nome, fase_id: f.fase_id || null,
                pacotes: (f.pacotes || []).map(p => ({ nome: p.nome, criterio_fim: p.criterio_fim || "", valor: Number(p.valor || 0), linhas: p.linhas || [],
                    // Dias de uma pessoa (para o cronograma) e de onde vêm
                    dias_homem: p.dias_homem != null ? Number(p.dias_homem) : null, base_dias: p.base_dias || null,
                    quantidade: p.quantidade ?? null, unidade: p.unidade || null,
                    biblioteca_servico_id: p.biblioteca_servico_id || null, biblioteca_nome: p.biblioteca_nome || null })) })),
        };
        desenharSugestaoFases();
    } catch (e) {
        console.error("sugerirFasesDoOrcamento:", e);
        abrirModalSugestaoFases(`<div style="padding:20px 6px;color:#e09486">${esc(/^Não foi possível/.test(e.message) ? e.message : "Não foi possível fazer a sugestão: " + e.message)}</div>
            <div style="display:flex;justify-content:flex-end"><button class="btn-secondary" onclick="fecharSugestaoFases()">Fechar</button></div>`);
    }
}

function abrirEscolhaOrcamentoFases(orcs) {
    document.getElementById("modalEscolhaOrcFases")?.remove();
    const m = document.createElement("div");
    m.id = "modalEscolhaOrcFases";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1300;display:flex;align-items:center;justify-content:center;padding:16px";
    m.innerHTML = `<div style="background:#25363f;border-radius:14px;width:100%;max-width:420px;padding:20px;border:1px solid rgba(255,255,255,.08)">
        <div style="font-family:var(--font-title,sans-serif);font-size:16px;margin-bottom:12px">✨ De que orçamento?</div>
        <div style="display:flex;flex-direction:column;gap:8px">
            ${orcs.map(o => `<button class="btn-secondary" onclick="sugerirFasesDoOrcamento('${esc(o.id)}')">${esc(o.numero || "Sem número")}</button>`).join("")}
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn-secondary" onclick="document.getElementById('modalEscolhaOrcFases').remove()">Cancelar</button></div>
    </div>`;
    document.body.appendChild(m);
}

function abrirModalSugestaoFases(html) {
    let m = document.getElementById("modalSugFases");
    if (!m) {
        m = document.createElement("div");
        m.id = "modalSugFases";
        m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1300;display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow-y:auto";
        document.body.appendChild(m);
    }
    m.innerHTML = `<div style="background:#25363f;border-radius:14px;width:100%;max-width:760px;padding:20px;border:1px solid rgba(255,255,255,.08);margin:auto 0">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <div style="font-family:var(--font-title,sans-serif);font-size:18px">✨ Fases sugeridas pelo assistente</div>
            <button onclick="fecharSugestaoFases()" style="background:none;border:none;color:#fff;font-size:20px;cursor:pointer">×</button>
        </div>
        <div id="sugFasesCorpo">${html}</div>
    </div>`;
}

function fecharSugestaoFases() {
    document.getElementById("modalSugFases")?.remove();
    _sugFases = null;
}

function desenharSugestaoFases() {
    const s = _sugFases;
    if (!s) return;
    const descLinha = n => s.linhas.find(l => l.n === n)?.descricao || "";
    // Uma linha de preço global parte-se por vários pacotes: diz-se "parte de"
    // onde a descrição se repete, para o valor não parecer o da linha toda
    const quantosPacotes = n => s.fases.reduce((t, f) => t + f.pacotes.filter(p => p.linhas.includes(n)).length, 0);
    const textoLinha = n => { const d = descLinha(n); return d ? (quantosPacotes(n) > 1 ? "parte de " : "") + esc(d) : ""; };
    const somaPac = s.fases.reduce((t, f) => t + f.pacotes.reduce((u, p) => u + p.valor, 0), 0);
    const total = s.orcamento?.total_sem_iva;
    const opcoesFase = sel => s.fases.map((f, k) => `<option value="${k}"${k === sel ? " selected" : ""}>${k + 1}. ${esc(f.nome)}</option>`).join("");

    const blocos = s.fases.map((f, i) => {
        const valorFase = f.pacotes.reduce((t, p) => t + p.valor, 0);
        return `<div style="border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:10px;margin-bottom:10px">
            <div style="display:flex;gap:6px;align-items:center">
                <span style="opacity:.6;font-size:13px">${i + 1}.</span>
                <input value="${esc(f.nome)}" maxlength="120" oninput="_sugFases.fases[${i}].nome=this.value" style="flex:1;font-weight:600">
                ${f.fase_id ? `<span title="Já existe uma fase com este nome nesta obra: os pacotes entram nela" style="font-size:11px;opacity:.6;white-space:nowrap">já existe</span>` : ""}
                <span style="font-size:12px;opacity:.7;white-space:nowrap">${eurAnd(valorFase)}</span>
                <button class="btn-acao" title="Subir" onclick="moverFaseSugerida(${i},-1)"${i ? "" : " disabled style=\"opacity:.25\""}>↑</button>
                <button class="btn-acao" title="Tirar esta fase (os pacotes passam para a fase de cima)" style="opacity:.6" onclick="tirarFaseSugerida(${i})">✕</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;padding-left:16px">
                ${f.pacotes.map((p, j) => `<div style="display:grid;grid-template-columns:1fr auto;gap:4px 8px;align-items:center">
                    <input value="${esc(p.nome)}" maxlength="120" oninput="_sugFases.fases[${i}].pacotes[${j}].nome=this.value" style="font-size:13px">
                    <input type="number" step="0.01" min="0" value="${Number(p.valor).toFixed(2)}"
                        title="Valor do pacote, sem IVA. Quando o assistente parte uma linha do orçamento em etapas, este número é uma estimativa dele: corrige-o aqui."
                        oninput="_sugFases.fases[${i}].pacotes[${j}].valor=Math.max(0,Number(this.value)||0)"
                        onchange="desenharSugestaoFases()" style="font-size:12px;width:90px;text-align:right">
                    <input value="${esc(p.criterio_fim)}" maxlength="200" placeholder="Terminado quando…" oninput="_sugFases.fases[${i}].pacotes[${j}].criterio_fim=this.value" style="font-size:12px;opacity:.85">
                    <select style="font-size:12px;width:auto;max-width:170px" title="Mudar de fase" onchange="moverPacoteSugerido(${i},${j},Number(this.value))">${opcoesFase(i)}</select>
                    <div style="grid-column:1/-1;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px">
                        <label style="display:flex;align-items:center;gap:4px;opacity:.8">Dias de 1 pessoa
                            <input type="number" step="0.5" min="0" value="${p.dias_homem ?? ""}" placeholder="?"
                                title="Dias de trabalho de uma pessoa para este pacote. O cronograma divide pelas pessoas da equipa."
                                oninput="sugDiasPacote(${i},${j},this.value)" style="font-size:12px;width:64px;text-align:right">
                        </label>
                        ${htmlBaseDias(p.base_dias, p.base_dias === "biblioteca" && p.quantidade && p.biblioteca_nome
                            ? `${p.quantidade} ${p.unidade || ""} · ${p.biblioteca_nome}` : "")}
                    </div>
                    <div style="grid-column:1/-1;font-size:11px;opacity:.45">${p.linhas.map(textoLinha).filter(Boolean).join(" · ")}</div>
                </div>`).join("")}
            </div>
        </div>`;
    }).join("");

    const difTotal = total != null && Math.abs(somaPac - total) > 0.5;
    document.getElementById("sugFasesCorpo").innerHTML = `
        <div style="font-size:13px;opacity:.8;margin-bottom:10px">Orçamento <b>${esc(s.orcamento?.numero || "")}</b> · ${s.linhas.length} linhas ·
            pacotes somam <b style="color:${difTotal ? "#e09486" : "inherit"}">${eurAnd(somaPac)}</b>${total != null ? ` de ${eurAnd(total)} sem IVA` : ""}</div>
        ${s.avisos.map(a => `<div style="font-size:12px;color:#e0b486;margin-bottom:6px">⚠️ ${esc(a)}</div>`).join("")}
        ${s.notas.map(a => `<div style="font-size:12px;opacity:.7;margin-bottom:6px">💬 ${esc(a)}</div>`).join("")}
        <div style="font-size:12px;opacity:.6;margin:8px 0 12px">Muda os nomes, passa pacotes de uma fase para outra com a lista, tira fases com ✕. Nada fica gravado até carregares em Aceitar.
            Os pacotes deste orçamento que já estão na obra são trocados por estes.</div>
        ${blocos || `<div style="opacity:.6">O assistente não propôs nenhuma fase.</div>`}
        ${s.ligacoes ? `<div style="margin-top:10px;padding:10px;border-radius:8px;background:rgba(224,176,122,.1);font-size:12px">
            O pacote que a obra tinha já tem ${[s.ligacoes.horas ? `${s.ligacoes.horas} registo(s) de horas` : "", s.ligacoes.faturas ? `${s.ligacoes.faturas} fatura(s) ligada(s)` : ""].filter(Boolean).join(" e ")}.
            Para não se perderem, passam para o pacote novo que escolheres:
            <select style="font-size:12px;margin-top:6px;width:100%" onchange="_sugFases.destinoLigados=this.value">
                ${s.fases.map((f, i) => f.pacotes.map((p, j) => `<option value="${i}:${j}"${s.destinoLigados === `${i}:${j}` ? " selected" : ""}>${esc(f.nome)} › ${esc(p.nome)}</option>`).join("")).join("")}
            </select>
        </div>` : ""}
        <div id="sugFasesMsg" style="font-size:12px;color:#e09486;min-height:16px;margin-top:6px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">
            <button class="btn-secondary" onclick="fecharSugestaoFases()">Agora não</button>
            <button class="btn-primary" id="btnAceitarSugFases" onclick="aceitarSugestaoFases()"${s.fases.length ? "" : " disabled"}>${s.ligacoes ? "✓ Aceitar e passar" : "✓ Aceitar"}</button>
        </div>`;
}

// Etiqueta de onde vêm os dias de um pacote (também no cronograma.js)
function htmlBaseDias(base, dica = "") {
    const B = {
        biblioteca: ["Biblioteca", "rgba(96,165,250,.16)", "#bfd6ea", "Quantidade do orçamento ÷ rendimento da Biblioteca de serviços"],
        estimado:   ["estimado",   "rgba(224,176,122,.18)", "#e0b07a", "Estimativa do assistente: sem quantidade ou sem serviço parecido na Biblioteca. Confirma."],
        manual:     ["à mão",      "rgba(255,255,255,.08)", "inherit", "Dias escritos à mão"],
    }[base];
    if (!B) return "";
    return `<span title="${esc(dica ? dica + " — " + B[3] : B[3])}" style="font-size:11px;padding:1px 7px;border-radius:99px;background:${B[1]};color:${B[2]};white-space:nowrap">${B[0]}</span>`;
}

function sugDiasPacote(i, j, v) {
    const p = _sugFases?.fases[i]?.pacotes[j];
    if (!p) return;
    const n = Number(String(v).replace(",", "."));
    p.dias_homem = v === "" || !Number.isFinite(n) || n < 0 ? null : n;
    p.base_dias = p.dias_homem == null ? null : "manual";
}

function moverFaseSugerida(i, dir) {
    const f = _sugFases?.fases, j = i + dir;
    if (!f || j < 0 || j >= f.length) return;
    [f[i], f[j]] = [f[j], f[i]];
    desenharSugestaoFases();
}

function moverPacoteSugerido(i, j, destino) {
    const f = _sugFases?.fases;
    if (!f?.[i] || !f[destino] || i === destino) return;
    const [p] = f[i].pacotes.splice(j, 1);
    f[destino].pacotes.push(p);
    if (!f[i].pacotes.length) f.splice(i, 1);   // fase vazia sai
    desenharSugestaoFases();
}

function tirarFaseSugerida(i) {
    const f = _sugFases?.fases;
    if (!f?.[i]) return;
    if (f.length === 1) return alert("É a única fase: fecha a sugestão com \"Agora não\" se não a queres.");
    const destino = i > 0 ? i - 1 : 1;
    f[destino].pacotes.push(...f[i].pacotes);
    f.splice(i, 1);
    desenharSugestaoFases();
}

async function aceitarSugestaoFases() {
    const s = _sugFases;
    if (!s || s.obraId !== _painelObraActual?.id) return;
    const msg = t => { const el = document.getElementById("sugFasesMsg"); if (el) el.textContent = t; };
    const fases = s.fases.map(f => ({ ...f, nome: f.nome.trim(),
        pacotes: f.pacotes.map(p => ({ ...p, nome: p.nome.trim(), criterio_fim: p.criterio_fim.trim() })) }));
    if (fases.some(f => !f.nome)) return msg("Há uma fase sem nome.");
    if (fases.some(f => f.pacotes.some(p => !p.nome))) return msg("Há um pacote sem nome.");

    const btn = document.getElementById("btnAceitarSugFases");
    btn.disabled = true; btn.textContent = "⏳ A gravar…";
    try {
        const obraId = s.obraId, orcId = s.orcamento.id;

        // 1. Os pacotes que já vieram deste orçamento: só se trocam se ainda
        //    não tiverem nada ligado (horas, faturas, cortes, autos) nem avanço
        const { data: antigos, error: eAnt } = await SB.from("obra_servicos")
            .select("id, extra, percentagem, concluido").eq("orcamento_id", orcId);
        if (eAnt) throw new Error(eAnt.message);
        const ids = (antigos || []).map(x => x.id);
        let ligados = 0, horasLig = 0, faturasLig = 0;
        if (ids.length) {
            const res = await Promise.all(["registo_servicos", "movimento_servicos", "corte_linhas", "auto_linhas"].map(t =>
                SB.from(t).select("obra_servico_id", { count: "exact", head: true }).in("obra_servico_id", ids)));
            // Na dúvida não se apaga: um erro nesta verificação pára tudo
            const erroLig = res.find(r => r.error)?.error;
            if (erroLig) throw new Error("não foi possível ver o que está ligado aos pacotes: " + erroLig.message);
            [horasLig, faturasLig] = [res[0].count || 0, res[1].count || 0];
            ligados = res.reduce((t, r) => t + (r.count || 0), 0)
                + (antigos || []).filter(x => x.concluido || Number(x.percentagem || 0) > 0).length;
        }
        // Só horas e faturas ligadas (sem cortes, autos nem avanço): podem
        // passar para um dos pacotes novos, que o Alcindo escolhe. É o caso
        // de uma obra que começou com o orçamento todo num pacote só.
        const passaveis = ligados && ligados === horasLig + faturasLig;
        let trocarPacotes = true, destino = null;
        if (passaveis) {
            if (!s.destinoLigados) {
                s.ligacoes = { horas: horasLig, faturas: faturasLig };
                s.destinoLigados = "0:0";
                desenharSugestaoFases();
                return;
            }
            const [di, dj] = s.destinoLigados.split(":").map(Number);
            destino = { i: di, j: dj };
            if (!fases[di]?.pacotes[dj]) throw new Error("escolhe o pacote que fica com as horas e faturas");
        } else if (ligados) {
            trocarPacotes = false;
            if (!confirm(`Os pacotes deste orçamento já têm cortes, autos ou avanço marcados, por isso não os troco.\n\nCrio só as fases? Depois ligas cada pacote à sua fase no separador Serviços.`)) {
                btn.disabled = false; btn.textContent = "✓ Aceitar"; return;
            }
        }

        // 2. Fases: as que já existem (mesmo nome) reaproveitam-se; as outras entram no fim
        const { data: existentes, error: eFases } = await SB.from("obra_fases").select("id, nome, ordem").eq("obra_id", obraId);
        if (eFases) throw new Error("fases: " + eFases.message);
        const porNome = new Map((existentes || []).map(f => [f.nome.trim().toLowerCase(), f.id]));
        let ordem = Math.max(0, ...(existentes || []).map(f => f.ordem || 0));
        const novas = fases.filter(f => !porNome.has(f.nome.toLowerCase()));
        if (novas.length) {
            const { data: criadas, error } = await SB.from("obra_fases")
                .insert(novas.map(f => ({ obra_id: obraId, nome: f.nome, ordem: ++ordem }))).select("id, nome");
            if (error) throw new Error("fases: " + error.message);
            (criadas || []).forEach(f => porNome.set(f.nome.trim().toLowerCase(), f.id));
        }

        // 3. Pacotes novos primeiro; os antigos só saem depois de os novos entrarem
        let semLigacao = false, semCronograma = false;
        if (trocarPacotes) {
            const { data: todos, error: eTodos } = await SB.from("obra_servicos").select("id, ordem").eq("obra_id", obraId);
            if (eTodos) throw new Error("pacotes: " + eTodos.message);
            let ordemP = Math.max(0, ...(todos || []).filter(x => !ids.includes(x.id)).map(x => x.ordem || 0));
            const extra = (antigos || []).some(x => x.extra);
            const linhas = fases.flatMap(f => f.pacotes.map(p => ({
                obra_id: obraId, orcamento_id: orcId, nome: p.nome, criterio_fim: p.criterio_fim || null,
                valor_orcamento: Math.round(p.valor * 100) / 100, extra, ordem: ++ordemP,
                concluido: false, percentagem: 0, fase_id: porNome.get(f.nome.toLowerCase()) || null,
                // Para o cronograma (cronograma.sql): horas = dias de uma pessoa × 8
                horas_orcamento: p.dias_homem != null ? Math.round(p.dias_homem * 8 * 10) / 10 : null,
                base_dias: p.dias_homem != null ? p.base_dias || "manual" : null,
                quantidade: p.quantidade ?? null, unidade: p.unidade || null,
                biblioteca_servico_id: p.biblioteca_servico_id || null,
            })));
            const COLS_CRONO = ["base_dias", "quantidade", "unidade", "biblioteca_servico_id"];
            const tirar = (l, cols) => Object.fromEntries(Object.entries(l).filter(([k]) => !cols.includes(k)));
            // Só a coluna em falta (SQL por correr); um erro de chave estrangeira não cai aqui
            const faltaColuna = (error, re) => error && re.test(error.message)
                && (error.code === "PGRST204" || error.code === "42703" || /column/i.test(error.message)) && !/foreign key/i.test(error.message);
            let { data: inseridos, error } = await SB.from("obra_servicos").insert(linhas).select("id, ordem");
            if (faltaColuna(error, /base_dias|quantidade|unidade|biblioteca_servico_id/)) {
                // cronograma.sql por correr: grava sem a origem dos dias (as horas ficam)
                semCronograma = true;
                ({ data: inseridos, error } = await SB.from("obra_servicos")
                    .insert(linhas.map(l => tirar(l, COLS_CRONO))).select("id, ordem"));
            }
            if (faltaColuna(error, /fase_id/)) {
                // SQL das fases ainda por correr: grava os pacotes sem a ligação à fase
                semLigacao = true;
                ({ data: inseridos, error } = await SB.from("obra_servicos")
                    .insert(linhas.map(l => tirar(l, [...COLS_CRONO, "fase_id"]))).select("id, ordem"));
            }
            if (error) throw new Error("pacotes: " + error.message);
            const novosIds = (inseridos || []).map(x => x.id);
            // Horas e faturas do pacote antigo passam para o pacote escolhido
            if (destino && ids.length) {
                const k = fases.slice(0, destino.i).reduce((t, f) => t + f.pacotes.length, 0) + destino.j;
                const alvo = (inseridos || []).find(x => x.ordem === linhas[k].ordem)?.id;
                const desfazer = () => SB.from("obra_servicos").delete().in("id", novosIds);
                if (!alvo) { await desfazer(); throw new Error("não encontrei o pacote novo que fica com as horas"); }
                for (const t of ["registo_servicos", "movimento_servicos"]) {
                    const { error: eMov } = await SB.from(t).update({ obra_servico_id: alvo }).in("obra_servico_id", ids);
                    if (eMov) {
                        // Volta tudo ao pacote antigo antes de tirar os novos
                        const volta = await Promise.all(["registo_servicos", "movimento_servicos"].map(x =>
                            SB.from(x).update({ obra_servico_id: ids[0] }).eq("obra_servico_id", alvo)));
                        const eVolta = volta.find(r => r.error)?.error;
                        if (eVolta) throw new Error("não foi possível passar as horas e faturas (" + eMov.message
                            + ") nem devolvê-las (" + eVolta.message + "). Ficaram os pacotes novos e os antigos: avisa o Claude.");
                        await desfazer();
                        throw new Error("não foi possível passar as horas e faturas: " + eMov.message);
                    }
                }
            }
            if (ids.length) {
                const { error: eDel } = await SB.from("obra_servicos").delete().in("id", ids);
                if (eDel) {
                    // As horas e faturas que passaram para o pacote novo voltam
                    // ao antigo ANTES de se apagarem os novos: apagar um pacote
                    // leva consigo o que lhe está ligado
                    if (destino) {
                        const volta = await Promise.all(["registo_servicos", "movimento_servicos"].map(t =>
                            SB.from(t).update({ obra_servico_id: ids[0] }).in("obra_servico_id", novosIds)));
                        const eVolta = volta.find(r => r.error)?.error;
                        if (eVolta) {
                            // Na dúvida não se apaga nada: fica o valor a dobrar, mas sem perder horas
                            throw new Error("não foi possível tirar os pacotes antigos (" + eDel.message
                                + ") nem devolver-lhes as horas (" + eVolta.message + "). Ficaram os pacotes novos e os antigos: avisa o Claude.");
                        }
                    }
                    // Não deixa a obra com o valor a dobrar
                    await SB.from("obra_servicos").delete().in("id", novosIds);
                    throw new Error("não foi possível tirar os pacotes antigos: " + eDel.message);
                }
            }
        }

        fecharSugestaoFases();
        // Relê o painel todo (os KPIs e o separador Serviços usam os pacotes) e fica no Andamento
        if (trocarPacotes) await abrirPainelObra(_painelObraActual, "andamento");
        await carregarPainelAndamento();   // espera pelo desenho para a mensagem não se perder
        msgAndamento(`${fases.length} fases${trocarPacotes ? ` e ${fases.reduce((t, f) => t + f.pacotes.length, 0)} pacotes` : ""} gravados.`
            + (destino ? " As horas e faturas do pacote antigo passaram para o pacote escolhido." : "")
            + (semLigacao ? " Falta correr o SQL das fases para ligar cada pacote à sua fase." : "")
            + (semCronograma ? " Falta correr o cronograma.sql para guardar de onde vêm os dias." : ""), semLigacao || semCronograma ? "err" : "ok");
    } catch (e) {
        console.error("aceitarSugestaoFases:", e);
        msg("Não foi possível gravar: " + e.message);
        btn.disabled = false; btn.textContent = "✓ Aceitar";
    }
}
