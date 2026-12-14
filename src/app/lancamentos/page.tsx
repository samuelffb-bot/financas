import { lancamentosDoMes, pessoas, resumoDoMes, contasEmAberto, faturas, seriesDeSaldo } from '@/lib/consultas';
import { FORMAS, TODAS_AS_FORMAS, CATEGORIAS, CATEGORIAS_INTERNAS, nomeDaForma, nomeDaCategoria } from '@/lib/dominio';
import { hoje, mesDeHoje, formatarDataCurta } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { Cartao, Dinheiro, Vazio, Etiqueta } from '@/components/ui';
import { SeletorMes } from '@/components/SeletorMes';
import { SeletorForma } from '@/components/SeletorForma';
import { FormularioLancamento } from '@/components/FormularioLancamento';
import { BotaoApagar } from '@/components/BotaoApagar';
import { OpcoesDeEdicao, LinhaComEdicao, EditorLancamento } from '@/components/Edicao';
import { apagarLancamento } from '@/app/acoes';

export const dynamic = 'force-dynamic';

export default function Lancamentos({
  searchParams,
}: {
  searchParams: { mes?: string; forma?: string };
}) {
  const mes = searchParams.mes ?? mesDeHoje();
  const forma = searchParams.forma || null;
  const doMes = lancamentosDoMes(mes);
  const linhas = forma ? doMes.filter((l) => l.forma === forma) : doMes;
  const resumo = resumoDoMes(mes);
  const todas = pessoas();
  const nomes = todas.map((p) => p.nome);
  const alunos = todas.filter((p) => p.ehAluno).map((p) => ({ id: p.id, nome: p.nome }));

  // Forma aposentada so aparece no filtro se tem lancamento no mes (ou ja esta
  // escolhida), senao o historico do Cartao conjunto ficaria sem como filtrar.
  const usadas = new Set(doMes.map((l) => l.forma));
  const opcoesDeForma = TODAS_AS_FORMAS.filter(
    (f) => f.ativa !== false || usadas.has(f.codigo) || f.codigo === forma,
  );

  // Com filtro, o que interessa e o que passou por aquela forma, inclusive
  // transferencia e quitacao de fatura: e o movimento dela, nao o resumo do mes.
  const entrouNaForma = linhas
    .filter((l) => l.tipo === 'recebimento').reduce((s, l) => s + l.centavos, 0);
  const saiuDaForma = linhas
    .filter((l) => l.tipo === 'pagamento').reduce((s, l) => s + l.centavos, 0);

  return (
    <div className="space-y-4">
      <Cartao titulo="Novo lançamento">
        <FormularioLancamento
          formas={FORMAS}
          categorias={CATEGORIAS.filter((c) => !CATEGORIAS_INTERNAS.has(c.codigo))}
          pessoas={nomes}
          hoje={hoje()}
          contasAbertas={contasEmAberto(mesDeHoje())}
          faturas={faturas()}
          series={seriesDeSaldo()}
        />
      </Cartao>

      <Cartao
        titulo={`${linhas.length} ${plural(linhas.length, 'lançamento', 'lançamentos')}`}
        acao={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <SeletorForma
              formas={opcoesDeForma.map((f) => ({ codigo: f.codigo, nome: f.nome }))}
              forma={forma}
            />
            <SeletorMes mes={mes} />
          </div>
        }
      >
        {forma ? (
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 border-b border-borda pb-3 text-sm">
            <span className="text-suave">
              Entrou em {nomeDaForma(forma)}{' '}
              <Dinheiro centavos={entrouNaForma} className="text-verde" />
            </span>
            <span className="text-suave">
              Saiu <Dinheiro centavos={saiuDaForma} className="text-vermelho" />
            </span>
            <span className="text-suave">
              Líquido <Dinheiro centavos={entrouNaForma - saiuDaForma} sinal />
            </span>
          </div>
        ) : (
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 border-b border-borda pb-3 text-sm">
            <span className="text-suave">
              Entrou <Dinheiro centavos={resumo.receitaCentavos} className="text-verde" />
            </span>
            <span className="text-suave">
              Saiu <Dinheiro centavos={resumo.gastoCentavos} className="text-vermelho" />
            </span>
            <span className="text-suave">
              Sobrou <Dinheiro centavos={resumo.receitaCentavos - resumo.gastoCentavos} sinal />
            </span>
          </div>
        )}

        {linhas.length === 0 ? (
          <Vazio>
            {forma
              ? `Nenhum lançamento em ${nomeDaForma(forma)} neste mês.`
              : 'Nenhum lançamento neste mês.'}
          </Vazio>
        ) : (
          <OpcoesDeEdicao formas={FORMAS} categorias={CATEGORIAS} pessoas={nomes} alunos={alunos}>
            <ul className="divide-y divide-borda">
              {linhas.map((l) => (
                <LinhaComEdicao
                  key={l.id}
                  editor={<EditorLancamento lancamento={l} />}
                  apagar={
                    <BotaoApagar
                      acao={async () => {
                        'use server';
                        await apagarLancamento(l.id);
                      }}
                      aviso={l.transferenciaId ? 'apaga as duas pontas' : undefined}
                    />
                  }
                >
                  <span className="w-11 shrink-0 tabular text-xs text-suave">
                    {formatarDataCurta(l.data)}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {l.pessoa ?? (l.descricao || '.')}
                    </span>
                    {l.pessoa && l.descricao && l.descricao !== l.pessoa && (
                      <span className="block truncate text-xs text-suave">{l.descricao}</span>
                    )}
                  </span>

                  <span className="hidden shrink-0 gap-1 sm:flex">
                    <Etiqueta>{nomeDaCategoria(l.categoria)}</Etiqueta>
                    <Etiqueta>{nomeDaForma(l.forma)}</Etiqueta>
                    {l.quitaCartao && <Etiqueta>quita {nomeDaForma(l.quitaCartao)}</Etiqueta>}
                    {l.parcial === 1 && <Etiqueta>parcial</Etiqueta>}
                  </span>

                  <Dinheiro
                    centavos={l.tipo === 'recebimento' ? l.centavos : -l.centavos}
                    sinal
                    className="shrink-0"
                  />
                </LinhaComEdicao>
              ))}
            </ul>
          </OpcoesDeEdicao>
        )}
      </Cartao>
    </div>
  );
}
