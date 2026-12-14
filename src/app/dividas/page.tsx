import Link from 'next/link';
import {
  saldosComPessoas, historicoDeDivida, pessoaPorId, pessoas, efeitoNaDivida,
} from '@/lib/consultas';
import { FORMAS, CATEGORIAS, CATEGORIAS_INTERNAS, nomeDaForma, nomeDaCategoria } from '@/lib/dominio';
import { hoje, formatarData } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { Cartao, Dinheiro, Vazio, Etiqueta } from '@/components/ui';
import { FormularioDivida } from '@/components/FormularioDivida';
import { BotaoApagar } from '@/components/BotaoApagar';
import { OpcoesDeEdicao, LinhaComEdicao, EditorLancamento } from '@/components/Edicao';
import { apagarLancamento } from '@/app/acoes';

export const dynamic = 'force-dynamic';

/** O que a linha significa para o saldo com a pessoa, em palavras. */
function oQueFoi(l: { categoria: string; forma: string }): string {
  if (l.forma === 'Div') return 'Pagou por você';
  if (l.categoria === 'Dev') return 'Você pagou';
  if (l.categoria === 'PagDev') return 'Te pagou';
  return 'Você devolveu';
}

export default function Dividas({
  searchParams,
}: {
  searchParams: { pessoa?: string };
}) {
  const saldos = saldosComPessoas();
  const pessoaId = Number(searchParams.pessoa) || null;
  const pessoa = pessoaId ? pessoaPorId(pessoaId) : null;
  const doSaldo = pessoa ? saldos.find((s) => s.id === pessoa.id) : undefined;

  const meDevem = saldos.reduce((s, p) => s + p.meDeveCentavos, 0);
  const euDevo = saldos.reduce((s, p) => s + p.euDevoCentavos, 0);
  const abertas = saldos.filter((s) => s.saldoCentavos !== 0);
  const emDia = saldos.filter((s) => s.saldoCentavos === 0);

  // Historico em ordem de data, com o saldo DEPOIS de cada linha. A conta vai
  // do mais velho ao mais novo e a lista mostra ao contrario.
  const historico = pessoa ? historicoDeDivida(pessoa.id) : [];
  let corrente = 0;
  const saldoApos = new Map<number, number>();
  for (const l of [...historico].reverse()) {
    corrente += efeitoNaDivida(l);
    saldoApos.set(l.id, corrente);
  }

  const todas = pessoas();
  const nomes = todas.map((p) => p.nome);
  const alunos = todas.filter((p) => p.ehAluno).map((p) => ({ id: p.id, nome: p.nome }));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
        <Cartao titulo="Me devem">
          <Dinheiro centavos={meDevem} grande sinal />
        </Cartao>
        <Cartao titulo="Eu devo">
          <Dinheiro centavos={euDevo} grande className={euDevo > 0 ? 'text-vermelho' : 'text-suave'} />
        </Cartao>
        <Cartao titulo="Saldo">
          <Dinheiro centavos={meDevem - euDevo} grande sinal />
          <p className="mt-1 text-xs text-suave">
            {meDevem - euDevo >= 0 ? 'A seu favor' : 'Contra você'}
          </p>
        </Cartao>
      </div>

      <Cartao titulo="Por pessoa">
        {saldos.length === 0 ? (
          <Vazio>Ninguém te deve e você não deve a ninguém.</Vazio>
        ) : (
          <>
            {abertas.length === 0 ? (
              <p className="py-3 text-sm text-suave">Tudo acertado com todo mundo.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-suave">
                      <th className="py-1.5 font-normal">Pessoa</th>
                      <th className="py-1.5 text-right font-normal">Me deve</th>
                      <th className="py-1.5 text-right font-normal">Eu devo</th>
                      <th className="py-1.5 text-right font-normal">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {abertas.map((s) => (
                      <tr key={s.id} className={s.id === pessoa?.id ? 'bg-azul/10' : ''}>
                        <td className="py-2">
                          <Link href={`/dividas?pessoa=${s.id}`} className="hover:text-azul hover:underline">
                            {s.nome}
                          </Link>
                          <span className="block text-xs text-suave">
                            Último em {formatarData(s.ultimo)}
                          </span>
                        </td>
                        <td className="py-2 text-right">
                          <Dinheiro centavos={s.meDeveCentavos} className={s.meDeveCentavos ? '' : 'text-suave'} />
                        </td>
                        <td className="py-2 text-right">
                          <Dinheiro centavos={s.euDevoCentavos} className={s.euDevoCentavos ? '' : 'text-suave'} />
                        </td>
                        <td className="py-2 text-right font-medium">
                          <Dinheiro centavos={s.saldoCentavos} sinal />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {emDia.length > 0 && (
              <p className="mt-3 border-t border-borda pt-2 text-xs text-suave">
                Em dia:{' '}
                {emDia.map((s, i) => (
                  <span key={s.id}>
                    {i > 0 && ', '}
                    <Link
                      href={`/dividas?pessoa=${s.id}`}
                      className={`hover:text-azul hover:underline ${s.id === pessoa?.id ? 'text-texto' : ''}`}
                    >
                      {s.nome}
                    </Link>
                  </span>
                ))}
              </p>
            )}
          </>
        )}
        <p className="mt-3 border-t border-borda pt-2 text-xs text-suave">
          Saldo positivo, a pessoa te deve. Negativo, você deve a ela.
        </p>
      </Cartao>

      {pessoa && (
        <Cartao
          titulo={`Histórico com ${pessoa.nome}`}
          acao={
            <Link href="/dividas" className="text-xs text-azul hover:underline">
              Fechar
            </Link>
          }
        >
          {historico.length === 0 ? (
            <Vazio>Nenhum lançamento de dívida com {pessoa.nome}.</Vazio>
          ) : (
            <>
              <p className="mb-3 border-b border-borda pb-3 text-sm text-suave">
                {historico.length} {plural(historico.length, 'lançamento', 'lançamentos')}.{' '}
                {doSaldo && doSaldo.saldoCentavos !== 0 ? (
                  <>
                    {doSaldo.saldoCentavos > 0 ? `${pessoa.nome} te deve ` : `Você deve a ${pessoa.nome} `}
                    <Dinheiro centavos={Math.abs(doSaldo.saldoCentavos)} className="font-medium text-texto" />.
                  </>
                ) : (
                  'Tudo acertado.'
                )}
              </p>
              <OpcoesDeEdicao formas={FORMAS} categorias={CATEGORIAS} pessoas={nomes} alunos={alunos}>
                <ul className="divide-y divide-borda">
                  {historico.map((l) => (
                    <LinhaComEdicao
                      key={l.id}
                      editor={<EditorLancamento lancamento={l} />}
                      apagar={
                        <BotaoApagar
                          acao={async () => {
                            'use server';
                            await apagarLancamento(l.id);
                          }}
                        />
                      }
                    >
                      <span className="w-20 shrink-0 tabular text-xs text-suave">
                        {formatarData(l.data)}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{oQueFoi(l)}</span>
                        {l.descricao && l.descricao !== '.' && (
                          <span className="block truncate text-xs text-suave">{l.descricao}</span>
                        )}
                      </span>

                      <span className="hidden shrink-0 gap-1 sm:flex">
                        {l.forma === 'Div' && <Etiqueta>{nomeDaCategoria(l.categoria)}</Etiqueta>}
                        <Etiqueta>{nomeDaForma(l.forma)}</Etiqueta>
                      </span>

                      <span className="shrink-0 text-right">
                        <Dinheiro centavos={efeitoNaDivida(l)} sinal className="block" />
                        <span className="block text-[11px] text-suave">
                          saldo <Dinheiro centavos={saldoApos.get(l.id) ?? 0} />
                        </span>
                      </span>
                    </LinhaComEdicao>
                  ))}
                </ul>
              </OpcoesDeEdicao>
            </>
          )}
        </Cartao>
      )}

      <Cartao titulo="Lançar">
        <FormularioDivida
          pessoas={saldos.map((s) => ({ id: s.id, nome: s.nome }))}
          todasAsPessoas={nomes}
          pessoaId={pessoa?.id ?? null}
          formas={FORMAS}
          categorias={CATEGORIAS.filter((c) => !CATEGORIAS_INTERNAS.has(c.codigo))}
          hoje={hoje()}
        />
      </Cartao>
    </div>
  );
}
