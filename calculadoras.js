// =======================================================
// CALCULADORAS POR OFÍCIO E IMPREVISTOS (orçamentos)
//
// Ideias tiradas dos modelos de Excel da Atelier Metric (estudo de
// 05/12/2026), feitas à nossa maneira:
//  - Calculadoras de pintura, pladur e cerâmico: medes a área e a app diz
//    quantas latas, placas, perfis, sacos e caixas comprar, sempre
//    arredondado a embalagens inteiras. As linhas vão para o capítulo do
//    orçamento onde se carregou no 🧮.
//  - Imprevistos: uma % sobre os trabalhos que fica numa linha à parte do
//    orçamento (capítulo "Imprevistos") e se atualiza sozinha.
//
// Os valores por omissão são típicos do mercado, não são de nenhuma marca:
// confirma sempre na ficha técnica do produto que vais comprar.
// =======================================================

// ── Contas (sem página: testadas em tests/calculadoras.test.js) ──

// Quantas embalagens inteiras para uma quantidade (nunca menos do que a conta)
function calcEmbalagens(qtd, porEmbalagem) {
    const q = Number(qtd) || 0, e = Number(porEmbalagem) || 0;
    if (q <= 0) return 0;
    if (e <= 0) return Math.ceil(q - 1e-9);
    return Math.ceil(q / e - 1e-9);
}

const calcR2 = v => Math.round(v * 100) / 100;

// Cada ofício: os campos que se pedem (com valor típico) e a conta que devolve
// a lista de materiais. Cada material: descrição, quantidade técnica (já com
// perdas), unidade técnica, quanto leva uma embalagem e o nome da embalagem.
const CALC_OFICIOS = {
    pintura: {
        nome: "Pintura (paredes e tetos)",
        campos: [
            { id: "paredes",  label: "Paredes a pintar (m²)", v: "" },
            { id: "tetos",    label: "Tetos a pintar (m²)", v: "" },
            { id: "demaos",   label: "Demãos de acabamento", v: 2 },
            { id: "rend",     label: "Rendimento da tinta (m²/L por demão)", v: 10 },
            { id: "lata",     label: "Lata de tinta (L)", v: 15 },
            { id: "primario", label: "Demãos de primário (0 = sem)", v: 1 },
            { id: "rendPrim", label: "Rendimento do primário (m²/L)", v: 12 },
            { id: "lataPrim", label: "Lata de primário (L)", v: 15 },
            { id: "perdas",   label: "Perdas (%)", v: 10 },
        ],
        calcular(p) {
            const area = (+p.paredes || 0) + (+p.tetos || 0);
            const f = 1 + (+p.perdas || 0) / 100;
            const out = [];
            if (area > 0 && +p.demaos > 0 && +p.rend > 0) {
                const litros = area * +p.demaos / +p.rend * f;
                out.push({ descricao: `Tinta de acabamento (${+p.demaos} demãos, ${calcR2(area)} m²)`, qtd: litros, un: "L", porEmb: +p.lata, emb: "lata" });
            }
            if (area > 0 && +p.primario > 0 && +p.rendPrim > 0) {
                const litros = area * +p.primario / +p.rendPrim * f;
                out.push({ descricao: `Primário (${+p.primario} demão${+p.primario > 1 ? "s" : ""}, ${calcR2(area)} m²)`, qtd: litros, un: "L", porEmb: +p.lataPrim, emb: "lata" });
            }
            return { area, materiais: out };
        },
    },

    pladur: {
        nome: "Pladur (parede / divisória)",
        campos: [
            { id: "comp",     label: "Comprimento da parede (m)", v: "" },
            { id: "alt",      label: "Altura (m)", v: 2.6 },
            { id: "vaos",     label: "Portas e janelas a descontar (m²)", v: 0 },
            { id: "faces",    label: "Faces com placa (1 ou 2)", v: 2 },
            { id: "camadas",  label: "Placas por face (1 ou 2)", v: 1 },
            { id: "esp",      label: "Montantes a cada (m)", v: 0.6 },
            { id: "placaM2",  label: "Placa (m²) · 1,20 × 2,50 = 3", v: 3 },
            { id: "perfil",   label: "Comprimento dos perfis (m)", v: 3 },
            { id: "la",       label: "Lã mineral no interior (1 = sim, 0 = não)", v: 1 },
            { id: "laPack",   label: "Lã: m² por embalagem", v: 7.2 },
            { id: "perdas",   label: "Perdas nas placas (%)", v: 10 },
        ],
        calcular(p) {
            const L = +p.comp || 0, H = +p.alt || 0;
            const area = Math.max(L * H - (+p.vaos || 0), 0);
            if (!(L > 0 && H > 0)) return { area: 0, materiais: [] };
            const faces = Math.min(Math.max(+p.faces || 2, 1), 2), cam = Math.min(Math.max(+p.camadas || 1, 1), 2);
            const perfil = +p.perfil > 0 ? +p.perfil : 3;
            const esp = +p.esp > 0 ? +p.esp : 0.6;
            const f = 1 + (+p.perdas || 0) / 100;
            const placasM2 = area * faces * cam * f;
            const nMontantes = Math.ceil(L / esp - 1e-9) + 1;
            const barrasPorMontante = Math.ceil(H / perfil - 1e-9);
            const out = [
                { descricao: `Placa de gesso cartonado (${faces} face${faces > 1 ? "s" : ""} × ${cam}, ${calcR2(area)} m²)`, qtd: placasM2, un: "m²", porEmb: +p.placaM2 || 3, emb: "placa" },
                { descricao: `Montantes (${nMontantes} a cada ${esp} m)`, qtd: nMontantes * barrasPorMontante, un: "un", porEmb: 1, emb: "barra" },
                { descricao: "Canais (chão e teto)", qtd: 2 * L * 1.05, un: "m", porEmb: perfil, emb: "barra" },
                { descricao: "Banda acústica (perímetro)", qtd: (2 * L + 2 * H) * 1.05, un: "m", porEmb: 30, emb: "rolo" },
                { descricao: "Parafusos placa-perfil", qtd: area * faces * cam * 15 * 1.1, un: "un", porEmb: 1000, emb: "caixa" },
                { descricao: "Fita de juntas", qtd: area * faces * 1.5 * 1.1, un: "m", porEmb: 150, emb: "rolo" },
                { descricao: "Massa de juntas", qtd: area * faces * 0.35 * 1.1, un: "kg", porEmb: 25, emb: "saco" },
            ];
            if (+p.la > 0) out.push({ descricao: "Lã mineral", qtd: area * 1.05, un: "m²", porEmb: +p.laPack || 7.2, emb: "embalagem" });
            return { area, materiais: out };
        },
    },

    ceramico: {
        nome: "Cerâmico (chão ou parede)",
        campos: [
            { id: "area",    label: "Área a revestir (m²)", v: "" },
            { id: "caixa",   label: "m² por caixa", v: 1.44 },
            { id: "perdas",  label: "Perdas (%) · 10 direito, 15 diagonal", v: 10 },
            { id: "cola",    label: "Cimento-cola (kg/m²)", v: 5 },
            { id: "sacoCola", label: "Saco de cola (kg)", v: 25 },
            { id: "betume",  label: "Betume de juntas (kg/m²)", v: 0.4 },
            { id: "sacoBet", label: "Saco de betume (kg)", v: 5 },
        ],
        calcular(p) {
            const area = +p.area || 0;
            if (!(area > 0)) return { area: 0, materiais: [] };
            const f = 1 + (+p.perdas || 0) / 100;
            const out = [{ descricao: `Cerâmico (${calcR2(area)} m² + ${+p.perdas || 0}% perdas)`, qtd: area * f, un: "m²", porEmb: +p.caixa || 1, emb: "caixa" }];
            if (+p.cola > 0) out.push({ descricao: "Cimento-cola", qtd: area * +p.cola * 1.05, un: "kg", porEmb: +p.sacoCola || 25, emb: "saco" });
            if (+p.betume > 0) out.push({ descricao: "Betume de juntas", qtd: area * +p.betume * 1.05, un: "kg", porEmb: +p.sacoBet || 5, emb: "saco" });
            return { area, materiais: out };
        },
    },
};

// "lata" → "latas", "embalagem" → "embalagens"
function calcPlural(nome, n) {
    if (n === 1) return nome;
    return /m$/.test(nome) ? nome.replace(/m$/, "ns") : nome + "s";
}

// Lista final: cada material com as embalagens inteiras a comprar
function calcResultado(oficio, params) {
    const o = CALC_OFICIOS[oficio];
    if (!o) return { area: 0, materiais: [] };
    const r = o.calcular(params || {});
    return {
        area: r.area,
        materiais: r.materiais.map(m => ({ ...m, qtd: calcR2(m.qtd), embalagens: calcEmbalagens(m.qtd, m.porEmb) })),
    };
}

// Valor da linha de imprevistos: % sobre tudo o resto do orçamento
function calcImprevistos(baseSemIva, pct) {
    const b = Number(baseSemIva) || 0, p = Number(pct) || 0;
    return p > 0 && b > 0 ? calcR2(b * p / 100) : 0;
}

// Reconhece a linha de imprevistos pelo texto, para a encontrar ao abrir
// um orçamento já guardado (não precisa de coluna nova na base de dados)
const CALC_RE_IMPREVISTOS = /^Imprevistos \((\d+(?:[.,]\d+)?) ?% /;
function calcPctDaDescricao(desc) {
    const m = CALC_RE_IMPREVISTOS.exec(String(desc || ""));
    return m ? Number(m[1].replace(",", ".")) : null;
}
function calcDescricaoImprevistos(pct) {
    return `Imprevistos (${String(pct).replace(".", ",")} % do valor dos trabalhos)`;
}

// ── Página: modal da calculadora ──────────────────────────────────
let _calcCid = null;

function abrirCalculadora(cid) {
    _calcCid = cid;
    document.getElementById("modalCalculadora")?.remove();
    const m = document.createElement("div");
    m.id = "modalCalculadora";
    m.className = "modal";
    m.innerHTML = `
    <div class="modal-content" style="max-width:640px;max-height:92vh;overflow-y:auto">
        <div class="modal-header">
            <h2>🧮 Calculadora de materiais</h2>
            <button class="modal-close" onclick="fecharCalculadora()">×</button>
        </div>
        <div class="form-group">
            <label>Ofício</label>
            <select id="calcOficio" onchange="desenharCamposCalc()">
                ${Object.entries(CALC_OFICIOS).map(([k, o]) => `<option value="${k}">${esc(o.nome)}</option>`).join("")}
            </select>
        </div>
        <div id="calcCampos" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 12px"></div>
        <div id="calcResultado" style="margin-top:14px"></div>
        <p style="font-size:11px;opacity:.55;margin:10px 0 0">Valores típicos de mercado, não de uma marca. Confirma o rendimento e o tamanho da embalagem na ficha técnica do produto. O preço é por embalagem; podes deixá-lo vazio e pô-lo depois no orçamento.</p>
        <div class="modal-actions" style="margin-top:14px">
            <button class="btn-secondary" onclick="fecharCalculadora()">Cancelar</button>
            <button class="btn-primary" onclick="passarCalculoParaOrcamento()">Pôr no orçamento</button>
        </div>
    </div>`;
    document.body.appendChild(m);
    desenharCamposCalc();
}

function fecharCalculadora() {
    document.getElementById("modalCalculadora")?.remove();
}

function desenharCamposCalc() {
    const o = CALC_OFICIOS[document.getElementById("calcOficio").value];
    document.getElementById("calcCampos").innerHTML = o.campos.map(c => `
        <div class="form-group" style="margin:0">
            <label style="font-size:11px">${esc(c.label)}</label>
            <input type="number" step="any" min="0" data-calc="${c.id}" value="${c.v}" oninput="atualizarCalc()" style="text-align:right">
        </div>`).join("");
    atualizarCalc();
}

function lerParamsCalc() {
    const p = {};
    document.querySelectorAll("#calcCampos [data-calc]").forEach(i => { p[i.dataset.calc] = i.value === "" ? "" : Number(i.value); });
    return p;
}

function atualizarCalc() {
    const oficio = document.getElementById("calcOficio").value;
    const r = calcResultado(oficio, lerParamsCalc());
    const box = document.getElementById("calcResultado");
    if (!r.materiais.length) { box.innerHTML = `<div style="font-size:12px;opacity:.5;padding:8px 0">Preenche as medidas para ver os materiais.</div>`; return; }
    // Guarda os preços já escritos para não se perderem a cada tecla
    const precos = {};
    box.querySelectorAll("[data-calc-preco]").forEach(i => { precos[i.dataset.calcPreco] = i.value; });
    const n = v => Number(v).toLocaleString("pt-PT", { maximumFractionDigits: 2 });
    box.innerHTML = `
        <div style="font-size:12px;opacity:.7;margin-bottom:6px">Área: <b>${n(r.area)} m²</b></div>
        <table style="width:100%;font-size:12px;border-collapse:collapse">
            <thead><tr style="opacity:.6;text-align:left">
                <th style="padding:4px">Material</th><th style="padding:4px;text-align:right">Conta</th>
                <th style="padding:4px;text-align:right">Comprar</th><th style="padding:4px;text-align:right">€/emb.</th></tr></thead>
            <tbody>${r.materiais.map((m, i) => `
                <tr style="border-top:1px solid rgba(255,255,255,.06)">
                    <td style="padding:4px">${esc(m.descricao)}</td>
                    <td style="padding:4px;text-align:right;white-space:nowrap;opacity:.7">${n(m.qtd)} ${esc(m.un)}</td>
                    <td style="padding:4px;text-align:right;white-space:nowrap"><b>${m.embalagens}</b> ${esc(calcPlural(m.emb, m.embalagens))}${m.porEmb && m.porEmb !== 1 ? ` de ${n(m.porEmb)} ${esc(m.un)}` : ""}</td>
                    <td style="padding:4px;width:80px"><input type="number" step="0.01" min="0" data-calc-preco="${i}" value="${esc(precos[i] ?? "")}" placeholder="0,00" style="width:100%;text-align:right;font-size:12px;padding:3px 4px"></td>
                </tr>`).join("")}</tbody>
        </table>`;
}

function passarCalculoParaOrcamento() {
    const oficio = document.getElementById("calcOficio").value;
    const r = calcResultado(oficio, lerParamsCalc());
    if (!r.materiais.length) { alert("Preenche as medidas primeiro."); return; }
    const precos = {};
    document.querySelectorAll("#calcResultado [data-calc-preco]").forEach(i => { precos[i.dataset.calcPreco] = i.value; });
    const n = v => Number(v).toLocaleString("pt-PT", { maximumFractionDigits: 2 });
    r.materiais.forEach((m, i) => {
        if (!m.embalagens) return;
        const emb = m.porEmb && m.porEmb !== 1 ? `${m.emb} ${n(m.porEmb)} ${m.un}` : m.emb;
        adicionarLinha(_calcCid, "material", {
            descricao: `${m.descricao} — ${emb}`,
            unidade: m.emb,
            quantidade: m.embalagens,
            preco_unitario: precos[i] === "" || precos[i] == null ? "" : Number(precos[i]),
        });
    });
    fecharCalculadora();
}

// ── Página: imprevistos no orçamento ──────────────────────────────
// Liga o campo % e repõe-no ao abrir um orçamento guardado
function linhaImprevistos() {
    return [...document.querySelectorAll(".orc-linha")].find(l =>
        l.dataset.imprevistos === "1" || calcPctDaDescricao(l.querySelector('[data-field="descricao"]')?.value) != null);
}

function prepararImprevistosOrc() {
    const inp = document.getElementById("orcImprevistos");
    if (!inp) return;
    const l = linhaImprevistos();
    if (l) {
        l.dataset.imprevistos = "1";
        bloquearLinhaImprevistos(l);
        inp.value = calcPctDaDescricao(l.querySelector('[data-field="descricao"]')?.value) ?? "";
    } else inp.value = "";
}

function bloquearLinhaImprevistos(l) {
    l.querySelectorAll("input").forEach(i => { i.readOnly = true; i.title = "Muda a % de imprevistos em baixo, junto aos totais"; });
}

// Chamada quando a % muda: cria, atualiza ou tira a linha
function mudarImprevistosOrc() {
    const pct = parseFloat(String(document.getElementById("orcImprevistos")?.value || "").replace(",", ".")) || 0;
    let l = linhaImprevistos();
    if (!(pct > 0)) {
        if (l) {
            const cat = l.closest(".orc-categoria");
            l.remove();
            if (cat && !cat.querySelector(".orc-linha")) cat.remove();
        }
        actualizarTotaisOrc();
        return;
    }
    if (!l) {
        adicionarCategoria("Imprevistos", [{ tipo: "outro", descricao: calcDescricaoImprevistos(pct), unidade: "vg", quantidade: 1, preco_unitario: 0 }]);
        l = linhaImprevistos();
        if (!l) return;
        l.dataset.imprevistos = "1";
        bloquearLinhaImprevistos(l);
    }
    l.querySelector('[data-field="descricao"]').value = calcDescricaoImprevistos(pct);
    actualizarTotaisOrc();
}

// Chamada no início de actualizarTotaisOrc: põe o valor da linha em dia com
// o resto do orçamento (sem contar com ela própria)
function recalcularLinhaImprevistos() {
    const l = linhaImprevistos();
    if (!l) return;
    const pct = calcPctDaDescricao(l.querySelector('[data-field="descricao"]')?.value);
    if (pct == null) return;
    let base = 0;
    document.querySelectorAll(".orc-linha").forEach(x => {
        if (x === l) return;
        const v = f => parseFloat(x.querySelector(`[data-field="${f}"]`)?.value) || 0;
        base += x.dataset.tipo === "mao_obra" ? v("n_pessoas") * v("quantidade") * v("preco_unitario") : v("quantidade") * v("preco_unitario");
    });
    const valor = calcImprevistos(base, pct);
    const pu = l.querySelector('[data-field="preco_unitario"]'), q = l.querySelector('[data-field="quantidade"]');
    if (q) q.value = 1;
    if (pu) pu.value = valor.toFixed(2);
    const sub = l.querySelector("[data-subtotal]");
    if (sub) sub.textContent = valor > 0 ? valor.toFixed(2) + " €" : "—";
}
