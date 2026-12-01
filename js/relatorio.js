import { supabase } from "./supabase.js";
import { exigirAdmin } from "./guard.js";

await exigirAdmin();

const btnSair = document.getElementById("btnSair");
const btnImprimir = document.getElementById("btnImprimir");

const form = document.getElementById("form-relatorio");
const msg = document.getElementById("msg");

const tipoRelatorio = document.getElementById("tipoRelatorio");
const selectEmpresa = document.getElementById("empresaparceira");
const selectPessoa = document.getElementById("pessoaRelatorio");
const campoEmpresa = document.getElementById("campoEmpresa");
const campoPessoa = document.getElementById("campoPessoa");
const rotuloPessoa = document.getElementById("rotuloPessoa");
const opcoesEmpresa = document.getElementById("opcoesEmpresa");
const btnGerar = form.querySelector('button[type="submit"]');
const inicioInput = document.getElementById("inicio");
const fimInput = document.getElementById("fim");
const textoDeclaracao = document.getElementById("textoDeclaracao");
const observacaoComplementar = document.getElementById("observacaoComplementar");

const areaAlunosEmpresa = document.getElementById("areaAlunosEmpresa");
const listaAlunosEmpresa = document.getElementById("listaAlunosEmpresa");

const areaRelatorio = document.getElementById("area-relatorio");
const documentoRelatorio = document.getElementById("documentoRelatorio");

const radiosModoEmpresa = document.querySelectorAll(
  'input[name="modoAlunosEmpresa"]'
);

btnSair.addEventListener("click", async () => {
  try {
    await supabase.auth.signOut();

    localStorage.removeItem("role");
    localStorage.removeItem("professorId");
    localStorage.removeItem("professorNome");
    localStorage.removeItem("professorEmail");

    window.location.href = "index.html";
  } catch (error) {
    console.error("Erro ao sair:", error);
    mostrarMensagem("Não foi possível sair neste momento.", false);
  }
});

let tempoMensagem;

function mostrarMensagem(texto, ok = true) {
  msg.textContent = texto;
  msg.className = `msg-box show ${ok ? "ok" : "erro"} no-print`;

  clearTimeout(tempoMensagem);
  tempoMensagem = setTimeout(() => {
    msg.className = "msg-box no-print";
    msg.textContent = "";
  }, 3000);
}

function limparSelect(select, textoInicial) {
  select.innerHTML = `<option value="">${textoInicial}</option>`;
}

function formatarDataBR(dataISO) {
  if (!dataISO) return "-";
  const [ano, mes, dia] = dataISO.split("-");
  return `${dia}/${mes}/${ano}`;
}

function formatarDataExtensa(data = new Date()) {
  const cidade = "Guarulhos";
  const dia = String(data.getDate()).padStart(2, "0");

  const meses = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro"
  ];

  return `${cidade}, ${dia} de ${meses[data.getMonth()]} de ${data.getFullYear()}.`;
}

function obterModoAlunosEmpresa() {
  const radioMarcado = document.querySelector(
    'input[name="modoAlunosEmpresa"]:checked'
  );

  return radioMarcado ? radioMarcado.value : "todos";
}

function obterIdsAlunosSelecionadosEmpresa() {
  const checkboxes = document.querySelectorAll(
    ".checkbox-aluno-empresa:checked"
  );

  return Array.from(checkboxes).map((item) => Number(item.value));
}

function escapeHtml(texto) {
  return String(texto ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function atualizarTextoModelo() {
  if (tipoRelatorio.value === "empresa") {
    textoDeclaracao.value =
      "Declaramos, para os devidos fins, que os alunos citados neste relatório estão devidamente matriculados nos cursos regulares de língua inglesa e/ou espanhola, e que as informações contidas nele se baseiam em documentações oficiais da escola, as quais estão disponíveis para consulta caso haja necessidade.";
    textoDeclaracao.readOnly = true;
    return;
  }

  if (tipoRelatorio.value === "professor") {
    textoDeclaracao.value =
      "Apresentamos, para os devidos fins, o demonstrativo de aulas registradas no período informado, com base nos registros oficiais da escola.";
    textoDeclaracao.readOnly = true;
    return;
  }

  textoDeclaracao.value =
    "Declaramos, para os devidos fins, que as informações apresentadas neste relatório se baseiam nos registros acadêmicos oficiais da escola.";
  textoDeclaracao.readOnly = true;
}

function atualizarVisibilidadeSelecaoAlunosEmpresa() {
  const modo = obterModoAlunosEmpresa();
  areaAlunosEmpresa.style.display = modo === "selecionados" ? "block" : "none";
}

function esconderRelatorio() {
  areaRelatorio.style.display = "none";
  documentoRelatorio.innerHTML = "";
}

function normalizarStatus(status) {
  return String(status || "").trim();
}

function statusEhReposicao(status) {
  const s = normalizarStatus(status);
  return s === "Reposição" || s === "Reposicao";
}

function traduzirStatus(status) {
  const s = normalizarStatus(status);

  if (s === "Presente") return "Presente";
  if (s === "Ausente") return "Faltou";
  if (s === "Cancelada") return "Cancelada pela escola";
  if (s === "Trancada") return "Trancamento";
  if (statusEhReposicao(s)) return "Reposição";

  return s || "-";
}

function aulaFoiGravada(aula) {
  return aula?.aula_gravada === true;
}

/*
  Esta função pega o CNPJ da empresa em dois lugares:

  1. matricula.empresa_cnpj
  2. aluno.empresa_cnpj

  Isso resolve o caso de "Aluno particular", porque no seu exemplo
  o CNPJ 00000000000000 está na tabela aluno.
*/
function obterCnpjEmpresaDaAula(aula) {
  return (
    aula?.matricula?.empresa_cnpj ||
    aula?.matricula?.aluno?.empresa_cnpj ||
    ""
  );
}

function montarLinhaOcorrencia(aula, mapaAulasPorId) {
  const data = formatarDataBR(aula.data_aula);
  const status = traduzirStatus(aula.status);

  let texto = `${data} - ${status}`;

  if (statusEhReposicao(aula.status)) {
    const aulaOriginalId = aula.aula_original_id;
    const aulaOriginal = aulaOriginalId ? mapaAulasPorId[aulaOriginalId] : null;

    if (aulaOriginal?.data_aula) {
      texto += ` da aula de ${formatarDataBR(aulaOriginal.data_aula)}`;
    }
  }

  if (aula.justificativa && aula.justificativa.trim()) {
    texto += ` (${aula.justificativa.trim()})`;
  }

  return texto;
}

async function carregarEmpresas() {
  limparSelect(selectEmpresa, "Selecione a empresa");

  const { data, error } = await supabase
    .from("empresaparceira")
    .select("cnpj, nome")
    .order("nome");

  if (error) {
    console.error(error);
    mostrarMensagem("Erro ao carregar empresas.", false);
    return;
  }

  (data || []).forEach((emp) => {
    const option = document.createElement("option");
    option.value = emp.cnpj;
    option.textContent = emp.nome;
    selectEmpresa.appendChild(option);
  });
}

async function carregarAlunosEmpresaNaChecklist(cnpj) {
  listaAlunosEmpresa.innerHTML = `
    <p class="texto-vazio-relatorio">Carregando alunos...</p>
  `;

  if (!cnpj) {
    listaAlunosEmpresa.innerHTML = `
      <p class="texto-vazio-relatorio">Selecione uma empresa para carregar os alunos.</p>
    `;
    return;
  }

  const alunosMap = new Map();

  /*
    Busca 1:
    Alunos encontrados por matrícula ativa.
    Isso mantém o funcionamento antigo para empresas parceiras.
  */
  const { data: matriculas, error: erroMatriculas } = await supabase
    .from("matricula")
    .select(`
      id,
      empresa_cnpj,
      ativa,
      aluno:aluno_id (
        id,
        nome,
        empresa_cnpj
      )
    `)
    .eq("empresa_cnpj", cnpj)
    .eq("ativa", true);

  if (erroMatriculas) {
    console.error("Erro ao buscar alunos pela matrícula:", erroMatriculas);
  }

  (matriculas || []).forEach((matricula) => {
    const aluno = matricula.aluno;

    if (aluno?.id) {
      alunosMap.set(aluno.id, {
        id: aluno.id,
        nome: aluno.nome
      });
    }
  });

  /*
    Busca 2:
    Alunos encontrados diretamente na tabela aluno.
    Isso resolve o caso de "Aluno particular".
  */
  const { data: alunosDiretos, error: erroAlunosDiretos } = await supabase
    .from("aluno")
    .select("id, nome, empresa_cnpj")
    .eq("empresa_cnpj", cnpj)
    .order("nome");

  if (erroAlunosDiretos) {
    console.error("Erro ao buscar alunos pela tabela aluno:", erroAlunosDiretos);
  }

  (alunosDiretos || []).forEach((aluno) => {
    if (aluno?.id) {
      alunosMap.set(aluno.id, {
        id: aluno.id,
        nome: aluno.nome
      });
    }
  });

  if (erroMatriculas && erroAlunosDiretos) {
    listaAlunosEmpresa.innerHTML = `
      <p class="texto-vazio-relatorio">Erro ao carregar alunos da empresa.</p>
    `;
    return;
  }

  const alunos = Array.from(alunosMap.values()).sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR")
  );

  if (alunos.length === 0) {
    listaAlunosEmpresa.innerHTML = `
      <p class="texto-vazio-relatorio">Nenhum aluno encontrado para esta empresa.</p>
    `;
    return;
  }

  listaAlunosEmpresa.innerHTML = alunos
    .map(
      (aluno) => `
        <label class="item-checkbox-relatorio">
          <input
            type="checkbox"
            class="checkbox-aluno-empresa"
            value="${aluno.id}"
          />
          <span>${escapeHtml(aluno.nome)}</span>
        </label>
      `
    )
    .join("");
}

async function consultarTodasPaginas(criarConsulta) {
  const registros = [];
  const tamanhoPagina = 500;

  for (let inicio = 0; ; inicio += tamanhoPagina) {
    const { data, error } = await criarConsulta().range(inicio, inicio + tamanhoPagina - 1);
    if (error) throw error;

    registros.push(...data);
    if (data.length < tamanhoPagina) return registros;
  }
}

let versaoListaPessoas = 0;
let versaoFiltros = 0;
let gerando = false;

function atualizarBotaoGerar() {
  btnGerar.disabled = gerando || (tipoRelatorio.value !== "empresa" && selectPessoa.disabled);
}

tipoRelatorio.addEventListener("change", async () => {
  const versao = ++versaoListaPessoas;
  const tipo = tipoRelatorio.value;
  const empresa = tipo === "empresa";
  const professor = tipo === "professor";

  atualizarTextoModelo();
  campoEmpresa.style.display = empresa ? "" : "none";
  opcoesEmpresa.style.display = empresa ? "" : "none";
  selectEmpresa.disabled = !empresa;
  campoPessoa.style.display = empresa ? "none" : "";
  selectPessoa.required = !empresa;
  selectPessoa.disabled = true;
  atualizarBotaoGerar();

  if (empresa) return;

  rotuloPessoa.textContent = professor ? "Professor(a)" : "Aluno(a)";
  limparSelect(selectPessoa, "Carregando...");

  try {
    const pessoas = await consultarTodasPaginas(() =>
      supabase.from(tipo).select("id, nome").order("nome").order("id")
    );
    if (versao !== versaoListaPessoas) return;

    limparSelect(selectPessoa, pessoas.length ? "Selecione um nome" : "Nenhum cadastro encontrado");
    pessoas.forEach(({ id, nome }) => selectPessoa.add(new Option(nome || "Sem nome", id)));
    selectPessoa.disabled = pessoas.length === 0;
  } catch (error) {
    if (versao !== versaoListaPessoas) return;
    console.error(error);
    limparSelect(selectPessoa, "Erro ao carregar nomes");
    mostrarMensagem("Não foi possível carregar os nomes. Troque o tipo de relatório para tentar novamente.", false);
  } finally {
    atualizarBotaoGerar();
  }
});

form.addEventListener("input", () => {
  versaoFiltros++;
  esconderRelatorio();
});

selectEmpresa.addEventListener("change", async () => {
  esconderRelatorio();
  await carregarAlunosEmpresaNaChecklist(selectEmpresa.value);
});

radiosModoEmpresa.forEach((radio) => {
  radio.addEventListener("change", () => {
    atualizarVisibilidadeSelecaoAlunosEmpresa();
  });
});

btnImprimir.addEventListener("click", () => {
  window.print();
});

async function consultarAulas({ tipo, pessoaId, inicio, fim }) {
  return consultarTodasPaginas(() => {
    const matricula = tipo === "aluno" ? "matricula:matricula_id!inner" : "matricula:matricula_id";
    const consulta = supabase
      .from("aula")
      .select(`
        id, status, data_aula, justificativa, aula_gravada, aula_original_id,
        matricula_id, grupo_aula_id,
        professorAula:professor_id ( nome ),
        ${matricula} (
          id, aluno_id, empresa_cnpj,
          aluno:aluno_id ( id, nome, empresa_cnpj ),
          materia:materia_id ( nome ),
          modulo:modulo_id ( nome ),
          professor:professor_id ( nome )
        )
      `)
      .gte("data_aula", inicio)
      .lte("data_aula", fim)
      .order("data_aula")
      .order("id");

    if (tipo === "professor") return consulta.eq("professor_id", pessoaId);
    if (tipo === "aluno") return consulta.eq("matricula.aluno_id", pessoaId);
    return consulta;
  });
}

async function mapearAulasOriginais(aulas) {
  const mapa = Object.fromEntries(aulas.map((aula) => [aula.id, aula]));
  const ids = [...new Set(aulas.filter((aula) => statusEhReposicao(aula.status))
    .map((aula) => aula.aula_original_id)
    .filter((id) => id && !mapa[id]))];

  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from("aula")
      .select("id, data_aula")
      .in("id", ids.slice(i, i + 100));
    if (error) throw error;

    data.forEach((aula) => { mapa[aula.id] = aula; });
  }
  return mapa;
}

function montarFrequencia(filtrados, mapaAulasPorId, tipo) {
  const grupos = {};

  filtrados.forEach((aula) => {
    const alunoId = aula?.matricula?.aluno?.id;
    const matriculaId = aula?.matricula?.id || aula?.matricula_id;

    if (!alunoId || !matriculaId) return;

    const chaveGrupo = `${alunoId}-${matriculaId}`;

    if (!grupos[chaveGrupo]) {
      grupos[chaveGrupo] = {
        alunoId,
        matriculaId,
        nome: aula.matricula.aluno.nome,
        professor: aula.matricula.professor?.nome || "-",
        curso: aula.matricula.materia?.nome || "-",
        modulo: aula.matricula.modulo?.nome || "-",
        aulasPrevistas: 0,
        presencasHorarioRegular: 0,
        faltasAluno: 0,
        canceladasEscola: 0,
        reposicoesRealizadas: 0,
        aulasGravadasTotal: 0,
        aulasGravadasPorAusencia: 0,
        ocorrencias: []
      };
    }

    const grupo = grupos[chaveGrupo];
    const status = normalizarStatus(aula.status);

    grupo.aulasPrevistas++;

    if (status === "Presente") {
      grupo.presencasHorarioRegular++;
    }

    if (status === "Ausente") {
      grupo.faltasAluno++;
    }

    if (status === "Cancelada") {
      grupo.canceladasEscola++;
    }

    if (statusEhReposicao(status)) {
      grupo.reposicoesRealizadas++;
    }

    if (aulaFoiGravada(aula)) {
      grupo.aulasGravadasTotal++;
    }

    if (status === "Ausente" && aulaFoiGravada(aula)) {
      grupo.aulasGravadasPorAusencia++;
    }

    const ocorrencia = montarLinhaOcorrencia(aula, mapaAulasPorId);
    const professorAula = aula.professorAula?.nome;
    const detalhes = [ocorrencia];
    if (tipo === "aluno") {
      if (professorAula) detalhes.push(`Professor(a): ${professorAula}`);
      if (aulaFoiGravada(aula)) detalhes.push("Gravada");
    }
    grupo.ocorrencias.push(detalhes.join(" · "));
  });

  const lista = Object.values(grupos).sort((a, b) => {
    const nomeComparacao = a.nome.localeCompare(b.nome, "pt-BR");
    if (nomeComparacao !== 0) return nomeComparacao;

    return a.curso.localeCompare(b.curso, "pt-BR");
  });

  const observacoes = `
    <p>
      * Presenças no horário regular são as aulas em que o aluno compareceu no dia e horário programados.
      Presenças consideradas na frequência incluem as presenças no horário regular, as reposições realizadas e as aulas canceladas pela escola, pois estas não devem prejudicar a frequência do aluno.
    </p>
    <p>
      * Aulas gravadas por ausência do aluno indicam aulas em que o aluno faltou, mas recebeu acesso à gravação disponibilizada pela escola.
    </p>
  `;

  const blocosAlunos = lista
    .map((aluno) => {
      const presencasConsideradasNaFrequencia =
        aluno.presencasHorarioRegular +
        aluno.reposicoesRealizadas +
        aluno.canceladasEscola;

      const porcentagem =
        aluno.aulasPrevistas > 0
          ? ((presencasConsideradasNaFrequencia / aluno.aulasPrevistas) * 100)
              .toFixed(1)
              .replace(".", ",")
          : "0,0";

      return `
        <section class="bloco-aluno-documento">
          <div class="titulo-aluno-documento">
            <strong>Aluno(a): ${escapeHtml(aluno.nome)}</strong>
          </div>

          <div class="grade-info-aluno-documento">
            <p><strong>Curso:</strong> ${escapeHtml(aluno.curso)}</p>
            <p><strong>${tipo === "aluno" ? "Professor(a) da matrícula" : "Professor(a)"}:</strong> ${escapeHtml(aluno.professor)}</p>
            <p><strong>Módulo atual:</strong> ${escapeHtml(aluno.modulo)}</p>
            <p><strong>Total de aulas:</strong> ${aluno.aulasPrevistas}</p>

            <p><strong>Presenças no horário regular:</strong> ${aluno.presencasHorarioRegular}</p>
            <p><strong>Faltas do aluno:</strong> ${aluno.faltasAluno}</p>
            <p><strong>Aulas canceladas pela escola:</strong> ${aluno.canceladasEscola}</p>
            <p><strong>Reposições realizadas:</strong> ${aluno.reposicoesRealizadas}</p>

            <p><strong>Total de aulas gravadas:</strong> ${aluno.aulasGravadasTotal}</p>
            <p><strong>Aulas gravadas por ausência do aluno:</strong> ${aluno.aulasGravadasPorAusencia}</p>

            <p><strong>Presenças consideradas na frequência:</strong> ${presencasConsideradasNaFrequencia}</p>
            <p><strong>Porcentagem de frequência:</strong> ${porcentagem}%</p>
          </div>

          <div class="ocorrencias-documento">
            ${aluno.ocorrencias
              .map((item) => `<p>${escapeHtml(item)}</p>`)
              .join("")}
          </div>
        </section>
      `;
    })
    .join("");

  return { blocos: blocosAlunos, observacoes };
}

function montarDemonstrativoProfessor(aulas, mapaAulasPorId) {
  const sessoes = new Map();
  const alunos = new Set();

  for (const aula of aulas) {
    const chave = aula.grupo_aula_id
      ? `${aula.data_aula}-grupo-${aula.grupo_aula_id}`
      : aula.id;
    if (!sessoes.has(chave)) sessoes.set(chave, []);
    sessoes.get(chave).push(aula);

    const alunoId = aula.matricula?.aluno_id;
    if (alunoId) alunos.add(alunoId);
  }

  const blocos = [...sessoes.values()].map((registros) => {
    const aula = registros[0];
    const participantes = registros.map((registro) => {
      const nome = registro.matricula?.aluno?.nome || "Aluno não identificado";
      const curso = registro.matricula?.materia?.nome;
      const detalhes = [
        nome,
        curso,
        montarLinhaOcorrencia(registro, mapaAulasPorId),
        aulaFoiGravada(registro) ? "Gravada" : ""
      ].filter(Boolean).join(" · ");
      return `<p>${escapeHtml(detalhes)}</p>`;
    }).join("");

    return `
      <section class="bloco-aluno-documento">
        <div class="titulo-aluno-documento">
          <strong>${formatarDataBR(aula.data_aula)}${aula.grupo_aula_id ? " · Aula coletiva" : ""}</strong>
        </div>
        <div class="ocorrencias-documento">${participantes}</div>
      </section>
    `;
  }).join("");

  const observacoes = "<p>Os registros incluem cancelamentos e trancamentos. Uma aula coletiva com o mesmo identificador de grupo na mesma data é contada uma vez.</p>";
  const resumo = `<p><strong>Aulas registradas:</strong> ${sessoes.size}</p>
    <p><strong>Alunos com registros:</strong> ${alunos.size}</p>`;

  return { blocos, observacoes, resumo };
}

function renderizarDocumento({ tipo, nome, inicio, fim, observacaoDigitada, declaracao, blocos, observacoes, resumo = "" }) {
  const titulos = {
    empresa: "RELATÓRIO DE FREQUÊNCIA",
    aluno: "RELATÓRIO DE FREQUÊNCIA DO ALUNO",
    professor: "RELATÓRIO DE AULAS POR PROFESSOR"
  };
  const rotulos = { empresa: "Empresa", aluno: "Aluno(a)", professor: "Professor(a)" };

  documentoRelatorio.innerHTML = `
    <section class="pagina-documento pagina-quebra">
      <div class="cabecalho-documento">
        <div class="cabecalho-documento-linha">
          <img src="images/logo.png" alt="Beehive" class="logo-documento" />
          <div class="dados-escola-documento">
            <h2>Beehive Idiomas – Inglês e Espanhol</h2>
            <p>Rua Felício Geronazzo, 252A - Ponte Grande - Guarulhos</p>
            <p>CEP: 07033-040</p>
            <p>Tel. (11) 95617-7084 – contato.beehiveidiomas@gmail.com</p>
            <p>CNPJ: 50.715.902/0001-82</p>
          </div>
        </div>

        <div class="titulo-documento-wrap">
          <h1>${titulos[tipo]}</h1>
        </div>

        <p class="texto-declaracao-documento">
          ${escapeHtml(declaracao)}
        </p>

        <div class="texto-observacao-documento">
          ${
            observacaoDigitada
              ? `<p><strong>Observação complementar:</strong> ${escapeHtml(observacaoDigitada)}</p>`
              : ""
          }
          ${observacoes}
        </div>

        <div class="resumo-geral-documento">
          <p><strong>${rotulos[tipo]}:</strong> ${escapeHtml(nome)}</p>
          <p><strong>Período:</strong> de ${formatarDataBR(inicio)} até ${formatarDataBR(fim)}</p>
          ${resumo}
        </div>
      </div>

      <div class="lista-alunos-documento">
        ${blocos}
      </div>

      <div class="rodape-documento">
        <p>${formatarDataExtensa()}</p>
        <div class="assinatura-documento">
          <div class="linha-assinatura"></div>
          <p>Gretha Mayer Camargo – Diretora Pedagógica</p>
        </div>
      </div>
    </section>
  `;

  areaRelatorio.style.display = "block";
  mostrarMensagem("Documento gerado com sucesso.");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (gerando) return;

  esconderRelatorio();

  const tipo = tipoRelatorio.value;
  const select = tipo === "empresa" ? selectEmpresa : selectPessoa;
  const nome = select.selectedOptions[0]?.text;
  const pessoaId = select.value;
  const inicio = inicioInput.value;
  const fim = fimInput.value;
  const declaracao = textoDeclaracao.value;
  const observacaoDigitada = observacaoComplementar.value.trim();
  const versao = versaoFiltros;

  if (!pessoaId || !inicio || !fim) {
    mostrarMensagem("Preencha os filtros do relatório.", false);
    return;
  }

  if (inicio > fim) {
    mostrarMensagem("A data inicial não pode ser maior que a data final.", false);
    return;
  }

  const selecionarAlunos = tipo === "empresa" && obterModoAlunosEmpresa() === "selecionados";
  const idsSelecionados = new Set(obterIdsAlunosSelecionadosEmpresa());
  if (selecionarAlunos && !idsSelecionados.size) {
    mostrarMensagem("Selecione pelo menos um aluno da empresa.", false);
    return;
  }

  gerando = true;
  atualizarBotaoGerar();
  mostrarMensagem("Gerando documento...");

  try {
    const aulas = await consultarAulas({ tipo, pessoaId, inicio, fim });
    if (versao !== versaoFiltros) return;

    const filtrados = tipo === "empresa"
      ? aulas.filter((aula) => obterCnpjEmpresaDaAula(aula) === pessoaId
          && (!selecionarAlunos || idsSelecionados.has(Number(aula.matricula?.aluno?.id))))
      : aulas;

    if (!filtrados.length) {
      mostrarMensagem("Nenhum registro encontrado com os filtros informados.", false);
      return;
    }

    const mapaAulasPorId = await mapearAulasOriginais(filtrados);
    if (versao !== versaoFiltros) return;

    const conteudo = tipo === "professor"
      ? montarDemonstrativoProfessor(filtrados, mapaAulasPorId)
      : montarFrequencia(filtrados, mapaAulasPorId, tipo);

    renderizarDocumento({ tipo, nome, inicio, fim, declaracao, observacaoDigitada, ...conteudo });
  } catch (error) {
    console.error(error);
    if (versao === versaoFiltros) mostrarMensagem("Não foi possível gerar o relatório. Tente novamente.", false);
  } finally {
    gerando = false;
    atualizarBotaoGerar();
  }
});

await carregarEmpresas();
atualizarTextoModelo();
atualizarVisibilidadeSelecaoAlunosEmpresa();
