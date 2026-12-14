import { fila, LISTA_DA_FILA, type Fila, type Movimento } from '@/lib/fila';
import { pessoas, contasEmAberto, type ContaEmAberto } from '@/lib/consultas';
import { CATEGORIAS, CATEGORIAS_INTERNAS, nomeDaForma, tipoDaForma, type Categoria } from '@/lib/dominio';
import { formatarDataCurta, mesDeHoje } from '@/lib/datas';
import { plural } from '@/lib/dinheiro';
import { Cartao, Dinheiro, Vazio } from '@/components/ui';
import { BuscarNoBanco } from '@/components/BuscarNoBanco';
import { MovimentoDaFila } from '@/components/MovimentoDaFila';
import { restaurarMovimento, desligarMovimento } from '@/app/acoes-fila';

export const dynamic = 'force-dynamic';

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});

interface PessoaOpcao { id: number; nome: string }

export default function AConfirmar() {
  const filas = LISTA_DA_FILA.map((forma) => fila(forma));
  const todas = pessoas();
  const opcoes = todas.map((p) => ({ id: p.id, nome: p.nome }));
  const categorias = CATEGORIAS.filter((c) => !CATEGORIAS_INTERNAS.has(c.codigo));
  const abertas = contasEmAberto(mesDeHoje());

  return (
    <div className="space-y-4">
      <Cartao titulo="Banco">
        <div className="space-y-3">
          <BuscarNoBanco />
          <p className="text-xs text-suave">
            Busca a conta Inter e o cartão de crédito. Para atualizar antes da sincronização
            diária, use o{' '}
            <a href="https://meu.pluggy.ai" target="_blank" rel="noreferrer" className="text-azul underline">
              Meu Pluggy
            </a>{' '}
            e busque de novo.
          </p>
        </div>
      </Cartao>

      {/* Pedido do Samuel, para nao esquecer. Tirar cada linha quando a etapa
          que a resolve ficar pronta. */}
      <Cartao titulo="Ainda não dá para confirmar direto">
        <ul className="space-y-1 text-sm">
          <li>
            Pagamento de aula <span className="text-suave">(etapa 2, com divisão entre alunos)</span>
          </li>
          <li>
            Transferência entre contas <span className="text-suave">(etapa 2)</span>
          </li>
          <li>
            Pagamento de fatura <span className="text-suave">(etapa 2)</span>
          </li>
        </ul>
        <p className="mt-3 text-xs text-suave">
          Lance como de costume em Lançamentos. Depois, abra o movimento aqui e use Já lancei. Não
          escolha outra categoria só para tirar da fila. A fatura aparece na Inter e no cartão:
          o mesmo lançamento da aba Fatura serve para os dois.
        </p>
      </Cartao>

      {/* Uma lista de pessoas para todos os campos da pagina. */}
      <datalist id="pessoas-da-fila">
        {todas.map((p) => <option key={p.id} value={p.nome} />)}
      </datalist>

      {filas.map((f) => (
        <SecaoDaFila
          key={f.forma} f={f} categorias={categorias} pessoas={opcoes} abertas={abertas}
        />
      ))}
    </div>
  );
}

function SecaoDaFila({
  f, categorias, pessoas, abertas,
}: {
  f: Fila;
  categorias: Categoria[];
  pessoas: PessoaOpcao[];
  abertas: ContaEmAberto[];
}) {
  const nome = nomeDaForma(f.forma);
  const cartao = tipoDaForma(f.forma) === 'cartao';
  const n = f.pendentes.length;
  return (
    <>
      <Cartao titulo={nome}>
        <div className="space-y-2">
          {f.busca ? (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <span className="text-suave">
                  Banco <Dinheiro centavos={f.busca.saldoCentavos} className="text-texto" />
                </span>
                <span className="text-suave">
                  App <Dinheiro centavos={f.noAppCentavos} className="text-texto" />
                </span>
                <span className="text-suave">
                  Na fila <Dinheiro centavos={f.aConfirmarCentavos} sinal />
                </span>
                {f.pendentesNoBanco.length > 0 && (
                  <span className="text-suave">
                    Pendente no banco <Dinheiro centavos={f.pendentesNoBancoCentavos} className="text-texto" />
                  </span>
                )}
              </div>
              <p className="text-xs text-suave">
                Banco atualizado em {quando(f.busca.atualizadoEm)}.
                {cartao && ' No cartão o número é o em aberto, com as parcelas que ainda vão cair.'}
              </p>
              {f.pendentesNoBanco.length > 0 && (
                <div className="rounded border border-borda p-3 text-sm">
                  <ul className="space-y-1">
                    {f.pendentesNoBanco.map((p, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">
                          <span className="text-suave">{formatarDataCurta(p.data)}</span> {p.descricao}
                        </span>
                        <Dinheiro centavos={p.centavos} />
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-suave">
                    Pendente no banco. Não lance ainda: quando o banco efetivar, o movimento entra
                    na fila. Num acerto do cartão, tire este valor do número do banco.
                  </p>
                </div>
              )}
              {f.sobraCentavos !== 0 && (
                <p className="text-sm text-amarelo">
                  {f.pendentesNoBanco.length > 0 ? 'App, fila e pendentes ainda diferem' : 'App mais fila ainda difere'}
                  {' '}do banco em{' '}
                  <Dinheiro centavos={f.sobraCentavos} sinal />. Pode ser um lançamento seu que o
                  banco ainda não mostrou, um lançamento em dobro ou um movimento ignorado.
                  {cartao && ' No cartão, também o centavo de arredondamento de uma compra parcelada.'}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-suave">
              A primeira busca marca o ponto de partida. Ela só funciona com{' '}
              {cartao ? 'o em aberto do app igual ao limite usado do banco' : 'o saldo do app igual ao do banco'},
              {' '}e o que o banco já mostrar fica como lançado.
            </p>
          )}
        </div>
      </Cartao>

      <Cartao titulo={`${nome}: ${n} ${plural(n, 'movimento a confirmar', 'movimentos a confirmar')}`}>
        {n === 0 ? (
          <Vazio>Nada esperando confirmação.</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {f.pendentes.map((item) => (
              <li key={item.id} className="list-none">
                <ul>
                  <MovimentoDaFila
                    item={item}
                    cartao={cartao}
                    categorias={categorias}
                    contasAbertas={abertas}
                    pessoas={pessoas}
                  />
                </ul>
                {item.ligados > 0 && (
                  <Desfazer id={item.id} acao={desligarMovimento} texto="Desfazer a ligação" />
                )}
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <Guardados
        titulo={`${nome}: ${f.resolvidos.length} ${plural(f.resolvidos.length, 'confirmado', 'confirmados')}`}
        linhas={f.resolvidos}
        acao={desligarMovimento}
        texto="Desfazer"
        aviso="Desfazer devolve o movimento para a fila. Os lançamentos continuam: para apagar, use Lançamentos."
      />
      {f.parcelasContadas.length > 0 && (
        <Guardados
          titulo={`${nome}: ${f.parcelasContadas.length} ${plural(f.parcelasContadas.length,
            'parcela já contada', 'parcelas já contadas')}`}
          linhas={f.parcelasContadas}
          aviso="A compra parcelada entra inteira na parcela 1. As outras só aparecem aqui, sem mexer em nada."
        />
      )}
      <Guardados
        titulo={`${nome}: ${f.ignorados.length} ${plural(f.ignorados.length, 'ignorado', 'ignorados')}`}
        linhas={f.ignorados}
        acao={restaurarMovimento}
        texto="Restaurar"
      />
    </>
  );
}

function Desfazer({
  id, acao, texto,
}: {
  id: string;
  acao: (id: string) => Promise<void>;
  texto: string;
}) {
  return (
    <form action={acao.bind(null, id)}>
      <button type="submit" className="mb-2 text-xs text-suave underline hover:text-texto">
        {texto}
      </button>
    </form>
  );
}

function Guardados({
  titulo, linhas, acao, texto, aviso,
}: {
  titulo: string;
  linhas: Movimento[];
  acao?: (id: string) => Promise<void>;
  texto?: string;
  aviso?: string;
}) {
  if (linhas.length === 0) return null;
  return (
    <details className="rounded-lg border border-borda bg-painel p-4">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-suave">
        {titulo}
      </summary>
      {aviso && <p className="mt-2 text-xs text-suave">{aviso}</p>}
      <ul className="mt-2 divide-y divide-borda">
        {linhas.map((m) => {
          // A parcela 1 e a compra inteira: e o total que entrou no app.
          const centavos = m.parcela === 1 && m.parcelas ? m.centavos * m.parcelas : m.centavos;
          return (
          <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="w-11 shrink-0 tabular text-xs text-suave">{formatarDataCurta(m.data)}</span>
            <span className="min-w-0 flex-1 truncate">
              {m.contraparte || m.descricao || '.'}
              {m.parcela !== null && (
                <span className="text-xs text-suave">
                  {m.parcela === 1
                    ? ` compra em ${m.parcelas} parcelas`
                    : ` parcela ${m.parcela} de ${m.parcelas}`}
                </span>
              )}
            </span>
            <Dinheiro centavos={m.tipo === 'recebimento' ? centavos : -centavos} sinal className="shrink-0" />
            {acao && (
              <form action={acao.bind(null, m.id)}>
                <button type="submit" className="text-xs text-suave underline hover:text-texto">
                  {texto}
                </button>
              </form>
            )}
          </li>
          );
        })}
      </ul>
    </details>
  );
}
