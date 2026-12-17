-- Preserva ocorrências históricas sem atribuir horários ou atestados fictícios.
alter table public.professor_ocorrencia
  add column if not exists atestado_medico boolean,
  add column if not exists aula_chave text,
  add column if not exists aula_hora_inicio time,
  add column if not exists aula_hora_fim time,
  add column if not exists aula_tipo text,
  add column if not exists aula_alunos text;

alter table public.professor_ocorrencia
  add constraint professor_ocorrencia_aula_coerente check (
    (tipo = 'Falta' or (atestado_medico is null and aula_chave is null))
    and ((aula_chave is null and aula_hora_inicio is null and aula_hora_fim is null and aula_tipo is null and aula_alunos is null)
      or (tipo = 'Falta' and aula_chave is not null and aula_hora_inicio is not null
          and (aula_hora_fim is null or aula_hora_fim > aula_hora_inicio)
          and aula_tipo is not null and aula_alunos is not null and atestado_medico is not null))
  );

create unique index if not exists professor_ocorrencia_aula_unica
  on public.professor_ocorrencia (professor_id, data_ocorrencia, aula_chave)
  where aula_chave is not null;
create index if not exists professor_ocorrencia_periodo_idx
  on public.professor_ocorrencia (professor_id, data_ocorrencia desc, id desc);

-- A política restritiva é combinada com as políticas existentes por AND.
-- Preserva as políticas antigas e limita toda operação aos administradores.
create policy professor_ocorrencia_admin_restritiva on public.professor_ocorrencia
  as restrictive for all to authenticated
  using ((select private.beehive_is_admin()))
  with check ((select private.beehive_is_admin()));
