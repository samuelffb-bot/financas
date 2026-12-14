import Link from 'next/link';
import {
  saldosPorConta, caixaTotal, faturas, saldosComPessoas,
  totalAReceberDeAulas, resumoDoMes, gastosDoMesPorCategoria, ultimosLancamentos,
} from '@/lib/consultas';
import { nomeDaCategoria, nomeDaForma } from '@/lib/dominio';
import { formatarDataCurta, mesDeHoje, formatarData } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { Cartao, Dinheiro, Vazio, Etiqueta } from '@/components/ui';
import { SeletorMes } from '@/components/SeletorMes';

export const dynamic = 'force-dynamic';

export default function Resumo({
  searchParams,
}: {
  searchParams: { mes?: string };
}) {
  const mes = searchParams.mes ?? mesDeHoje();

  const contas = saldosPorConta();
  const caixa = caixaTotal();
  const cartoes = faturas();
  const dividas = saldosComPessoas();
  const aReceber = totalAReceberDeAulas();
  const resumo = resumoDoMes(mes);
  const porCategoria = gastosDoMesPorCategoria(mes);
  const recentes = ultimosLancamentos(8);

  const meDevem = dividas.reduce((s, d) => s + d.meDeveCentavos, 0);
  const euDevo = dividas.reduce((s, d) => s + d.euDevoCentavos, 0);
  const devendo = dividas.filter((d) => d.meDeveCentavos !== 0).length;
  const totalFaturas = cartoes.reduce((s, c) => s + c.abertoCentavos, 0);
  const maiorGasto = Math.max(1, ...porCategoria.map((c) => Math.abs(c.centavos)));

  return (
    <div className="space-y-4">
      {/* -------------------------------------------------- onde o dinheiro está */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
        <Cartao titulo="Caixa total">
          <Dinheiro centavos={caixa} grande sinal />
          <p className="mt-1 text-xs text-suave">
            {contas.filter((c) => c.centavos !== 0).length}{' '}
            {plural(contas.filter((c) => c.centavos !== 0).length, 'conta com saldo', 'contas com saldo')}
          </p>
        </Cartao>

        <Cartao titulo="Faturas em aberto">
          <Dinheiro centavos={-totalFaturas} grande sinal />
          <p className="mt-1 text-xs text-suave">
            Ainda não saiu de nenhuma conta
          </p>
        </Cartao>

        <Cartao titulo="Aulas a receber">
          <Dinheiro centavos={aReceber} grande sinal />
          <Link href="/aulas" className="mt-1 block text-xs text-azul hover:underline">
            Ver por aluno
          </Link>
        </Cartao>

        <Cartao titulo="Me devem">
          <Dinheiro centavos={meDevem} grande sinal />
          <p className="mt-1 text-xs text-suave">
            {devendo} {plural(devendo, 'pessoa', 'pessoas')}
            {euDevo !== 0 && (
              <>. Eu devo <Dinheiro centavos={euDevo} className="text-vermelho" /></>
            )}
          </p>
          <Link href="/dividas" className="mt-1 block text-xs text-azul hover:underline">
            Ver por pessoa
          </Link>
        </Cartao>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        {/* ------------------------------------------------------------- contas */}
        <Cartao titulo="Contas">
          <ul className="divide-y divide-borda">
            {contas.map((c) => (
              <li key={c.codigo} className="flex items-center justify-between py-2 text-sm">
                <span className={c.centavos === 0 ? 'text-suave' : ''}>{c.nome}</span>
                <Dinheiro centavos={c.centavos} sinal={c.centavos !== 0} />
              </li>
            ))}
            <li className="flex items-center justify-between border-t border-borda pt-2 text-sm font-semibold">
              <span>Total</span>
              <Dinheiro centavos={caixa} />
            </li>
          </ul>
        </Cartao>

        {/* ------------------------------------------------------------ cartões */}
        <Cartao titulo="Cartões">
          <ul className="space-y-3">
            {cartoes.map((c) => (
              <li key={c.codigo}>
                <div className="flex items-center justify-between text-sm">
                  <span>{c.nome}</span>
                  <Dinheiro centavos={c.abertoCentavos} className={c.abertoCentavos > 0 ? 'text-amarelo' : ''} />
                </div>
                <p className="mt-0.5 text-xs text-suave">
                  {c.ultimaQuitacao
                    ? `Última quitação em ${formatarData(c.ultimaQuitacao)}`
                    : 'Nunca foi quitado'}
                  {c.ultimaQuitacao && c.desdeAUltimaCentavos !== c.abertoCentavos && (
                    <>
                      {'. Desde então: '}
                      <span className="tabular">
                        {(c.desdeAUltimaCentavos / 100).toLocaleString('pt-BR', {
                          style: 'currency', currency: 'BRL',
                        })}
                      </span>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-borda pt-2 text-xs text-suave">
            Compra no cartão não tira dinheiro da conta. Ela sai quando a fatura é quitada.
          </p>
        </Cartao>
      </div>

      {/* ------------------------------------------------------------- o mês */}
      <Cartao
        titulo="O mês"
        acao={<SeletorMes mes={mes} />}
      >
        <div className="mb-4 grid grid-cols-3 gap-3 text-center [&>*]:min-w-0">
          <div>
            <p className="text-xs text-suave">Entrou</p>
            <Dinheiro centavos={resumo.receitaCentavos} className="text-verde" />
          </div>
          <div>
            <p className="text-xs text-suave">Saiu</p>
            <Dinheiro centavos={resumo.gastoCentavos} className="text-vermelho" />
          </div>
          <div>
            <p className="text-xs text-suave">Sobrou</p>
            <Dinheiro centavos={resumo.receitaCentavos - resumo.gastoCentavos} sinal />
          </div>
        </div>

        {porCategoria.length === 0 ? (
          <Vazio>Nenhum lançamento neste mês.</Vazio>
        ) : (
          <ul className="space-y-1.5">
            {porCategoria.map((c) => (
              <li key={c.categoria} className="text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate">{nomeDaCategoria(c.categoria)}</span>
                  <Dinheiro centavos={c.centavos} />
                </div>
                <div className="mt-1 h-1 rounded bg-borda">
                  <div
                    className={`h-1 rounded ${c.centavos < 0 ? 'bg-verde' : 'bg-azul'}`}
                    style={{ width: `${(Math.abs(c.centavos) / maiorGasto) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      {/* ------------------------------------------------------------ recentes */}
      <Cartao
        titulo="Últimos lançamentos"
        acao={
          <Link href="/lancamentos" className="text-xs text-azul hover:underline">
            Ver todos
          </Link>
        }
      >
        {recentes.length === 0 ? (
          <Vazio>Nada lançado ainda.</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {recentes.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-12 shrink-0 tabular text-xs text-suave">
                  {formatarDataCurta(l.data)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {l.pessoa ?? l.descricao ?? '.'}
                  {l.pessoa && l.descricao && l.descricao !== l.pessoa && (
                    <span className="text-suave"> · {l.descricao}</span>
                  )}
                </span>
                <Etiqueta>{nomeDaForma(l.forma)}</Etiqueta>
                <Dinheiro
                  centavos={l.tipo === 'recebimento' ? l.centavos : -l.centavos}
                  sinal
                />
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </div>
  );
}
