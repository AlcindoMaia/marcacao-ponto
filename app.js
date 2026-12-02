// =======================================================
// SUPABASE — vem de config.js (SB já está disponível)
// =======================================================


// A tabela obras não é legível sem login: tinha morada, coordenadas GPS e
// raio de todas as obras — inteligência comercial, e as coordenadas exactas
// para falsificar uma marcação. Esta função do servidor devolve só o nome, e
// só a quem tiver um dispositivo registado.
async function getObra(id) {
  const { data, error } = await SB.rpc("obra_por_dispositivo", {
    p_device: getDeviceId(), p_obra_id: id
  });
  if (error) { console.error(error); return null; }
  return Array.isArray(data) ? (data[0] || null) : data;
}

// A tabela funcionarios não é legível sem login (tem salários, IBAN e NIF).
// Esta função do servidor devolve só o necessário para o dispositivo actual.
// Devolve { erro: true } quando não houve resposta do servidor, para o ecrã
// de bloqueio não dizer "não autorizado" a quem só está sem rede.
async function getFuncionario(deviceId) {
  const { data, error } = await SB.rpc("funcionario_por_dispositivo", { p_device: deviceId });
  if (error) { console.error(error); return { erro: true }; }
  return Array.isArray(data) ? (data[0] || null) : data;
}

// =======================================================
// FUSO HORÁRIO — todas as datas em Europe/Lisbon
// =======================================================
const TZ = "Europe/Lisbon";

// Devolve "HH:MM" no fuso de Lisboa
const fmtHora = iso => new Date(iso).toLocaleTimeString("pt-PT", {
  hour: "2-digit", minute: "2-digit", timeZone: TZ
});

// Devolve "seg, 03/04" no fuso de Lisboa
const fmtDia = iso => new Date(iso).toLocaleDateString("pt-PT", {
  weekday: "short", day: "2-digit", month: "2-digit", timeZone: TZ
});

// Devolve "YYYY-MM-DD" no fuso de Lisboa (para agrupar por dia)
function diaLocal(iso) {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ }); // sv-SE dá formato ISO
}

// Devolve o início da semana (segunda) em UTC, calculado com base na hora local
function startOfWeek() {
  const agora = new Date();
  // Obter a data local em Lisboa
  const dataLocal = new Date(agora.toLocaleDateString("sv-SE", { timeZone: TZ }));
  dataLocal.setDate(dataLocal.getDate() - ((dataLocal.getDay() + 6) % 7));
  return dataLocal;
}

function fmtDuracao(ms) {
  if (!(ms > 0)) return null;
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h${m > 0 ? String(m).padStart(2, "0") : ""}`;
}

// Horas de um dia com várias entradas e saídas: soma cada par entrada →
// saída. Como no painel do Alcindo, um período de mais de 6 h desconta 1 h
// de almoço, para os dois verem o mesmo número.
function horasDoDia(registosDia) {
  const asc = registosDia.slice().sort((a, b) => new Date(a.datahora) - new Date(b.datahora));
  let total = 0, entrada = null;
  for (const r of asc) {
    if (r.tipo === "entrada") entrada = r;
    else if (r.tipo === "saida" && entrada) {
      const d = new Date(r.datahora) - new Date(entrada.datahora);
      if (d > 0) total += d > 6 * 3600000 ? d - 3600000 : d;
      entrada = null;
    }
  }
  return fmtDuracao(total);
}

// =======================================================
// UI
// =======================================================
function mostrarEcrã(id) {
  ["ecrãLoading","ecrãBloqueio","ecrãPrincipal"].forEach(e => {
    const el = document.getElementById(e);
    if (el) el.style.display = e === id ? "flex" : "none";
  });
}

function mostrarBloqueio(titulo, msg) {
  document.getElementById("bloqueioTitulo").textContent = titulo;
  document.getElementById("bloqueioMsg").innerHTML = msg;
  mostrarEcrã("ecrãBloqueio");
}

function mostrarFeedback(msg, tipo = "info") {
  const el = document.getElementById("feedback");
  el.textContent = msg;
  el.className = "feedback " + tipo;
  if (tipo === "ok") setTimeout(() => { el.textContent=""; el.className="feedback"; }, 3000);
}

function actualizarBotao(ultimoTipo) {
  const icon = document.getElementById("btnIcon");
  const label = document.getElementById("btnLabel");
  const sublabel = document.getElementById("btnSublabel");
  const btn = document.getElementById("btnMarcacao");
  if (ultimoTipo === "entrada") {
    icon.textContent="⏹"; label.textContent="Saída"; sublabel.textContent="Toca para registar saída";
    btn.style.background = "conic-gradient(from 200deg at 40% 60%, #e09486, #a5483d, #e09486)";
  } else {
    icon.textContent="▶"; label.textContent="Entrada"; sublabel.textContent="Toca para registar entrada";
    btn.style.background = "conic-gradient(from 200deg at 40% 60%, #c49a76, #9a7150, #c49a76)";
  }
}

function actualizarEstado(registos) {
  const dot = document.getElementById("estadoDot");
  const label = document.getElementById("estadoLabel");
  const hora = document.getElementById("estadoHora");
  if (!registos || registos.length === 0) {
    dot.className="estado-dot"; label.textContent="Sem registos hoje"; hora.textContent=""; return;
  }
  const u = registos[0];
  dot.className = "estado-dot " + u.tipo;
  label.textContent = u.tipo === "entrada" ? "Em obra" : "Fora de obra";
  hora.textContent = "desde " + fmtHora(u.datahora);
}

// =======================================================
// HISTÓRICO
// =======================================================
async function carregarHistorico(funcId) {
  const inicio = startOfWeek();
  // A tabela ponto não é acessível sem login: a função devolve apenas as
  // marcações do funcionário deste dispositivo. Pede-se pelo menos 4 dias
  // para trás, para apanhar uma saída esquecida na sexta quando é segunda.
  const desde = new Date(Math.min(inicio.getTime(), Date.now() - 4 * 86400000));
  const { data: todos, error } = await SB.rpc("ponto_historico", {
    p_device: getDeviceId(),
    p_desde:  desde.toISOString()
  });
  if (error) console.error(error);

  // Usar diaLocal() para comparar dias em hora de Lisboa (não UTC)
  const hoje = diaLocal(new Date().toISOString());
  const hojeRegs = (todos||[]).filter(r => diaLocal(r.datahora) === hoje);
  actualizarEstado(hojeRegs);
  // Uma entrada de outro dia sem saída não faz da próxima marcação uma
  // saída (o servidor faz o mesmo): a de hoje é uma entrada nova.
  ultimoTipoAtual = hojeRegs[0]?.tipo ?? null;
  actualizarBotao(ultimoTipoAtual);
  mostrarServicos();

  // Saída esquecida: a última marcação antes de hoje é uma entrada
  const antes = (todos||[]).find(r => diaLocal(r.datahora) !== hoje);
  if (antes?.tipo === "entrada") {
    mostrarPainelSaida("esquecida",
      `No dia ${diaLocal(antes.datahora).slice(8, 10)}/${diaLocal(antes.datahora).slice(5, 7)} entraste às ${fmtHora(antes.datahora)} e não marcaste a saída. A que horas saíste da obra?`);
  } else if (_painelCaso === "esquecida") {
    esconderPainelSaida();
  }

  const data = (todos||[]).filter(r => new Date(r.datahora) >= inicio);

  const lista = document.getElementById("histLista");
  if (!data || data.length === 0) {
    lista.innerHTML = `<div class="hist-vazio">Sem registos esta semana</div>`;
    return;
  }

  // Agrupar registos por dia LOCAL (Lisboa)
  const porDia = {};
  data.forEach(r => {
    const dia = diaLocal(r.datahora);
    if (!porDia[dia]) porDia[dia] = [];
    porDia[dia].push(r);
  });

  const diasOrdenados = Object.keys(porDia).sort().reverse();
  const dOntem = diaLocal(new Date(Date.now() - 86400000).toISOString());

  lista.innerHTML = diasOrdenados.map(dia => {
    const registosDia = porDia[dia];
    const diaLabel = dia === hoje ? "Hoje" : dia === dOntem ? "Ontem" : fmtDia(registosDia[0].datahora);
    // Os registos vêm do mais recente para o mais antigo: a primeira entrada
    // do dia é a última da lista, a última saída é a primeira
    const entrada = [...registosDia].reverse().find(r => r.tipo === "entrada");
    const saida   = registosDia[0]?.tipo === "saida" ? registosDia[0] : null;   // ainda lá dentro: sem saída
    const horas   = horasDoDia(registosDia);
    return `<div class="hist-item">
      <div class="hist-dot ${entrada ? "entrada" : "saida"}"></div>
      <div class="hist-mid">
        <div class="hist-dia">${diaLabel}</div>
        <div class="hist-horas-line">${entrada ? fmtHora(entrada.datahora) : "—"} → ${saida ? fmtHora(saida.datahora) : "—"}</div>
      </div>
      <div class="hist-total">${horas || ""}</div>
    </div>`;
  }).join("");
}

// =======================================================
// MARCAÇÃO
// =======================================================
async function confirmarMarcacao() {
  if (!navigator.geolocation) { mostrarFeedback("GPS não disponível.", "erro"); return; }
  const btn = document.getElementById("btnMarcacao");
  btn.classList.add("disabled");
  document.getElementById("btnLabel").textContent = "A localizar…";
  document.getElementById("btnSublabel").textContent = "";
  mostrarFeedback("A verificar localização…", "info");

  navigator.geolocation.getCurrentPosition(
    async pos => {
      try {
        const { latitude: lat, longitude: lon } = pos.coords;

        // Não há aviso antecipado de perímetro: para o dar, o cliente tinha
        // de conhecer as coordenadas e o raio da obra, e isso obrigava a
        // publicá-los a quem tivesse a chave anon. Quem decide é o servidor,
        // dentro de ponto_marcar, e a mensagem de recusa dele é mostrada
        // abaixo tal como vem.

        // O funcionário e o tipo (entrada/saída) são determinados no servidor.
        // Na área do funcionário a obra vem da lista e a distância não
        // impede a marcação: fica "a rever" para o Alcindo.
        const obraEscolhida = MODO_AREA ? document.getElementById("obraEscolha").value : obraID;
        if (!obraEscolhida) { mostrarFeedback("Escolhe a obra onde estás.", "erro"); return; }
        const args = MODO_AREA
          ? { p_device: getDeviceId(), p_obra_id: obraEscolhida, p_lat: lat, p_lon: lon, p_precisao: pos.coords.accuracy }
          : { p_device: getDeviceId(), p_obra_id: obraID, p_lat: lat, p_lon: lon };
        // Serviço da obra, só na entrada: as horas do dia ficam ligadas a ele
        const servico = servicoEscolhido();
        if (servico) args.p_servico = servico;
        const { data, error } = await SB.rpc(MODO_AREA ? "ponto_marcar_area" : "ponto_marcar", args);
        if (error) {
          console.error(error);
          const m = error.message || "";
          mostrarFeedback(
            m.startsWith("Fora do perímetro") ? m : "Erro ao registar. Tente novamente.",
            "erro"
          );
          return;
        }
        const r = Array.isArray(data) ? data[0] : data;
        const tipo = r?.tipo;
        const feito = tipo==="entrada" ? "✓ Entrada registada" : "✓ Saída registada";
        if (r?.a_rever) {
          mostrarFeedback(feito + (r.distancia_m != null
            ? ` a ${r.distancia_m} m da obra. Fica para o Alcindo confirmar.`
            : ". Esta obra ainda não tem localização: fica para o Alcindo confirmar."), "info");
        } else {
          mostrarFeedback(feito + "!", "ok");
        }
        await carregarHistorico(funcionario.id);
        // Saída longe da obra: talvez tenha sido marcada já em casa
        if (tipo === "saida" && r?.a_rever && r.distancia_m != null) {
          mostrarPainelSaida("longe",
            `Marcaste a saída a ${r.distancia_m >= 1000 ? (r.distancia_m / 1000).toFixed(1).replace(".", ",") + " km" : r.distancia_m + " m"} da obra. Se saíste da obra mais cedo, diz a que horas:`);
        }
      } finally {
        btn.classList.remove("disabled");
        // Se a marcação falhou, o botão volta a dizer Entrada/Saída
        if (document.getElementById("btnLabel").textContent === "A localizar…") actualizarBotao(ultimoTipoAtual);
      }
    },
    () => {
      mostrarFeedback("Não foi possível obter a localização. Verifique o GPS.", "erro");
      btn.classList.remove("disabled");
      actualizarBotao(ultimoTipoAtual);
    },
    { enableHighAccuracy: true, timeout: 15000 }
  );
}

// =======================================================
// SAÍDA ESQUECIDA / MARCADA LONGE DA OBRA
// O funcionário diz a que horas saiu; fica "a rever" até o Alcindo ver.
// =======================================================
let _painelCaso = null;

function mostrarPainelSaida(caso, texto) {
  _painelCaso = caso;
  document.getElementById("painelSaidaTxt").textContent = texto;
  document.getElementById("painelSaidaHora").value = "";
  // "Não, saí agora" só faz sentido logo a seguir a marcar
  document.getElementById("painelSaidaNao").style.display = caso === "longe" ? "" : "none";
  document.getElementById("painelSaida").style.display = "";
}

function esconderPainelSaida() {
  _painelCaso = null;
  document.getElementById("painelSaida").style.display = "none";
}

async function enviarSaidaDeclarada() {
  const hora = document.getElementById("painelSaidaHora").value;
  if (!/^\d{2}:\d{2}$/.test(hora)) { mostrarFeedback("Escolhe a hora a que saíste.", "erro"); return; }
  const btn = document.getElementById("painelSaidaEnviar");
  btn.disabled = true;
  const { error } = await SB.rpc("ponto_declarar_saida", { p_device: getDeviceId(), p_caso: _painelCaso, p_hora: hora });
  btn.disabled = false;
  if (error) {
    console.error(error);
    const m = error.message || "";
    mostrarFeedback(
      m.includes("saida_antes_da_entrada")   ? "Essa hora é antes da entrada." :
      m.includes("hora_depois_da_marcacao") ? "Essa hora é depois de teres marcado. Se saíste agora, carrega em «Não, saí agora»." :
      m.includes("nada_para_declarar")       ? "Já não há nada para acertar. Fala com o Alcindo." :
      "Não foi possível enviar. Tenta outra vez.", "erro");
    return;
  }
  esconderPainelSaida();
  mostrarFeedback("✓ Hora de saída enviada. Fica para o Alcindo confirmar.", "ok");
  await carregarHistorico(funcionario.id);
}

// =======================================================
// INIT
// =======================================================
const urlParams = new URLSearchParams(window.location.search);
const obraID = urlParams.get("obra");
// Sem ?obra= no endereço é a área do funcionário: escolhe a obra numa lista
const MODO_AREA = !obraID;
let funcionario = null;
let obra = null;
let ultimoTipoAtual = null;

// Serviços da obra para a entrada. Com um só, já vem escolhido; sem
// serviços (ou se o servidor ainda não tiver a função) a lista não aparece.
let servicosObra = [];
async function carregarServicos(obraId) {
  servicosObra = [];
  if (obraId) {
    const { data, error } = await SB.rpc("servicos_para_marcar", { p_device: getDeviceId(), p_obra_id: obraId });
    if (error) console.error(error); else servicosObra = data || [];
  }
  const sel = document.getElementById("servicoEscolha");
  sel.innerHTML = servicosObra.length === 1
    ? `<option value="${esc(servicosObra[0].id)}">${esc(servicosObra[0].nome)}</option>`
    : `<option value="">Que serviço vais fazer?</option>` +
      servicosObra.map(sv => `<option value="${esc(sv.id)}">${esc(sv.nome)}</option>`).join("") +
      `<option value="">Não sei</option>`;
  mostrarServicos();
}
// A lista só aparece quando a próxima marcação é uma entrada
function mostrarServicos() {
  const sel = document.getElementById("servicoEscolha");
  if (sel) sel.style.display = servicosObra.length && ultimoTipoAtual !== "entrada" ? "" : "none";
}
function servicoEscolhido() {
  const sel = document.getElementById("servicoEscolha");
  return sel && sel.style.display !== "none" ? (sel.value || null) : null;
}

// =======================================================
// AVANÇO DA SEMANA (corte semanal)
// Quem está na obra marca a % de cada pacote. Vai para o Alcindo aprovar;
// só depois o cliente vê. Pode corrigir-se até ser aprovado.
// =======================================================
let pacotesCorte = [];
const obraDoCorte = () => MODO_AREA ? document.getElementById("obraEscolha").value : obraID;

async function carregarCorte() {
  const sec = document.getElementById("corteSection");
  const obraId = obraDoCorte();
  pacotesCorte = [];
  document.getElementById("cortePainel").style.display = "none";
  if (!obraId) { sec.style.display = "none"; return; }
  const { data, error } = await SB.rpc("corte_pacotes", { p_device: getDeviceId(), p_obra_id: obraId });
  // Sem pacotes (ou sem a função no servidor) não aparece nada
  if (error) { console.error(error); sec.style.display = "none"; return; }
  pacotesCorte = data || [];
  sec.style.display = pacotesCorte.length ? "" : "none";
  const estado = pacotesCorte[0]?.estado_corte;
  document.getElementById("corteEstado").textContent =
    estado === "aprovado" ? "Aprovado ✓" : estado === "pendente" ? "Enviado, à espera" : estado === "rejeitado" ? "Devolvido: mede outra vez" : "Por medir";
  // À sexta, o botão chama mais a atenção
  const diaSemana = new Date(new Date().toLocaleDateString("sv-SE", { timeZone: TZ }) + "T12:00:00").getDay();
  document.getElementById("corteAbrir").classList.toggle("sexta", diaSemana === 5 && !estado);
}

function abrirCorte() {
  const painel = document.getElementById("cortePainel");
  if (painel.style.display !== "none") { painel.style.display = "none"; return; }
  const aprovado = pacotesCorte[0]?.estado_corte === "aprovado";
  let zonaAnt = null;
  painel.innerHTML = `<div class="corte-info">${aprovado
      ? "O avanço desta semana já foi aprovado. Para mudar alguma coisa, fala com o Alcindo."
      : "Marca quanto está feito de cada parte da obra, a contar desde o início (não só esta semana). Conta só o que está mesmo terminado. O Alcindo aprova antes de o cliente ver."}</div>` +
    pacotesCorte.map((p, i) => {
      const z = p.zona || "";
      const tit = z !== zonaAnt ? `<div class="corte-zona">${esc(z || "Sem zona")}</div>` : "";
      zonaAnt = z;
      const v = Math.round(Number(p.proposta ?? p.percentagem ?? 0));
      return `${tit}<div class="corte-linha">
        <div class="corte-nome">${esc(p.nome)}</div>
        ${p.criterio_fim ? `<div class="corte-crit">Terminado quando: ${esc(p.criterio_fim)}</div>` : ""}
        <div class="corte-medir">
          <input type="range" min="0" max="100" step="5" value="${v}" data-i="${i}" ${aprovado ? "disabled" : ""}
                 aria-label="% feita de ${esc(p.nome)}" oninput="this.nextElementSibling.textContent=this.value+'%'">
          <output>${v}%</output>
        </div>
        <div class="corte-crit">Última aprovada: ${Math.round(Number(p.percentagem || 0))}%</div>
      </div>`;
    }).join("") +
    (aprovado ? "" : `<textarea id="corteNotas" rows="2" maxlength="2000" placeholder="O que ficou feito esta semana? O que atrasou? (opcional)"></textarea>
      <button type="button" class="corte-enviar" id="corteEnviar">Enviar para aprovar</button>`) +
    `<div class="corte-msg" id="corteMsg"></div>`;
  painel.style.display = "";
  document.getElementById("corteEnviar")?.addEventListener("click", enviarCorte);
}

async function enviarCorte() {
  const btn = document.getElementById("corteEnviar"), msg = document.getElementById("corteMsg");
  const linhas = [...document.querySelectorAll("#cortePainel input[type=range]")].map(r => ({
    id: pacotesCorte[Number(r.dataset.i)].id, percentagem: Number(r.value),
  }));
  btn.disabled = true;
  msg.textContent = "A enviar…";
  const { error } = await SB.rpc("corte_gravar", {
    p_device: getDeviceId(), p_obra_id: obraDoCorte(), p_linhas: linhas,
    p_notas: document.getElementById("corteNotas")?.value || "",
  });
  if (error) {
    console.error(error);
    btn.disabled = false;
    msg.textContent = /corte_ja_aprovado/.test(error.message)
      ? "O avanço desta semana já foi aprovado." : "Não foi possível enviar. Tenta outra vez daqui a pouco.";
    return;
  }
  await carregarCorte();
  const est = document.getElementById("corteEstado");
  if (est) est.textContent = "Enviado ✓ À espera de aprovação";
}

// =======================================================
// PUBLICAR DA OBRA
// Fotos + nota curta. "É um problema" fica aberto até o Alcindo o dar como
// resolvido (e o aviso chega-lhe ao telemóvel). As fotos passam a JPEG
// pequeno no telemóvel (fotos.js) e vão para a pasta deste telemóvel no
// Storage; a função publicar_obra confirma que são dele e grava tudo.
// =======================================================
const PUB_MAX_FOTOS = 6;
let pubFotos = [];          // File já preparados (JPEG)

function pubMostrarFotos() {
  const c = document.getElementById("pubFotos");
  c.querySelectorAll("img").forEach(i => URL.revokeObjectURL(i.src));
  c.innerHTML = pubFotos.map((f, i) =>
    `<img src="${URL.createObjectURL(f)}" alt="Foto ${i + 1}" title="Toca para tirar" data-i="${i}">`).join("");
  c.querySelectorAll("img").forEach(img => img.addEventListener("click", () => {
    pubFotos.splice(Number(img.dataset.i), 1);
    pubMostrarFotos();
  }));
  document.getElementById("pubEscolher").textContent = pubFotos.length
    ? `📷 Mais fotos (${pubFotos.length} de ${PUB_MAX_FOTOS}; toca numa para a tirar)`
    : `📷 Tirar ou escolher fotos (até ${PUB_MAX_FOTOS})`;
}

async function pubEscolheuFicheiros(ev) {
  const msg = document.getElementById("pubMsg");
  const novos = [...(ev.target.files || [])].filter(f => ehImagem(f));
  ev.target.value = "";
  if (!novos.length) { msg.textContent = "Escolhe fotos (vídeos ainda não)."; return; }
  // Enquanto as fotos se preparam, não se escolhem mais nem se publica
  const escolher = document.getElementById("pubEscolher"), enviar = document.getElementById("pubEnviar");
  escolher.disabled = enviar.disabled = true;
  let foraDoLimite = false;
  try {
    for (const f of novos) {
      if (pubFotos.length >= PUB_MAX_FOTOS) { foraDoLimite = true; break; }
      msg.textContent = novos.length > 1 ? `A preparar as fotos… (${pubFotos.length + 1})` : "A preparar a foto…";
      try {
        // Nunca fica preso: se a foto não ficar pronta em 40 s, desiste dela
        const pronta = await Promise.race([prepararFoto(f),
          new Promise((_, rej) => setTimeout(() => rej(new Error("tempo_esgotado")), 40000))]);
        // A regra do Storage só aceita JPEG: o que não passou a JPEG fica de fora
        if (pubFotos.length < PUB_MAX_FOTOS && (/jpe?g$/i.test(pronta.type) || /\.jpe?g$/i.test(pronta.name))) pubFotos.push(pronta);
      } catch (e) {
        console.error(e);
        msg.textContent = ehHeic(f)
          ? "Esta foto está em HEIC e não abriu. Tira a foto com o botão da câmara aqui, ou muda a câmara para JPEG."
          : "Uma das fotos não abriu. Tenta outra.";
      }
    }
  } finally {
    escolher.disabled = enviar.disabled = false;
  }
  if (/^A preparar/.test(msg.textContent)) msg.textContent = "";
  if (foraDoLimite) msg.textContent = `Só cabem ${PUB_MAX_FOTOS} fotos por publicação.`;
  pubMostrarFotos();
}

function pubLimpar() {
  pubFotos = [];
  pubMostrarFotos();
  document.getElementById("pubTexto").value = "";
  document.getElementById("pubProblema").checked = false;
  document.getElementById("pubUrgente").checked = false;
  document.getElementById("pubUrgenteLinha").style.display = "none";
}

async function pubEnviar() {
  const btn = document.getElementById("pubEnviar"), msg = document.getElementById("pubMsg");
  const obraId = obraDoCorte();
  const texto = document.getElementById("pubTexto").value.trim();
  const problema = document.getElementById("pubProblema").checked;
  const urgente = problema && document.getElementById("pubUrgente").checked;
  if (!obraId) { msg.textContent = "Escolhe primeiro a obra onde estás."; return; }
  if (!texto && !pubFotos.length) { msg.textContent = "Tira uma foto ou escreve uma nota."; return; }
  if (problema && !texto) { msg.textContent = "Diz em poucas palavras qual é o problema."; return; }

  btn.disabled = true;
  const carregadas = [];
  const fotos = pubFotos.slice(0, PUB_MAX_FOTOS);
  try {
    for (let i = 0; i < fotos.length; i++) {
      msg.textContent = `A enviar foto ${i + 1} de ${fotos.length}…`;
      const f = fotos[i];
      const caminho = `equipa/${getDeviceId()}/${obraId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
      const { error } = await SB.storage.from("obra-documentos").upload(caminho, f, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      carregadas.push({ caminho, nome: nomeSeguroFicheiro(f.name), tamanho: f.size });
    }
    msg.textContent = "A publicar…";
    const { error } = await SB.rpc("publicar_obra", {
      p_device: getDeviceId(), p_obra_id: obraId, p_texto: texto,
      p_problema: problema, p_urgente: urgente, p_fotos: carregadas,
    });
    if (error) throw error;
    pubLimpar();
    msg.textContent = problema
      ? (urgente ? "✓ Problema urgente enviado. O Alcindo recebe o aviso dentro de minutos." : "✓ Problema enviado. Fica aberto até ser resolvido.")
      : "✓ Publicado.";
    carregarMinhasPublicacoes();
  } catch (e) {
    console.error(e);
    const m = e?.message || "";
    // As fotos que já subiram ficam na pasta deste telemóvel; publicar outra
    // vez envia-as de novo com outro nome (o telemóvel não pode apagar).
    msg.textContent = /dispositivo_nao_registado|row-level|security/i.test(m)
      ? "Este telemóvel não está autorizado a publicar. Fala com o Alcindo."
      : "Não foi possível publicar. Vê se tens rede e tenta outra vez.";
  } finally {
    btn.disabled = false;
  }
}

async function carregarMinhasPublicacoes() {
  const caixa = document.getElementById("pubMinhas");
  const obraId = obraDoCorte();
  if (!obraId) { caixa.style.display = "none"; return; }
  const { data, error } = await SB.rpc("publicacoes_minhas", { p_device: getDeviceId(), p_obra_id: obraId });
  if (error || !data?.length) { caixa.style.display = "none"; pubAvisoResposta([], false); return; }
  caixa.style.display = "";
  caixa.innerHTML = `<div class="corte-zona" style="margin-top:4px">As tuas últimas</div>` + data.map(p => {
    const quando = fmtDia(p.created_at) + " " + fmtHora(p.created_at);
    const estado = !p.problema ? ""
      : p.estado === "resolvido" ? ` · <span class="pub-resolvido">resolvido ✓</span>`
      : ` · <span class="pub-aberto">${p.urgente ? "urgente, " : ""}em aberto</span>`;
    const fotos = p.fotos ? ` · ${p.fotos} foto${p.fotos === 1 ? "" : "s"}` : "";
    // A resposta do escritório chega aqui, esteja o problema resolvido ou não
    const resposta = p.resolucao ? `<div class="pub-resposta">💬 ${esc(p.resolucao)}</div>` : "";
    return `<div class="pub-minha">${p.problema ? "⚠️ " : ""}<b>${esc(p.texto || "Fotos")}</b><br>${esc(quando)}${fotos}${estado}${resposta}</div>`;
  }).join("");
  pubAvisoResposta(data, document.getElementById("pubPainel").style.display !== "none");
}

// O aviso de resposta nova tem de aparecer com o painel fechado: senão a
// resposta só se vê por acaso, a quem o abrir. O telemóvel guarda as que já
// mostrou abertas, para a mesma resposta não ficar "nova" para sempre.
function pubAvisoResposta(pubs, painelAberto) {
    const el = document.getElementById("pubEstado");
    if (!el) return;
    let lidas = {};
    try { lidas = JSON.parse(localStorage.getItem("pubRespostasLidas") || "{}"); } catch { lidas = {}; }
    const novas = pubs.filter(p => p.resolucao && lidas[p.id] !== p.resolucao);
    if (painelAberto && novas.length) {
        novas.forEach(p => { lidas[p.id] = p.resolucao; });
        try { localStorage.setItem("pubRespostasLidas", JSON.stringify(lidas)); } catch { /* telemóvel sem espaço */ }
    }
    const mostrar = !painelAberto && novas.length;
    el.textContent = mostrar
        ? `💬 ${novas.length} resposta${novas.length === 1 ? "" : "s"} do escritório`
        : "fotos, nota ou problema";
    el.style.color = mostrar ? "#d0a47f" : "";
}

function pubPreparar() {
  document.getElementById("pubSection").style.display = obraDoCorte() ? "" : "none";
  carregarMinhasPublicacoes();   // com o painel fechado, só para o aviso de resposta
}

function pubAbrir() {
  const painel = document.getElementById("pubPainel");
  const abrir = painel.style.display === "none";
  painel.style.display = abrir ? "" : "none";
  if (abrir) carregarMinhasPublicacoes();
}

// Lista das obras ativas (só nomes), sem nenhuma escolhida: a obra só vem
// sugerida se a localização mostrar que ele está lá (sugerirObraPerto)
async function carregarObrasArea() {
  const { data, error } = await SB.rpc("obras_para_marcar", { p_device: getDeviceId() });
  if (error) { console.error(error); return false; }
  const sel = document.getElementById("obraEscolha");
  const lista = data || [];
  sel.innerHTML = `<option value="">Em que obra estás?</option>` +
    lista.map(o => `<option value="${esc(o.id)}">${esc(o.nome)}</option>`).join("");
  return true;
}

// Ao abrir a área do funcionário, pede a localização e pergunta ao servidor
// qual é a obra ativa mais próxima dentro do raio da obra + 50 m. As
// coordenadas das obras ficam no servidor. Sem localização, sem obra perto
// ou se ele já escolheu à mão, não se mexe na escolha.
function sugerirObraPerto() {
  if (!navigator.geolocation) return;
  const sel = document.getElementById("obraEscolha");
  let mexeu = false;
  sel.addEventListener("change", () => { mexeu = true; }, { once: true });
  navigator.geolocation.getCurrentPosition(async pos => {
    if (mexeu || sel.value) return;
    const { data, error } = await SB.rpc("obra_perto", {
      p_device: getDeviceId(), p_lat: pos.coords.latitude, p_lon: pos.coords.longitude
    });
    if (error) { console.error(error); return; }
    if (!data || mexeu || sel.value) return;
    if (![...sel.options].some(o => o.value === data)) return;
    sel.value = data;
    sel.dispatchEvent(new Event("change"));
  }, () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}

document.addEventListener("DOMContentLoaded", async () => {
  mostrarEcrã("ecrãLoading");

  funcionario = await getFuncionario(getDeviceId());
  if (funcionario?.erro) {
    mostrarBloqueio("Sem ligação",
      "Não foi possível falar com o servidor. Isto não quer dizer que o telemóvel deixou de estar autorizado." +
      `<br><br><button class="btn-bloqueio" onclick="location.reload()">↻ Tentar outra vez</button>`);
    return;
  }
  if (funcionario && !funcionario.ativo) {
    mostrarBloqueio("Acesso desativado", "A tua ficha está desativada.<br><br>Fala com o administrador.");
    return;
  }
  if (!funcionario) {
    // Acontece quando se apagam os dados do site, se muda de browser ou de
    // telemóvel: o telemóvel só é reconhecido por um número guardado nele.
    const voltar = encodeURIComponent(location.pathname.split("/").pop() + location.search);
    mostrarBloqueio("Telemóvel não registado",
      "Este telemóvel (ou este browser) ainda não está registado.<br>" +
      "Se trocaste de telemóvel ou apagaste os dados do site, pede um código ao administrador." +
      `<br><br><a class="btn-bloqueio" href="cadastro.html?voltar=${voltar}">🔑 Tenho um código</a>`);
    return;
  }

  if (MODO_AREA) {
    if (!(await carregarObrasArea())) {
      mostrarBloqueio("Sem ligação", "Não foi possível carregar as obras.<br>Tente novamente daqui a pouco.");
      return;
    }
    document.getElementById("obraNome").style.display = "none";
    const selObra = document.getElementById("obraEscolha");
    selObra.style.display = "";
    selObra.addEventListener("change", () => { carregarServicos(selObra.value); carregarCorte(); pubPreparar(); });
    await carregarServicos(selObra.value);
    sugerirObraPerto();
  } else {
    obra = await getObra(obraID);
    if (!obra) {
      mostrarBloqueio("Obra não encontrada", "Este QR Code é inválido ou a obra foi removida.");
      return;
    }
    document.getElementById("obraNome").textContent = obra.nome;
    await carregarServicos(obraID);
  }

  mostrarEcrã("ecrãPrincipal");
  const av = document.getElementById("funcAvatar");
  if (av) av.textContent = (funcionario.nome || "?").charAt(0).toUpperCase();
  document.getElementById("funcNome").textContent = funcionario.nome;
  document.getElementById("btnMarcacao").addEventListener("click", confirmarMarcacao);
  document.getElementById("painelSaidaEnviar").addEventListener("click", enviarSaidaDeclarada);
  document.getElementById("painelSaidaNao").addEventListener("click", esconderPainelSaida);
  document.getElementById("corteAbrir").addEventListener("click", abrirCorte);
  carregarCorte();
  document.getElementById("pubAbrir").addEventListener("click", pubAbrir);
  document.getElementById("pubEscolher").addEventListener("click", () => document.getElementById("pubFicheiros").click());
  document.getElementById("pubFicheiros").addEventListener("change", pubEscolheuFicheiros);
  document.getElementById("pubProblema").addEventListener("change", e => {
    document.getElementById("pubUrgenteLinha").style.display = e.target.checked ? "" : "none";
    if (!e.target.checked) document.getElementById("pubUrgente").checked = false;
  });
  document.getElementById("pubEnviar").addEventListener("click", pubEnviar);
  pubPreparar();
  // Botão de carga — pré-preenche a obra como origem
  const btnCarga = document.getElementById("btnCarga");
  if (btnCarga && obraID) btnCarga.href = "carga.html?origem=" + obraID;
  await carregarHistorico(funcionario.id);

  // Relógio em tempo real — hora de Lisboa
  function actualizarRelogio() {
    const el = document.getElementById("horaActual");
    if (el) el.textContent = new Date().toLocaleTimeString("pt-PT", {
      hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ
    });
  }
  actualizarRelogio();
  setInterval(actualizarRelogio, 1000);
});
