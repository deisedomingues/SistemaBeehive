import { supabase } from "./supabase.js";
import { exigirAdmin } from "./guard.js";

await exigirAdmin();

const lista = document.getElementById("listaExcecoes");
const contador = document.getElementById("contadorExcecoes");
const mensagem = document.getElementById("mensagemExcecoes");
const btnAtualizar = document.getElementById("btnAtualizar");

function escaparHtml(valor) {
  return String(valor ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function hojeISO() {
  const data = new Date();
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}

function dataBR(data) {
  if (!data) return "Data não informada";
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
}

function detectarExcecoes(item) {
  const erros = [];
  const horario = item.horario;

  if (!horario) erros.push("Agendamento sem horário vinculado");
  if (item.cancelado && horario?.disponivel === false) {
    erros.push("Cancelado, mas o horário continua bloqueado");
  }
  if (!item.cancelado && ["Agendado", "Confirmada"].includes(item.status_agendamento) && horario?.disponivel === true) {
    erros.push("Agendamento ativo, mas o horário aparece disponível");
  }
  if (item.status_agendamento === "Expirada") {
    erros.push("Passou do horário sem registro da aula");
  }
  if (!item.cancelado && horario?.data < hojeISO() && item.status_agendamento === "Agendado") {
    erros.push("Agendamento antigo ainda marcado como agendado");
  }
  if (!item.cancelado && horario?.professor && !horario.professor.link_zoom_reposicao) {
    erros.push("Professora responsável sem link de reposição");
  }

  return erros;
}

function renderizar(itens) {
  const excecoes = itens
    .map((item) => ({ item, erros: detectarExcecoes(item) }))
    .filter(({ erros }) => erros.length);

  contador.textContent = `${excecoes.length} situação(ões) para conferir`;
  lista.innerHTML = "";

  if (!excecoes.length) {
    lista.innerHTML = `<section class="card" style="border-color:#a5d6a7;background:#f1f8f2;color:#1b5e20;">Nenhuma inconsistência encontrada.</section>`;
    return;
  }

  excecoes.forEach(({ item, erros }) => {
    const card = document.createElement("article");
    card.className = "card";
    card.style.marginBottom = "12px";
    card.style.borderLeft = "5px solid #d84315";
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div>
          <strong>${escaparHtml(item.aluno?.nome || "Aluno não identificado")}</strong>
          <p style="margin:4px 0;font-size:13px;">
            ${escaparHtml(item.tipo_agendamento)} · ${escaparHtml(dataBR(item.horario?.data))}
            ${item.horario?.hora_inicio ? ` às ${escaparHtml(String(item.horario.hora_inicio).slice(0, 5))}` : ""}
          </p>
          <p style="margin:0;font-size:12px;color:#666;">
            Professora: ${escaparHtml(item.horario?.professor?.nome || "Não identificada")} · Estado: ${escaparHtml(item.status_agendamento)}
          </p>
        </div>
        <span style="height:max-content;background:#ffebe6;color:#a52a00;padding:5px 9px;border-radius:999px;font-size:11px;font-weight:800;">
          Atenção
        </span>
      </div>
      <ul style="margin:10px 0 0;padding-left:20px;">
        ${erros.map((erro) => `<li>${escaparHtml(erro)}</li>`).join("")}
      </ul>
    `;
    lista.appendChild(card);
  });
}

async function carregar() {
  btnAtualizar.disabled = true;
  mensagem.textContent = "Verificando reposições...";

  const { data, error } = await supabase
    .from("reposicao_agendada")
    .select(`
      id,
      cancelado,
      status_agendamento,
      tipo_agendamento,
      aluno:aluno_id(nome),
      horario:horario_reposicao_id(
        data,
        hora_inicio,
        disponivel,
        professor:professor_id(nome,link_zoom_reposicao)
      )
    `)
    .order("id", { ascending: false });

  btnAtualizar.disabled = false;

  if (error) {
    console.error(error);
    mensagem.textContent = "Não foi possível verificar as reposições.";
    return;
  }

  mensagem.textContent = "";
  renderizar(data || []);
}

btnAtualizar.addEventListener("click", carregar);
carregar();
