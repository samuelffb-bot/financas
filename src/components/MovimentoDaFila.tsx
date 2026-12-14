'use client';

import { useRef, useState, useTransition } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { confirmarMovimento, ligarMovimento, ignorarMovimento } from '@/app/acoes-fila';
import type { Resultado } from '@/app/acoes';
import { campo, rotulo, botao, Dinheiro } from '@/components/ui';
import { formatarDinheiro, lerDinheiro } from '@/lib/dinheiro';
import { formatarDataCurta, formatarMes } from '@/lib/datas';
import { CampoAluno } from '@/components/CampoAluno';
import type { ContaEmAberto } from '@/lib/consultas';
import { nomeDaCategoria, type Categoria } from '@/lib/dominio';
import { categoriaValeNaFila, CATEGORIAS_DE_DIVIDA } from '@/lib/fila-regras';
import type { ItemDaFila, Parte } from '@/lib/fila';

const INICIAL: Resultado = {};

interface PessoaOpcao { id: number; nome: string }

type ParteNaTela = Parte & { chave: number; nova: boolean };

const discreto =
  'rounded border border-borda px-2.5 py-1 text-xs text-suave hover:bg-borda hover:text-texto';

function Enviar({ texto, travado = false }: { texto: string; travado?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || travado} className={botao}>
      {pending ? 'Salvando' : texto}
    </button>
  );
}

export function MovimentoDaFila({
  item, cartao, categorias, pessoas, contasAbertas,
}: {
  item: ItemDaFila;
  cartao: boolean;
  categorias: Categoria[];
  pessoas: PessoaOpcao[];
  contasAbertas: ContaEmAberto[];
}) {
  const total = Math.abs(item.restanteCentavos);
  // Se ha um lancamento solto de mesmo valor, o risco e lancar em dobro.
  const mesmoValor = item.candidatos.some((c) => c.centavos === item.restanteCentavos);
  // Ligado passou do valor (ou virou o sentido): nao ha parte que conserte.
  const passou = (item.tipo === 'recebimento' ? 1 : -1) * item.restanteCentavos < 0;

  const [aberto, setAberto] = useState(false);
  const [modo, setModo] = useState<'lancar' | 'ligar'>(mesmoValor ? 'ligar' : 'lancar');
  const [ignorando, iniciar] = useTransition();

  return (
    <li className="py-3">
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        aria-expanded={aberto}
        className="flex w-full items-center gap-3 text-left"
      >
        <span className="w-11 shrink-0 tabular text-xs text-suave">
          {formatarDataCurta(item.data)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{item.contraparte || item.descricao || '.'}</span>
          {item.contraparte && item.descricao && (
            <span className="block truncate text-xs text-suave">{item.descricao}</span>
          )}
          {item.parcela === 1 && item.parcelas !== null && (
            <span className="block text-xs text-suave">
              Compra em {item.parcelas} parcelas de {formatarDinheiro(item.centavos)}. Entra o
              total, na data da compra.
            </span>
          )}
          {item.ligados > 0 && (
            <span className="block text-xs text-amarelo">
              Incompleto. {passou ? 'O ligado passa do valor.' : `Falta ${formatarDinheiro(total)}.`}
            </span>
          )}
          {mesmoValor && (
            <span className="block text-xs text-amarelo">Talvez você já tenha lançado.</span>
          )}
          {item.parecidoComSumido && (
            <span className="block text-xs text-amarelo">
              Parecido com um movimento que o banco deixou de mostrar. Confira antes de lançar.
            </span>
          )}
          {item.sumiu === 1 && (
            <span className="block text-xs text-amarelo">O banco deixou de mostrar este movimento.</span>
          )}
        </span>
        <Dinheiro
          centavos={item.tipo === 'recebimento' ? item.pedidoCentavos : -item.pedidoCentavos}
          sinal
          className="shrink-0"
        />
      </button>

      {aberto && (
        <div className="mt-3 space-y-3 rounded border border-borda p-3">
          <div className="flex flex-wrap gap-1">
            {!passou && (
              <button
                type="button"
                onClick={() => setModo('lancar')}
                className={modo === 'lancar' ? `${botao} !py-1 !text-xs` : discreto}
              >
                Lançar
              </button>
            )}
            {item.candidatos.length > 0 && (
              <button
                type="button"
                onClick={() => setModo('ligar')}
                className={modo === 'ligar' ? `${botao} !py-1 !text-xs` : discreto}
              >
                Já lancei
              </button>
            )}
            {item.ligados === 0 && (
              <button
                type="button"
                disabled={ignorando}
                onClick={() => iniciar(() => ignorarMovimento(item.id))}
                className={`${discreto} ml-auto disabled:opacity-50`}
              >
                Ignorar
              </button>
            )}
          </div>

          {cartao && item.tipo === 'recebimento' && (
            <p className="text-xs text-suave">
              Se é o pagamento da fatura, lance na aba Fatura de Lançamentos (se ainda não lançou
              pela Inter) e use Já lancei aqui. Lançar aqui serve para estorno.
            </p>
          )}

          {passou ? (
            <p className="text-sm text-suave">
              Corrija o valor em Lançamentos, ou desfaça a ligação abaixo.
            </p>
          ) : modo === 'ligar' && item.candidatos.length > 0 ? (
            <FormLigar item={item} />
          ) : (
            <FormPartes
              item={item}
              total={total}
              categorias={categorias}
              pessoas={pessoas}
              contasAbertas={item.tipo === 'pagamento' ? contasAbertas : []}
            />
          )}
        </div>
      )}
    </li>
  );
}

function FormLigar({ item }: { item: ItemDaFila }) {
  const [estado, acao] = useFormState(ligarMovimento, INICIAL);
  return (
    <form action={acao} className="space-y-2">
      <input type="hidden" name="movimento" value={item.id} />
      <p className="text-xs text-suave">
        Marque o que você já digitou e é este movimento. Nada novo é lançado.
      </p>
      <ul className="max-h-60 space-y-1 overflow-y-auto">
        {item.candidatos.map((c) => (
          <li key={c.id}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="lancamento" value={c.id} />
              <span className="w-11 shrink-0 tabular text-xs text-suave">
                {formatarDataCurta(c.data)}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {c.pessoa || c.descricao || '.'}
                <span className="text-xs text-suave"> {nomeDaCategoria(c.categoria)}</span>
              </span>
              <Dinheiro centavos={c.centavos} sinal className="shrink-0" />
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Enviar texto="Ligar marcados" />
        {estado.erro && <p className="text-sm text-vermelho">{estado.erro}</p>}
      </div>
    </form>
  );
}

function FormPartes({
  item, total, categorias, pessoas, contasAbertas,
}: {
  item: ItemDaFila;
  total: number;
  categorias: Categoria[];
  pessoas: PessoaOpcao[];
  contasAbertas: ContaEmAberto[];
}) {
  const [estado, acao] = useFormState(confirmarMovimento, INICIAL);
  const proxima = useRef(1);
  const nova = (valor: string, categoria = ''): ParteNaTela => ({
    chave: proxima.current++,
    valor, categoria, pessoa: '', pessoaId: null, descricao: '', contaFixa: null, nova: false,
  });
  const [partes, setPartes] = useState<ParteNaTela[]>(() => [{
    chave: 0, valor: formatarDinheiro(total, false),
    categoria: '', pessoa: '', pessoaId: null, descricao: '', contaFixa: null, nova: false,
  }]);

  const mudar = (chave: number, troca: Partial<ParteNaTela>) =>
    setPartes((atuais) => atuais.map((p) => (p.chave === chave ? { ...p, ...troca } : p)));

  const falta = total - partes.reduce((s, p) => s + (lerDinheiro(p.valor) ?? 0), 0);
  const opcoes = categorias.filter((c) => categoriaValeNaFila(c.codigo, item.tipo));

  /** Metade sua, metade de quem vai te devolver. O centavo impar fica com voce. */
  function aoMeio() {
    const outra = Math.floor(total / 2);
    setPartes([
      { ...partes[0], valor: formatarDinheiro(total - outra, false) },
      nova(formatarDinheiro(outra, false), 'Dev'),
    ]);
  }

  return (
    <form action={acao} className="space-y-3">
      <input type="hidden" name="movimento" value={item.id} />
      <input type="hidden" name="partes" value={JSON.stringify(partes)} />

      {partes.map((p) => {
        const divida = CATEGORIAS_DE_DIVIDA.has(p.categoria);
        const fixa = p.contaFixa;
        const chaveFixa = fixa ? `${fixa.id} ${fixa.competencia}` : '';
        const escolhida = contasAbertas.find((x) => `${x.id} ${x.competencia}` === chaveFixa);
        // A mesma conta aberta em outro mes: as opcoes so diferem no nome do
        // mes, e a mais antiga vem primeiro.
        const outrosMeses = fixa
          ? contasAbertas.filter((x) => x.id === fixa.id && x.competencia !== fixa.competencia)
          : [];
        return (
          <div key={p.chave} className="space-y-2 border-b border-borda pb-3">
          {contasAbertas.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Conta fixa" value={chaveFixa} className={`${campo} sm:!w-auto`}
                onChange={(e) => {
                  const nova = contasAbertas.find((x) => `${x.id} ${x.competencia}` === e.target.value);
                  mudar(p.chave, {
                    contaFixa: nova
                      ? { id: nova.id, competencia: nova.competencia, parcial: false }
                      : null,
                    categoria: '', pessoa: '', pessoaId: null, nova: false,
                  });
                }}
              >
                <option value="">Não é conta fixa</option>
                {contasAbertas.map((x) => (
                  <option key={`${x.id} ${x.competencia}`} value={`${x.id} ${x.competencia}`}>
                    {x.nome}, {formatarMes(x.competencia)}, falta {formatarDinheiro(x.restanteCentavos)}
                  </option>
                ))}
              </select>
              {fixa && (
                <label className="flex items-center gap-2 text-xs text-suave">
                  <input
                    type="checkbox" checked={fixa.parcial}
                    onChange={(e) => mudar(p.chave, {
                      contaFixa: { ...fixa, parcial: e.target.checked },
                    })}
                  />
                  Pagamento parcial, a conta continua em aberto
                </label>
              )}
              {escolhida && (
                <span className="text-xs text-suave">
                  {escolhida.nome} entra como {nomeDaCategoria(escolhida.categoria)}.
                </span>
              )}
              {escolhida && outrosMeses.length > 0 && (
                <p className="w-full text-sm text-amarelo">
                  Você está pagando {formatarMes(escolhida.competencia)}. {escolhida.nome} também
                  está em aberto em{' '}
                  {outrosMeses.map((x) => formatarMes(x.competencia)).join(' e ')}.
                </p>
              )}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-[7rem_1fr_1fr_1fr_auto] [&>*]:min-w-0">
            <div>
              <label className={rotulo} htmlFor={`valor-${item.id}-${p.chave}`}>Valor</label>
              <input
                id={`valor-${item.id}-${p.chave}`} inputMode="decimal" autoComplete="off"
                value={p.valor} className={campo}
                onChange={(e) => mudar(p.chave, { valor: e.target.value })}
              />
            </div>
            {!fixa && (
              <>
                <div>
                  <label className={rotulo} htmlFor={`cat-${item.id}-${p.chave}`}>Categoria</label>
                  <select
                    id={`cat-${item.id}-${p.chave}`} value={p.categoria} className={campo}
                    onChange={(e) => mudar(p.chave, {
                      categoria: e.target.value, pessoa: '', pessoaId: null, nova: false,
                    })}
                  >
                    <option value="">Escolha</option>
                    {opcoes.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
                  </select>
                </div>
                <div>
                  <label className={rotulo} htmlFor={`pessoa-${item.id}-${p.chave}`}>
                    {divida ? 'Pessoa' : item.tipo === 'pagamento' ? 'Para quem, ou o quê' : 'De quem'}
                  </label>
                  {divida ? (
                    <CampoAluno
                      key={p.categoria}
                      id={`pessoa-${item.id}-${p.chave}`}
                      nome="pessoaDaParte"
                      quem="pessoa"
                      opcoes={pessoas}
                      valor={p.pessoaId === null ? '' : String(p.pessoaId)}
                      onEscolher={(id) => mudar(p.chave, {
                        pessoaId: Number(id) || null, pessoa: '', nova: false,
                      })}
                      criacao={{
                        nome: p.nova ? p.pessoa : '',
                        onCriar: (nome) => mudar(p.chave, {
                          pessoaId: null, pessoa: nome, nova: true,
                        }),
                      }}
                    />
                  ) : (
                    <input
                      id={`pessoa-${item.id}-${p.chave}`} className={campo} autoComplete="off"
                      list="pessoas-da-fila" placeholder="Opcional"
                      value={p.pessoa}
                      onChange={(e) => mudar(p.chave, { pessoa: e.target.value })}
                    />
                  )}
                </div>
              </>
            )}
            <div>
              <label className={rotulo} htmlFor={`desc-${item.id}-${p.chave}`}>Descrição</label>
              <input
                id={`desc-${item.id}-${p.chave}`} className={campo} autoComplete="off"
                value={p.descricao}
                onChange={(e) => mudar(p.chave, { descricao: e.target.value })}
              />
            </div>
            <div className="flex items-end">
              {partes.length > 1 && (
                <button
                  type="button" aria-label="Tirar esta parte" className={discreto}
                  onClick={() => setPartes(partes.filter((x) => x.chave !== p.chave))}
                >
                  ×
                </button>
              )}
            </div>
          </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-2">
        {item.tipo === 'pagamento' && partes.length === 1 && (
          <button type="button" className={discreto} onClick={aoMeio}>
            Rachar ao meio
          </button>
        )}
        <button
          type="button" className={discreto}
          onClick={() => setPartes([...partes, nova(falta > 0 ? formatarDinheiro(falta, false) : '')])}
        >
          Adicionar parte
        </button>
        <span className={`tabular text-xs ${falta === 0 ? 'text-verde' : 'text-amarelo'}`}>
          {falta >= 0
            ? `Falta distribuir ${formatarDinheiro(falta)}`
            : `Passou ${formatarDinheiro(-falta)}`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Enviar texto="Confirmar" travado={falta !== 0} />
        {estado.erro && <p className="text-sm text-vermelho">{estado.erro}</p>}
      </div>
    </form>
  );
}
