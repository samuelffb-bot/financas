'use client';

import { useState, useEffect, useRef, useCallback, useTransition } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import Link from 'next/link';
import {
  salvarContaFixa, arquivarContaFixa, apagarContaFixa, type Resultado,
} from '@/app/acoes';
import { Cartao, Dinheiro, Etiqueta, Vazio, campo, rotulo, botao } from '@/components/ui';
import { BotaoApagar } from '@/components/BotaoApagar';
import { formatarDinheiro, plural } from '@/lib/dinheiro';
import { formatarData, formatarMes } from '@/lib/datas';
import { nomeDaForma, nomeDaCategoria, type Forma, type Categoria } from '@/lib/dominio';
import type { ContaFixa, SugestaoContaFixa } from '@/lib/consultas';

const INICIAL: Resultado = {};

interface Valores {
  id: number | null;
  nome: string;
  valor: string;
  dia: string;
  forma: string;
  categoria: string;
  desde: string;
}

const secundario =
  'rounded border border-borda px-2.5 py-1 text-xs text-suave hover:bg-borda hover:text-texto '
  + 'disabled:opacity-50';

/**
 * Cadastro de contas fixas. O formulario, as sugestoes do historico e a lista
 * dividem um estado so (o rascunho), porque "Editar" e "Usar" na lista enchem
 * o formulario la em cima.
 */
export function CadastroContasFixas({
  contas,
  sugestoes,
  formas,
  categorias,
  pessoas,
  mes,
}: {
  contas: ContaFixa[];
  sugestoes: SugestaoContaFixa[];
  formas: Forma[];
  categorias: Categoria[];
  pessoas: string[];
  mes: string;
}) {
  const vazio: Valores = {
    id: null, nome: '', valor: '', dia: '', forma: 'Int', categoria: 'Cont', desde: mes,
  };
  // A chave remonta o formulario: os campos sao nao controlados, e so assim
  // "Editar" outra conta troca o que esta escrito neles.
  const [rascunho, setRascunho] = useState({ chave: 0, valores: vazio });
  const [recado, setRecado] = useState('');
  const topo = useRef<HTMLDivElement>(null);

  function preencher(valores: Valores) {
    setRascunho((r) => ({ chave: r.chave + 1, valores }));
    setRecado('');
    topo.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const salvo = useCallback((msg: string) => {
    setRascunho((r) => ({ chave: r.chave + 1, valores: { ...vazio } }));
    setRecado(msg);
    // `vazio` so depende de `mes`, que nao muda sem recarregar a pagina.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes]);

  const ativas = contas.filter((c) => c.ativa);
  const arquivadas = contas.filter((c) => !c.ativa);
  const totalMensal = ativas.reduce((s, c) => s + c.valorCentavos, 0);
  const editando = rascunho.valores.id !== null ? rascunho.valores.nome : null;

  return (
    <div className="space-y-4">
      <div ref={topo} className="scroll-mt-4">
        <Cartao
          titulo={editando ? `Editando ${editando}` : 'Nova conta fixa'}
          acao={
            <Link href="/contas-fixas" className="text-xs text-azul hover:underline">
              Ir para o pagamento
            </Link>
          }
        >
          <Formulario
            key={rascunho.chave}
            valores={rascunho.valores}
            formas={formas}
            categorias={categorias}
            pessoas={pessoas}
            onSalvo={salvo}
            onCancelar={editando ? () => preencher(vazio) : undefined}
          />
          {recado && <p className="mt-2 text-sm text-verde">{recado}</p>}
        </Cartao>
      </div>

      {/* --------------------------------------------- achadas no histórico */}
      {sugestoes.length > 0 && (
        <Cartao titulo="Parecem contas fixas no seu histórico">
          <p className="mb-2 text-xs text-suave">
            Pagas em Contas fixas em dois meses ou mais, e ainda sem cadastro.
            Usar preenche o formulário com o último pagamento. Nada é gravado até você cadastrar.
          </p>
          <ul className="divide-y divide-borda">
            {sugestoes.map((s) => (
              <li key={s.nome} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.nome}</span>
                  <span className="block truncate text-xs text-suave">
                    {s.meses} {plural(s.meses, 'mês', 'meses')}. Último em {formatarData(s.ultima)},{' '}
                    no {nomeDaForma(s.forma)}
                  </span>
                </span>
                <Dinheiro centavos={s.valorCentavos} className="shrink-0" />
                <button
                  type="button"
                  className={secundario}
                  onClick={() => preencher({
                    id: null,
                    nome: s.nome,
                    valor: formatarDinheiro(s.valorCentavos, false),
                    dia: String(Number(s.ultima.slice(8))),
                    forma: formas.some((f) => f.codigo === s.forma) ? s.forma : 'Int',
                    categoria: 'Cont',
                    desde: mes,
                  })}
                >
                  Usar
                </button>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {/* ------------------------------------------------------ cadastradas */}
      <Cartao
        titulo={`${ativas.length} ${plural(ativas.length, 'conta ativa', 'contas ativas')}`}
        acao={
          ativas.length > 0 && (
            <span className="text-xs text-suave">
              Previsto por mês <Dinheiro centavos={totalMensal} className="text-texto" />
            </span>
          )
        }
      >
        {contas.length === 0 ? (
          <Vazio>Nenhuma conta fixa cadastrada ainda.</Vazio>
        ) : (
          <ul className="divide-y divide-borda">
            {[...ativas, ...arquivadas].map((c) => (
              <LinhaCadastro
                key={c.id}
                conta={c}
                onEditar={() => preencher({
                  id: c.id,
                  nome: c.nome,
                  valor: formatarDinheiro(c.valorCentavos, false),
                  dia: String(c.diaVencimento),
                  forma: c.forma,
                  categoria: c.categoria,
                  desde: c.desde,
                })}
              />
            ))}
          </ul>
        )}
      </Cartao>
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

function Formulario({
  valores, formas, categorias, pessoas, onSalvo, onCancelar,
}: {
  valores: Valores;
  formas: Forma[];
  categorias: Categoria[];
  pessoas: string[];
  onSalvo: (msg: string) => void;
  onCancelar?: () => void;
}) {
  const [estado, acao] = useFormState(salvarContaFixa, INICIAL);

  useEffect(() => {
    if (estado.ok) onSalvo(estado.ok);
  }, [estado, onSalvo]);

  return (
    <form action={acao} className="space-y-3">
      {valores.id !== null && <input type="hidden" name="id" value={valores.id} />}

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor="cf-nome">Nome</label>
          <input
            id="cf-nome" name="nome" list="cf-pessoas" autoComplete="off"
            placeholder="Unimed, Claro, Aluguel" defaultValue={valores.nome} className={campo}
          />
          <datalist id="cf-pessoas">
            {pessoas.map((p) => <option key={p} value={p} />)}
          </datalist>
        </div>
        <div>
          <label className={rotulo} htmlFor="cf-valor">Valor previsto</label>
          <input
            id="cf-valor" name="valor" inputMode="decimal" placeholder="0,00" autoComplete="off"
            defaultValue={valores.valor} className={campo}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="cf-dia">Vence no dia</label>
          <input
            id="cf-dia" name="dia" type="number" min={1} max={31} inputMode="numeric"
            placeholder="10" defaultValue={valores.dia} className={campo}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="cf-forma">Costuma pagar com</label>
          <select id="cf-forma" name="forma" defaultValue={valores.forma} className={campo}>
            {formas.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor="cf-categoria">Categoria</label>
          <select id="cf-categoria" name="categoria" defaultValue={valores.categoria} className={campo}>
            {categorias.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor="cf-desde">Cobra a partir de</label>
          <input
            id="cf-desde" name="desde" type="month" defaultValue={valores.desde} className={campo}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Enviar texto={valores.id !== null ? 'Salvar alterações' : 'Cadastrar'} />
        {onCancelar && (
          <button type="button" onClick={onCancelar} className={secundario}>
            Cancelar edição
          </button>
        )}
        {estado.erro && <p className="text-sm text-vermelho">{estado.erro}</p>}
      </div>

      {valores.id !== null && (
        <p className="text-xs text-suave">
          Mudar valor, forma ou categoria vale para os próximos pagamentos. O que já foi pago continua como foi.
        </p>
      )}
    </form>
  );
}

function LinhaCadastro({ conta, onEditar }: { conta: ContaFixa; onEditar: () => void }) {
  const [rodando, iniciar] = useTransition();
  const arquivada = !conta.ativa;

  return (
    <li className={`flex items-center gap-2 py-2 text-sm sm:gap-3 ${arquivada ? 'text-suave' : ''}`}>
      <span className="w-11 shrink-0 tabular text-xs text-suave">dia {conta.diaVencimento}</span>

      <span className="min-w-0 flex-1">
        <span className="block truncate">
          {conta.nome}
          {arquivada && <span className="text-xs"> · arquivada</span>}
        </span>
        <span className="block truncate text-xs text-suave">
          Desde {formatarMes(conta.desde).toLowerCase()}
          {conta.ultimoPagamento
            ? `. Último pagamento em ${formatarData(conta.ultimoPagamento)}`
            : '. Nunca paga pelo painel'}
        </span>
      </span>

      <span className="hidden shrink-0 gap-1 sm:flex">
        {conta.categoria !== 'Cont' && <Etiqueta>{nomeDaCategoria(conta.categoria)}</Etiqueta>}
        <Etiqueta>{nomeDaForma(conta.forma)}</Etiqueta>
      </span>

      <Dinheiro centavos={conta.valorCentavos} className="shrink-0" />

      <span className="flex shrink-0 items-center gap-1">
        {!arquivada && (
          <button type="button" onClick={onEditar} className={secundario}>Editar</button>
        )}
        <button
          type="button"
          disabled={rodando}
          onClick={() => iniciar(() => arquivarContaFixa(conta.id, !arquivada))}
          className={secundario}
          title={arquivada ? undefined : 'Sai dos próximos meses. O que já foi pago continua aparecendo'}
        >
          {arquivada ? 'Reativar' : 'Arquivar'}
        </button>
        {/* Conta que ja foi paga nao se apaga: arquiva. Os pagamentos dela
            ficariam apontando para o nada. */}
        {conta.pagamentos === 0 && <BotaoApagar acao={() => apagarContaFixa(conta.id)} />}
      </span>
    </li>
  );
}
