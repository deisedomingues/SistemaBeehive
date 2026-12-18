import { supabase } from "./supabase.js";

// A disponibilidade semanal não comprova que o aluno está matriculado.
export function matriculaVigente(matricula, dataISO) {
  return matricula?.ativa === true &&
    (!dataISO || ((!matricula.data_inicio || matricula.data_inicio <= dataISO) &&
      (!matricula.data_fim || matricula.data_fim >= dataISO)));
}

export function horarioRegularValido(item, dataISO) {
  const m = item.matricula;
  return matriculaVigente(m, dataISO) &&
    String(m.aluno_id) === String(item.aluno_id) &&
    String(m.materia_id) === String(item.materia_id) &&
    String(m.professor_id) === String(item.professor_id);
}

export async function buscarHorariosPorDia(professorAtualId, diaSemana, dataISO) {
  if (diaSemana != null && (!diaSemana || diaSemana < 1 || diaSemana > 6)) {
    return [];
  }

  let consulta = supabase
    .from("aluno_horario_aula")
    .select(`
      id,
      aluno_id,
      matricula_id,
      materia_id,
      modulo_id,
      professor_id,
      dia_semana,
      hora_inicio,
      hora_fim,
      ativo,
      matricula:matricula_id!inner(link_zoom,ativa,data_inicio,data_fim,aluno_id,materia_id,professor_id),
      aluno:aluno_id (
        id,
        nome
      ),
      materia:materia_id (
        id,
        nome
      ),
      modulo:modulo_id (
        id,
        nome
      )
    `)
    .eq("professor_id", professorAtualId)
    .eq("ativo", true)
    .eq("matricula.ativa", true)
    .order("hora_inicio", { ascending: true });
  if (diaSemana != null) consulta = consulta.eq("dia_semana", diaSemana);
  const { data, error } = await consulta;

  if (error) {
    console.error("Erro ao buscar horários:", error);
    throw new Error("Erro ao carregar horários da agenda.");
  }

  return (data || []).filter(item => horarioRegularValido(item, dataISO)).map((item) => ({
    ...item,
    tipo_agenda: "Regular",
    link_aula: item.matricula?.link_zoom
  }));
}

export async function buscarAtividadesEspeciais(professorAtualId, dataInicial, dataFinal) {
  const [resultadoReposicoes, resultadoEventos] = await Promise.all([
    supabase
      .from("reposicao_agendada")
      .select(`
        id,
        matricula_id,
        aluno_id,
        tipo_agendamento,
        status_agendamento,
        aluno:aluno_id(id,nome),
        matricula:matricula_id!inner(
          ativa,data_inicio,data_fim,aluno_id,
          materia:materia_id(id,nome),
          modulo:modulo_id(id,nome)
        ),
        horario:horario_reposicao_id!inner(
          data,
          hora_inicio,
          hora_fim,
          professor_id,
          professor:professor_id(link_zoom_reposicao)
        )
      `)
      .eq("cancelado", false)
      .eq("matricula.ativa", true)
      .in("status_agendamento", ["Agendado", "Confirmada"])
      .eq("horario.professor_id", professorAtualId)
      .gte("horario.data", dataInicial)
      .lte("horario.data", dataFinal),

    supabase
      .from("evento")
      .select(`
        id,
        titulo,
        data_evento,
        hora_evento,
        tipo_evento,
        local,
        materia:materia_id(id,nome),
        modulo:modulo_id(id,nome)
      `)
      .eq("ativo", true)
      .gte("data_evento", dataInicial)
      .lte("data_evento", dataFinal)
      .or(
        `professor_id.eq.${professorAtualId},professor_responsavel_id.eq.${professorAtualId}`
      )
  ]);

  if (resultadoReposicoes.error) throw resultadoReposicoes.error;
  if (resultadoEventos.error) throw resultadoEventos.error;

  const reposicoes = (resultadoReposicoes.data || []).filter(item =>
    matriculaVigente(item.matricula, item.horario?.data) &&
    String(item.matricula.aluno_id) === String(item.aluno_id)
  ).map((item) => ({
    id: `reposicao-${item.id}`,
    reposicao_id: item.id,
    matricula_id: item.matricula_id,
    aluno: item.aluno,
    materia: item.matricula?.materia,
    modulo: item.matricula?.modulo,
    data_agenda: item.horario?.data,
    hora_inicio: item.horario?.hora_inicio,
    hora_fim: item.horario?.hora_fim,
    tipo_agenda: item.tipo_agendamento || "Reposição",
    link_aula: item.horario?.professor?.link_zoom_reposicao,
    status_agendamento: item.status_agendamento
  }));

  const eventos = (resultadoEventos.data || []).map((item) => ({
    id: `evento-${item.id}`,
    titulo: item.titulo,
    aluno: { nome: item.titulo || "Evento" },
    materia: item.materia,
    modulo: item.modulo,
    data_agenda: item.data_evento,
    hora_inicio: item.hora_evento,
    hora_fim: null,
    link_aula: item.local,
    tipo_agenda: "Evento"
  }));

  return [...reposicoes, ...eventos];
}

export async function buscarAulasRegistradasNaData(professorAtualId, dataISO) {
  const { data, error } = await supabase
    .from("aula")
    .select(`
      id,
      data_aula,
      matricula_id,
      professor_id,
      status,
      parte
    `)
    .eq("professor_id", professorAtualId)
    .eq("data_aula", dataISO);

  if (error) {
    console.error("Erro ao buscar aulas registradas:", error);
    throw new Error("Erro ao verificar aulas registradas.");
  }

  return data || [];
}

export function aplicarStatusDeRegistro(horarios, aulasRegistradas) {
  const horariosOrdenados = [...horarios].sort((a, b) => {
    const horaA = String(a.hora_inicio || "");
    const horaB = String(b.hora_inicio || "");

    if (horaA === horaB) {
      return String(a.aluno?.nome || "").localeCompare(String(b.aluno?.nome || ""));
    }

    return horaA.localeCompare(horaB);
  });

  const aulasPorMatricula = {};

  (aulasRegistradas || []).forEach((aula) => {
    const chave = String(aula.matricula_id);

    if (!aulasPorMatricula[chave]) {
      aulasPorMatricula[chave] = [];
    }

    aulasPorMatricula[chave].push(aula);
  });

  Object.keys(aulasPorMatricula).forEach((chave) => {
    aulasPorMatricula[chave].sort((a, b) => {
      const parteA = Number(a.parte || 1);
      const parteB = Number(b.parte || 1);
      return parteA - parteB;
    });
  });

  const contadorUsoPorMatricula = {};

  return horariosOrdenados.map((horario) => {
    const chave = String(horario.matricula_id);
    const aulasDaMatricula = aulasPorMatricula[chave] || [];

    const indiceUso = contadorUsoPorMatricula[chave] || 0;
    const aulaCorrespondente = aulasDaMatricula[indiceUso];

    let registrada = false;
    let aulaId = null;
    let statusAula = null;

    if (aulaCorrespondente) {
      registrada = true;
      aulaId = aulaCorrespondente.id;
      statusAula = aulaCorrespondente.status || null;
      contadorUsoPorMatricula[chave] = indiceUso + 1;
    }

    return {
      ...horario,
      registrada,
      aula_id: aulaId,
      status_aula: statusAula
    };
  });
}

export async function buscarAvisosAusenciaNoPeriodo(professorAtualId, dataInicial, dataFinal) {
  const { data, error } = await supabase
    .from("aviso_ausencia")
    .select(`
      id,
      aluno_id,
      matricula_id,
      horario_aula_id,
      professor_id,
      data_aula,
      hora_inicio,
      hora_fim,
      justificativa,
      tipo_solicitacao,
      dentro_prazo_reposicao,
      antecedencia_minutos,
      status,
      criado_em
    `)
    .eq("professor_id", professorAtualId)
    .eq("status", "pendente")
    .gte("data_aula", dataInicial)
    .lte("data_aula", dataFinal);

  if (error) {
    console.error("Erro ao buscar avisos de ausência:", error);
    throw new Error("Erro ao carregar avisos de ausência.");
  }

  return data || [];
}

export function criarMapaAvisosAusencia(avisos) {
  const mapa = new Map();

  (avisos || []).forEach((aviso) => {
    const chave = `${Number(aviso.horario_aula_id)}|${aviso.data_aula}`;
    mapa.set(chave, aviso);
  });

  return mapa;
}

export function aplicarAvisosAusencia(horarios, dataISO, mapaAvisos) {
  return (horarios || []).map((horario) => {
    const chave = `${Number(horario.id)}|${dataISO}`;

    return {
      ...horario,
      aviso_ausencia: mapaAvisos.get(chave) || null
    };
  });
}

const fusoAgenda = "America/Sao_Paulo";
const relogio = new Intl.DateTimeFormat("en-CA", {
  timeZone: fusoAgenda, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});

function agoraAgenda(agora = new Date()) {
  const p = Object.fromEntries(relogio.formatToParts(agora).map(({type, value}) => [type, value]));
  return { data: `${p.year}-${p.month}-${p.day}`, minuto: +p.hour * 60 + +p.minute + +p.second / 60 };
}

export function dataAgenda(offset = 0, agora = new Date()) {
  const data = new Date(agoraAgenda(agora).data + "T12:00:00Z");
  data.setUTCDate(data.getUTCDate() + offset);
  return data.toISOString().slice(0, 10);
}

export function diaAgenda(data) {
  return new Date(data + "T12:00:00Z").getUTCDay();
}

function minutos(hora) {
  const m = /^(\d{2}):(\d{2})/.exec(hora || "");
  return m ? +m[1] * 60 + +m[2] : NaN;
}

function intervalo(item) {
  const inicio = minutos(item.hora_inicio);
  const fim = minutos(item.hora_fim);
  return { inicio, fim: fim > inicio ? fim : inicio + 40 };
}

export function linkSeguro(valor) {
  try {
    const url = new URL(String(valor || "").trim());
    // Não permitir javascript:, credenciais embutidas nem protocolos inseguros.
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function cancelada(item) {
  const status = String(item.status_aula || "").toLowerCase();
  return ["cancelada", "cancelado", "trancada", "trancado"].includes(status) ||
    (item.aviso_ausencia?.tipo_solicitacao === "reposicao" &&
      item.aviso_ausencia?.dentro_prazo_reposicao !== false);
}

export function estadoAcesso(item, data, agora = new Date()) {
  const atual = agoraAgenda(agora);
  const { inicio, fim } = intervalo(item);
  if (cancelada(item)) return { texto: "Sem aula ao vivo" };
  if (!Number.isFinite(inicio)) return { texto: "Horário indisponível" };
  if (data < atual.data || (data === atual.data && atual.minuto >= fim)) return { texto: "Horário encerrado" };
  const url = linkSeguro(item.link_aula);
  if (!url) return { texto: "Link não cadastrado" };
  if (item.reposicao_id && (data > atual.data || atual.minuto < inicio - 15)) {
    return { texto: "Disponível 15 min antes" };
  }
  return { url, texto: "Ingressar na aula" };
}

const acessos = new WeakMap();
function atualizarAcesso(elemento) {
  const info = acessos.get(elemento);
  if (!info) return;
  const estado = estadoAcesso(info.item, info.data);
  if (elemento.dataset.estado === estado.texto && elemento.dataset.link === (estado.url || "")) return;
  elemento.dataset.estado = estado.texto;
  elemento.dataset.link = estado.url || "";
  elemento.replaceChildren();
  const filho = document.createElement(estado.url ? "a" : "span");
  filho.className = estado.url ? "btn-ingressar-aula" : "aviso-ingresso-aula";
  filho.textContent = estado.url ? "🎥 " + estado.texto : estado.texto;
  if (estado.url) {
    filho.href = estado.url;
    filho.target = "_blank";
    filho.rel = "noopener noreferrer";
    filho.setAttribute("aria-label", "Ingressar na aula de " + (info.item.aluno?.nome || "evento"));
  }
  elemento.append(filho);
}

export function criarAcessoAula(item, data) {
  const elemento = document.createElement("div");
  elemento.className = "acesso-aula-professor";
  acessos.set(elemento, {item, data});
  atualizarAcesso(elemento);
  return elemento;
}

export function selecionarProximasAulas(dias, agora = new Date()) {
  const atual = agoraAgenda(agora);
  const candidatos = dias.flatMap(({dataISO, horarios}) => horarios
    .filter(item => !cancelada(item) && Number.isFinite(intervalo(item).inicio))
    .filter(item => dataISO > atual.data || (dataISO === atual.data && intervalo(item).fim > atual.minuto))
    .map(item => ({ ...item, data_agenda: dataISO })))
    .sort((a, b) => a.data_agenda.localeCompare(b.data_agenda) || intervalo(a).inicio - intervalo(b).inicio);
  if (!candidatos.length) return [];
  // Se duas atividades começarem juntas, mostrar ambas; não escolher link arbitrariamente.
  const primeira = candidatos[0];
  return candidatos.filter(item => item.data_agenda === primeira.data_agenda &&
    intervalo(item).inicio === intervalo(primeira).inicio);
}

let diasCarregados = [];
let ultimoErro = false;
let carregando = false;
let assinatura = "";
function renderizarProximaAula() {
  const card = document.getElementById("cardProximaAula");
  if (!card) return;
  const conteudo = card.querySelector("[data-proxima-aula]");
  if (!conteudo) return;
  const aulas = selecionarProximasAulas(diasCarregados);
  const atual = agoraAgenda();
  const grupos = new Map();
  for (const aula of aulas) {
    const link = linkSeguro(aula.link_aula);
    const chave = link ? JSON.stringify([aula.data_agenda, aula.hora_inicio, aula.hora_fim, aula.tipo_agenda, link]) : aula.id;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(aula);
  }
  const novoEstado = JSON.stringify([ultimoErro, aulas.map(a => [a.id, a.data_agenda, a.hora_inicio, a.hora_fim, a.aluno?.nome, a.materia?.nome, a.tipo_agenda, estadoAcesso(a, a.data_agenda), a.data_agenda === atual.data && atual.minuto >= intervalo(a).inicio ? "em curso" : a.data_agenda === atual.data && atual.minuto >= intervalo(a).inicio - 15 ? "em breve" : "próxima"])]);
  if (assinatura === novoEstado) return;
  assinatura = novoEstado;
  conteudo.replaceChildren();
  if (ultimoErro || !aulas.length) {
    const p = document.createElement("p");
    p.textContent = ultimoErro ? "Não foi possível consultar a próxima aula. Tente atualizar a página." : "Nenhuma aula prevista para os próximos 7 dias.";
    conteudo.append(p);
    return;
  }
  for (const itens of grupos.values()) {
    const item = itens[0];
    const bloco = document.createElement("div");
    bloco.className = "proxima-aula-item";
    const nome = document.createElement("strong");
    nome.textContent = [...new Set(itens.map(a => a.aluno?.nome || a.titulo || "Aluno não informado"))].join(", ");
    const info = document.createElement("p");
    const data = item.data_agenda === atual.data ? "Hoje" : item.data_agenda.split("-").reverse().join("/");
    const horario = String(item.hora_inicio).slice(0, 5) + (item.hora_fim ? " – " + String(item.hora_fim).slice(0, 5) : "");
    info.textContent = [data, horario, item.tipo_agenda === "Regular" ? "Aula regular" : item.tipo_agenda, item.materia?.nome].filter(Boolean).join(" · ");
    const status = document.createElement("p");
    status.className = "proxima-aula-status";
    status.textContent = item.data_agenda === atual.data && atual.minuto >= intervalo(item).inicio
      ? "Aula em andamento (horário previsto)" : item.data_agenda === atual.data && atual.minuto >= intervalo(item).inicio - 15
      ? "Aula prestes a começar" : "Próxima aula";
    bloco.append(nome, info, status, criarAcessoAula(item, item.data_agenda));
    conteudo.append(bloco);
  }
}

export async function carregarProximaAula(professorId) {
  if (carregando) return;
  carregando = true;
  try {
    const agora = new Date();
    const hoje = dataAgenda(0, agora);
    const fim = dataAgenda(7, agora);
    const [regulares, especiais, avisos, registradas] = await Promise.all([
      buscarHorariosPorDia(professorId),
      buscarAtividadesEspeciais(professorId, hoje, fim),
      buscarAvisosAusenciaNoPeriodo(professorId, hoje, fim),
      buscarAulasRegistradasNaData(professorId, hoje)
    ]);
    const mapa = criarMapaAvisosAusencia(avisos);
    diasCarregados = Array.from({length: 8}, (_, offset) => {
      const dataISO = dataAgenda(offset, agora);
      let horarios = regulares.filter(a => Number(a.dia_semana) === diaAgenda(dataISO) && horarioRegularValido(a, dataISO));
      if (!offset) horarios = aplicarStatusDeRegistro(horarios, registradas.filter(a => !["reposição", "reposicao", "plantão", "plantao", "instrumental", "experimental"].includes(String(a.status || "").toLowerCase())));
      horarios = aplicarAvisosAusencia(horarios, dataISO, mapa);
      return {dataISO, horarios: [...horarios, ...especiais.filter(a => a.data_agenda === dataISO)]};
    });
    ultimoErro = false;
  } catch (erro) {
    console.error("Erro ao carregar próxima aula:", erro);
    diasCarregados = [];
    ultimoErro = true;
  } finally {
    carregando = false;
    renderizarProximaAula();
  }
}

export function iniciarAtualizacaoCard(professorId) {
  void carregarProximaAula(professorId);
  setInterval(() => {
    if (!document.hidden) {
      renderizarProximaAula();
      document.querySelectorAll(".acesso-aula-professor").forEach(atualizarAcesso);
    }
  }, 15000);
  setInterval(() => { if (!document.hidden) void carregarProximaAula(professorId); }, 120000);
  window.addEventListener("focus", () => void carregarProximaAula(professorId));
}
