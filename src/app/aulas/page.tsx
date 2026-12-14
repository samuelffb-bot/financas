import Link from 'next/link';
import { alunos, aulasDoMes, pagamentosDeAulaDoMes, totalAReceberDeAulas, type AulaLinha } from '@/lib/consultas';
import { CONTAS, FORMAS, nomeDaForma } from '@/lib/dominio';
import { hoje, mesDeHoje, formatarDataCurta, diaDaSemana, formatarMes } from '@/lib/datas';
import { formatarTempo, valorPorHora, formatarDinheiro, plural } from '@/lib/dinheiro';
import { Cartao, Dinheiro, Vazio } from '@/components/ui';
import { SeletorMes } from '@/components/SeletorMes';
import { FormularioAula } from '@/components/FormularioAula';
import { FormularioPagamentoAula } from '@/components/FormularioPagamentoAula';
import { BotaoApagar } from '@/components/BotaoApagar';
import { OpcoesDeEdicao, LinhaComEdicao, EditorAula, EditorLancamento } from '@/components/Edicao';
import { TabelaAlunos } from '@/components/TabelaAlunos';
import { apagarAula, apagarLancamento } from '@/app/acoes';

export const dynamic = 'force-dynamic';

const atalho =
  'rounded border border-borda px-2.5 py-1 text-sm text-suave hover:bg-borda hover:text-texto';

export default function Aulas({
  searchParams,
}: {
  searchParams: { mes?: string };
}) {
  const mes = searchParams.mes ?? mesDeHoje();
  const lista = alunos(mes);
  const alunosParaEditar = lista
    .map((a) => ({ id: a.id, nome: a.nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const doMes = aulasDoMes(mes);
  const aReceber = totalAReceberDeAulas();
  const pagamentos = pagamentosDeAulaDoMes(mes);
  const recebidoNoMes = pagamentos.reduce((s, p) => s + p.centavos, 0);

  const devendo = lista.filter((a) => a.aReceberCentavos > 0);
  const adiantados = lista.filter((a) => a.aReceberCentavos < 0);
  const ativos = lista.filter((a) => a.minutosDoMes > 0);
  const minutosDoMes = doMes.reduce((s, a) => s + a.tempoMin, 0);
  const valorDoMes = doMes.reduce((s, a) => s + a.centavos, 0);
  const aReceberDoMes = lista.reduce((s, a) => s + a.aReceberDoMesCentavos, 0);
  // "setembro": o mes escolhido vale para a pagina inteira, e cada titulo que
  // depende dele diz qual e, para o numero nao mudar sem explicacao.
  const nomeMes = formatarMes(mes).split(' ')[0].toLowerCase();

  // O diario: as aulas do mes agrupadas por dia. `aulasDoMes` ja vem com o
  // dia mais recente primeiro e, dentro do dia, na ordem do horario.
  const dias: { data: string; aulas: AulaLinha[] }[] = [];
  for (const a of doMes) {
    const ultimo = dias[dias.length - 1];
    if (ultimo && ultimo.data === a.data) ultimo.aulas.push(a);
    else dias.push({ data: a.data, aulas: [a] });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap gap-2">
          <Link href={`/aulas/extrato?mes=${mes}`} className={atalho}>Extrato para o WhatsApp</Link>
          <Link href={`/aulas/relatorio?ano=${mes.slice(0, 4)}`} className={atalho}>Relatório do ano</Link>
        </nav>
        <SeletorMes mes={mes} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
        <Cartao titulo="A receber (total)">
          <Dinheiro centavos={aReceber} grande sinal />
          <p className="mt-1 text-xs text-suave">
            {devendo.length} {plural(devendo.length, 'aluno deve', 'alunos devem')}
          </p>
        </Cartao>
        <Cartao titulo={`Dado em ${nomeMes}`}>
          <Dinheiro centavos={valorDoMes} grande />
          <p className="mt-1 text-xs text-suave">
            {formatarTempo(minutosDoMes)} em {doMes.length} {plural(doMes.length, 'aula', 'aulas')}
            {aReceberDoMes > 0 && <>, {formatarDinheiro(aReceberDoMes)} ainda a receber</>}
          </p>
        </Cartao>
        <Cartao titulo={`Alunos em ${nomeMes}`}>
          <p className="tabular text-2xl font-semibold">{ativos.length}</p>
          <p className="mt-1 text-xs text-suave">
            de {lista.length} {plural(lista.length, 'cadastrado', 'cadastrados')}
          </p>
        </Cartao>
      </div>

      <Cartao
        titulo="Nova aula"
        acao={
          <Link href={`/aulas/agenda?mes=${mes}`} className={atalho}>
            Buscar da agenda
          </Link>
        }
      >
        <FormularioAula alunos={lista.map((a) => a.nome)} hoje={hoje()} />
      </Cartao>

      <Cartao titulo="Receber pagamento">
        <FormularioPagamentoAula
          alunos={lista.map((a) => ({ id: a.id, nome: a.nome, aReceberCentavos: a.aReceberCentavos }))}
          contas={CONTAS}
          hoje={hoje()}
        />
      </Cartao>

      {/* --------------------------------------------------- saldo por aluno */}
      <Cartao titulo="Por aluno">
        {lista.length === 0 ? (
          <Vazio>Nenhum aluno ainda.</Vazio>
        ) : (
          <TabelaAlunos
            linhas={lista.map((a) => ({
              id: a.id, nome: a.nome, anoEscolar: a.anoEscolar, escola: a.escola,
              minutosDoMes: a.minutosDoMes, dadoDoMesCentavos: a.dadoDoMesCentavos,
              aReceberDoMesCentavos: a.aReceberDoMesCentavos, minutosTotais: a.minutosTotais,
              dadoCentavos: a.dadoCentavos, pagoCentavos: a.pagoCentavos,
              aReceberCentavos: a.aReceberCentavos,
            }))}
            mes={mes}
            nomeMes={nomeMes}
          />
        )}

        {adiantados.length > 0 && (
          <p className="mt-3 border-t border-borda pt-2 text-xs text-suave">
            {adiantados.length} {plural(adiantados.length, 'aluno pagou', 'alunos pagaram')} mais do
            que já teve de aula: {adiantados.map((a) => a.nome).join(', ')}. Ou é crédito para as
            próximas, ou falta lançar aula.
          </p>
        )}
      </Cartao>

      {/* As listas de edição do diário e dos pagamentos, uma vez para os dois. */}
      <OpcoesDeEdicao formas={FORMAS} categorias={[]} pessoas={[]} alunos={alunosParaEditar}>
        {/* ------------------------------------------- diário: aulas por dia */}
        <Cartao
          titulo={`${doMes.length} ${plural(doMes.length, 'aula', 'aulas')} em ${nomeMes}`}
        >
          {dias.length === 0 ? (
            <Vazio>Nenhuma aula neste mês.</Vazio>
          ) : (
            <div className="space-y-4">
              {dias.map((d) => {
                const minutos = d.aulas.reduce((s, a) => s + a.tempoMin, 0);
                const valor = d.aulas.reduce((s, a) => s + a.centavos, 0);
                return (
                  <section key={d.data}>
                    <header className="flex items-baseline justify-between gap-3 border-b border-borda pb-1">
                      <h3 className="text-sm font-medium">
                        {formatarDataCurta(d.data)}{' '}
                        <span className="font-normal text-suave">{diaDaSemana(d.data)}</span>
                      </h3>
                      <span className="tabular text-xs text-suave">
                        {d.aulas.length} {plural(d.aulas.length, 'aula', 'aulas')} · {formatarTempo(minutos)} · {formatarDinheiro(valor)}
                      </span>
                    </header>
                    <ul className="divide-y divide-borda">
                      {d.aulas.map((a) => {
                        const porHora = valorPorHora(a.centavos, a.tempoMin);
                        return (
                          <LinhaComEdicao
                            key={a.id}
                            editor={<EditorAula aula={a} />}
                            apagar={
                              <BotaoApagar
                                acao={async () => {
                                  'use server';
                                  await apagarAula(a.id);
                                }}
                              />
                            }
                          >
                            <span className="w-11 shrink-0 tabular text-xs text-suave">{a.hora ?? ''}</span>
                            <span className="min-w-0 flex-1 truncate">
                              <Link
                                href={`/aulas/extrato?aluno=${a.alunoId}&mes=${mes}`}
                                className="hover:text-azul hover:underline"
                              >
                                {a.aluno}
                              </Link>
                              {a.observacao && <span className="text-suave"> · {a.observacao}</span>}
                            </span>
                            <span className="shrink-0 tabular text-xs text-suave">
                              {formatarTempo(a.tempoMin)}
                              {porHora !== null && ` · ${formatarDinheiro(porHora)}/h`}
                            </span>
                            <Dinheiro centavos={a.centavos} className="shrink-0" />
                          </LinhaComEdicao>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </Cartao>

        {/* ------------------------------------------------ pagamentos do mês */}
        <Cartao
          titulo={`${pagamentos.length} ${plural(pagamentos.length, 'pagamento', 'pagamentos')} em ${nomeMes}`}
          acao={<Dinheiro centavos={recebidoNoMes} className="text-sm text-verde" />}
        >
          {pagamentos.length === 0 ? (
            <Vazio>Nenhum pagamento de aula neste mês.</Vazio>
          ) : (
            <ul className="divide-y divide-borda">
              {pagamentos.map((p) => (
                <LinhaComEdicao
                  key={p.id}
                  editor={<EditorLancamento lancamento={p} />}
                  apagar={
                    <BotaoApagar
                      acao={async () => {
                        'use server';
                        await apagarLancamento(p.id);
                      }}
                    />
                  }
                >
                  <span className="w-11 shrink-0 tabular text-xs text-suave">
                    {formatarDataCurta(p.data)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{p.pessoa ?? 'Sem aluno'}</span>
                  <span className="shrink-0 text-xs text-suave">{nomeDaForma(p.forma)}</span>
                  <Dinheiro centavos={p.centavos} className="shrink-0" />
                </LinhaComEdicao>
              ))}
            </ul>
          )}
        </Cartao>
      </OpcoesDeEdicao>
    </div>
  );
}
