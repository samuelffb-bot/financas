'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { salvarTeto, type Resultado } from '@/app/acoes';
import { Cartao, Dinheiro, campo, rotulo, botao } from '@/components/ui';
import { formatarDinheiro } from '@/lib/dinheiro';
import { formatarDataCurta } from '@/lib/datas';
import type { TetoDaSemana as Teto } from '@/lib/consultas';

const INICIAL: Resultado = {};

/**
 * O teto do supermercado de uma semana: quanto ja foi, quanto resta, e o campo
 * para mudar. `semana` e a segunda-feira; salvar grava o teto SO dela (as
 * seguintes sem teto proprio herdam).
 */
export function TetoDaSemana({
  semana, teto, gasto, atual, passada,
}: { semana: string; teto: Teto | null; gasto: number; atual: boolean; passada: boolean }) {
  const [estado, acao] = useFormState(salvarTeto, INICIAL);
  const valor = teto?.centavos ?? null;
  const saldo = valor === null ? 0 : valor - gasto;
  const estourou = valor !== null && saldo < 0;

  return (
    <Cartao titulo={atual ? 'Teto do supermercado na semana' : 'Teto do supermercado naquela semana'}>
      {valor === null ? (
        <p className="mb-3 text-sm text-suave">
          Defina quanto quer gastar no supermercado nesta semana para acompanhar o saldo.
          As semanas seguintes usam o mesmo valor até você mudar.
        </p>
      ) : (
        <div className="mb-4">
          <p className="text-xs text-suave">
            {estourou ? 'Passou do teto em' : passada ? 'Sobrou' : 'Ainda pode gastar'}
          </p>
          <Dinheiro
            centavos={Math.abs(saldo)}
            grande
            className={saldo > 0 ? 'text-verde' : 'text-vermelho'}
          />
          <div className="mt-2 h-2 rounded bg-borda">
            <div
              className={`h-2 rounded ${saldo > 0 ? 'bg-azul' : 'bg-vermelho'}`}
              style={{ width: `${Math.min(100, Math.max(0, (gasto / valor) * 100))}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-suave">
            Gastou <Dinheiro centavos={gasto} /> de <Dinheiro centavos={valor} />
            {teto && !teto.proprio && `. Teto da semana de ${formatarDataCurta(teto.definidoEm)}.`}
          </p>
        </div>
      )}

      {/* A chave remonta o campo quando a semana ou o teto muda: ele e nao controlado. */}
      <form key={`${semana}-${valor ?? 'sem'}`} action={acao} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="semana" value={semana} />
        <div className="w-40">
          <label className={rotulo} htmlFor="teto">Teto desta semana</label>
          <input
            id="teto" name="teto" inputMode="decimal" placeholder="0,00" autoComplete="off"
            defaultValue={valor === null ? '' : formatarDinheiro(valor, false)} className={campo}
          />
        </div>
        <Botoes temProprio={teto?.proprio ?? false} />
      </form>
      {estado.erro && <p className="mt-2 text-sm text-vermelho">{estado.erro}</p>}
    </Cartao>
  );
}

function Botoes({ temProprio }: { temProprio: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button type="submit" disabled={pending} className={botao}>Salvar teto</button>
      {temProprio && (
        <button
          type="submit" name="remover" value="1" disabled={pending}
          className="py-1.5 text-xs text-suave hover:text-texto disabled:opacity-50"
        >
          Tirar o teto desta semana
        </button>
      )}
    </>
  );
}
