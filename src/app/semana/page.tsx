import Link from 'next/link';
import {
  resumoDoPeriodo, tetoDaSemana, projecaoDaSemana, caixaTotal, contasFixasDaSemana, type ContaEmAberto,
} from '@/lib/consultas';
import { TetoDaSemana } from '@/components/TetoDaSemana';
import { BuscarNoBanco } from '@/components/BuscarNoBanco';
import { totalPendentes } from '@/lib/fila';
import { plural } from '@/lib/dinheiro';
import {
  hoje, semanaDe, deslocarDia, primeiroDia, ultimoDia, formatarDataCurta, formatarMes,
} from '@/lib/datas';
import { Cartao, Dinheiro } from '@/components/ui';

export const dynamic = 'force-dynamic';

/**
 * O resuminho que abre quando o computador liga. `?semana=` (qualquer dia
 * dela) mostra outra semana, passada ou futura (para deixar o teto dela
 * pronto); sem ele, ou invalido, e a semana de hoje.
 */
export default function Semana({ searchParams }: { searchParams: { semana?: string } }) {
  const desta = semanaDe(hoje()).inicio;
  const pedida = searchParams.semana;
  const valida = pedida && /^\d{4}-\d{2}-\d{2}$/.test(pedida) ? semanaDe(pedida).inicio : desta;
  const { inicio, fim } = semanaDe(valida);
  const atual = inicio === desta;
  const passada = inicio < desta;
  // O mes do cartao: o de hoje nesta semana. Em outra, o da quinta-feira
  // (a regra da semana ISO): a semana fica no mes que tem a maior parte dela.
  const mes = (atual ? hoje() : deslocarDia(inicio, 3)).slice(0, 7);
  const anterior = deslocarDia(inicio, -7);
  const seguinte = deslocarDia(inicio, 7);
  const semana = resumoDoPeriodo(inicio, fim);
  const doMes = resumoDoPeriodo(primeiroDia(mes), ultimoDia(mes));
  const pendentes = totalPendentes();
  // Semana passada nao tem projecao: o que houve e o caixa real no fim dela.
  const projecao = passada ? null : projecaoDaSemana(inicio, mes);
  const contas = contasFixasDaSemana(inicio, fim);

  const periodos = [
    {
      titulo: atual ? 'Esta semana' : 'Semana',
      legenda: `De ${formatarDataCurta(inicio)} a ${formatarDataCurta(fim)}`,
      r: semana,
    },
    { titulo: atual ? 'Este mês' : 'Mês', legenda: formatarMes(mes), r: doMes },
  ];

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href={`/semana?semana=${anterior}`} className="text-azul hover:underline">
          ← Semana anterior
        </Link>
        <span className="text-suave">
          {atual ? 'Esta semana' : `Semana de ${formatarDataCurta(inicio)} a ${formatarDataCurta(fim)}`}
        </span>
        <span className="flex gap-4">
          {!atual && (
            <Link href="/semana" className="text-azul hover:underline">Voltar para esta semana</Link>
          )}
          {seguinte !== desta && (
            <Link href={`/semana?semana=${seguinte}`} className="text-azul hover:underline">
              Próxima semana →
            </Link>
          )}
        </span>
      </nav>

      <TetoDaSemana
        semana={inicio} teto={tetoDaSemana(inicio)} gasto={semana.supermercadoCentavos} atual={atual} passada={passada}
      />

      <Cartao titulo="Contas fixas para pagar">
        {contas.vencidas.length === 0 && contas.daSemana.length === 0 ? (
          <p className="text-sm text-suave">
            {passada ? 'Nenhuma conta fixa vencida.' : 'Nenhuma conta fixa vencida nem vencendo nesta semana.'}
          </p>
        ) : (
          <div className="space-y-4">
            {contas.vencidas.length > 0 && (
              <ListaDeContas
                titulo={`${contas.vencidas.length} ${plural(contas.vencidas.length, 'vencida', 'vencidas')}`}
                contas={contas.vencidas} vencida
              />
            )}
            {contas.daSemana.length > 0 && (
              <ListaDeContas
                titulo={`${atual ? 'Vencem nesta semana' : 'Vencem naquela semana'}`}
                contas={contas.daSemana}
              />
            )}
          </div>
        )}
      </Cartao>

      {projecao ? (
        <Cartao titulo={atual ? 'Livre no fim desta semana' : 'Livre no fim daquela semana'}>
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <div>
              <p className="text-xs text-suave">Caixa disponível, provavelmente</p>
              <Dinheiro centavos={projecao.disponivelCentavos} grande sinal />
            </div>
            <div>
              <p className="text-xs text-suave">Disponível mais a receber, menos o que devo</p>
              <Dinheiro centavos={projecao.comAReceberCentavos} grande sinal />
            </div>
          </div>
          <table className="mt-4 w-full text-sm">
            <tbody className="[&_td]:py-0.5">
              <tr><td>Caixa hoje</td><td className="text-right"><Dinheiro centavos={projecao.caixaCentavos} /></td></tr>
              <Linha rotulo="Faturas em aberto" centavos={projecao.faturasCentavos} />
              <Linha
                rotulo={`Contas fixas até ${formatarMes(mes).toLowerCase()} (${projecao.contasFixas} em aberto)`}
                centavos={projecao.contasFixasCentavos}
              />
              <Linha
                rotulo={atual ? 'Teto do supermercado que ainda falta' : 'Teto do supermercado até esta semana'}
                centavos={projecao.tetoCentavos}
              />
              <tr className="border-t border-borda font-semibold">
                <td className="pt-1">Disponível</td>
                <td className="pt-1 text-right"><Dinheiro centavos={projecao.disponivelCentavos} sinal /></td>
              </tr>
              <tr className="text-suave"><td className="pt-3">Mais o que me devem</td><td className="pt-3 text-right"><Dinheiro centavos={projecao.meDevemCentavos} /></td></tr>
              <tr className="text-suave"><td>Mais as aulas a receber</td><td className="text-right"><Dinheiro centavos={projecao.aulasCentavos} /></td></tr>
              <Linha rotulo="Dívidas que eu tenho a pagar" centavos={projecao.dividasCentavos} />
              <tr className="border-t border-borda font-semibold">
                <td className="pt-1">Disponível mais a receber, menos o que devo</td>
                <td className="pt-1 text-right"><Dinheiro centavos={projecao.comAReceberCentavos} sinal /></td>
              </tr>
            </tbody>
          </table>
          <p className="mt-3 text-xs text-suave">
            Parte do caixa de hoje e não conta receita nenhuma que ainda vai entrar.
          </p>
        </Cartao>
      ) : (
        <Cartao titulo="Caixa no fim daquela semana">
          <Dinheiro centavos={caixaTotal(fim)} grande />
        </Cartao>
      )}

      <Cartao titulo="A confirmar">
        <div className="space-y-3">
          <BuscarNoBanco />
          <Link href="/confirmar" className="block text-sm text-azul hover:underline">
            {pendentes === 0
              ? 'Nada esperando confirmação'
              : `${pendentes} ${plural(pendentes, 'movimento a confirmar', 'movimentos a confirmar')}`}
          </Link>
        </div>
      </Cartao>

      <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        {periodos.map(({ titulo, legenda, r }) => (
          <Cartao key={titulo} titulo={titulo}>
            <p className="mb-3 text-xs text-suave">{legenda}</p>
            <p className="text-xs text-suave">Gasto total</p>
            <Dinheiro centavos={r.gastoCentavos} grande className="text-vermelho" />
            <p className="mt-3 text-xs text-suave">Supermercado</p>
            <Dinheiro centavos={r.supermercadoCentavos} grande />
          </Cartao>
        ))}
      </div>

      <Cartao titulo="Receita da semana">
        <Dinheiro centavos={semana.receitaCentavos} grande className="text-verde" />
      </Cartao>

      <Link href="/" className="block text-sm text-azul hover:underline">
        Abrir o resumo completo
      </Link>
    </div>
  );
}

function Linha({ rotulo, centavos }: { rotulo: string; centavos: number }) {
  return (
    <tr>
      <td>{rotulo}</td>
      <td className="text-right text-vermelho">
        {centavos === 0 ? <Dinheiro centavos={0} /> : <>− <Dinheiro centavos={centavos} /></>}
      </td>
    </tr>
  );
}

function ListaDeContas({
  titulo, contas, vencida = false,
}: { titulo: string; contas: ContaEmAberto[]; vencida?: boolean }) {
  return (
    <div>
      <p className={`mb-1 text-xs font-semibold ${vencida ? 'text-vermelho' : 'text-suave'}`}>{titulo}</p>
      <ul className="space-y-1 text-sm">
        {contas.map((c) => (
          <li key={`${c.id}-${c.competencia}`} className="flex items-baseline justify-between gap-3">
            <Link href={`/contas-fixas?mes=${c.competencia}`} className="min-w-0 truncate hover:underline">
              {c.nome}
              <span className="text-suave">
                {' '}· vence {formatarDataCurta(c.vencimento)}
                {c.pagoCentavos > 0 && ', parcial'}
              </span>
            </Link>
            <Dinheiro centavos={c.restanteCentavos} className={vencida ? 'text-vermelho' : ''} />
          </li>
        ))}
      </ul>
    </div>
  );
}
