'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { editarLancamento, editarAula, type Resultado } from '@/app/acoes';
import { campo, rotulo, botao } from '@/components/ui';
import { formatarDinheiro } from '@/lib/dinheiro';
import { nomeDaForma, CATEGORIAS_INTERNAS, type Forma, type Categoria } from '@/lib/dominio';
import type { Lancamento, AulaLinha } from '@/lib/consultas';

const INICIAL: Resultado = {};

// --------------------------------------------------------------- opções
interface Opcoes {
  formas: Forma[];
  categorias: Categoria[];
  pessoas: string[];
  alunos: { id: number; nome: string }[];
}

const OpcoesCtx = createContext<Opcoes>({ formas: [], categorias: [], pessoas: [], alunos: [] });

/**
 * As listas dos formularios de edicao, UMA vez por pagina. Passadas linha a
 * linha, a lista de pessoas iria repetida no payload para cada lancamento.
 */
export function OpcoesDeEdicao({ children, ...opcoes }: Opcoes & { children: React.ReactNode }) {
  return (
    <OpcoesCtx.Provider value={opcoes}>
      <datalist id="edicao-pessoas">
        {opcoes.pessoas.map((p) => <option key={p} value={p} />)}
      </datalist>
      {children}
    </OpcoesCtx.Provider>
  );
}

// --------------------------------------------------------------- a linha
const FecharCtx = createContext<() => void>(() => {});

/**
 * Uma linha de lista com o lapis de editar. O conteudo da linha continua
 * vindo do servidor (`children`); o formulario abre embaixo dela e fecha
 * sozinho quando salva.
 */
export function LinhaComEdicao({
  children,
  editor,
  apagar,
  className = '',
}: {
  children: React.ReactNode;
  editor: React.ReactNode;
  apagar?: React.ReactNode;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <li className="py-1.5">
      <div className={`flex items-center gap-2 text-sm sm:gap-3 ${className}`}>
        {children}
        <button
          type="button"
          onClick={() => setAberto((a) => !a)}
          aria-label={aberto ? 'Fechar edição' : 'Editar'}
          aria-expanded={aberto}
          title="Editar"
          className={`shrink-0 rounded px-2 py-1 text-xs hover:bg-borda hover:text-texto ${
            aberto ? 'bg-borda text-texto' : 'text-suave'
          }`}
        >
          {/* U+FE0E pede a versao de texto: sem ele o Windows desenha um
              emoji amarelo, fora do tom do x ao lado. */}
          {'✎︎'}
        </button>
        {apagar}
      </div>
      {aberto && (
        <FecharCtx.Provider value={() => setAberto(false)}>
          <div className="mt-2 rounded border border-borda p-3">{editor}</div>
        </FecharCtx.Provider>
      )}
    </li>
  );
}

function Rodape({ estado }: { estado: Resultado }) {
  const { pending } = useFormStatus();
  const fechar = useContext(FecharCtx);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="submit" disabled={pending} className={botao}>
        {pending ? 'Salvando' : 'Salvar'}
      </button>
      <button
        type="button"
        onClick={fechar}
        className="rounded border border-borda px-2.5 py-1.5 text-xs text-suave hover:bg-borda hover:text-texto"
      >
        Cancelar
      </button>
      {estado.erro && <p className="text-xs text-vermelho">{estado.erro}</p>}
    </div>
  );
}

/** Fecha o formulario quando a acao volta com sucesso. */
function useFecharNoSucesso(estado: Resultado) {
  const fechar = useContext(FecharCtx);
  useEffect(() => {
    if (estado.ok) fechar();
  }, [estado, fechar]);
}

/** Inclui a forma atual na lista quando ela nao esta la (um migrado com forma
 *  virtual, uma compra antiga no Cartao conjunto, que foi aposentado), para a
 *  edicao nao trocar a forma sem ninguem pedir. */
function comAtual(formas: Forma[], atual: string): Forma[] {
  return formas.some((f) => f.codigo === atual)
    ? formas
    : [{ codigo: atual, nome: nomeDaForma(atual), tipo: 'virtual', ordem: 0 }, ...formas];
}

const grade = 'grid gap-3 sm:grid-cols-4 [&>*]:min-w-0';

// --------------------------------------------------------- lançamento
/**
 * O formulario muda com o que o lancamento E, e o servidor decide pela mesma
 * regra olhando o banco (`editarLancamento`). Aqui so escolhe os campos.
 */
export function EditorLancamento({ lancamento: l }: { lancamento: Lancamento }) {
  const { formas, categorias, alunos } = useContext(OpcoesCtx);
  const [estado, acao] = useFormState(editarLancamento, INICIAL);
  useFecharNoSucesso(estado);

  const id = `e${l.id}`;
  const valor = (
    <div>
      <label className={rotulo} htmlFor={`${id}-valor`}>Valor</label>
      <input
        id={`${id}-valor`} name="valor" inputMode="decimal" autoComplete="off"
        defaultValue={formatarDinheiro(l.centavos, false)} className={campo}
      />
    </div>
  );
  const data = (
    <div>
      <label className={rotulo} htmlFor={`${id}-data`}>Data</label>
      <input id={`${id}-data`} name="data" type="date" defaultValue={l.data} className={campo} />
    </div>
  );
  const contas = formas.filter((f) => f.tipo === 'conta');

  // ---- transferência: as duas pontas
  if (l.transferenciaId) {
    const de = l.tipo === 'pagamento' ? l.forma : (l.formaDoPar ?? '');
    const para = l.tipo === 'pagamento' ? (l.formaDoPar ?? '') : l.forma;
    return (
      <form action={acao} className="space-y-3">
        <input type="hidden" name="id" value={l.id} />
        <div className={grade}>
          {data}
          {valor}
          <div>
            <label className={rotulo} htmlFor={`${id}-de`}>De</label>
            <select id={`${id}-de`} name="de" defaultValue={de} className={campo}>
              {contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} htmlFor={`${id}-para`}>Para</label>
            <select id={`${id}-para`} name="para" defaultValue={para} className={campo}>
              {contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-suave">Transferência: salvar corrige as duas pontas.</p>
        <Rodape estado={estado} />
      </form>
    );
  }

  // ---- pagamento de conta fixa
  if (l.contaFixaId !== null) {
    const pagar = formas.filter((f) => f.tipo === 'conta' || f.tipo === 'cartao');
    return (
      <form action={acao} className="space-y-3">
        <input type="hidden" name="id" value={l.id} />
        <div className={grade}>
          {valor}
          {data}
          <div>
            <label className={rotulo} htmlFor={`${id}-forma`}>Saiu de</label>
            <select id={`${id}-forma`} name="forma" defaultValue={l.forma} className={campo}>
              {comAtual(pagar, l.forma).map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-suave">
          <input type="checkbox" name="parcial" defaultChecked={l.parcial === 1} className="accent-azul" />
          Pagamento parcial. A conta continua em aberto pelo que faltar do previsto.
        </label>
        <p className="text-xs text-suave">
          Pagamento da conta fixa {l.pessoa}. Para trocar a conta, desvincule no painel de Contas fixas.
        </p>
        <Rodape estado={estado} />
      </form>
    );
  }

  // ---- pagamento de fatura: sem categoria, como na aba Fatura
  if (l.quitaCartao) {
    const cartoes = comAtual(formas.filter((f) => f.tipo === 'cartao'), l.quitaCartao);
    const origens = comAtual(
      formas.filter((f) => f.tipo === 'conta' || (f.tipo === 'cartao' && f.codigo !== l.quitaCartao)),
      l.forma,
    );
    return (
      <form action={acao} className="space-y-3">
        <input type="hidden" name="id" value={l.id} />
        <div className={grade}>
          {data}
          {valor}
          <div>
            <label className={rotulo} htmlFor={`${id}-forma`}>Saiu de</label>
            <select id={`${id}-forma`} name="forma" defaultValue={l.forma} className={campo}>
              {origens.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
            </select>
          </div>
          <div>
            <label className={rotulo} htmlFor={`${id}-cartao`}>Fatura do</label>
            <select id={`${id}-cartao`} name="cartao" defaultValue={l.quitaCartao} className={campo}>
              {cartoes.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-suave">Pagamento de fatura: não entra no gasto do mês.</p>
        <Rodape estado={estado} />
      </form>
    );
  }

  // ---- pagamento de aula: aluno pela lista
  if (l.categoria === 'Aulas' && l.tipo === 'recebimento') {
    return (
      <form action={acao} className="space-y-3">
        <input type="hidden" name="id" value={l.id} />
        <div className={grade}>
          <div className="sm:col-span-2">
            <label className={rotulo} htmlFor={`${id}-aluno`}>Aluno</label>
            <select
              id={`${id}-aluno`} name="alunoId" defaultValue={l.pessoaId ?? ''} className={campo}
            >
              <option value="">Escolha o aluno</option>
              {alunos.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </select>
          </div>
          {valor}
          {data}
          <div>
            <label className={rotulo} htmlFor={`${id}-forma`}>Entrou em</label>
            <select id={`${id}-forma`} name="forma" defaultValue={l.forma} className={campo}>
              {comAtual(contas, l.forma).map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
            </select>
          </div>
        </div>
        <Rodape estado={estado} />
      </form>
    );
  }

  // ---- o lançamento comum
  const cats = categorias.filter((c) => !CATEGORIAS_INTERNAS.has(c.codigo) || c.codigo === l.categoria);
  return (
    <form action={acao} className="space-y-3">
      <input type="hidden" name="id" value={l.id} />
      <div className={grade}>
        {data}
        {valor}
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor={`${id}-pessoa`}>
            {l.tipo === 'pagamento' ? 'Para quem, ou o quê' : 'De quem'}
          </label>
          <input
            id={`${id}-pessoa`} name="pessoa" list="edicao-pessoas" autoComplete="off"
            placeholder="Opcional" defaultValue={l.pessoa ?? ''} className={campo}
          />
        </div>
      </div>
      <div className={grade}>
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor={`${id}-descricao`}>Descrição</label>
          <input
            id={`${id}-descricao`} name="descricao" autoComplete="off"
            defaultValue={l.descricao} className={campo}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor={`${id}-forma`}>Forma</label>
          <select id={`${id}-forma`} name="forma" defaultValue={l.forma} className={campo}>
            {comAtual(formas, l.forma).map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor={`${id}-categoria`}>Categoria</label>
          <select id={`${id}-categoria`} name="categoria" defaultValue={l.categoria} className={campo}>
            {cats.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
          </select>
        </div>
      </div>
      <Rodape estado={estado} />
    </form>
  );
}

// --------------------------------------------------------------- aula
/** 90 -> "1,5". O inverso de `lerHoras`, para o campo nascer preenchido. */
function horasTexto(minutos: number): string {
  return String(Math.round((minutos / 60) * 100) / 100).replace('.', ',');
}

export function EditorAula({ aula: a }: { aula: AulaLinha }) {
  const { alunos } = useContext(OpcoesCtx);
  const [estado, acao] = useFormState(editarAula, INICIAL);
  useFecharNoSucesso(estado);
  const id = `a${a.id}`;

  return (
    <form action={acao} className="space-y-3">
      <input type="hidden" name="id" value={a.id} />
      <div className={grade}>
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor={`${id}-aluno`}>Aluno</label>
          <select id={`${id}-aluno`} name="alunoId" defaultValue={a.alunoId} className={campo}>
            {alunos.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={rotulo} htmlFor={`${id}-data`}>Data</label>
          <input id={`${id}-data`} name="data" type="date" defaultValue={a.data} className={campo} />
        </div>
        <div>
          <label className={rotulo} htmlFor={`${id}-hora`}>Hora</label>
          <input id={`${id}-hora`} name="hora" type="time" defaultValue={a.hora ?? ''} className={campo} />
        </div>
      </div>
      <div className={grade}>
        <div>
          <label className={rotulo} htmlFor={`${id}-horas`}>Tempo (horas)</label>
          <input
            id={`${id}-horas`} name="horas" inputMode="decimal" autoComplete="off"
            defaultValue={horasTexto(a.tempoMin)} className={campo}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor={`${id}-valor`}>Valor</label>
          <input
            id={`${id}-valor`} name="valor" inputMode="decimal" autoComplete="off"
            defaultValue={formatarDinheiro(a.centavos, false)} className={campo}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor={`${id}-obs`}>Observação</label>
          <input
            id={`${id}-obs`} name="observacao" autoComplete="off"
            defaultValue={a.observacao} className={campo}
          />
        </div>
      </div>
      <Rodape estado={estado} />
    </form>
  );
}
