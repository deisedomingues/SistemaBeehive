import { supabase } from "./supabase.js";
import { dataAgenda, diaAgenda } from "./aulas-professor.js?v=1";

const hora = v => String(v || "").slice(0, 5);
const br = v => String(v || "").split("-").reverse().join("/");
const minutos = v => { const [h,m] = hora(v).split(":").map(Number); return h*60+m; };
const falta = r => r.tipo === "Falta";
const duracao = r => r.aula_hora_inicio && r.aula_hora_fim ? minutos(r.aula_hora_fim)-minutos(r.aula_hora_inicio) : null;
export function resumirOcorrencias(rows) {
  const faltas = rows.filter(falta), vinculadas = faltas.filter(r => r.aula_chave);
  return {
    total: rows.length, faltas: faltas.length, dias: new Set(faltas.map(r => r.data_ocorrencia)).size,
    aulas: vinculadas.length, antigas: faltas.length-vinculadas.length,
    minutos: vinculadas.reduce((n,r)=>n+(duracao(r)||0),0),
    semDuracao: vinculadas.filter(r=>duracao(r)===null).length,
    comAtestado: faltas.filter(r=>r.atestado_medico===true).length,
    semAtestado: faltas.filter(r=>r.atestado_medico===false).length,
    atestadoDesconhecido: faltas.filter(r=>r.atestado_medico==null).length
  };
}
export function agruparHorarios(regulares, especiais, eventos) {
  const mapa = new Map();
  for (const r of regulares) {
    if (!r.hora_inicio || !r.hora_fim) continue;
    const chave = "regular:"+hora(r.hora_inicio)+"-"+hora(r.hora_fim);
    if (!mapa.has(chave)) mapa.set(chave,{chave,inicio:r.hora_inicio,fim:r.hora_fim,tipo:"Aula regular",nomes:new Set(),cursos:new Set()});
    const a=mapa.get(chave);
    a.nomes.add(r.aluno?.nome || "Aluno não identificado");
    if (r.materia?.nome) a.cursos.add(r.materia.nome);
  }
  for (const r of especiais) {
    if (!r.horario?.hora_inicio) continue;
    const h=r.horario;
    const chave="especial:"+hora(h.hora_inicio)+"-"+hora(h.hora_fim);
    if (!mapa.has(chave)) mapa.set(chave,{chave,inicio:h.hora_inicio,fim:h.hora_fim,tipo:r.tipo_agendamento||"Reposição",nomes:new Set(),cursos:new Set()});
    const a=mapa.get(chave);
    a.nomes.add(r.aluno?.nome||"Aluno não identificado");
    if (r.matricula?.materia?.nome) a.cursos.add(r.matricula.materia.nome);
  }
  for (const r of eventos) {
    if (!r.hora_evento) continue;
    const chave="evento:"+r.id;
    mapa.set(chave,{chave,inicio:r.hora_evento,fim:null,tipo:r.tipo_evento||"Evento",nomes:new Set([r.titulo||"Evento"]),cursos:new Set()});
  }
  return [...mapa.values()].sort((a,b)=>a.inicio.localeCompare(b.inicio)).map(a=>({
    ...a, nomes:[...a.nomes].join(", "), cursos:[...a.cursos].join(", "),
    tipo:a.tipo==="Aula regular" && a.nomes.size>1?"Aula coletiva":a.tipo
  }));
}

async function todasPaginas(consulta) {
  const resultado=[];
  for(let inicio=0;;inicio+=500) {
    const {data,error}=await consulta().range(inicio,inicio+499);
    if(error) throw error;
    resultado.push(...(data||[]));
    if(!data || data.length<500) return resultado;
  }
}

async function buscarHorarios(professorId,data) {
  const [regulares,especiais,eventos]=await Promise.all([
    todasPaginas(()=>supabase.from("aluno_horario_aula")
      .select("id,hora_inicio,hora_fim,ativo,criado_em,atualizado_em,aluno:aluno_id(nome),materia:materia_id(nome),matricula:matricula_id(data_inicio,data_fim,ativa)")
      .eq("professor_id",professorId).eq("dia_semana",diaAgenda(data)).order("id")),
    todasPaginas(()=>supabase.from("reposicao_agendada")
      .select("id,tipo_agendamento,aluno:aluno_id(nome),matricula:matricula_id(materia:materia_id(nome)),horario:horario_reposicao_id!inner(data,hora_inicio,hora_fim,professor_id)")
      .eq("cancelado",false).in("status_agendamento",["Agendado","Confirmada","Realizada","Expirada"])
      .eq("horario.professor_id",professorId).eq("horario.data",data).order("id")),
    todasPaginas(()=>supabase.from("evento")
      .select("id,titulo,tipo_evento,hora_evento")
      .eq("ativo",true).eq("data_evento",data)
      .or(`professor_id.eq.${professorId},professor_responsavel_id.eq.${professorId}`).order("id"))
  ]);
  const hoje=dataAgenda();
  return agruparHorarios(regulares.filter(r=>{
    const m=r.matricula;
    if (!m || (m.data_inicio && m.data_inicio>data) || (m.data_fim && m.data_fim<data)) return false;
    if(data>=hoje) return r.ativo && m.ativa;
    // Horário desativado depois da data pode ser relevante para o histórico.
    return (r.ativo || (r.atualizado_em && r.atualizado_em.slice(0,10)>=data)) &&
      (!r.criado_em || r.criado_em.slice(0,10)<=data);
  }),especiais,eventos);
}

const el=id=>document.getElementById(id);
function novo(tag,txt,classe) {
  const n=document.createElement(tag);
  if (txt!==undefined) n.textContent=txt;
  if (classe) n.className=classe;
  return n;
}
function mesAtual(data=dataAgenda()) {
  const [ano,mes]=data.split("-").map(Number);
  const fim=new Date(Date.UTC(ano,mes,0)).toISOString().slice(0,10);
  return [data.slice(0,7)+"-01",fim];
}

export async function iniciarOcorrenciasProfessor(professorId) {
  const form=el("formOcorrenciaProfessor"), data=el("ocorrenciaData"), tipo=el("ocorrenciaTipo"),
    gravidade=el("ocorrenciaGravidade"), motivo=el("ocorrenciaMotivo"), providencia=el("ocorrenciaProvidencia"),
    descricao=el("ocorrenciaDescricao"), atestado=el("ocAtestado"), campos=el("ocCamposFalta"),
    selecao=el("ocSelecaoAulas"), horarios=el("ocListaHorarios"), aviso=el("ocAvisoAgenda"),
    salvar=el("btnSalvarOcorrencia"), lista=el("listaOcorrenciasProfessor"),
    fi=el("ocFiltroInicio"), ff=el("ocFiltroFim"), ft=el("ocFiltroTipo"), fg=el("ocFiltroGravidade"),
    indicadores=el("ocIndicadores"), nota=el("ocNotaIndicadores"), expandir=el("btnExpandirOcorrenciasProfessor"),
    todas=el("ocSelecionarTodas");
  if(!form) return;
  let rows=[], opcoes=[], editando=null, expandido=false, consultaAgenda=0, consultaLista=0, pronto=false, salvando=false;
  const feedback=novo("p","","ocorrencias-nota");
  feedback.setAttribute("role","status");
  form.before(feedback);
  function mensagem(t,erro=false){feedback.textContent=t;feedback.style.color=erro?"#b71c1c":"#1b5e20";}
  const [inicio,fim]=mesAtual(); fi.value=inicio; ff.value=fim;
  function adicionarOpcoes(select,valores) {
    const existentes=new Set([...select.options].map(o=>o.value));
    for(const v of valores) if(v && !existentes.has(v)){const o=novo("option",v);o.value=v;select.append(o);existentes.add(v);}
  }
  adicionarOpcoes(ft,[...tipo.options].map(o=>o.value));
  adicionarOpcoes(fg,[...gravidade.options].map(o=>o.value));
  function render() {
    const filtradas=rows.filter(r=>(!ft.value||r.tipo===ft.value)&&(!fg.value||r.gravidade===fg.value));
    const r=resumirOcorrencias(filtradas);
    indicadores.replaceChildren();
    for(const [rotulo,valor] of [["Ocorrências",r.total],["Ocorrências de falta",r.faltas],["Dias com faltas",r.dias],["Aulas faltadas identificadas",r.aulas],["Tempo identificado",Math.floor(r.minutos/60)+"h "+String(r.minutos%60).padStart(2,"0")+"min"],["Faltas com atestado",r.comAtestado],["Faltas sem atestado",r.semAtestado]]) {
      const card=novo("div");card.append(novo("small",rotulo),novo("strong",String(valor)));indicadores.append(card);
    }
    nota.textContent=[r.antigas?`${r.antigas} falta(s) antiga(s) sem aula vinculada; incluídas nas ocorrências e dias, não nas aulas ou minutos.`:"",r.semDuracao?`${r.semDuracao} aula(s) sem duração cadastrada, excluídas dos minutos.`:"",r.atestadoDesconhecido?`${r.atestadoDesconhecido} falta(s) sem informação de atestado.`:""].filter(Boolean).join(" ");
    const porDia=el("ocFaltasPorDia");porDia.replaceChildren();
    const quantidades=new Map();
    for(const o of filtradas.filter(falta)){
      const q=quantidades.get(o.data_ocorrencia)||{aulas:0,antigas:0};
      if(o.aula_chave)q.aulas++;else q.antigas++;
      quantidades.set(o.data_ocorrencia,q);
    }
    if(quantidades.size){
      const detalhes=novo("details");detalhes.append(novo("summary","Faltas por dia ("+quantidades.size+" dias)"));
      for(const [dia,q] of [...quantidades].sort((a,b)=>b[0].localeCompare(a[0]))){
        const linha=novo("div",undefined,"ocorrencias-linha");
        linha.append(novo("strong",br(dia)),novo("span",q.aulas+" aula(s) faltada(s)"+(q.antigas?" · "+q.antigas+" falta(s) antiga(s)":"")));detalhes.append(linha);
      }
      porDia.append(detalhes);
    }
    lista.replaceChildren();
    if(!filtradas.length) lista.append(novo("p","Nenhuma ocorrência no período selecionado."));
    const exibidas=expandido?filtradas:filtradas.slice(0,3);
    for(const o of exibidas) {
      const card=novo("article",undefined,"ocorrencia-item");
      const cab=novo("div",undefined,"ocorrencias-linha");
      cab.append(novo("strong",br(o.data_ocorrencia)+" — "+o.tipo),novo("span",o.gravidade));card.append(cab);
      if(falta(o)) {
        card.append(novo("p",o.aula_chave?`${hora(o.aula_hora_inicio)}${o.aula_hora_fim?" – "+hora(o.aula_hora_fim):""} · ${o.aula_tipo} · ${o.aula_alunos}`:"Registro antigo — aula não identificada."));
        card.append(novo("p","Atestado médico: "+(o.atestado_medico===true?"Sim":o.atestado_medico===false?"Não":"Não informado")));
      }
      for(const [rotulo,v] of [["Motivo",o.motivo],["Providência",o.providencia],["Descrição",o.descricao]]) if(v) card.append(novo("p",rotulo+": "+v));
      const acoes=novo("div",undefined,"ocorrencias-acoes");
      const editar=novo("button","Editar","btn-secundario");editar.type="button";editar.onclick=()=>abrir(o);
      const excluir=novo("button","Excluir","btn-secundario");excluir.type="button";excluir.onclick=()=>remover(o,excluir);
      acoes.append(editar,excluir);card.append(acoes);lista.append(card);
    }
    el("boxExpandirOcorrenciasProfessor").style.display=filtradas.length>3?"block":"none";
    expandir.textContent=expandido?"Ver menos ocorrências":"Ver mais ocorrências";
  }
  async function carregar() {
    const n=++consultaLista;
    rows=[];el("ocFaltasPorDia").replaceChildren();
    if(!fi.value||!ff.value||fi.value>ff.value){rows=[];indicadores.replaceChildren();nota.textContent="Informe um período válido.";lista.textContent="Informe um período válido.";el("boxExpandirOcorrenciasProfessor").style.display="none";return;}
    lista.textContent="Carregando ocorrências...";indicadores.replaceChildren();nota.textContent="";
    try {
      const resultado=await todasPaginas(()=>supabase.from("professor_ocorrencia").select("*").eq("professor_id",professorId).gte("data_ocorrencia",fi.value).lte("data_ocorrencia",ff.value).order("data_ocorrencia",{ascending:false}).order("id",{ascending:false}));
      if(n!==consultaLista)return;
      rows=resultado; adicionarOpcoes(ft,rows.map(r=>r.tipo));adicionarOpcoes(fg,rows.map(r=>r.gravidade));expandido=false;render();
    } catch(e){if(n!==consultaLista)return;console.error(e);rows=[];lista.textContent="Não foi possível carregar as ocorrências.";nota.textContent="Erro ao consultar o período.";}
  }
  function marcadas(){return [...horarios.querySelectorAll("input:checked")].map(c=>opcoes[Number(c.value)]).filter(Boolean);}
  function atualizarSelecao(){
    const m=marcadas(),tempo=m.reduce((s,a)=>s+(a.fim?minutos(a.fim)-minutos(a.inicio):0),0);
    el("ocTotalSelecionadas").textContent=`${m.length} ocorrência(s) de falta · ${tempo} min identificados`+(m.some(a=>!a.fim)?" · evento sem duração cadastrada":"");
    const livres=[...horarios.querySelectorAll("input:not(:disabled)")];
    todas.disabled=!pronto||!livres.length;todas.textContent=livres.length&&livres.every(c=>c.checked)?"Desmarcar todas":"Selecionar todas";
  }
  async function atualizarForm(){
    const n=++consultaAgenda;
    const isFalta=tipo.value==="Falta";
    campos.hidden=!isFalta;el("ocRotuloMotivo").textContent=isFalta?"Motivo da falta":"Motivo";
    atestado.required=isFalta && (!editando||!!editando.aula_chave);
    selecao.hidden=!isFalta||!!editando;
    horarios.replaceChildren();opcoes=[];pronto=false;aviso.textContent="";atualizarSelecao();
    if(!isFalta||editando||!data.value)return;
    if(data.value>dataAgenda()){aviso.textContent="Selecione a data de hoje ou uma data anterior para registrar a falta.";return;}
    aviso.textContent="Carregando horários...";
    try {
      const dia=data.value;
      const [agenda,existentes]=await Promise.all([buscarHorarios(professorId,dia),todasPaginas(()=>supabase.from("professor_ocorrencia").select("aula_chave").eq("professor_id",professorId).eq("data_ocorrencia",dia).not("aula_chave","is",null).order("id"))]);
      if(n!==consultaAgenda)return;
      const chaves=new Set(existentes.map(r=>r.aula_chave));
      opcoes=agenda;pronto=true;
      aviso.textContent=agenda.length
        ? "Confira os horários e marque somente as aulas em que houve falta."+(dia<dataAgenda()?" Horários históricos são baseados no cadastro disponível; confirme se correspondem à data.":"")
        : "Nenhum horário encontrado para esta data.";
      agenda.forEach((a,i)=>{
        const label=novo("label",undefined,"ocorrencias-horario"), c=novo("input");c.type="checkbox";c.value=i;c.disabled=chaves.has(a.chave);
        const texto=novo("span",hora(a.inicio)+(a.fim?" – "+hora(a.fim):"")+" · "+a.tipo+" · "+a.nomes+(a.cursos?" · "+a.cursos:"")+(c.disabled?" (falta já registrada)":""));
        label.append(c,texto);horarios.append(label);
      });
      atualizarSelecao();
    }catch(e){if(n!==consultaAgenda)return;console.error(e);aviso.textContent="Não foi possível consultar as aulas. Altere a data ou tente novamente.";pronto=false;}
  }
  function abrir(o=null) {
    if(salvando)return;
    editando=o;form.reset();form.style.display="block";
    data.disabled=tipo.disabled=!!o;data.value=o?.data_ocorrencia||dataAgenda();
    if(o){adicionarOpcoes(tipo,[o.tipo]);adicionarOpcoes(gravidade,[o.gravidade]);tipo.value=o.tipo;gravidade.value=o.gravidade;motivo.value=o.motivo||"";providencia.value=o.providencia||"";descricao.value=o.descricao||"";atestado.value=o.atestado_medico===true?"sim":o.atestado_medico===false?"nao":"";}
    salvar.textContent=o?"Salvar alterações":"Salvar ocorrência";
    mensagem(o&&falta(o)?(o.aula_chave?"Editando a falta de "+hora(o.aula_hora_inicio)+" — "+o.aula_alunos+".":"Editando uma falta antiga sem aula vinculada."):"");
    void atualizarForm();form.scrollIntoView({behavior:"smooth",block:"center"});
  }
  function fechar(){++consultaAgenda;form.reset();form.style.display="none";data.disabled=tipo.disabled=false;editando=null;opcoes=[];}
  async function remover(o,b){
    if(!confirm("Excluir somente esta ocorrência? Nenhuma aula ou matrícula será alterada."))return;
    b.disabled=true;
    try{const {data:apagadas,error}=await supabase.from("professor_ocorrencia").delete().eq("id",o.id).eq("professor_id",professorId).select("id");if(error||apagadas?.length!==1)throw error||new Error("Não excluída");if(editando?.id===o.id)fechar();mensagem("Ocorrência excluída.");await carregar();if(form.style.display!=="none")void atualizarForm();}
    catch(e){console.error(e);mensagem("Não foi possível excluir a ocorrência.",true);b.disabled=false;}
  }
  form.addEventListener("submit",async e=>{
    e.preventDefault();if(salvando)return;
    const isFalta=tipo.value==="Falta",m=marcadas(),dia=data.value;
    if(!dia||!tipo.value||!gravidade.value||!motivo.value.trim()||!providencia.value.trim()||!descricao.value.trim()){mensagem("Preencha todos os campos da ocorrência.",true);return;}
    if(isFalta&&!editando&&(!pronto||!m.length||!atestado.value||dia>dataAgenda())){mensagem("Informe o atestado e selecione pelo menos uma aula válida.",true);return;}
    const geral={gravidade:gravidade.value,motivo:motivo.value.trim(),providencia:providencia.value.trim(),descricao:descricao.value.trim(),atestado_medico:isFalta?(atestado.value==="sim"?true:atestado.value==="nao"?false:null):null};
    salvando=true;salvar.disabled=true;salvar.textContent="Salvando...";
    try {
      if(editando){
        const {data:alteradas,error}=await supabase.from("professor_ocorrencia").update(geral).eq("id",editando.id).eq("professor_id",professorId).select("id");if(error||alteradas?.length!==1)throw error||new Error("Não alterada");
      } else {
        const base={...geral,professor_id:professorId,data_ocorrencia:dia,tipo:tipo.value};
        const payload=isFalta?m.map(a=>({...base,aula_chave:a.chave,aula_hora_inicio:a.inicio,aula_hora_fim:a.fim,aula_tipo:a.tipo,aula_alunos:a.nomes+(a.cursos?" · "+a.cursos:"")})):[base];
        // Uma única inserção em lote: cada aula vira uma linha, sem salvar parcialmente.
        const {data:inseridas,error}=await supabase.from("professor_ocorrencia").insert(payload).select("id");if(error||inseridas?.length!==payload.length)throw error||new Error("Não confirmada");
      }
      mensagem(editando?"Ocorrência atualizada.":isFalta?`${m.length} ocorrência(s) de falta registrada(s).`:"Ocorrência registrada.");
      fechar();if(dia<fi.value||dia>ff.value){[fi.value,ff.value]=mesAtual(dia);}ft.value="";fg.value="";await carregar();
    } catch(err){console.error(err);mensagem(err?.code==="23505"?"Já existe falta registrada para um dos horários. Nenhum novo registro foi salvo; confirme a seleção.":"Não foi possível salvar a ocorrência.",true);if(err?.code==="23505"&&!editando)void atualizarForm();}
    finally{salvando=false;salvar.disabled=false;salvar.textContent=editando?"Salvar alterações":"Salvar ocorrência";}
  });
  el("btnMostrarFormOcorrencia").onclick=()=>abrir();
  el("btnCancelarOcorrencia").onclick=()=>{if(!salvando)fechar();};
  data.onchange=tipo.onchange=()=>void atualizarForm();
  horarios.onchange=atualizarSelecao;
  todas.onclick=()=>{const livres=[...horarios.querySelectorAll("input:not(:disabled)")];const marcar=!livres.every(c=>c.checked);livres.forEach(c=>c.checked=marcar);atualizarSelecao();};
  fi.onchange=ff.onchange=()=>void carregar();
  ft.onchange=fg.onchange=()=>{expandido=false;render();};
  expandir.onclick=()=>{expandido=!expandido;render();};
  await carregar();
}
