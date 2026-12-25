// =======================================================
// ASSISTENTE — ler-fatura
// Recebe a imagem ou o PDF de uma ou mais faturas e devolve as linhas
// estruturadas, já verificadas pelo código.
//
// NÃO grava nada além do registo de uso: devolve um rascunho para validação.
// A IA interpreta, o código decide, nada entra sem o Alcindo aprovar.
//
// O desenho foi calibrado contra uma fatura real (Maximo-Monteiro & Vieira,
// FT26/23), que mostrou quatro coisas a tratar:
//   1. O PDF traz Original E Duplicado da mesma fatura — não pode contar duas vezes.
//   2. "V/ NIF" é o NIF do CLIENTE (nós), não do fornecedor.
//   3. IVA 0% com autoliquidação (M31) é normal na construção, não é erro.
//   4. Números em formato português: "1 674,40" = 1674.40.
//
// Faturas EMITIDAS pela Maia Solutions (a nossa fatura a um cliente) também
// chegam aqui. Essas são entradas, não despesas: o documento volta marcado
// com emitida_por_nos, com o cliente e a obra provável, e sem os controlos
// de fornecedor (o IBAN impresso é o nosso).
//
// RECIBOS de fornecedor (ex.: "Recibo Cliente" da Casa Alves) também
// chegam aqui. Um recibo não é despesa nova: só diz que faturas já
// lançadas foram pagas. As linhas dele são números de FATURAS, nunca
// material, por isso o código esvazia as linhas (nada vai para stock nem
// para preços) e devolve as faturas da app que o recibo liquida, para o
// ecrã as marcar como pagas.
//
// Segredos (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY    a chave da API
//   ASSISTENTE_TETO_DIA  opcional, leituras por dia (defeito 50)
//   NIF_EMPRESA          opcional, o nosso NIF, para distinguir do fornecedor
// =======================================================

import { createClient } from "jsr:@supabase/supabase-js@2";

const MODELO = "claude-sonnet-5";
const MAX_BYTES = 8 * 1024 * 1024;

const CUSTO_ENTRADA = 3 / 1_000_000;
const CUSTO_SAIDA   = 15 / 1_000_000;

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function resposta(corpo: unknown, status = 200) {
    return new Response(JSON.stringify(corpo), {
        status,
        headers: { ...CORS, "Content-Type": "application/json" },
    });
}

// Normaliza um nome de empresa para comparação: sem acentos, sem pontuação,
// sem as formas jurídicas que não distinguem ninguém.
const FORMAS_JURIDICAS =
    /\b(lda|ltda|sa|unipessoal|sociedade|comercio|comercial|industria|de|da|do|dos|das)\b/g;

function nomeNormalizado(nome: string): string {
    return (nome || "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "")    // fora com os acentos
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")                        // fora com a pontuação
        .replace(FORMAS_JURIDICAS, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// Semelhança por palavras distintivas partilhadas. Chega para o que se quer
// aqui: apanhar "Cimentos Maia Lda" contra "Cimentos Maia, S.A." sem disparar
// entre duas empresas que só partilham a primeira palavra, como "Ferragens
// Silva" e "Ferragens Costa".
function semelhancaDeNomes(a: string, b: string): number {
    const pa = new Set(nomeNormalizado(a).split(" ").filter(w => w.length > 2));
    const pb = new Set(nomeNormalizado(b).split(" ").filter(w => w.length > 2));
    if (!pa.size || !pb.size) return 0;
    let comuns = 0;
    for (const w of pa) if (pb.has(w)) comuns++;
    return comuns / Math.min(pa.size, pb.size);
}

function instrucoes(nifEmpresa: string) {
    return `És um leitor de faturas e recibos de fornecedores de construção civil em Portugal.

O ficheiro pode conter MAIS DO QUE UM documento (um scanner de folhas junta
várias faturas no mesmo PDF). Devolve um documento por cada fatura distinta.

ATENÇÃO — duplicados: muitas faturas portuguesas imprimem a mesma fatura duas
ou três vezes no mesmo ficheiro, marcadas "Original", "Duplicado" e
"Triplicado". São O MESMO documento: devolve-o UMA só vez.

Devolves SEMPRE este JSON, sem texto à volta:
{
  "documentos": [
    {
      "tipo_documento": "FT"|"FR"|"FS"|"NC"|"GT"|"RC"|"outro"|null,
      "numero_documento": string|null,
      "atcud": string|null,
      "data": "AAAA-MM-DD"|null,
      "data_vencimento": "AAAA-MM-DD"|null,
      "fornecedor_nome": string|null,
      "fornecedor_nif": string|null,
      "fornecedor_iban": string|null,
      "emitida_por_nos": boolean,
      "cliente_nome": string|null,
      "cliente_nif": string|null,
      "total_sem_iva": number|null,
      "total_iva": number|null,
      "total_com_iva": number|null,
      "motivo_isencao_iva": string|null,
      "linhas": [
        {
          "codigo": string|null,
          "descricao": string,
          "quantidade": number|null,
          "unidade": string|null,
          "preco_unitario": number|null,
          "valor_total": number|null,
          "taxa_iva": number|null
        }
      ],
      "valor_recebido": number|null,
      "faturas_liquidadas": [
        { "numero": string, "data": "AAAA-MM-DD"|null, "valor_pago": number|null }
      ],
      "observacoes": string|null
    }
  ]
}

Regras:
- O FORNECEDOR é quem EMITE a fatura, normalmente no topo e no rodapé
  ("Contribuinte: ..."). Nós somos a Maia Solutions, NIF ${nifEmpresa}.
  Rótulos como "V/ NIF", "Exmo(s) Sr(s)" ou "Nº Contribuinte" junto da
  morada de entrega referem-se a quem RECEBE a fatura (o adquirente).
- Na maior parte das faturas somos nós o adquirente: emitida_por_nos false,
  e o NIF ${nifEmpresa} nunca vai para fornecedor_nif.
- Se quem EMITE é a Maia Solutions (NIF ${nifEmpresa} no cabeçalho ou rodapé
  do emitente, logótipo e dados da Maia Solutions no topo), a fatura é NOSSA,
  passada a um cliente: emitida_por_nos true, fornecedor_nome e fornecedor_nif
  com os nossos dados, fornecedor_iban null, e o adquirente em cliente_nome e
  cliente_nif.
- Em qualquer caso, cliente_nome e cliente_nif são o adquirente, se legíveis.
- Números em formato português: vírgula decimal e espaço ou ponto nos
  milhares. "1 674,40" devolve-se como 1674.40.
- Copia a descrição tal como está. Não traduzas nem resumas.
- IVA 0% com menção de autoliquidação (M31, "IVA - autoliquidação") é normal
  em serviços de construção: taxa_iva 0 e o motivo em "motivo_isencao_iva".
- Se um valor não estiver legível, devolve null. NUNCA inventes um número.
- Nas linhas copia os preços tal como estão impressos. Se a fatura mostrar
  preço sem IVA e com IVA, usa o SEM IVA.
- Linhas de portes ou taxas entram como linha própria, com a descrição original.
- RECIBO: se o documento se chama "Recibo", "Recibo Cliente", "Recibo de
  pagamento" ou tem número RC/RG/REC (e NÃO é uma "Fatura-Recibo", que é FR),
  é um recibo de pagamento. Então: tipo_documento "RC", "linhas": [] (as
  linhas de um recibo são as faturas que ele paga, NÃO são material), cada
  fatura paga vai para "faturas_liquidadas" com o número exatamente como
  impresso (ex.: "FCLC0126/16088"), a data de emissão e o valor pago, e o
  total recebido vai para "valor_recebido" e para "total_com_iva".
  total_sem_iva e total_iva ficam null.
- Nos documentos que não são recibos, "faturas_liquidadas" é [] e
  "valor_recebido" é null.
- Se o ficheiro não tiver nenhuma fatura, guia ou recibo, devolve "documentos": [].`;
}

// -------------------------------------------------------
// RECIBOS
// -------------------------------------------------------
// Só letras e algarismos: serve para saber se uma referência tem conteúdo.
const refLimpa = (v: unknown) => String(v ?? "").replace(/[^0-9A-Za-z]+/g, "").toUpperCase();

// Forma de comparação que guarda a pontuação (série e número não se
// confundem: "FT1/23" não é "FT12/3") e só tira espaços e os espaços à
// volta de barras e hífenes ("FCLC0126 / 16088" = "FCLC0126/16088").
const refCompacta = (v: unknown) => String(v ?? "").toUpperCase()
    .replace(/\s*([\/\-.])\s*/g, "$1").replace(/\s+/g, " ").trim();

// A referência gravada é esta fatura? Igual, ou acaba nela com um prefixo
// separado ("FT FCLC0126/16088"). Contida no meio não serve: "FCLC0126/1608"
// não pode casar com "FCLC0126/16088".
function mesmaFatura(gravada: unknown, lida: unknown): boolean {
    const og = refCompacta(gravada), ol = refCompacta(lida);
    if (!og || !ol || !refLimpa(ol)) return false;
    if (og === ol) return true;
    // Prefixo separado por espaço ou pontuação: "FT FCLC0126/16088"
    return og.length > ol.length && og.endsWith(ol) && /[^0-9A-Z]/.test(og[og.length - ol.length - 1]);
}

function eRecibo(d: any): boolean {
    const tipo = String(d?.tipo_documento || "").toUpperCase();
    if (tipo === "FR") return false;                  // fatura-recibo é fatura
    if (tipo === "RC" || tipo === "RG") return true;
    const num = String(d?.numero_documento || "").toUpperCase().trim();
    if (/^(RC|RG|REC)[\s\/A-Z0-9]/.test(num)) return true;
    // A IA leu faturas liquidadas e nada que pareça material. Só conta como
    // recibo se TODAS as linhas forem números de fatura (sem quantidade nem
    // preço unitário): uma fatura de serviços sem quantidades não pode
    // perder as linhas por engano.
    const liq = Array.isArray(d?.faturas_liquidadas) ? d.faturas_liquidadas : [];
    const linhas = Array.isArray(d?.linhas) ? d.linhas : [];
    // A linha tem de ser o número da fatura (ou acabar nele), não só conter
    // uns algarismos; e com 5 letras/algarismos no mínimo, porque um número
    // curto como "5" apanhava "Mão de obra piso 5".
    return liq.length > 0 && linhas.every((l: any) =>
        !(Number(l?.quantidade) > 0) && l?.preco_unitario == null &&
        liq.some((f: any) => refLimpa(f?.numero).length >= 5 && mesmaFatura(l?.descricao, f?.numero)));
}

async function tratarRecibo(admin: any, d: any, nifEmpresa: string) {
    const avisos: string[] = [];
    const soDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
    // Recibo emitido por nós a um cliente: as faturas são entradas
    const nossa = soDigitos(d.fornecedor_nif) === nifEmpresa;
    const tipoMov = nossa ? "entrada" : "saida";

    // Fornecedor (só para desempatar referências iguais de fornecedores diferentes)
    let fornecedor: any = null;
    const nifForn = soDigitos(d.fornecedor_nif);
    if (!nossa && nifForn) {
        const { data: f } = await admin.from("fornecedores")
            .select("id, nome").eq("nif", nifForn).limit(1);
        fornecedor = f?.[0] || null;
    }

    const liquidadas = (Array.isArray(d.faturas_liquidadas) ? d.faturas_liquidadas : [])
        .filter((f: any) => f?.numero);
    const faturas_encontradas: any[] = [];
    let somaPaga = 0;

    for (const f of liquidadas) {
        const valorPago = f.valor_pago != null ? Number(f.valor_pago) : null;
        if (valorPago != null) somaPaga += valorPago;

        // Pelo número exato e, se falhar, pelo número contido na referência
        // (há referências gravadas como "FT FCLC0126/16088").
        const sel = "id, referencia, data_documento, valor_total, estado_pagamento, observacoes, fornecedor_id, obras(nome)";
        let { data: ms } = await admin.from("movimentos_financeiros").select(sel)
            .eq("tipo", tipoMov).eq("ativo", true).eq("referencia", String(f.numero).trim()).limit(5);
        if (!ms?.length) {
            // Procura larga pelo último número (o que não muda com espaços ou
            // barras) e decide-se aqui, com a comparação exata acima.
            // Do mesmo fornecedor quando se sabe qual é, e as mais recentes
            // primeiro: um número curto ou comum não empurra a fatura certa
            // para fora da lista.
            const ultimo = (String(f.numero).match(/\d+(?!.*\d)/) || [""])[0];
            if (ultimo) {
                let q = admin.from("movimentos_financeiros").select(sel)
                    .eq("tipo", tipoMov).eq("ativo", true).ilike("referencia", `%${ultimo}%`);
                if (fornecedor) q = q.eq("fornecedor_id", fornecedor.id);
                const r = await q.order("data_documento", { ascending: false }).limit(500);
                ms = (r.data || []).filter((m: any) => mesmaFatura(m.referencia, f.numero));
            }
        }
        if (fornecedor && ms && ms.length > 1) {
            const doForn = ms.filter((m: any) => m.fornecedor_id === fornecedor.id);
            if (doForn.length) ms = doForn;
        }
        const m = ms?.[0];
        if (!m) {
            avisos.push(`A fatura ${f.numero} ainda não está na app: lança-a primeiro para a poder dar como paga.`);
            faturas_encontradas.push({ numero: f.numero, valor_pago: valorPago, encontrada: false });
            continue;
        }

        const total = Number(m.valor_total) || 0;
        const parcial = valorPago != null && valorPago < total - 0.05;
        if (m.estado_pagamento === "pago") avisos.push(`A fatura ${m.referencia} já está marcada como paga.`);
        if (parcial) avisos.push(`A fatura ${m.referencia} tem ${total.toFixed(2)} € e o recibo só paga ${valorPago!.toFixed(2)} €: pagamento parcial, confirma antes de a dar como paga.`);
        if (valorPago != null && valorPago > total + 0.05) avisos.push(`O recibo paga ${valorPago.toFixed(2)} € pela fatura ${m.referencia}, que na app tem ${total.toFixed(2)} €.`);
        if (fornecedor && m.fornecedor_id && m.fornecedor_id !== fornecedor.id) avisos.push(`A fatura ${m.referencia} na app é de outro fornecedor.`);

        faturas_encontradas.push({
            numero: f.numero, valor_pago: valorPago, encontrada: true,
            id: m.id, referencia: m.referencia, data_documento: m.data_documento,
            valor_total: total, estado_pagamento: m.estado_pagamento,
            observacoes: m.observacoes || null, obra: m.obras?.nome || null,
            parcial,
        });
    }

    const recebido = d.valor_recebido != null ? Number(d.valor_recebido)
                   : d.total_com_iva != null ? Number(d.total_com_iva) : null;
    if (!liquidadas.length) avisos.push("Não consegui ver que faturas este recibo paga.");
    else if (recebido != null && Math.abs(somaPaga - recebido) > 0.05 && somaPaga > 0) {
        avisos.push(`A soma das faturas (${somaPaga.toFixed(2)} €) não bate com o valor recebido (${recebido.toFixed(2)} €).`);
    }

    return {
        ...d,
        tipo_documento: "RC",
        e_recibo: true,
        emitida_por_nos: nossa,
        valor_recebido: recebido,
        linhas: [],                      // nunca linhas de fatura, nunca stock
        fornecedor_conhecido: fornecedor,
        faturas_encontradas,
        avisos,
    };
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST")    return resposta({ erro: "Método não permitido" }, 405);

    const chave = Deno.env.get("ANTHROPIC_API_KEY");
    if (!chave) return resposta({ erro: "ANTHROPIC_API_KEY não está definida" }, 500);

    const nifEmpresa = Deno.env.get("NIF_EMPRESA") || "518392074";
    const url     = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin   = createClient(url, service);

    // ---- Só admins ----
    const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user }, error: erroUser } = await admin.auth.getUser(jwt);
    if (erroUser || !user?.email) return resposta({ erro: "Sessão inválida" }, 401);

    // ilike e não eq: a comparação por igualdade era sensível a maiúsculas e
    // trancava fora um administrador cujo email viesse com outra capitalização.
    const { data: ehAdmin } = await admin
        .from("admins").select("email").ilike("email", user.email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
    if (!ehAdmin) return resposta({ erro: "Sem permissão" }, 403);

    // ---- Teto diário ----
    const teto = Number(Deno.env.get("ASSISTENTE_TETO_DIA") || "50");
    const hoje = new Date().toISOString().slice(0, 10);
    const { count } = await admin
        .from("assistente_registo")
        .select("id", { count: "exact", head: true })
        .eq("accao", "ler_fatura")
        .is("erro", null)          // só as leituras que a IA fez (e cobrou);
        .gte("criado_em", hoje);   // tentativas falhadas não gastam o teto
    if ((count ?? 0) >= teto) {
        return resposta({ erro: `Limite diário atingido (${teto} leituras).` }, 429);
    }

    // ---- Entrada ----
    let corpo: { ficheiro_base64?: string; tipo?: string };
    try { corpo = await req.json(); } catch { return resposta({ erro: "JSON inválido" }, 400); }

    const b64  = corpo.ficheiro_base64;
    const tipo = corpo.tipo || "image/jpeg";
    if (!b64) return resposta({ erro: "Falta ficheiro_base64" }, 400);
    if (b64.length * 0.75 > MAX_BYTES) {
        return resposta({ erro: "Ficheiro demasiado grande (máx. 8 MB)." }, 413);
    }

    const bloco = tipo === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }
        : { type: "image",    source: { type: "base64", media_type: tipo,              data: b64 } };

    // ---- IA ----
    let dados: any = null, erro: string | null = null, tokIn = 0, tokOut = 0;

    try {
        const r = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-api-key": chave,
                "anthropic-version": "2023-06-01",
            },
            body: JSON.stringify({
                model: MODELO,
                max_tokens: 8000,
                system: instrucoes(nifEmpresa),
                messages: [{
                    role: "user",
                    content: [bloco, { type: "text", text: "Lê este ficheiro e devolve o JSON." }],
                }],
            }),
        });

        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);

        tokIn  = j?.usage?.input_tokens  ?? 0;
        tokOut = j?.usage?.output_tokens ?? 0;

        const texto = (j.content || []).filter((c: any) => c.type === "text")
                                       .map((c: any) => c.text).join("");
        const limpo = texto.trim().replace(/^```(?:json)?/, "").replace(/```$/, "").trim();
        dados = JSON.parse(limpo);
    } catch (e: any) {
        erro = String(e?.message || e);
    }

    await admin.from("assistente_registo").insert({
        accao: "ler_fatura",
        utilizador: user.email,
        entrada: { tipo, bytes: Math.round(b64.length * 0.75) },
        saida: erro ? null : dados,
        modelo: MODELO,
        tokens_entrada: tokIn,
        tokens_saida: tokOut,
        custo_estimado: tokIn * CUSTO_ENTRADA + tokOut * CUSTO_SAIDA,
        erro,
    });

    if (erro) return resposta({ erro: "Não foi possível ler o ficheiro: " + erro }, 502);

    // ---- Verificações: isto é do código, não da IA ----
    const documentos = Array.isArray(dados?.documentos) ? dados.documentos : [];
    const saida = [];

    for (const d of documentos) {
        const avisos: string[] = [];

        // ---- Recibo de pagamento? ----
        // Decide o código: tipo RC/RG, ou número de recibo sem ser fatura-recibo,
        // ou a IA trouxe faturas liquidadas e nenhuma linha com quantidade.
        if (eRecibo(d)) {
            saida.push(await tratarRecibo(admin, d, nifEmpresa));
            continue;
        }
        const linhas = Array.isArray(d.linhas) ? d.linhas : [];
        let soma = linhas.reduce((s: number, l: any) => s + (Number(l.valor_total) || 0), 0);

        // Há faturas (Leroy, talões de "Consumidor Final") que só imprimem os
        // preços das linhas COM IVA. A fatura está certa, mas as linhas não
        // batiam com a base e os preços iam para o histórico com IVA. Quando
        // a soma bate com o total com IVA e não com a base, passa-se tudo a
        // sem IVA, e o cêntimo de arredondamento que sobrar vai para a
        // linha maior.
        const semIva = Number(d.total_sem_iva), comIva = Number(d.total_com_iva);
        if (linhas.length && semIva > 0 && comIva > semIva &&
            Math.abs(soma - semIva) > 0.05 && Math.abs(soma - comIva) <= 0.05) {
            // Com a taxa de cada linha lida, divide-se por essa taxa (uma
            // fatura pode misturar 6% e 23%); sem ela, a proporção do documento.
            const comTaxa = linhas.every((l: any) => l.taxa_iva != null && Number(l.taxa_iva) >= 0);
            const r2 = (v: number) => Math.round(v * 100) / 100;
            for (const l of linhas) {
                const f = comTaxa ? 1 / (1 + Number(l.taxa_iva) / 100) : semIva / comIva;
                if (l.valor_total != null)    l.valor_total    = r2(Number(l.valor_total) * f);
                if (l.preco_unitario != null) l.preco_unitario = Math.round(Number(l.preco_unitario) * f * 10000) / 10000;
            }
            const novaSoma = linhas.reduce((s: number, l: any) => s + (Number(l.valor_total) || 0), 0);
            const resto = r2(semIva - novaSoma);
            if (resto && Math.abs(resto) <= 0.05) {
                const maior = linhas.reduce((a: any, b: any) =>
                    Math.abs(Number(b.valor_total) || 0) > Math.abs(Number(a.valor_total) || 0) ? b : a);
                maior.valor_total = r2(Number(maior.valor_total) + resto);
            }
            soma = linhas.reduce((s: number, l: any) => s + (Number(l.valor_total) || 0), 0);
            avisos.push("Os preços das linhas vinham com IVA na fatura; foram passados a sem IVA.");
        }

        if (d.total_sem_iva != null && Math.abs(soma - Number(d.total_sem_iva)) > 0.05) {
            avisos.push(`A soma das linhas (${soma.toFixed(2)} €) não bate com o total sem IVA (${d.total_sem_iva} €).`);
        }
        if (d.total_sem_iva != null && d.total_iva != null && d.total_com_iva != null &&
            Math.abs(Number(d.total_sem_iva) + Number(d.total_iva) - Number(d.total_com_iva)) > 0.05) {
            avisos.push("Base mais IVA não dá o total do documento.");
        }
        if (!linhas.length) avisos.push("Não foi reconhecida nenhuma linha.");

        // ---- Fatura nossa, a um cliente? ----
        // Decide o código: o NIF do emitente é o nosso, ou a IA marcou-a como
        // nossa e o nome do emitente é o nosso. O que vier dela sozinha não chega.
        const soDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
        const nifEmitente = soDigitos(d.fornecedor_nif);
        const emitidaPorNos = nifEmitente === nifEmpresa ||
            (d.emitida_por_nos === true && /maia\s*solutions/i.test(d.fornecedor_nome || ""));

        if (emitidaPorNos) {
            const nifCliente = soDigitos(d.cliente_nif);
            avisos.unshift("Fatura emitida pela Maia Solutions: vai como ENTRADA (recebimento do cliente), não como despesa.");

            let cliente = null;
            // 999999990 é o "consumidor final" genérico: não identifica ninguém
            if (nifCliente && nifCliente !== nifEmpresa && nifCliente !== "999999990") {
                const { data: c } = await admin.from("clientes")
                    .select("id, nome, nif").eq("nif", nifCliente).limit(1);
                cliente = c?.[0] || null;
            }
            if (!cliente && d.cliente_nome) {
                const { data: todos } = await admin.from("clientes").select("id, nome, nif");
                cliente = (todos || [])
                    .map((c: any) => ({ c, s: semelhancaDeNomes(d.cliente_nome, c.nome) }))
                    .filter((x: any) => x.s >= 0.6)
                    .sort((a: any, b: any) => b.s - a.s)[0]?.c || null;
            }

            // A obra do cliente: pelas obras ligadas a ele e, como quase todas
            // as obras têm o nome do cliente sem estarem ligadas, pelo nome.
            // Das candidatas, a única ou a mais recente ainda ativa.
            const { data: obras } = await admin.from("obras")
                .select("id, nome, estado, cliente_id, created_at")
                .order("created_at", { ascending: false });
            const nomeCliente = cliente?.nome || d.cliente_nome || "";
            const lista = (obras || []).filter((o: any) =>
                (cliente && o.cliente_id === cliente.id) ||
                (nomeCliente && semelhancaDeNomes(nomeCliente, o.nome) >= 0.6));
            const obra = lista.length === 1 ? lista[0]
                       : lista.find((o: any) => o.estado === "ativa") || null;
            if (lista.length > 1) {
                avisos.push(`Há ${lista.length} obras que podem ser deste cliente: confirma a obra escolhida.`);
            } else if (!lista.length) {
                avisos.push("Não encontrei a obra deste cliente: escolhe-a à mão.");
            }

            if (d.numero_documento) {
                const { data: reps } = await admin.from("movimentos_financeiros")
                    .select("id, data_documento").eq("tipo", "entrada").eq("ativo", true)
                    .eq("referencia", d.numero_documento).limit(1);
                if (reps?.[0]) avisos.push(`Já existe uma entrada com a referência ${d.numero_documento} (${reps[0].data_documento}).`);
            }

            saida.push({
                ...d,
                emitida_por_nos: true,
                cliente_nif: nifCliente || null,
                cliente_conhecido: cliente,
                obra_sugerida: obra ? { id: obra.id, nome: obra.nome } : null,
                fornecedor_conhecido: null,
                avisos,
            });
            continue;
        }
        d.emitida_por_nos = false;

        // Fatura repetida? limit(1) e não maybeSingle(): com duas cópias já
        // gravadas, o maybeSingle dava erro e o aviso não aparecia — que era
        // precisamente quando mais fazia falta.
        if (d.numero_documento) {
            const { data: reps } = await admin
                .from("movimentos_financeiros")
                .select("id, data_documento, fornecedores(nome)")
                .eq("referencia", d.numero_documento).eq("ativo", true).limit(1);
            const rep = reps?.[0];
            if (rep) {
                const de = rep.fornecedores?.nome ? ` de ${rep.fornecedores.nome}` : "";
                avisos.push(`Já existe um movimento${de} com a referência ${d.numero_documento} (${rep.data_documento}).`);
            }
        }

        // ---- Fornecedor conhecido? E o IBAN bate certo? ----
        //
        // O aviso de IBAN divergente só era emitido quando o NIF da fatura
        // correspondia a um fornecedor em base. Bastava trocar um dígito no
        // NIF para o aviso nunca aparecer, e ao gravar era criado um
        // fornecedor novo parecido com o verdadeiro: o controlo desligava-se
        // exactamente no caso em que servia para alguma coisa, que é a fraude
        // de transferência bancária — a mais comum neste sector.
        //
        // Agora, quando o NIF não casa, procura-se por semelhança de NOME.
        let fornecedor = null;
        // Sem espaços e em maiúsculas: "PT50 1234 5678" e "pt5012345678" são o
        // mesmo IBAN, e um aviso de fraude que grita sem razão deixa de ser lido.
        const limpoIban = (v: string) => (v || "").replace(/\s+/g, "").toUpperCase();
        const nifLido = d.fornecedor_nif ? String(d.fornecedor_nif).replace(/[^0-9]/g, "") : "";

        if (nifLido) {
            const { data: f } = await admin
                .from("fornecedores").select("id, nome, iban")
                .eq("nif", nifLido).maybeSingle();

            if (f) {
                fornecedor = { id: f.id, nome: f.nome };
                if (d.fornecedor_iban && f.iban &&
                    limpoIban(d.fornecedor_iban) !== limpoIban(f.iban)) {
                    avisos.push("⚠ O IBAN desta fatura é diferente do que está guardado para este fornecedor. Confirma por telefone antes de pagar.");
                }
            }
        }

        // NIF desconhecido (ou ausente): há algum fornecedor com nome parecido?
        // Se houver, é provável que seja o mesmo e que o NIF ou o IBAN desta
        // fatura estejam trocados.
        if (!fornecedor && d.fornecedor_nome) {
            const { data: todos } = await admin
                .from("fornecedores").select("id, nome, nif, iban");

            const parecidos = (todos || [])
                .map((f: any) => ({ f, s: semelhancaDeNomes(d.fornecedor_nome, f.nome) }))
                .filter((x: any) => x.s >= 0.6)
                .sort((a: any, b: any) => b.s - a.s)
                .slice(0, 3);

            for (const { f } of parecidos) {
                const ibanDiferente = d.fornecedor_iban && f.iban &&
                    limpoIban(d.fornecedor_iban) !== limpoIban(f.iban);

                if (nifLido && f.nif && nifLido !== String(f.nif).replace(/[^0-9]/g, "")) {
                    avisos.push(
                        `⚠ Não conheço o NIF ${nifLido}, mas já tenho "${f.nome}" com o NIF ${f.nif}` +
                        (ibanDiferente ? " e com OUTRO IBAN" : "") +
                        ". Se for o mesmo fornecedor, o NIF ou o IBAN desta fatura podem estar trocados. Confirma por telefone antes de pagar."
                    );
                } else if (!nifLido) {
                    avisos.push(
                        `Esta fatura não traz NIF, mas já tenho "${f.nome}", com um nome parecido` +
                        (ibanDiferente ? ", e com OUTRO IBAN" : "") + "."
                    );
                }
            }
        }

        // O IBAN lido vai sempre nos avisos, mesmo não havendo com que
        // comparar: é para estar à vista de quem aprova, não escondido no PDF.
        if (d.fornecedor_iban) {
            avisos.push(`IBAN nesta fatura: ${d.fornecedor_iban}` +
                (fornecedor ? "" : " (fornecedor novo — não tenho nada com que comparar)"));
        }

        saida.push({ ...d, fornecedor_conhecido: fornecedor, avisos });
    }

    return resposta({
        documentos: saida,
        uso: { tokens_entrada: tokIn, tokens_saida: tokOut },
    });
});
