// =======================================================
// REGISTO DIÁRIO DO ENCARREGADO
// =======================================================

let _obras     = [];
let _servicosPorObra = {};   // obra_id → serviços da obra (para ligar as horas)
let _funcs     = [];
let _dataActual = hoje();

// =======================================================
// UTILS
// =======================================================
function hoje() {
    return isoLocal(new Date());
}

// Data AAAA-MM-DD na hora de Portugal. toISOString() usa UTC e, entre a
// meia-noite e a 1h no verão, ainda dava o dia anterior.
function isoLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtDataLabel(iso) {
    const d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" });
}

function mostrarEcrã(id) {
    ["ecrãLogin", "ecrãLoading", "ecrãPrincipal", "ecrãComparacao"]
        .forEach(e => {
            const el = document.getElementById(e);
            if (el) el.style.display = e === id ? "flex" : "none";
        });
    if (id === "ecrãPrincipal") {
        document.getElementById("ecrãPrincipal").style.display = "flex";
        document.getElementById("ecrãPrincipal").style.flexDirection = "column";
    }
}

function feedback(msg, tipo = "ok") {
    const el = document.getElementById("feedbackGeral");
    if (!el) return;
    el.textContent = msg;
    el.className   = "feedback-geral " + tipo;
    if (tipo === "ok") setTimeout(() => { el.textContent = ""; el.className = "feedback-geral"; }, 3000);
}

// =======================================================
// AUTH
// =======================================================
document.getElementById("loginBtn").addEventListener("click", fazerLogin);
document.getElementById("loginPassword").addEventListener("keydown", e => {
    if (e.key === "Enter") fazerLogin();
});

async function fazerLogin() {
    const email    = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const msg      = document.getElementById("loginMsg");
    msg.textContent = "A autenticar…";

    const { data, error } = await SB.auth.signInWithPassword({ email, password });
    if (error) { msg.textContent = "Credenciais inválidas."; return; }

    await iniciarApp();
}

async function fazerLogout() {
    await SB.auth.signOut();
    mostrarEcrã("ecrãLogin");
}

async function init() {
    mostrarEcrã("ecrãLoading");
    const { data: { session } } = await SB.auth.getSession();
    if (session) {
        await iniciarApp();
    } else {
        mostrarEcrã("ecrãLogin");
    }
}

async function iniciarApp() {
    mostrarEcrã("ecrãLoading");

    // Carregar dados base
    const [obrasRes, funcsRes, servRes] = await Promise.all([
        SB.from("obras").select("id, nome, estado").order("nome"),
        SB.from("funcionarios").select("id, nome, valor_dia, tipo_contrato, salario_mensal").eq("ativo", true).order("nome"),
        SB.from("obra_servicos").select("id, obra_id, nome, extra, concluido").order("ordem").order("created_at")
    ]);

    _obras = obrasRes.data || [];
    _funcs = funcsRes.data || [];
    _servicosPorObra = {};
    (servRes.data || []).forEach(sv => (_servicosPorObra[sv.obra_id] ||= []).push(sv));

    // Definir data de hoje
    const dataEl = document.getElementById("dataRegisto");
    dataEl.value = _dataActual;
    document.getElementById("heroData").textContent = fmtDataLabel(_dataActual);

    // Auto-carregar ao mudar a data — sem botão
    dataEl.addEventListener("change", async () => {
        _dataActual = dataEl.value;
        document.getElementById("heroData").textContent = fmtDataLabel(_dataActual);
        await carregarParaData();
    });

    preencherObrasMedia();
    preencherObrasVoz();
    mostrarEcrã("ecrãPrincipal");
    await carregarParaData();
}

// =======================================================
// CARREGAR PARA UMA DATA
// =======================================================
// Navegar dia anterior / próximo
function navegarDia(delta) {
    const dataEl = document.getElementById("dataRegisto");
    const d = new Date(_dataActual + "T12:00:00");
    d.setDate(d.getDate() + delta);
    _dataActual = isoLocal(d);
    dataEl.value = _dataActual;
    document.getElementById("heroData").textContent = fmtDataLabel(_dataActual);
    carregarParaData();
}

async function carregarParaData() {
    const data = document.getElementById("dataRegisto").value;
    if (!data) return;
    _dataActual = data;
    document.getElementById("heroData").textContent = fmtDataLabel(data);

    // Buscar registos já existentes para esta data
    const { data: existentes } = await SB.from("registos_admin")
        .select("id, funcionario_id, obra_id, horas, observacoes, tipo, motivo, registo_servicos(obra_servico_id)")
        .eq("data", data);

    renderFuncionarios(existentes || []);
}

// =======================================================
// RENDER LISTA DE FUNCIONÁRIOS
// =======================================================
function renderFuncionarios(existentes) {
    const lista = document.getElementById("funcLista");
    lista.innerHTML = "";

    // Só mostrar funcionários fixos — temporários são adicionados manualmente via + Temp
    _funcs.filter(f => f.tipo_contrato !== 'temporario').forEach(f => {
        // Registos existentes para este funcionário
        const registosFunc = existentes.filter(r => r.funcionario_id === f.id);

        const card = document.createElement("div");
        card.className = "func-card";
        card.dataset.funcId = f.id;
        if (registosFunc.length > 0) card.classList.add("guardado");

        // Resumo das horas já registadas. Uma falta no mesmo dia de uma
        // presença é o resto de um meio dia (quem tem salário mensal).
        const presencas = registosFunc.filter(r => r.tipo !== 'falta');
        const falta  = registosFunc.find(r => r.tipo === 'falta') || null;
        const totalH = presencas.reduce((s, r) => s + Number(r.horas), 0);
        const isFalta   = !!falta && presencas.length === 0;
        const isParcial = !!falta && presencas.length > 0;
        const resumo = presencas.length > 0
            ? `${totalH.toFixed(1)}h · ${presencas.length} obra(s)${isParcial ? " · falta no resto do dia" : ""}`
            : "Sem registo";
        card.dataset.falta = isFalta ? '1' : '0';

        const isTemp = f.tipo_contrato === 'temporario';
        card.innerHTML = `
            <div class="func-card-header">
                <div class="func-avatar ${isFalta ? 'avatar-falta' : isTemp ? 'avatar-temp' : ''}">${esc(f.nome.charAt(0).toUpperCase())}</div>
                <div class="func-info">
                    <div class="func-nome">
                        ${esc(f.nome)}
                        ${isTemp ? '<span class="etq-temp">Temp</span>' : ''}
                    </div>
                    <div class="func-resumo ${isFalta ? 'resumo-falta' : ''}">${isFalta ? '✕ Falta' : resumo}</div>
                </div>
                <div class="func-lado">
                    ${falta ? selectMotivoFalta(falta) : ''}
                    <button class="btn-falta ${isFalta ? 'btn-falta-activo' : ''}"
                        onclick="toggleFalta(event,'${f.id}')"
                        title="${isFalta ? 'Remover falta' : 'Marcar falta'}">
                        ${isFalta ? '✕ Falta' : '✕ Falta'}
                    </button>
                    <div class="func-toggle">▼</div>
                </div>
            </div>
            <div class="func-linhas" id="linhas-${f.id}"></div>
        `;

        // Toggle
        card.querySelector(".func-card-header").addEventListener("click", () => {
            card.classList.toggle("aberto");
        });

        lista.appendChild(card);

        // Adicionar linhas de registo
        const linhasDiv = document.getElementById(`linhas-${f.id}`);

        if (presencas.length > 0) {
            presencas.forEach(r => adicionarLinha(linhasDiv, f.id, r));
        } else {
            adicionarLinha(linhasDiv, f.id, null);
        }

        // Botão adicionar linha
        const btnAdd = document.createElement("button");
        btnAdd.className = "btn-add-linha";
        btnAdd.textContent = "+ Adicionar outra obra";
        btnAdd.onclick = () => adicionarLinha(linhasDiv, f.id, null, btnAdd);
        linhasDiv.appendChild(btnAdd);
    });

    // Reconstruir cartões de temporários (funcionario_id null, nome em observacoes "[TEMP] Nome")
    const tempRegs = existentes.filter(r => !r.funcionario_id && r.tipo !== 'falta');
    const porTemp = {};
    tempRegs.forEach(r => {
        const nome = extrairNomeTemp(r.observacoes);
        (porTemp[nome] = porTemp[nome] || []).push(r);
    });
    Object.entries(porTemp).forEach(([nome, regs], idx) => {
        reconstruirCartaoTemp(nome, regs, 'TEMPR_' + idx);
    });
}

// Extrai o nome de um temporário a partir de observacoes "[TEMP] Nome"
function extrairNomeTemp(obs) {
    if (!obs) return 'Temporário';
    const m = obs.match(/^\[TEMP\]\s*(.*)$/);
    return (m && m[1].trim()) || 'Temporário';
}

// Recria o cartão de um temporário já guardado, com as suas linhas e estado verde
function reconstruirCartaoTemp(nome, regs, syntheticId) {
    const lista = document.getElementById('funcLista');
    if (!lista) return;
    const card = document.createElement('div');
    card.className = 'func-card aberto guardado';
    card.dataset.funcId = syntheticId;
    card.dataset.temp = '1';
    card.dataset.tempNome = nome;
    card.dataset.falta = '0';

    const totalH = regs.reduce((s, r) => s + Number(r.horas || 0), 0);
    card.innerHTML = `
        <div class="func-card-header">
            <div class="func-avatar avatar-temp">${esc(nome.charAt(0).toUpperCase())}</div>
            <div class="func-info">
                <div class="func-nome">
                    ${esc(nome)}
                    <span class="etq-temp">Temp</span>
                </div>
                <div class="func-resumo">${totalH.toFixed(1)}h · ${regs.length} obra(s)</div>
            </div>
            <div class="func-lado">
                <button class="btn-x" onclick="this.closest('.func-card').remove()" title="Tirar da lista">×</button>
                <div class="func-toggle">▼</div>
            </div>
        </div>
        <div class="func-linhas" id="linhas-${syntheticId}"></div>
    `;
    lista.appendChild(card);

    const linhasDiv = document.getElementById(`linhas-${syntheticId}`);
    regs.forEach(r => adicionarLinha(linhasDiv, syntheticId, r));

    const btnAdd = document.createElement('button');
    btnAdd.className = 'btn-add-linha';
    btnAdd.textContent = '+ Adicionar outra obra';
    btnAdd.onclick = () => adicionarLinha(linhasDiv, syntheticId, null, btnAdd);
    linhasDiv.appendChild(btnAdd);

    card.querySelector('.func-card-header').addEventListener('click', e => {
        if (e.target.closest('button')) return;
        card.classList.toggle('aberto');
    });
}


// (A função toggleFalta está mais abaixo. Aqui ficou um "async" solto de
//  uma edição antiga: não é sintaxe válida isolada, era lido como uma
//  variável inexistente e rebentava, matando tudo o que vinha a seguir
//  neste ficheiro — o arranque automático e o fecho do painel de
//  temporários incluídos.)

// =======================================================
// TRABALHADOR TEMPORÁRIO
// =======================================================
function adicionarTrabalhadorTemp() {
    // Mostrar painel de seleção de temporários
    const painel = document.getElementById('painelSelecionarTemp');
    if (painel) {
        painel.classList.toggle('hidden-painel');
        if (!painel.classList.contains('hidden-painel')) {
            preencherListaTemps();
        }
        return;
    }
}

function preencherListaTemps() {
    const lista = document.getElementById('listaTempsExistentes');
    if (!lista) return;
    const temps = _funcs.filter(f => f.tipo_contrato === 'temporario');
    if (temps.length === 0) {
        lista.innerHTML = '<div style="padding:8px 0;opacity:.5;font-size:13px">Sem temporários registados</div>';
    } else {
        lista.innerHTML = temps.map(f => `
            <div class="temp-opcao" data-temp-id="${esc(f.id)}" data-temp-nome="${esc(f.nome)}" data-temp-valor="${Number(f.valor_dia)||0}">
                <div class="func-avatar avatar-temp" style="width:32px;height:32px;font-size:13px">${esc(f.nome.charAt(0).toUpperCase())}</div>
                <span style="font-size:13px;font-weight:500">${esc(f.nome)}</span>
                <span style="margin-left:auto;font-size:11px;opacity:.5">${f.valor_dia ? f.valor_dia+'€/dia' : ''}</span>
            </div>`).join('');
        // Os dados vêm do dataset, não interpolados dentro do onclick.
        // (Este bloco estava perdido dentro de adicionarLinha(), onde a
        //  variável "lista" não existe: rebentava logo no primeiro
        //  colaborador e a lista ficava só com um cartão, sem linhas.)
        lista.querySelectorAll(".temp-opcao").forEach(d => {
            d.addEventListener("click", () => adicionarTempExistente(
                d.dataset.tempId, d.dataset.tempNome, Number(d.dataset.tempValor) || 0));
        });
    }
}

function adicionarTempExistente(funcId, nome, valorDia) {
    // Fechar o painel
    const painel = document.getElementById('painelSelecionarTemp');
    if (painel) painel.classList.add('hidden-painel');

    // Ver se já está adicionado
    if (document.querySelector(`.func-card[data-func-id="${funcId}"]`)) return;

    const lista = document.getElementById('funcLista');
    const card = document.createElement('div');
    card.className = 'func-card aberto'; // aberto por defeito para mostrar as linhas
    card.dataset.funcId = funcId;
    card.dataset.falta = '0';
    card.dataset.temp = '1';
    card.dataset.tempNome = nome;
    card.innerHTML = `
        <div class="func-card-header">
            <div class="func-avatar avatar-temp">${esc(nome.charAt(0).toUpperCase())}</div>
            <div class="func-info">
                <div class="func-nome">
                    ${esc(nome)}
                    <span class="etq-temp">Temp</span>
                </div>
                <div class="func-resumo">Sem registo</div>
            </div>
            <div class="func-lado">
                <button class="btn-falta" onclick="toggleFalta(event,'${esc(funcId)}')" title="Marcar falta">✕ Falta</button>
                <button class="btn-x" onclick="this.closest('.func-card').remove()" title="Tirar da lista">×</button>
                <div class="func-toggle">▼</div>
            </div>
        </div>
        <div class="func-linhas" id="linhas-${funcId}"></div>
    `;
    lista.appendChild(card);

    // Adicionar linha de obra (aberta por defeito)
    adicionarLinha(document.getElementById(`linhas-${funcId}`), funcId, null);

    // Toggle ao clicar no header
    card.querySelector('.func-card-header').addEventListener('click', e => {
        if (e.target.closest('button')) return;
        card.classList.toggle('aberto');
    });
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function adicionarNovoTemp() {
    // Fechar painel
    const painel = document.getElementById('painelSelecionarTemp');
    if (painel) painel.classList.add('hidden-painel');

    const lista = document.getElementById('funcLista');
    const tempId = 'TEMP_' + Date.now();
    const card = document.createElement('div');
    card.className = 'func-card func-card-temp aberto';
    card.dataset.funcId = tempId;
    card.dataset.temp = '1';
    card.dataset.falta = '0';
    card.innerHTML = `
        <div class="func-card-header">
            <div class="func-avatar avatar-temp">T</div>
            <div class="func-info">
                <input class="input-temp-nome" placeholder="Nome do trabalhador">
                <div class="func-resumo">Temporário esporádico</div>
            </div>
            <button class="btn-x" onclick="this.closest('.func-card').remove()" title="Tirar da lista">×</button>
        </div>
        <div class="func-linhas" id="linhas-${tempId}"></div>
    `;
    lista.appendChild(card);
    adicionarLinha(document.getElementById(`linhas-${tempId}`), tempId);
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => card.querySelector('.input-temp-nome')?.focus(), 50);
}

// Motivo da falta: decide se desconta no ordenado e o saldo de férias
const MOTIVOS_FALTA = {
    ferias:        "🏖 Férias",
    baixa:         "🩺 Baixa médica",
    justificada:   "📄 Justificada",
    injustificada: "⛔ Injustificada",
};

function selectMotivoFalta(r) {
    const opcoes = Object.entries(MOTIVOS_FALTA)
        .map(([k, n]) => `<option value="${k}" ${r.motivo === k ? 'selected' : ''}>${n}</option>`).join('');
    return `<select class="sel-motivo${r.motivo ? '' : ' sem-motivo'}" title="Motivo da falta"
        onclick="event.stopPropagation()" onchange="mudarMotivoFalta('${r.id}', this)">
        <option value="" ${r.motivo ? '' : 'selected'}>Motivo?</option>${opcoes}</select>`;
}

async function mudarMotivoFalta(id, sel) {
    const motivo = sel.value || null;
    const { error } = await SB.from('registos_admin').update({ motivo }).eq('id', id);
    if (error) { console.error(error); feedback('Não foi possível gravar o motivo', 'erro'); return; }
    sel.classList.toggle('sem-motivo', !motivo);
    feedback(motivo ? 'Motivo gravado' : 'Motivo apagado', 'ok');
}

async function toggleFalta(event, funcId) {
    event.stopPropagation(); // não expandir o card
    const card = document.querySelector(`.func-card[data-func-id="${funcId}"]`);
    if (!card) return;

    const isFalta = card.dataset.falta === '1';

    if (!isFalta) {
        // Marcar falta — remover linhas de presença e registar falta
        const linhasDiv = document.getElementById(`linhas-${funcId}`);
        if (linhasDiv) linhasDiv.innerHTML = '';
        card.dataset.falta = '1';
        card.classList.add('guardado');
        // Guardar imediatamente
        const data = _dataActual;
        // Apagar registos existentes
        await SB.from('registos_admin')
            .delete()
            .eq('funcionario_id', funcId)
            .eq('data', data);
        // Inserir falta
        const { error } = await SB.from('registos_admin').insert({
            data, funcionario_id: funcId, horas: 0, tipo: 'falta'
        });
        if (!error) {
            feedback('Falta registada', 'ok');
            // Actualizar card visualmente sem recarregar
            const avatar = card.querySelector('.func-avatar');
            const resumoEl = card.querySelector('.func-resumo');
            const btnF = card.querySelector('.btn-falta');
            if (avatar) { avatar.classList.add('avatar-falta'); }
            if (resumoEl) { resumoEl.textContent = '✕ Falta'; resumoEl.classList.add('resumo-falta'); }
            if (btnF) { btnF.classList.add('btn-falta-activo'); btnF.textContent = '✕ Falta'; }
        }
    } else {
        // Remover falta — voltar a presença
        card.dataset.falta = '0';
        card.classList.remove('guardado');
        const data = _dataActual;
        await SB.from('registos_admin')
            .delete()
            .eq('funcionario_id', funcId)
            .eq('data', data);
        const linhasDiv = document.getElementById(`linhas-${funcId}`);
        if (linhasDiv) adicionarLinha(linhasDiv, funcId);
        feedback('Falta removida', 'ok');
        // Actualizar card visualmente
        const avatar2 = card.querySelector('.func-avatar');
        const resumoEl2 = card.querySelector('.func-resumo');
        const btnF2 = card.querySelector('.btn-falta');
        if (avatar2) { avatar2.classList.remove('avatar-falta'); }
        if (resumoEl2) { resumoEl2.textContent = 'Sem registo'; resumoEl2.classList.remove('resumo-falta'); }
        if (btnF2) { btnF2.classList.remove('btn-falta-activo'); }
    }

    // Re-renderizar o card para reflectir o estado
    await carregarParaData();
}

function adicionarLinha(container, funcId, registo = null, btnAdd = null) {
    const linha = document.createElement("div");
    linha.className = "linha-registo";
    linha.dataset.funcId = funcId;
    if (registo) linha.dataset.registoId = registo.id;

    // Select de obras
    const selectObra = document.createElement("select");
    selectObra.className = "sel-obra";
    selectObra.innerHTML = `<option value="">— Obra —</option>` +
        _obras.map(o => `<option value="${esc(o.id)}" ${registo?.obra_id === o.id ? "selected" : ""}>${esc(o.nome)}</option>`).join("");

    // Serviço da obra: as horas da linha ficam ligadas a ele, para o painel
    // da obra saber o custo de mão de obra de cada serviço. Só aparece quando
    // a obra tem serviços; para dividir o dia por dois serviços, usa-se outra linha.
    const selectServ = document.createElement("select");
    selectServ.className = "sel-servico";
    const servGuardado = registo?.registo_servicos?.[0]?.obra_servico_id || "";
    const preencherServicos = () => {
        const servs = _servicosPorObra[selectObra.value] || [];
        const atual = selectServ.value || servGuardado;
        selectServ.innerHTML = `<option value="">— Serviço (opcional) —</option>` +
            servs.map(sv => `<option value="${esc(sv.id)}">${esc(sv.nome)}${sv.extra ? " [Extra]" : ""}${sv.concluido ? " ✓" : ""}</option>`).join("");
        if (servs.some(sv => sv.id === atual)) selectServ.value = atual;
        else if (servs.length === 1) selectServ.value = servs[0].id;
        selectServ.style.display = servs.length ? "" : "none";
    };
    selectObra.addEventListener("change", () => { selectServ.value = ""; preencherServicos(); });

    // Input de horas
    const inputHoras = document.createElement("input");
    inputHoras.type        = "number";
    inputHoras.min         = "0";
    inputHoras.max         = "24";
    inputHoras.step        = "0.5";
    inputHoras.placeholder = "h";
    inputHoras.value       = registo ? Number(registo.horas).toString() : "8";

    // Botão remover
    const btnRm = document.createElement("button");
    btnRm.className = "btn-rm-linha";
    btnRm.innerHTML = "×";
    btnRm.onclick = () => {
        linha.remove();
        // Se era o último, reabrir com uma linha vazia
        const restantes = container.querySelectorAll(".linha-registo");
        if (restantes.length === 0) adicionarLinha(container, funcId, null, container.querySelector(".btn-add-linha"));
    };

    linha.appendChild(selectObra);
    linha.appendChild(inputHoras);
    linha.appendChild(btnRm);
    linha.appendChild(selectServ);   // por baixo, a toda a largura
    preencherServicos();

    // Inserir antes do botão de adicionar
    if (btnAdd) container.insertBefore(linha, btnAdd);
    else container.appendChild(linha);
}

// =======================================================
// GUARDAR TUDO
// =======================================================
async function guardarTudo() {
    const data = _dataActual;
    const linhas = document.querySelectorAll(".linha-registo");
    const registos = [];
    const servicosDasLinhas = [];   // serviço de cada registo, na mesma ordem

    for (const linha of linhas) {
        const funcId = linha.dataset.funcId;
        // Ignorar linhas de funcionários com falta marcada (já guardada pelo toggleFalta)
        const cardFalta = document.querySelector(`.func-card[data-func-id="${funcId}"]`);
        if (cardFalta?.dataset?.falta === '1') continue;
        const obraId = linha.querySelector('.sel-obra').value || null;
        const servicoId = obraId ? (linha.querySelector('.sel-servico')?.value || null) : null;
        const horas  = parseFloat(linha.querySelector('input[type="number"], input:not([class])').value);
        if (!horas || horas <= 0) continue;

        // Temporário — guardar com nome nas observações, sem funcionario_id real
        const card = document.querySelector(`.func-card[data-func-id="${funcId}"]`);
        const isTemp = card?.dataset.temp === '1';
        const nomeTemp = card?.querySelector('.input-temp-nome')?.value?.trim() || card?.dataset.tempNome || 'Temporário';

        registos.push({
            data,
            funcionario_id: isTemp ? null : funcId,
            obra_id:        obraId,
            horas:          horas,
            observacoes:    isTemp ? `[TEMP] ${nomeTemp}` : undefined
        });
        servicosDasLinhas.push(servicoId);
    }

    if (registos.length === 0) {
        feedback("Nenhuma hora preenchida.", "erro");
        return;
    }

    // Tudo numa só transacção no Supabase: apaga as presenças do dia (as
    // faltas ficam) e grava as novas com a ligação ao serviço na mesma
    // linha. Se a rede falhar a meio, o dia fica como estava, em vez de
    // vazio.
    const { error } = await SB.rpc("guardar_registos_do_dia", {
        p_data: data,
        p_registos: registos.map((r, i) => ({ ...r, obra_servico_id: servicosDasLinhas[i] }))
    });
    if (error) {
        console.error("guardar_registos_do_dia:", error);
        feedback("Não foi possível guardar. O dia ficou como estava: tenta outra vez.", "erro");
        return;
    }

    const nFaltas = await acertarFaltasMeioDia(data, registos);
    feedback(`✓ ${registos.length} linha(s) guardada(s)` + (nFaltas ? ` · ${nFaltas} meio dia com falta no resto (escolhe o motivo)` : "") + "!", "ok");
    if (nFaltas) await carregarParaData();

    // Actualizar visual dos cards
    document.querySelectorAll(".func-card").forEach(card => {
        const funcId = card.dataset.funcId;
        const temLinhas = [...document.querySelectorAll(`.linha-registo[data-func-id="${funcId}"]`)]
            .some(l => parseFloat(l.querySelector("input").value) > 0);
        card.classList.toggle("guardado", temLinhas);
        // Actualizar resumo
        const totalH = [...document.querySelectorAll(`.linha-registo[data-func-id="${funcId}"]`)]
            .reduce((s, l) => s + (parseFloat(l.querySelector("input").value) || 0), 0);
        const nObras = [...document.querySelectorAll(`.linha-registo[data-func-id="${funcId}"]`)]
            .filter(l => parseFloat(l.querySelector("input").value) > 0).length;
        if (temLinhas) card.querySelector(".func-resumo").textContent = `${totalH.toFixed(1)}h · ${nObras} obra(s)`;
    });
}

// Regra do meio dia (Alcindo, 17/11): quem tem salário mensal recebe o
// salário por inteiro, mas o resto de um dia com menos de 8 h fica como
// falta (linha "falta" com horas 0 no mesmo dia; o motivo decide se
// desconta). Quem trabalha à jornada recebe só a parte do dia e não leva
// falta. Corre depois de gravar o dia: cria a falta que falta e apaga a que
// já não faz sentido (dia completo, ou presenças apagadas). As faltas de dia
// inteiro (cartão com ✕ Falta) não passam por aqui.
async function acertarFaltasMeioDia(data, registos) {
    const horas = {};
    registos.forEach(r => { if (r.funcionario_id) horas[r.funcionario_id] = (horas[r.funcionario_id] || 0) + Number(r.horas || 0); });
    const { data: faltasDia } = await SB.from('registos_admin').select('id, funcionario_id')
        .eq('data', data).eq('tipo', 'falta');
    const temFalta = new Set((faltasDia || []).map(r => r.funcionario_id));
    let criadas = 0;
    for (const f of _funcs) {
        const card = document.querySelector(`.func-card[data-func-id="${f.id}"]`);
        if (!card || card.dataset.falta === '1') continue;   // falta de dia inteiro
        const h = horas[f.id] || 0;
        const deveTer = (typeof rhPagaDiaInteiro === "function" ? rhPagaDiaInteiro(f) : Number(f.salario_mensal) > 0) && h > 0 && h < 8;
        if (deveTer && !temFalta.has(f.id)) {
            const { error } = await SB.from('registos_admin').insert({ data, funcionario_id: f.id, horas: 0, tipo: 'falta' });
            if (!error) criadas++;
        } else if (!deveTer && temFalta.has(f.id)) {
            await SB.from('registos_admin').delete().eq('data', data).eq('funcionario_id', f.id).eq('tipo', 'falta');
        }
    }
    return criadas;
}

// =======================================================
// COMPARAÇÃO COM REGISTOS DO COLABORADOR
// =======================================================
// A vista vw_registos_ponto já devolve as horas com a hora de almoço
// descontada ("08:00" para 08h–17h): não se desconta outra vez.
function horasDoPonto(horas) {
    if (horas && typeof horas === "string" && horas.includes(":")) {
        const [hh, mm] = horas.split(":").map(Number);
        return hh + mm / 60;
    }
    return Number(horas) || 0;
}

// O ponto vem uma linha por pessoa e obra: quem esteve em duas obras no dia
// tem duas. Compara-se com a da mesma obra; só sem ela, com a primeira.
function pontoDaPessoa(ponto, nome, obra) {
    const seus = ponto.filter(p => p.funcionario === nome);
    return seus.find(p => p.obra === obra) || seus[0];
}

async function mostrarComparacao() {
    mostrarEcrã("ecrãComparacao");
    const lista = document.getElementById("compLista");
    lista.innerHTML = `<div class="comp-vazio">A carregar…</div>`;

    const data = _dataActual;

    // Buscar registos admin + registos ponto do mesmo dia
    const [adminRes, pontoRes] = await Promise.all([
        SB.from("registos_admin")
            .select("funcionario_id, obra_id, horas, funcionarios(nome), obras(nome)")
            .eq("data", data).neq("tipo", "falta"),
        SB.from("vw_registos_ponto")
            .select("funcionario, obra, horas, estado")
            .eq("dia", data)
    ]);

    const admin = adminRes.data || [];
    const ponto = pontoRes.data || [];

    if (admin.length === 0) {
        lista.innerHTML = `<div class="comp-vazio">Sem registo do admin nesta data</div>`;
        return;
    }

    let html = `<div style="font-family:var(--fh);font-size:11px;color:var(--muted);margin:4px 0">${fmtDataLabel(data)}</div>`;

    let nOk = 0, nAvisos = 0, nErros = 0;

    admin.forEach(ra => {
        const nomeFunc  = ra.funcionarios?.nome || "?";
        const nomeObra  = ra.obras?.nome || "Sem obra";
        const horasAdmin = Number(ra.horas);

        // Procurar registo do colaborador para o mesmo funcionário e data
        const regColab = pontoDaPessoa(ponto, nomeFunc, nomeObra);

        let divergencia = "ok";
        let detalhes = "";

        if (!regColab) {
            divergencia = "sem_registo_colab";
            detalhes = `Sem registo de ponto · Admin: ${horasAdmin}h em ${nomeObra}`;
            nErros++;
        } else if (regColab.estado === "Incompleto") {
            divergencia = "registo_incompleto";
            detalhes = `Registo incompleto (sem saída) · Admin: ${horasAdmin}h`;
            nErros++;
        } else {
            const horasColab = horasDoPonto(regColab.horas);

            const diffH = Math.abs(horasAdmin - horasColab);
            const obrasDif = regColab.obra && nomeObra !== regColab.obra;

            if (diffH > 0.5 && obrasDif) {
                divergencia = "obra_diferente";
                detalhes = `Admin: ${horasAdmin}h · ${nomeObra} | Colab: ${horasColab.toFixed(1)}h · ${regColab.obra}`;
                nAvisos++;
            } else if (diffH > 0.5) {
                divergencia = "horas_diferentes";
                detalhes = `Admin: ${horasAdmin}h | Colaborador: ${horasColab.toFixed(1)}h (dif. ${diffH.toFixed(1)}h)`;
                nAvisos++;
            } else if (obrasDif) {
                divergencia = "obra_diferente";
                detalhes = `Admin: ${nomeObra} | Colaborador: ${regColab.obra}`;
                nAvisos++;
            } else {
                divergencia = "ok";
                detalhes = `${horasAdmin}h · ${nomeObra} ✓`;
                nOk++;
            }
        }

        const badgeClass = divergencia === "ok" ? "badge-ok" : divergencia === "sem_registo_colab" || divergencia === "registo_incompleto" ? "badge-erro" : "badge-aviso";
        const badgeLabel = {
            ok: "OK",
            sem_registo_colab: "Sem ponto",
            registo_incompleto: "Incompleto",
            horas_diferentes: "Horas ≠",
            obra_diferente: "Obra ≠"
        }[divergencia] || divergencia;

        html += `
            <div class="comp-item ${divergencia}">
                <div class="comp-nome">${esc(nomeFunc)}</div>
                <div class="comp-detalhe">${esc(detalhes)}</div>
                <span class="comp-badge ${badgeClass}">${badgeLabel}</span>
            </div>`;
    });

    // Resumo no topo
    const resumo = `
        <div class="comp-resumo">
            <div><b style="color:var(--green)">${nOk}</b><span>OK</span></div>
            <div><b style="color:var(--orange)">${nAvisos}</b><span>Avisos</span></div>
            <div><b style="color:var(--red)">${nErros}</b><span>Erros</span></div>
        </div>`;

    lista.innerHTML = resumo + html;
}

function voltarPrincipal() {
    mostrarEcrã("ecrãPrincipal");
}

// O lembrete das 19h passou para os avisos no telemóvel (push.js e a
// função "avisos" do Supabase): o antigo só tocava com esta página aberta.

// =======================================================
// ARRANQUE
// =======================================================
document.addEventListener("DOMContentLoaded", init);


// =======================================================
// TEMA CLARO / ESCURO
// =======================================================
function toggleTemaRegisto() {
    const isClaro = document.body.classList.toggle('tema-claro');
    try { localStorage.setItem('tema', isClaro ? 'claro' : 'escuro'); } catch (e) {}
    atualizarBotaoTema();
}

function atualizarBotaoTema() {
    const isClaro = document.body.classList.contains('tema-claro');
    const btn = document.getElementById('btnTemaRegisto');
    if (btn) { btn.textContent = isClaro ? '🌙' : '☀️'; btn.title = isClaro ? 'Modo escuro' : 'Modo claro'; }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = isClaro ? '#1c2b3a' : '#0e151d';
}
atualizarBotaoTema();

// Fechar painel de temporários ao clicar fora
document.addEventListener('click', e => {
    const painel = document.getElementById('painelSelecionarTemp');
    if (!painel) return;
    if (!painel.classList.contains('hidden-painel') && !e.target.closest('#painelSelecionarTemp') && !e.target.closest('[onclick*="adicionarTrabalhadorTemp"]')) {
        painel.classList.add('hidden-painel');
    }
});

// =======================================================
// FOTOS E VÍDEOS DA OBRA
// O encarregado carrega daqui o que fez na obra. Vai para os Documentos
// da obra (tipo "foto"), como no painel: fotos a JPEG, vídeos a 720p.
// "Visível ao cliente" desligado por defeito: só o Alcindo decide mostrar.
// =======================================================
const BUCKET_MEDIA = "obra-documentos";
const MAX_MEDIA    = 20 * 1024 * 1024;   // limite do bucket

function preencherObrasMedia() {
    const sel = document.getElementById("mediaObra");
    if (!sel) return;
    const ativas = _obras.filter(o => o.estado !== "concluida");
    sel.innerHTML = `<option value="">Escolhe a obra…</option>` +
        ativas.map(o => `<option value="${o.id}">${esc(o.nome || "")}</option>`).join("");
}

function msgMedia(texto, tipo = "ok") {
    const el = document.getElementById("mediaMsg");
    if (!el) return;
    el.className = "media-msg " + tipo;
    el.textContent = texto || "";
}

function mostrarMediaEscolhida(inp) {
    const n = inp.files?.length || 0;
    const el = document.getElementById("mediaEscolhidos");
    el.textContent = n === 0 ? "📎 Escolher" : n === 1 ? "📎 " + inp.files[0].name : `📎 ${n} ficheiros`;
}

async function carregarMediaObra() {
    const obraId  = document.getElementById("mediaObra").value;
    const inp     = document.getElementById("mediaFicheiros");
    const visivel = document.getElementById("mediaVisivel").checked;
    const ficheiros = [...(inp.files || [])];
    if (!obraId) return msgMedia("Escolhe a obra.", "warn");
    if (!ficheiros.length) return msgMedia("Escolhe as fotos ou vídeos.", "warn");

    // O som do vídeo só se pode ligar aqui, ainda dentro do clique
    const som = ficheiros.some(ehVideo) ? criarSomParaVideo() : null;
    const btn = document.getElementById("btnCarregarMedia");
    btn.disabled = true;
    let feitos = 0;
    try {
        const { data: { session } } = await SB.auth.getSession();
        if (!session) throw new Error("sessão expirada. Volta a entrar.");
        for (const original of ficheiros) {
            const nomeCurto = original.name || "ficheiro";
            if (!ehVideo(original) && !ehImagem(original)) throw new Error(`"${nomeCurto}" não é foto nem vídeo.`);
            let f;
            if (ehVideo(original)) {
                msgMedia(`A comprimir "${nomeCurto}"… mantém o ecrã ligado.`, "warn");
                try {
                    f = await prepararVideo(original,
                        p => msgMedia(`A comprimir "${nomeCurto}"… ${Math.round(p * 100)}%. Mantém o ecrã ligado.`, "warn"), som);
                } catch (e) {
                    if (e.longo) throw e;
                    console.warn("prepararVideo:", e);
                    f = original;   // segue o original, se couber no limite
                }
            } else {
                msgMedia(`A preparar "${nomeCurto}"…`, "warn");
                f = await prepararFoto(original);
            }
            if (f.size > MAX_MEDIA) throw new Error(`"${nomeCurto}" tem mais de 20 MB` +
                (ehVideo(f) ? ". Este telemóvel não conseguiu comprimir o vídeo: tenta um vídeo mais curto." : "."));

            msgMedia(`A enviar "${nomeCurto}"…`, "warn");
            const caminho = `${obraId}/${Date.now()}-${nomeSeguroFicheiro(f.name)}`;
            const up = await SB.storage.from(BUCKET_MEDIA).upload(caminho, f, { contentType: f.type || undefined });
            if (up.error) throw new Error(up.error.message);
            const { error } = await SB.from("obra_documentos").insert({
                obra_id: obraId, tipo: "foto", nome_ficheiro: f.name, caminho,
                mime: f.type || null, tamanho: f.size, visivel_cliente: visivel,
                estado: "arquivado", criado_por: session.user?.email || null,
            });
            if (error) {
                await SB.storage.from(BUCKET_MEDIA).remove([caminho]);
                throw new Error(error.message);
            }
            feitos++;
        }
        inp.value = "";
        mostrarMediaEscolhida(inp);
        msgMedia(feitos === 1 ? "✓ Carregado. Fica nos Documentos da obra." : `✓ ${feitos} carregados. Ficam nos Documentos da obra.`, "ok");
    } catch (e) {
        console.error("carregarMediaObra:", e);
        msgMedia((feitos ? `Carreguei ${feitos} de ${ficheiros.length}. ` : "") + "Não foi possível: " + e.message, "err");
    } finally {
        btn.disabled = false;
        som?.close?.();
    }
}

// =======================================================
// RELATÓRIO DO DIA POR VOZ (voz.js)
// O encarregado dita o que se fez; "Arrumar" pede ao assistente para separar
// em trabalho feito / problemas / material em falta; "Guardar" põe o texto no
// diário da obra (obra_diario) no dia escolhido em cima. Se já houver nota
// nesse dia, junta-se por baixo, para não apagar o que lá estava.
// =======================================================
function preencherObrasVoz() {
    const sel = document.getElementById("vozObra");
    if (!sel) return;
    const ativas = _obras.filter(o => o.estado !== "concluida");
    sel.innerHTML = `<option value="">Escolhe a obra…</option>` +
        ativas.map(o => `<option value="${o.id}">${esc(o.nome || "")}</option>`).join("");
    if (!sel.dataset.ligado) {
        sel.dataset.ligado = "1";
        ligarDitado(document.getElementById("btnDitar"), document.getElementById("vozTexto"));
    }
}

function msgVoz(texto, tipo = "ok") {
    const el = document.getElementById("vozMsg");
    if (!el) return;
    el.className = "media-msg " + tipo;
    el.textContent = texto || "";
}

async function arrumarVoz() {
    const caixa = document.getElementById("vozTexto");
    const texto = caixa.value.trim();
    if (!texto) return msgVoz("Dita ou escreve primeiro o relatório.", "warn");
    const sel = document.getElementById("vozObra");
    const btn = document.getElementById("btnArrumar");
    btn.disabled = true;
    msgVoz("A arrumar…", "warn");
    try {
        caixa.value = await arrumarRelatorioDia(texto, sel.value ? sel.options[sel.selectedIndex].text : null);
        msgVoz("Arrumado. Confere e corrige o que for preciso antes de guardar.");
    } catch (e) {
        msgVoz("Não deu para arrumar: " + e.message, "err");
    } finally { btn.disabled = false; }
}

async function guardarRelatorioDia() {
    const obraId = document.getElementById("vozObra").value;
    const texto = document.getElementById("vozTexto").value.trim();
    const data = document.getElementById("dataRegisto").value;
    const visivel = document.getElementById("vozVisivel").checked;
    if (!obraId) return msgVoz("Escolhe a obra.", "warn");
    if (!texto) return msgVoz("O relatório está vazio.", "warn");
    if (!data) return msgVoz("Escolhe o dia lá em cima.", "warn");
    const btn = document.getElementById("btnGuardarVoz");
    btn.disabled = true;
    try {
        const { data: atual, error: e1 } = await SB.from("obra_diario").select("id, notas, visivel_cliente")
            .eq("obra_id", obraId).eq("data", data).order("created_at").limit(1);
        if (e1) throw e1;
        const n = atual?.[0];
        let error;
        if (n) {
            const notas = (n.notas ? n.notas.trim() + "\n\n" : "") + texto;
            if (notas.length > 4000) throw new Error("a nota desse dia ficava com mais de 4000 letras. Encurta o texto ou escolhe outro dia.");
            ({ error } = await SB.from("obra_diario").update({ notas, visivel_cliente: n.visivel_cliente && visivel }).eq("id", n.id));
        } else {
            ({ error } = await SB.from("obra_diario").insert({ obra_id: obraId, data, notas: texto, visivel_cliente: visivel }));
        }
        if (error) throw error;
        document.getElementById("vozTexto").value = "";
        msgVoz(n ? "Juntado à nota que já havia nesse dia. ✓" : "Guardado no diário da obra. ✓");
    } catch (e) {
        msgVoz("Não foi possível guardar: " + (e.message || e), "err");
    } finally { btn.disabled = false; }
}
