'use client';

import { useState, useRef, useEffect } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { criarLancamento, criarTransferencia, pagarFatura, lancarAcerto, type Resultado } from '@/app/acoes';
import { campo, rotulo, botao, Dinheiro } from '@/components/ui';
import type { Forma, Categoria } from '@/lib/dominio';
import type { ContaEmAberto, Fatura } from '@/lib/consultas';
import { formatarDinheiro, lerDinheiro } from '@/lib/dinheiro';
import { formatarData, formatarDataCurta, formatarMes } from '@/lib/datas';

type Modo = 'pagamento' | 'recebimento' | 'transferencia' | 'fatura' | 'acerto';

const INICIAL: Resultado = {};

/**
 * As tres primeiras saidas sao as mesmas tres macros da planilha (Gasto,
 * Recebimento, Transferencia). Elas viraram abas de um formulario so porque os
 * campos sao quase os mesmos, e porque errar a aba e barato: nada foi gravado
 * ainda. "Fatura" e a quarta: pagar o cartao nao e gasto, e por isso nao tem
 * categoria para escolher. "Acerto" lanca de uma vez os gastos miudos, pela
 * diferenca entre o app e o banco.
 */
export function FormularioLancamento({
  formas,
  categorias,
  pessoas,
  hoje,
  contasAbertas,
  faturas,
  series,
}: {
  formas: Forma[];
  categorias: Categoria[];
  pessoas: string[];
  hoje: string;
  contasAbertas: ContaEmAberto[];
  faturas: Fatura[];
  /** `seriesDeSaldo()`: o valor de cada conta e cartao dia a dia. */
  series: Record<string, [string, number][]>;
}) {
  const [modo, setModo] = useState<Modo>('pagamento');

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1">
        {([
          ['pagamento', 'Pagamento'],
          ['recebimento', 'Recebimento'],
          ['transferencia', 'Transferência'],
          ['fatura', 'Fatura'],
          ['acerto', 'Acerto'],
        ] as const).map(([valor, texto]) => (
          <button
            key={valor}
            type="button"
            onClick={() => setModo(valor)}
            className={`rounded px-3 py-1.5 text-sm transition-colors ${
              modo === valor
                ? 'bg-azul font-medium text-fundo'
                : 'border border-borda text-suave hover:bg-borda hover:text-texto'
            }`}
          >
            {texto}
          </button>
        ))}
      </div>

      {modo === 'transferencia' ? (
        <FormTransferencia formas={formas} hoje={hoje} />
      ) : modo === 'fatura' ? (
        <FormFatura formas={formas} hoje={hoje} faturas={faturas} />
      ) : modo === 'acerto' ? (
        <FormAcerto formas={formas} categorias={categorias} hoje={hoje} series={series} />
      ) : (
        <FormComum
          key={modo}
          modo={modo}
          formas={formas}
          categorias={categorias}
          pessoas={pessoas}
          hoje={hoje}
          contasAbertas={modo === 'pagamento' ? contasAbertas : []}
        />
      )}
    </div>
  );
}

function Enviar({ texto }: { texto: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? 'Salvando' : texto}
    </button>
  );
}

function Recado({ estado }: { estado: Resultado }) {
  if (!estado.erro && !estado.ok) return null;
  return (
    <p className={`text-sm ${estado.erro ? 'text-vermelho' : 'text-verde'}`}>
      {estado.erro ?? estado.ok}
    </p>
  );
}

function FormComum({
  modo, formas, categorias, pessoas, hoje, contasAbertas,
}: {
  modo: 'pagamento' | 'recebimento';
  formas: Forma[];
  categorias: Categoria[];
  pessoas: string[];
  hoje: string;
  contasAbertas: ContaEmAberto[];
}) {
  const [estado, acao] = useFormState(criarLancamento, INICIAL);
  const form = useRef<HTMLFormElement>(null);
  const [categoria, setCategoria] = useState('Sup');
  const [escolhida, setEscolhida] = useState<ContaEmAberto | null>(null);

  // Limpa valor, descricao e pessoa no sucesso, mas NAO a data nem a forma:
  // quem lanca o dia inteiro de uma vez repete as duas, e reescreve-las a cada
  // linha e o que faz desistir do app e voltar pra planilha.
  //
  // Num effect, e nao no corpo do componente: mexer no DOM durante o render
  // roda de novo a cada repintura, e o campo se apagaria enquanto se digita.
  useEffect(() => {
    if (!estado.ok || !form.current) return;
    for (const nome of ['valor', 'descricao', 'pessoa']) {
      const el = form.current.elements.namedItem(nome) as HTMLInputElement | null;
      if (el) el.value = '';
    }
    setEscolhida(null);
  }, [estado]);

  const abertasDaCategoria = contasAbertas.filter((c) => c.categoria === categoria);

  /** Escolher a conta preenche valor (o que falta), forma e nome. E num
   *  handler de clique, entao mexer no DOM aqui e seguro. */
  function escolher(c: ContaEmAberto | null) {
    setEscolhida(c);
    if (!c || !form.current) return;
    const el = (nome: string) =>
      form.current!.elements.namedItem(nome) as HTMLInputElement | HTMLSelectElement | null;
    const valor = el('valor');
    const forma = el('forma');
    const pessoa = el('pessoa');
    if (valor) valor.value = formatarDinheiro(c.restanteCentavos || c.valorCentavos, false);
    if (forma && formas.some((f) => f.codigo === c.forma)) forma.value = c.forma;
    if (pessoa) pessoa.value = c.nome;
  }

  return (
    <form ref={form} action={acao} className="space-y-3">
      <input type="hidden" name="tipo" value={modo} />

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="data">Data</label>
          <input id="data" name="data" type="date" defaultValue={hoje} className={campo} />
        </div>
        <div>
          <label className={rotulo} htmlFor="valor">Valor</label>
          <input
            id="valor" name="valor" inputMode="decimal" placeholder="0,00"
            className={campo} autoComplete="off"
          />
        </div>
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor="pessoa">
            {modo === 'pagamento' ? 'Para quem, ou o quê' : 'De quem'}
          </label>
          <input
            id="pessoa" name="pessoa" list="lista-pessoas"
            className={`${campo} ${escolhida ? 'text-suave' : ''}`}
            autoComplete="off" placeholder="Opcional" readOnly={!!escolhida}
            title={escolhida ? 'Vem do cadastro da conta fixa' : undefined}
          />
          <datalist id="lista-pessoas">
            {pessoas.map((p) => <option key={p} value={p} />)}
          </datalist>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor="descricao">Descrição</label>
          <input id="descricao" name="descricao" className={campo} autoComplete="off" />
        </div>
        <div>
          <label className={rotulo} htmlFor="forma">Forma</label>
          <select id="forma" name="forma" defaultValue="Int" className={campo}>
            {formas.map((f) => (
              <option key={f.codigo} value={f.codigo}>{f.nome}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor="categoria">Categoria</label>
          <select
            id="categoria" name="categoria" className={campo}
            value={categoria}
            onChange={(e) => { setCategoria(e.target.value); setEscolhida(null); }}
          >
            {categorias.map((c) => (
              <option key={c.codigo} value={c.codigo}>{c.nome}</option>
            ))}
          </select>
        </div>
      </div>

      {abertasDaCategoria.length > 0 && (
        <ContasEmAbertoLista
          contas={abertasDaCategoria}
          escolhida={escolhida}
          hoje={hoje}
          onEscolher={escolher}
        />
      )}
      {escolhida && (
        <>
          <input type="hidden" name="contaFixaId" value={escolhida.id} />
          <input type="hidden" name="competencia" value={escolhida.competencia} />
        </>
      )}

      <div className="flex items-center gap-3">
        <Enviar texto={modo === 'pagamento' ? 'Lançar pagamento' : 'Lançar recebimento'} />
        <Recado estado={estado} />
      </div>
    </form>
  );
}

function FormTransferencia({ formas, hoje }: { formas: Forma[]; hoje: string }) {
  const [estado, acao] = useFormState(criarTransferencia, INICIAL);
  const contas = formas.filter((f) => f.tipo === 'conta');

  return (
    <form action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="tdata">Data</label>
          <input id="tdata" name="data" type="date" defaultValue={hoje} className={campo} />
        </div>
        <div>
          <label className={rotulo} htmlFor="tvalor">Valor</label>
          <input id="tvalor" name="valor" inputMode="decimal" placeholder="0,00" className={campo} autoComplete="off" />
        </div>
        <div>
          <label className={rotulo} htmlFor="de">De</label>
          <select id="de" name="de" defaultValue="Int" className={campo}>
            {contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor="para">Para</label>
          <select id="para" name="para" defaultValue="BB" className={campo}>
            {contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
          </select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Enviar texto="Transferir" />
        <Recado estado={estado} />
      </div>
      <p className="text-xs text-suave">
        Gera duas linhas amarradas: sai de uma conta e entra na outra. Apagar uma apaga as duas.
      </p>
    </form>
  );
}

/**
 * Pagar a fatura: data, valor e de onde saiu. A categoria e sempre "Pagamento
 * de fatura", decidida no servidor, e fica fora do gasto do mes: o gasto ja
 * contou em cada compra.
 *
 * O valor nao vem preenchido. O "em aberto" soma tudo o que passou no cartao,
 * inclusive o que ja caiu na fatura do mes que vem; quem sabe quanto veio a
 * fatura e o boleto. Os dois numeros ficam a um clique.
 */
function FormFatura({ formas, hoje, faturas }: { formas: Forma[]; hoje: string; faturas: Fatura[] }) {
  const [estado, acao] = useFormState(pagarFatura, INICIAL);
  const [cartao, setCartao] = useState(faturas[0]?.codigo ?? '');
  const [valor, setValor] = useState('');

  useEffect(() => {
    if (estado.ok) setValor('');
  }, [estado]);

  if (faturas.length === 0) {
    return <p className="text-sm text-suave">Nenhum cartão ativo.</p>;
  }

  const f = faturas.find((x) => x.codigo === cartao) ?? faturas[0];
  // Sai de uma conta, ou de OUTRO cartao. Nunca do proprio.
  const origens = formas.filter((x) => x.tipo === 'conta' || (x.tipo === 'cartao' && x.codigo !== f.codigo));
  const usar = (centavos: number) => setValor(formatarDinheiro(centavos, false));
  const chip = 'rounded border border-borda px-2 py-0.5 text-xs text-suave hover:bg-borda hover:text-texto';

  return (
    <form action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="fdata">Data</label>
          <input id="fdata" name="data" type="date" defaultValue={hoje} className={campo} />
        </div>
        <div>
          <label className={rotulo} htmlFor="fvalor">Valor pago</label>
          <input
            id="fvalor" name="valor" inputMode="decimal" placeholder="0,00" autoComplete="off"
            className={campo} value={valor} onChange={(e) => setValor(e.target.value)}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="fforma">Saiu de</label>
          <select id="fforma" name="forma" defaultValue="Int" className={campo}>
            {origens.map((x) => <option key={x.codigo} value={x.codigo}>{x.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor="fcartao">Fatura do</label>
          {faturas.length > 1 ? (
            <select
              id="fcartao" name="cartao" className={campo}
              value={cartao} onChange={(e) => setCartao(e.target.value)}
            >
              {faturas.map((x) => <option key={x.codigo} value={x.codigo}>{x.nome}</option>)}
            </select>
          ) : (
            <>
              <input type="hidden" name="cartao" value={f.codigo} />
              <p id="fcartao" className={`${campo} text-suave`}>{f.nome}</p>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-suave">
        <span>
          Em aberto <Dinheiro centavos={f.abertoCentavos} className="text-texto" />
        </span>
        {f.abertoCentavos > 0 && (
          <button type="button" className={chip} onClick={() => usar(f.abertoCentavos)}>Usar</button>
        )}
        {f.ultimaQuitacao && f.desdeAUltimaCentavos !== f.abertoCentavos && (
          <>
            <span>
              Desde a última quitação ({formatarData(f.ultimaQuitacao)}){' '}
              <Dinheiro centavos={f.desdeAUltimaCentavos} className="text-texto" />
            </span>
            {f.desdeAUltimaCentavos > 0 && (
              <button type="button" className={chip} onClick={() => usar(f.desdeAUltimaCentavos)}>Usar</button>
            )}
          </>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Enviar texto="Pagar fatura" />
        <Recado estado={estado} />
      </div>
      <p className="text-xs text-suave">
        Não entra no gasto do mês: cada compra no cartão já contou. O dinheiro sai da conta escolhida,
        e a fatura abate o valor pago.
      </p>
    </form>
  );
}

/** O valor da serie na data: o do ultimo dia com movimento ate ela. */
function naData(serie: [string, number][] | undefined, data: string): number {
  let v = 0;
  for (const [d, acumulado] of serie ?? []) {
    if (d > data) break;
    v = acumulado;
  }
  return v;
}

/**
 * O acerto de saldo: o valor que o banco mostra, e o app lanca a diferenca
 * como um gasto so (ou um recebimento, se o banco tem mais). A conta e a
 * mesma que se fazia de cabeca: o que o app diz menos o que o banco diz.
 *
 * A previa usa a serie dia a dia, para funcionar em qualquer data. Quem grava
 * refaz a conta no servidor, com as mesmas funcoes do Resumo.
 */
function FormAcerto({
  formas, categorias, hoje, series,
}: {
  formas: Forma[];
  categorias: Categoria[];
  hoje: string;
  series: Record<string, [string, number][]>;
}) {
  const [estado, acao] = useFormState(lancarAcerto, INICIAL);
  const opcoes = formas.filter((f) => f.codigo in series);
  const [data, setData] = useState(hoje);
  const [forma, setForma] = useState(opcoes[0]?.codigo ?? '');
  const [banco, setBanco] = useState('');
  const [categoria, setCategoria] = useState('Sup');

  useEffect(() => {
    if (estado.ok) setBanco('');
  }, [estado]);

  const ehCartao = opcoes.find((f) => f.codigo === forma)?.tipo === 'cartao';
  const noApp = naData(series[forma], data);
  const noBanco = lerDinheiro(banco.replace(/R\$|\s/g, ''));
  // Positivo: gastou mais do que foi lancado.
  const gasto = noBanco === null ? null : ehCartao ? noBanco - noApp : noApp - noBanco;
  const nomeCat = categorias.find((c) => c.codigo === categoria)?.nome ?? categoria;

  return (
    <form action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="adata">Data</label>
          <input
            id="adata" name="data" type="date" className={campo}
            value={data} onChange={(e) => setData(e.target.value)}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="aforma">Conta ou cartão</label>
          <select
            id="aforma" name="forma" className={campo}
            value={forma} onChange={(e) => setForma(e.target.value)}
          >
            {opcoes.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor="abanco">
            {ehCartao ? 'Em aberto no banco' : 'Saldo no banco'}
          </label>
          <input
            id="abanco" name="banco" inputMode="decimal" placeholder="0,00" autoComplete="off"
            className={campo} value={banco} onChange={(e) => setBanco(e.target.value)}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="acategoria">Categoria</label>
          <select
            id="acategoria" name="categoria" className={campo}
            value={categoria} onChange={(e) => setCategoria(e.target.value)}
          >
            {categorias.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded border border-borda p-3 text-sm">
        <p className="text-suave">
          {ehCartao ? 'Em aberto no app' : 'Saldo no app'} em {formatarData(data || hoje)}:{' '}
          <Dinheiro centavos={noApp} className="text-texto" />
        </p>
        {gasto === null ? (
          <p className="mt-1 text-xs text-suave">
            Digite o valor que o banco mostra para ver a diferença.
          </p>
        ) : gasto === 0 ? (
          <p className="mt-1 text-verde">Bate com o banco. Nada a lançar.</p>
        ) : (
          <p className="mt-1">
            {gasto > 0 ? 'Vai lançar um gasto de ' : 'Vai lançar um recebimento de '}
            <Dinheiro centavos={Math.abs(gasto)} className={gasto > 0 ? 'text-vermelho' : 'text-verde'} />
            {' '}em {nomeCat}.
          </p>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Enviar texto="Lançar acerto" />
        <Recado estado={estado} />
      </div>
      <p className="text-xs text-suave">
        {ehCartao
          ? 'No cartão, use o total em aberto: a fatura atual mais as próximas, que é o que o app soma.'
          : 'Lance antes os gastos que merecem linha própria. O acerto fica com o que sobrou.'}
      </p>
    </form>
  );
}

const mesmaConta = (a: ContaEmAberto | null, b: ContaEmAberto) =>
  !!a && a.id === b.id && a.competencia === b.competencia;

/**
 * As contas fixas da categoria escolhida que ainda nao foram quitadas: deste
 * mes e as atrasadas dos anteriores. Escolher uma amarra o pagamento a ela, e
 * "parcial" deixa a conta em aberto pelo que faltar.
 */
function ContasEmAbertoLista({
  contas, escolhida, hoje, onEscolher,
}: {
  contas: ContaEmAberto[];
  escolhida: ContaEmAberto | null;
  hoje: string;
  onEscolher: (c: ContaEmAberto | null) => void;
}) {
  const mesAtual = hoje.slice(0, 7);
  return (
    <div className="rounded border border-borda p-3">
      <p className={rotulo}>Contas fixas em aberto. Escolha uma para pagar</p>
      <ul className="space-y-1">
        {contas.map((c) => {
          const sel = mesmaConta(escolhida, c);
          const [status, cor] = c.pagoCentavos > 0
            ? [`Parcial: pago ${formatarDinheiro(c.pagoCentavos)}, falta ${formatarDinheiro(c.restanteCentavos)}`,
               c.vencimento < hoje ? 'text-vermelho' : 'text-amarelo']
            : c.vencimento < hoje
              ? [`Atrasada, venceu em ${formatarDataCurta(c.vencimento)}`, 'text-vermelho']
              : c.vencimento === hoje
                ? ['Vence hoje', 'text-amarelo']
                : [`Vence em ${formatarDataCurta(c.vencimento)}`, 'text-suave'];
          return (
            <li key={`${c.id}-${c.competencia}`}>
              <button
                type="button"
                onClick={() => onEscolher(sel ? null : c)}
                aria-pressed={sel}
                className={`flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm transition-colors ${
                  sel ? 'bg-azul/15 ring-1 ring-azul' : 'hover:bg-borda'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {c.nome}
                    {c.competencia !== mesAtual && (
                      <span className="text-xs text-suave">
                        {' '}· de {formatarMes(c.competencia).split(' ')[0].toLowerCase()}
                      </span>
                    )}
                  </span>
                  <span className={`block text-xs ${cor}`}>{status}</span>
                </span>
                <Dinheiro centavos={c.restanteCentavos || c.valorCentavos} className="shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>

      {escolhida && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-borda pt-2">
          <label className="flex items-center gap-2 text-xs text-suave">
            <input type="checkbox" name="parcial" className="accent-azul" />
            Pagamento parcial. A conta continua em aberto pelo que faltar.
          </label>
          <button
            type="button"
            onClick={() => onEscolher(null)}
            className="text-xs text-azul hover:underline"
          >
            Não é conta fixa
          </button>
        </div>
      )}
    </div>
  );
}
