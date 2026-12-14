'use client';

import { useState, useEffect, useTransition } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import {
  pagarContaFixa, editarPagamentoContaFixa, vincularLancamento, desvincularLancamento,
  apagarLancamento, type Resultado,
} from '@/app/acoes';
import { campo, rotulo, botao, Dinheiro, Etiqueta } from '@/components/ui';
import { BotaoApagar } from '@/components/BotaoApagar';
import { formatarDinheiro } from '@/lib/dinheiro';
import { formatarDataCurta } from '@/lib/datas';
import { nomeDaForma, type Forma } from '@/lib/dominio';
import type { ContaFixaDoMes, Lancamento } from '@/lib/consultas';

const INICIAL: Resultado = {};

function Pagar({ texto = 'Pagar', pendente = 'Pagando' }: { texto?: string; pendente?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? pendente : texto}
    </button>
  );
}

const secundario =
  'rounded border border-borda px-2.5 py-1.5 text-xs text-suave hover:bg-borda hover:text-texto '
  + 'disabled:opacity-50';

/**
 * Uma conta no painel do mes.
 *
 * "Pagar" grava na hora, com o valor previsto, a data de hoje e a forma do
 * cadastro: e o caso de quase todo mes. "Ajustar" abre os tres campos para o
 * mes em que a conta veio diferente, e e nele que se marca o pagamento como
 * parcial: a conta fica em aberto pelo que falta do previsto. Errou? O
 * pagamento aparece logo abaixo, com o x para desfazer.
 */
export function LinhaContaFixa({
  conta,
  mes,
  hoje,
  formas,
}: {
  conta: ContaFixaDoMes;
  mes: string;
  hoje: string;
  formas: Forma[];
}) {
  const [estado, acao] = useFormState(pagarContaFixa, INICIAL);
  const [ajustando, setAjustando] = useState(false);
  // Com parcial ja pago, a sugestao e o que falta, e nao o previsto inteiro.
  const sugerido = conta.restanteCentavos > 0 ? conta.restanteCentavos : conta.valorCentavos;
  const [valor, setValor] = useState(formatarDinheiro(sugerido, false));
  const [data, setData] = useState(hoje);
  const [forma, setForma] = useState(conta.forma);
  const [vinculando, iniciar] = useTransition();

  useEffect(() => {
    if (estado.ok) setAjustando(false);
  }, [estado]);

  const paga = conta.quitada;
  const pagoCentavos = conta.pagoCentavos;
  const vencida = conta.vencimento < hoje;

  const [status, cor] = paga
    ? [pagoCentavos === conta.valorCentavos
        ? 'Paga'
        : `Paga. Previsto ${formatarDinheiro(conta.valorCentavos)}`, 'text-verde']
    : pagoCentavos > 0
      ? [`Parcial: pago ${formatarDinheiro(pagoCentavos)}, falta ${formatarDinheiro(conta.restanteCentavos)}`
          + (vencida ? `. Venceu em ${formatarDataCurta(conta.vencimento)}` : ''),
         vencida ? 'text-vermelho' : 'text-amarelo']
      : vencida
        ? [`Atrasada, venceu em ${formatarDataCurta(conta.vencimento)}`, 'text-vermelho']
        : conta.vencimento === hoje
          ? ['Vence hoje', 'text-amarelo']
          : [`Vence em ${formatarDataCurta(conta.vencimento)}`, 'text-suave'];

  const fixos = (
    <>
      <input type="hidden" name="contaFixaId" value={conta.id} />
      <input type="hidden" name="competencia" value={mes} />
    </>
  );

  return (
    <li className="py-3">
      <div className="flex items-center gap-2 sm:gap-3">
        <span className="w-11 shrink-0 tabular text-xs text-suave">
          dia {Number(conta.vencimento.slice(8))}
        </span>

        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm ${conta.ativa ? '' : 'text-suave'}`}>
            {conta.nome}
            {!conta.ativa && <span className="text-xs"> · arquivada</span>}
          </span>
          {/* Sem truncate: no celular o status e o que mais importa na linha. */}
          <span className={`block text-xs ${cor}`}>
            {status}
            {!paga && <span className="text-suave"> · {nomeDaForma(conta.forma)}</span>}
          </span>
        </span>

        <Dinheiro
          centavos={paga ? pagoCentavos : sugerido}
          className={`shrink-0 text-sm ${paga ? 'text-suave' : ''}`}
        />

        {!ajustando && (
          paga ? (
            <button
              type="button" onClick={() => setAjustando(true)} className={secundario}
              title="Registrar mais um pagamento desta conta no mês"
            >
              + Pagar
            </button>
          ) : (
            <form action={acao} className="flex shrink-0 gap-1">
              {fixos}
              <input type="hidden" name="valor" value={formatarDinheiro(sugerido, false)} />
              <input type="hidden" name="data" value={hoje} />
              <input type="hidden" name="forma" value={conta.forma} />
              <Pagar />
              <button type="button" onClick={() => setAjustando(true)} className={secundario}>
                Ajustar
              </button>
            </form>
          )
        )}
      </div>

      {/* ------------------------------------------- o que já foi pago no mês */}
      {conta.pagos.length > 0 && (
        <ul className="mt-1.5 space-y-1 pl-[3.25rem] sm:pl-14">
          {conta.pagos.map((p) => (
            // O que o pagamento tem entra na chave: salvar a edicao remonta a
            // linha, e os campos voltam a partir do que ficou gravado.
            <PagamentoLinha
              key={`${p.id}-${p.data}-${p.centavos}-${p.forma}-${p.parcial}`}
              pagamento={p}
              formas={formas}
            />
          ))}
        </ul>
      )}

      {/* --------------------- lançamento que parece ser esta conta, solto */}
      {!paga && conta.sugestoes.length > 0 && (
        <ul className="mt-1.5 space-y-1 pl-[3.25rem] sm:pl-14">
          {conta.sugestoes.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="text-amarelo">
                Já lançado em {formatarDataCurta(s.data)}, {formatarDinheiro(s.centavos)} no{' '}
                {nomeDaForma(s.forma)}?
              </span>
              <button
                type="button"
                disabled={vinculando}
                onClick={() => iniciar(() => vincularLancamento(s.id, conta.id, mes))}
                className={secundario}
              >
                {vinculando ? 'Vinculando' : 'É esta conta'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* -------------------------------------------------- pagar ajustando */}
      {ajustando && (
        <form
          action={acao}
          className="mt-2 grid items-end gap-2 rounded border border-borda p-3 sm:ml-14 sm:grid-cols-4 [&>*]:min-w-0"
        >
          {fixos}
          <div>
            <label className={rotulo} htmlFor={`valor-${conta.id}`}>Valor</label>
            <input
              id={`valor-${conta.id}`} name="valor" inputMode="decimal" autoComplete="off"
              className={campo} value={valor} onChange={(e) => setValor(e.target.value)}
            />
          </div>
          <div>
            <label className={rotulo} htmlFor={`data-${conta.id}`}>Pago em</label>
            <input
              id={`data-${conta.id}`} name="data" type="date"
              className={campo} value={data} onChange={(e) => setData(e.target.value)}
            />
          </div>
          <div>
            <label className={rotulo} htmlFor={`forma-${conta.id}`}>Saiu de</label>
            <select
              id={`forma-${conta.id}`} name="forma"
              className={campo} value={forma} onChange={(e) => setForma(e.target.value)}
            >
              {formas.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-suave sm:col-span-4 sm:row-start-2">
            <input type="checkbox" name="parcial" className="accent-azul" />
            Pagamento parcial. A conta continua em aberto pelo que faltar do previsto.
          </label>
          <div className="flex gap-1">
            <Pagar texto="Confirmar" />
            <button type="button" onClick={() => setAjustando(false)} className={secundario}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {estado.erro && (
        <p className="mt-1 text-xs text-vermelho sm:pl-14">{estado.erro}</p>
      )}
    </li>
  );
}

/**
 * Um pagamento ja feito, com Editar, Desvincular e apagar.
 *
 * Editar corrige valor, data, forma e parcial no proprio lancamento. Nao cria
 * outro: um segundo lancamento para "consertar" o primeiro contaria o
 * dinheiro duas vezes.
 */
function PagamentoLinha({ pagamento: p, formas }: { pagamento: Lancamento; formas: Forma[] }) {
  const [estado, acao] = useFormState(editarPagamentoContaFixa, INICIAL);
  const [editando, setEditando] = useState(false);
  const [rodando, iniciar] = useTransition();

  // Lancamento vinculado da planilha pode ter forma virtual. Ela aparece na
  // lista para a edicao nao trocar a forma sem voce pedir.
  const opcoes = formas.some((f) => f.codigo === p.forma)
    ? formas
    : [{ codigo: p.forma, nome: nomeDaForma(p.forma), tipo: 'virtual' as const, ordem: 0 }, ...formas];

  const discreto =
    'rounded px-2 py-1 text-[11px] text-suave hover:bg-borda hover:text-texto disabled:opacity-50';

  return (
    <li className="text-xs text-suave">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="tabular">{formatarDataCurta(p.data)}</span>
        <Etiqueta>{nomeDaForma(p.forma)}</Etiqueta>
        {p.parcial === 1 && <Etiqueta>parcial</Etiqueta>}
        <Dinheiro centavos={p.centavos} />
        <span className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => setEditando((e) => !e)} className={discreto}>
            {editando ? 'Fechar' : 'Editar'}
          </button>
          <button
            type="button"
            disabled={rodando}
            onClick={() => iniciar(() => desvincularLancamento(p.id))}
            className={discreto}
            title="O lançamento continua, só deixa de contar como esta conta"
          >
            Desvincular
          </button>
          <BotaoApagar acao={() => apagarLancamento(p.id)} aviso="apaga o lançamento" />
        </span>
      </div>

      {editando && (
        <form
          action={acao}
          className="mt-1.5 grid items-end gap-2 rounded border border-borda p-3 sm:grid-cols-4 [&>*]:min-w-0"
        >
          <input type="hidden" name="id" value={p.id} />
          <div>
            <label className={rotulo} htmlFor={`evalor-${p.id}`}>Valor</label>
            <input
              id={`evalor-${p.id}`} name="valor" inputMode="decimal" autoComplete="off"
              defaultValue={formatarDinheiro(p.centavos, false)} className={campo}
            />
          </div>
          <div>
            <label className={rotulo} htmlFor={`edata-${p.id}`}>Pago em</label>
            <input
              id={`edata-${p.id}`} name="data" type="date" defaultValue={p.data} className={campo}
            />
          </div>
          <div>
            <label className={rotulo} htmlFor={`eforma-${p.id}`}>Saiu de</label>
            <select id={`eforma-${p.id}`} name="forma" defaultValue={p.forma} className={campo}>
              {opcoes.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-suave sm:col-span-4 sm:row-start-2">
            <input
              type="checkbox" name="parcial" defaultChecked={p.parcial === 1} className="accent-azul"
            />
            Pagamento parcial. A conta continua em aberto pelo que faltar do previsto.
          </label>
          <div className="flex gap-1">
            <Pagar texto="Salvar" pendente="Salvando" />
            <button type="button" onClick={() => setEditando(false)} className={secundario}>
              Cancelar
            </button>
          </div>
          {estado.erro && <p className="text-xs text-vermelho sm:col-span-4">{estado.erro}</p>}
        </form>
      )}
    </li>
  );
}
