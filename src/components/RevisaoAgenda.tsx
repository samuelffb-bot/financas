'use client';

import { useState, useEffect, useTransition } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { importarAulas, ignorarEvento, restaurarEvento, type Resultado } from '@/app/acoes';
import { campo, botao } from '@/components/ui';
import { formatarDataCurta } from '@/lib/datas';
import { formatarDinheiro, formatarTempo, lerHoras, plural } from '@/lib/dinheiro';
import type { LinhaRevisao } from '@/lib/agenda';

const INICIAL: Resultado = {};

/** O que voce mexeu numa linha. O resto vem da sugestao do servidor. */
interface Edicao {
  marcada?: boolean;
  aluno?: string;      // id, 'novo' ou ''
  nomeNovo?: string;
  horas?: string;
  valor?: string;      // presente = digitado a mao, e a sugestao para de mexer nele
}

const horasDe = (min: number | null) => (min === null ? '' : String(min / 60).replace('.', ','));

function Enviar({ n, falta }: { n: number; falta: number }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || n === 0 || falta > 0} className={botao}>
      {pending ? 'Importando' : `Importar ${n} ${plural(n, 'aula', 'aulas')}`}
    </button>
  );
}

/**
 * Revisao das aulas da agenda antes de gravar.
 *
 * As edicoes ficam num mapa por ID DO EVENTO, e nao num estado copiado das
 * linhas: ignorar um evento recarrega a lista do servidor, e o que ja foi
 * ajustado nas outras linhas tem que sobreviver a isso.
 */
export function RevisaoAgenda({
  linhas,
  alunos,
  valorHora,
}: {
  linhas: LinhaRevisao[];
  alunos: { id: number; nome: string }[];
  valorHora: Record<number, number>;
}) {
  const [estado, acao] = useFormState(importarAulas, INICIAL);
  const [edicoes, setEdicoes] = useState<Record<string, Edicao>>({});
  const [ocupado, iniciar] = useTransition();

  // Importou: as linhas gravadas voltam do servidor como "importada", e o
  // que foi editado nelas nao serve mais.
  useEffect(() => {
    if (estado.ok) setEdicoes({});
  }, [estado]);

  const editar = (id: string, e: Edicao) =>
    setEdicoes((atual) => ({ ...atual, [id]: { ...atual[id], ...e } }));

  const novas = linhas.filter((l) => l.situacao === 'nova');
  const outras = linhas.filter((l) => l.situacao !== 'nova');

  // A linha como ela esta na tela: sugestao do servidor + o que voce mexeu.
  const vista = novas.map((l) => {
    const e = edicoes[l.id] ?? {};
    const aluno = e.aluno ?? (l.alunoId !== null ? String(l.alunoId) : '');
    const horas = e.horas ?? horasDe(l.minutos);
    const min = lerHoras(horas);
    const porHora = aluno && aluno !== 'novo' ? valorHora[Number(aluno)] : undefined;
    const sugerido = porHora !== undefined && min !== null
      ? formatarDinheiro(Math.round((porHora * min) / 60), false)
      : '';
    return {
      l,
      marcada: e.marcada ?? true,
      aluno,
      nomeNovo: e.nomeNovo ?? l.nomeSugerido,
      horas,
      valor: e.valor ?? sugerido,
    };
  });

  const marcadas = vista.filter((v) => v.marcada);
  const falta = marcadas.filter((v) =>
    !v.aluno || (v.aluno === 'novo' && !v.nomeNovo.trim()) || !v.valor.trim() || lerHoras(v.horas) === null,
  ).length;

  const payload = JSON.stringify(marcadas.map((v) => ({
    evento: v.l.id, titulo: v.l.titulo, data: v.l.data, hora: v.l.hora,
    aluno: v.aluno, nomeNovo: v.nomeNovo, horas: v.horas, valor: v.valor,
  })));

  const porId = new Map(alunos.map((a) => [a.id, a.nome]));
  const ordenados = [...alunos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  return (
    <div className="space-y-4">
      {novas.length === 0 ? (
        <p className="py-6 text-center text-sm text-suave">
          Nenhuma aula nova na agenda neste mês.
        </p>
      ) : (
        <form action={acao} className="space-y-3">
          <input type="hidden" name="linhas" value={payload} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b border-borda text-left text-xs text-suave">
                  <th className="w-8 pb-2" />
                  <th className="pb-2 font-medium">Dia</th>
                  <th className="pb-2 font-medium">Na agenda</th>
                  <th className="pb-2 font-medium">Aluno</th>
                  <th className="w-20 pb-2 font-medium">Horas</th>
                  <th className="w-28 pb-2 font-medium">Valor</th>
                  <th className="w-16 pb-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {vista.map((v) => {
                  const semAluno = v.marcada && !v.aluno;
                  return (
                    <tr key={v.l.id} className={v.marcada ? '' : 'text-suave opacity-60'}>
                      <td className="py-1.5">
                        <input
                          type="checkbox" checked={v.marcada} aria-label="Importar esta aula"
                          onChange={(e) => editar(v.l.id, { marcada: e.target.checked })}
                        />
                      </td>
                      <td className="py-1.5 pr-2 tabular text-xs text-suave">
                        {formatarDataCurta(v.l.data)}
                        {v.l.hora && <span className="block">{v.l.hora}</span>}
                      </td>
                      <td className="max-w-[12rem] truncate py-1.5 pr-2" title={v.l.titulo}>
                        {v.l.nomeSugerido}
                      </td>
                      <td className="py-1.5 pr-2">
                        <select
                          value={v.aluno} aria-label="Aluno"
                          onChange={(e) => editar(v.l.id, { aluno: e.target.value })}
                          className={`${campo} ${semAluno ? 'border-vermelho' : ''}`}
                        >
                          <option value="">Escolha o aluno</option>
                          <option value="novo">Aluno novo</option>
                          {ordenados.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                        </select>
                        {v.aluno === 'novo' && (
                          <input
                            value={v.nomeNovo} aria-label="Nome do aluno novo"
                            onChange={(e) => editar(v.l.id, { nomeNovo: e.target.value })}
                            className={`${campo} mt-1`} autoComplete="off"
                          />
                        )}
                        {v.l.origem === 'nome' && v.aluno === String(v.l.alunoId) && (
                          <p className="mt-0.5 text-[11px] text-suave">pelo nome, confira</p>
                        )}
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          value={v.horas} inputMode="decimal" aria-label="Horas"
                          onChange={(e) => editar(v.l.id, { horas: e.target.value })}
                          className={campo} autoComplete="off"
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          value={v.valor} inputMode="decimal" placeholder="0,00" aria-label="Valor"
                          onChange={(e) => editar(v.l.id, { valor: e.target.value })}
                          className={`${campo} ${v.marcada && !v.valor.trim() ? 'border-vermelho' : ''}`}
                          autoComplete="off"
                        />
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button" disabled={ocupado}
                          onClick={() => iniciar(() => ignorarEvento(v.l.id))}
                          className="rounded px-2 py-1 text-xs text-suave hover:bg-borda hover:text-texto"
                          title="Não foi aula: some da lista"
                        >
                          Ignorar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Enviar n={marcadas.length} falta={falta} />
            {falta > 0 && (
              <p className="text-sm text-amarelo">
                {falta} {plural(falta, 'aula marcada precisa', 'aulas marcadas precisam')} de aluno, horas e valor.
              </p>
            )}
            {(estado.erro || estado.ok) && (
              <p className={`text-sm ${estado.erro ? 'text-vermelho' : 'text-verde'}`}>
                {estado.erro ?? estado.ok}
              </p>
            )}
          </div>
          <p className="text-xs text-suave">
            O aluno escolhido fica lembrado para o nome da agenda: da próxima vez ele já vem preenchido.
            O valor sugerido é o valor por hora da última aula do aluno.
          </p>
        </form>
      )}

      {outras.length > 0 && (
        <details className="border-t border-borda pt-3">
          <summary className="cursor-pointer text-sm text-suave">
            {outras.length} {plural(outras.length, 'evento já resolvido', 'eventos já resolvidos')}
          </summary>
          <ul className="mt-2 divide-y divide-borda">
            {outras.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-1.5 text-sm text-suave">
                <span className="w-11 shrink-0 tabular text-xs">{formatarDataCurta(l.data)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {l.nomeSugerido}
                  {l.alunoId !== null && porId.get(l.alunoId) !== l.nomeSugerido && (
                    <span> · {porId.get(l.alunoId)}</span>
                  )}
                  {l.minutos !== null && <span> · {formatarTempo(l.minutos)}</span>}
                </span>
                <span className="shrink-0 text-xs">
                  {l.situacao === 'importada' && 'importada'}
                  {l.situacao === 'lancada' && 'já lançada'}
                  {l.situacao === 'ignorada' && 'ignorada'}
                </span>
                {l.situacao === 'ignorada' && (
                  <button
                    type="button" disabled={ocupado}
                    onClick={() => iniciar(() => restaurarEvento(l.id))}
                    className="rounded px-2 py-1 text-xs hover:bg-borda hover:text-texto"
                  >
                    Voltar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
