// =======================================================
// STOCK › PREÇOS DE COMPRA
// O mesmo material, comprado em datas diferentes: subiu, manteve ou desceu?
//
// Lê as linhas das faturas lidas (fatura_linhas) e não só a tabela "precos",
// porque essa só tem o que já foi ligado a um artigo do Stock. Agrupa assim:
//   - linha ligada a um artigo  -> pelo artigo (junta fornecedores diferentes);
//   - linha sem artigo          -> pelo fornecedor + texto da linha normalizado.
// O preço de cada compra é o valor da linha ÷ quantidade, sem IVA e já com o
// desconto da fatura. Notas de crédito (quantidade negativa) ficam de fora.
// =======================================================

const PC_MANTEVE_PC = 1;          // abaixo de 1% de diferença conta como "manteve"

// Igual a normalizarTextoArtigo (admin.js), repetida aqui para o teste
// conseguir correr este ficheiro sozinho.
function pcNormalizar(s) {
    return String(s == null ? "" : s)
        .normalize("NFD").replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9%.\/ ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// Preço efetivo de uma linha: valor ÷ quantidade (apanha descontos que só
// aparecem no total da linha); se faltar o valor, o preço unitário lido.
function pcPrecoLinha(l) {
    const q = Number(l.quantidade), v = Number(l.valor_total), p = Number(l.preco_unitario);
    if (q > 0 && v > 0) return v / q;
    if (q > 0 && p > 0) return p;
    return null;
}

// linhas: [{ artigo_id, artigo_nome, descricao, fornecedor_id, fornecedor,
//            data, quantidade, unidade, valor_total, preco_unitario, referencia, categoria }]
// Devolve um grupo por material, com as compras por data (várias linhas no
// mesmo dia contam como uma compra, ao preço médio pesado pela quantidade).
function agruparPrecosCompra(linhas) {
    const grupos = {};
    (linhas || []).forEach(l => {
        const preco = pcPrecoLinha(l);
        if (preco == null || !l.data) return;
        const texto = pcNormalizar(l.descricao);
        if (!l.artigo_id && !texto) return;
        const chave = l.artigo_id ? "a:" + l.artigo_id : "t:" + (l.fornecedor_id || "?") + "|" + texto;
        const g = grupos[chave] ||= {
            chave, artigo_id: l.artigo_id || null,
            nome: l.artigo_id ? (l.artigo_nome || l.descricao) : l.descricao,
            unidade: l.unidade || "", categoria: l.categoria || "",
            fornecedores: new Set(), porDia: {},
        };
        if (l.fornecedor) g.fornecedores.add(l.fornecedor);
        const k = l.data + "|" + (l.fornecedor || "");
        const d = g.porDia[k] ||= { data: l.data, fornecedor: l.fornecedor || "", qtd: 0, valor: 0, refs: new Set() };
        const q = Number(l.quantidade) > 0 ? Number(l.quantidade) : 1;
        d.qtd += q;
        d.valor += preco * q;
        if (l.referencia) d.refs.add(l.referencia);
    });

    return Object.values(grupos).map(g => {
        const compras = Object.values(g.porDia)
            .map(d => ({ data: d.data, fornecedor: d.fornecedor, qtd: d.qtd,
                         preco: d.valor / d.qtd, refs: [...d.refs] }))
            .sort((a, b) => a.data.localeCompare(b.data) || a.fornecedor.localeCompare(b.fornecedor));
        const primeira = compras[0], ultima = compras[compras.length - 1];
        const anterior = compras.length > 1 ? compras[compras.length - 2] : null;
        const pc = (a, b) => (a && b && a.preco > 0) ? ((b.preco - a.preco) / a.preco) * 100 : null;
        const varTotal = compras.length > 1 ? pc(primeira, ultima) : null;
        let estado = "uma";
        if (varTotal != null) estado = Math.abs(varTotal) < PC_MANTEVE_PC ? "manteve" : (varTotal > 0 ? "subiu" : "desceu");
        const precos = compras.map(c => c.preco);
        return {
            chave: g.chave, artigo_id: g.artigo_id, nome: g.nome, unidade: g.unidade, categoria: g.categoria,
            fornecedores: [...g.fornecedores].sort(), compras,
            primeira, ultima, varTotal, varUltima: pc(anterior, ultima), estado,
            min: Math.min(...precos), max: Math.max(...precos),
        };
    });
}

// --------------- ecrã ---------------
let _pcLinhas = null;     // linhas lidas da base de dados (cache da sessão)
let _pcGrupos = [];       // grupos depois dos filtros, para o Excel

function pcEuro(v) {
    if (v == null || !isFinite(v)) return "—";
    const casas = Math.abs(v) < 10 ? 3 : 2;
    return v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: casas }) + "\u00a0€";
}
function pcData(iso) { return iso ? iso.slice(0, 10).split("-").reverse().join("/") : ""; }
function pcVariacao(v) {
    if (v == null) return '<span style="opacity:.5">—</span>';
    if (Math.abs(v) < PC_MANTEVE_PC) return '<span style="opacity:.7">= manteve</span>';
    const sobe = v > 0;
    return `<span style="color:${sobe ? "#d97706" : "#16a34a"};font-weight:600">${sobe ? "▲" : "▼"} ${Math.abs(v).toFixed(0)}%</span>`;
}

async function carregarLinhasPrecosCompra(forcar = false) {
    if (_pcLinhas && !forcar) return _pcLinhas;
    const todas = [];
    for (let de = 0; ; de += 1000) {
        const { data, error } = await SB.from("fatura_linhas")
            .select("artigo_id, descricao_original, quantidade, unidade, preco_unitario, valor_total, artigos(descricao), " +
                    "movimentos_financeiros!inner(data_documento, tipo, ativo, referencia, fornecedor_id, fornecedores(nome), categorias_financeiras(nome))")
            .eq("movimentos_financeiros.tipo", "saida")
            .range(de, de + 999);
        if (error) throw error;
        todas.push(...(data || []));
        if (!data || data.length < 1000) break;
    }
    _pcLinhas = todas
        .filter(l => l.movimentos_financeiros && l.movimentos_financeiros.ativo !== false)
        .map(l => ({
            artigo_id: l.artigo_id, artigo_nome: l.artigos?.descricao || null,
            descricao: l.descricao_original, quantidade: l.quantidade, unidade: l.unidade,
            preco_unitario: l.preco_unitario, valor_total: l.valor_total,
            data: l.movimentos_financeiros.data_documento,
            referencia: l.movimentos_financeiros.referencia,
            fornecedor_id: l.movimentos_financeiros.fornecedor_id,
            fornecedor: l.movimentos_financeiros.fornecedores?.nome || "",
            categoria: l.movimentos_financeiros.categorias_financeiras?.nome || "",
        }));
    return _pcLinhas;
}

async function initPrecosCompra(forcar = false) {
    const corpo = document.getElementById("pcCorpo");
    if (!corpo) return;
    if (!_pcLinhas || forcar) corpo.innerHTML = '<tr><td colspan="7" style="opacity:.6;padding:14px">A ler as faturas…</td></tr>';
    try { await carregarLinhasPrecosCompra(forcar); }
    catch (e) {
        console.error("preços de compra:", e);
        corpo.innerHTML = '<tr><td colspan="7" style="padding:14px">Não foi possível ler as faturas. Tenta outra vez.</td></tr>';
        return;
    }

    // Lista de fornecedores (uma vez)
    const selF = document.getElementById("pcFiltroForn");
    if (selF && selF.options.length <= 1) {
        [...new Set(_pcLinhas.map(l => l.fornecedor).filter(Boolean))].sort()
            .forEach(n => selF.insertAdjacentHTML("beforeend", `<option value="${esc(n)}">${esc(n)}</option>`));
    }
    ["pcPesquisa", "pcFiltroForn", "pcFiltroTipo", "pcFiltroEstado", "pcSoRepetidos"].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.dataset.ligado) {
            el.dataset.ligado = "1";
            el.addEventListener(el.tagName === "INPUT" && el.type === "search" ? "input" : "change", desenharPrecosCompra);
        }
    });
    desenharPrecosCompra();
}

function desenharPrecosCompra() {
    const corpo = document.getElementById("pcCorpo");
    if (!corpo || !_pcLinhas) return;
    const termo   = pcNormalizar(document.getElementById("pcPesquisa")?.value);
    const forn    = document.getElementById("pcFiltroForn")?.value || "";
    const tipo    = document.getElementById("pcFiltroTipo")?.value || "materiais";
    const estado  = document.getElementById("pcFiltroEstado")?.value || "";
    const soRep   = document.getElementById("pcSoRepetidos")?.checked !== false;

    const linhas = _pcLinhas.filter(l => {
        const comb = l.categoria === "Combustíveis";
        if (tipo === "materiais" && comb) return false;
        if (tipo === "combustiveis" && !comb) return false;
        if (forn && l.fornecedor !== forn) return false;
        return true;
    });
    let grupos = agruparPrecosCompra(linhas);
    if (soRep) grupos = grupos.filter(g => g.compras.length > 1);
    if (estado) grupos = grupos.filter(g => g.estado === estado);
    if (termo) grupos = grupos.filter(g => pcNormalizar(g.nome + " " + g.fornecedores.join(" ")).includes(termo));
    // Primeiro o que mais subiu; depois o resto, mais recente primeiro.
    grupos.sort((a, b) => (b.varTotal ?? -1e9) - (a.varTotal ?? -1e9) || b.ultima.data.localeCompare(a.ultima.data));
    _pcGrupos = grupos;

    const resumo = document.getElementById("pcResumo");
    if (resumo) {
        const conta = e => grupos.filter(g => g.estado === e).length;
        resumo.innerHTML = grupos.length
            ? `<b>${grupos.length}</b> materiais · <span style="color:#d97706">▲ ${conta("subiu")} subiram</span> · = ${conta("manteve")} mantiveram · <span style="color:#16a34a">▼ ${conta("desceu")} desceram</span>`
            : "";
    }

    if (!grupos.length) {
        corpo.innerHTML = `<tr><td colspan="7" style="opacity:.6;padding:14px">${soRep
            ? "Nenhum material comprado mais do que uma vez com estes filtros. Os preços aparecem à medida que as faturas forem lidas."
            : "Nada com estes filtros."}</td></tr>`;
        return;
    }

    corpo.innerHTML = grupos.map((g, i) => {
        const forns = g.fornecedores.join(", ");
        const ligado = g.artigo_id ? ' <span title="Ligado a um artigo do Stock" style="font-size:11px;opacity:.7">📦</span>' : "";
        return `<tr class="pc-linha" data-i="${i}" style="cursor:pointer">
            <td data-label="Material"><b>${esc(g.nome)}</b>${ligado}<div style="font-size:11px;opacity:.6">${esc(forns)}${g.unidade ? " · " + esc(g.unidade) : ""}</div></td>
            <td data-label="Compras" style="text-align:center">${g.compras.length}</td>
            <td data-label="Primeira" style="text-align:right">${pcEuro(g.primeira.preco)}<div style="font-size:11px;opacity:.6;white-space:nowrap">${pcData(g.primeira.data)}</div></td>
            <td data-label="Última" style="text-align:right">${pcEuro(g.ultima.preco)}<div style="font-size:11px;opacity:.6;white-space:nowrap">${pcData(g.ultima.data)}</div></td>
            <td data-label="Desde a 1.ª" style="text-align:right">${pcVariacao(g.varTotal)}</td>
            <td data-label="Vs. anterior" style="text-align:right">${pcVariacao(g.varUltima)}</td>
            <td data-label="Mín – Máx" style="text-align:right;font-size:12px;opacity:.8">${g.compras.length > 1 ? pcEuro(g.min) + " – " + pcEuro(g.max) : "—"}</td>
        </tr>
        <tr class="pc-detalhe" data-i="${i}" style="display:none"><td colspan="7" style="padding:4px 10px 12px"><div style="width:100%">
            ${g.compras.slice().reverse().map((c, j, arr) => {
                const ant = arr[j + 1];
                const v = ant && ant.preco > 0 ? ((c.preco - ant.preco) / ant.preco) * 100 : null;
                return `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;font-size:12px;padding:4px 0;border-top:${j ? "1px solid rgba(127,127,127,.15)" : "none"}">
                    <span style="min-width:78px;opacity:.7;white-space:nowrap">${pcData(c.data)}</span>
                    <span style="min-width:80px;font-weight:600;white-space:nowrap">${pcEuro(c.preco)}</span>
                    <span style="min-width:60px;white-space:nowrap">${ant ? pcVariacao(v) : ""}</span>
                    <span style="min-width:50px;opacity:.7;white-space:nowrap">${c.qtd.toLocaleString("pt-PT")} ${esc(g.unidade)}</span>
                    <span style="flex:1 1 160px;text-align:right;opacity:.6;overflow-wrap:anywhere">${esc(c.fornecedor)}${c.refs.length ? " · " + esc(c.refs.join(", ")) : ""}</span>
                </div>`;
            }).join("")}
        </div></td></tr>`;
    }).join("");

    corpo.querySelectorAll(".pc-linha").forEach(tr => {
        tr.onclick = () => {
            const det = corpo.querySelector(`.pc-detalhe[data-i="${tr.dataset.i}"]`);
            if (det) det.style.display = det.style.display === "none" ? "" : "none";
        };
    });
}

async function exportarPrecosCompraExcel() {
    if (!_pcGrupos.length) { alert("Sem preços para exportar com estes filtros."); return; }
    const pc = v => v == null ? "" : Math.round(v * 10) / 10;
    await baixarExcel(`precos_compra_${new Date().toISOString().slice(0, 10)}.xlsx`, [
        {
            nome: "Resumo",
            titulo: "Preços de compra ao longo do tempo",
            subtitulo: "Preço por unidade sem IVA, já com desconto, a partir das linhas das faturas lidas.",
            colunas: [
                { t: "Material", w: 46, quebrar: true }, { t: "Fornecedor(es)", w: 22 }, { t: "Unid.", w: 7 },
                { t: "Compras", w: 9, f: "int" }, { t: "1.ª data", w: 11 }, { t: "1.º preço (€)", w: 13, f: "euro" },
                { t: "Última data", w: 11 }, { t: "Último preço (€)", w: 14, f: "euro" },
                { t: "Desde a 1.ª (%)", w: 13, f: "num1" }, { t: "Vs. anterior (%)", w: 13, f: "num1" }, { t: "Estado", w: 10 },
            ],
            linhas: _pcGrupos.map(g => [g.nome, g.fornecedores.join(", "), g.unidade, g.compras.length,
                pcData(g.primeira.data), g.primeira.preco, pcData(g.ultima.data), g.ultima.preco,
                pc(g.varTotal), pc(g.varUltima), g.estado === "uma" ? "1 compra" : g.estado]),
        },
        {
            nome: "Todas as compras",
            colunas: [{ t: "Material", w: 46 }, { t: "Data", w: 11 }, { t: "Fornecedor", w: 22 },
                      { t: "Qtd", w: 9, f: "num1" }, { t: "Preço (€)", w: 12, f: "euro" }, { t: "Fatura", w: 22 }],
            linhas: _pcGrupos.flatMap(g => g.compras.map(c => [g.nome, pcData(c.data), c.fornecedor, c.qtd, c.preco, c.refs.join(", ")])),
        },
    ]);
}

if (typeof module !== "undefined") module.exports = { agruparPrecosCompra, pcPrecoLinha, pcNormalizar };
