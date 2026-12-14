'use client';

import { useState, useRef, useEffect } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { lancarDivida, type Resultado } from '@/app/acoes';
import { campo, rotulo, botao } from '@/components/ui';
import type { Forma, Categoria } from '@/lib/dominio';

type Movimento = 'emprestei' | 'recebi' | 'pagouPorMim' | 'devolvi';

const MOVIMENTOS: { valor: Movimento; texto: string; ajuda: string }[] = [
  {
    valor: 'emprestei', texto: 'Paguei por alguém',
    ajuda: 'Conta, compra ou empréstimo que você pagou e a pessoa vai devolver. Numa conta rachada, lance aqui só a parte da outra pessoa, e a sua como gasto comum.',
  },
  {
    valor: 'recebi', texto: 'Me pagaram',
    ajuda: 'A pessoa devolveu. Abate a dívida dela com você.',
  },
  {
    valor: 'pagouPorMim', texto: 'Pagaram por mim',
    ajuda: 'Alguém pagou um gasto seu. Não sai dinheiro de conta nenhuma, mas o gasto conta no mês, na categoria dele.',
  },
  {
    valor: 'devolvi', texto: 'Devolvi',
    ajuda: 'Você pagou o que devia. Abate o que você deve à pessoa.',
  },
];

const OUTRA = 'outra';
const INICIAL: Resultado = {};

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? 'Salvando' : 'Lançar'}
    </button>
  );
}

/**
 * Lancar divida sem ter que lembrar qual categoria e qual forma dao o lado
 * certo. A pessoa sai de uma lista, pelo ID; nome digitado so para quem ainda
 * nao tem historico, e ai o formulario avisa que vai criar gente nova.
 */
export function FormularioDivida({
  pessoas,
  todasAsPessoas,
  pessoaId,
  formas,
  categorias,
  hoje,
}: {
  /** Quem ja tem divida, na ordem da tabela. */
  pessoas: { id: number; nome: string }[];
  /** Todos os nomes cadastrados, para avisar homonimo ao digitar. */
  todasAsPessoas: string[];
  pessoaId: number | null;
  formas: Forma[];
  categorias: Categoria[];
  hoje: string;
}) {
  const [estado, acao] = useFormState(lancarDivida, INICIAL);
  const form = useRef<HTMLFormElement>(null);
  const [mov, setMov] = useState<Movimento>('emprestei');
  const [quem, setQuem] = useState(String(pessoaId ?? pessoas[0]?.id ?? OUTRA));
  const [nome, setNome] = useState('');

  // Trocar de pessoa na tabela troca a pessoa do formulario.
  useEffect(() => {
    if (pessoaId) setQuem(String(pessoaId));
  }, [pessoaId]);

  // Limpa valor e descricao no sucesso; data, pessoa e forma ficam, que e o
  // que se repete quando se lanca varias de uma vez.
  useEffect(() => {
    if (!estado.ok || !form.current) return;
    for (const n of ['valor', 'descricao']) {
      const el = form.current.elements.namedItem(n) as HTMLInputElement | null;
      if (el) el.value = '';
    }
  }, [estado]);

  const ajuda = MOVIMENTOS.find((m) => m.valor === mov)!.ajuda;
  const origens = mov === 'recebi'
    ? formas.filter((f) => f.tipo === 'conta')
    : formas.filter((f) => f.tipo === 'conta' || f.tipo === 'cartao');
  const gastos = categorias.filter((c) => !['Dev', 'PagDev', 'Div', 'Aulas'].includes(c.codigo));

  const limpo = nome.trim().toLowerCase();
  const jaExiste = limpo && todasAsPessoas.some((p) => p.toLowerCase() === limpo);

  return (
    <form ref={form} action={acao} className="space-y-3">
      <input type="hidden" name="movimento" value={mov} />

      <div className="flex flex-wrap gap-1">
        {MOVIMENTOS.map((m) => (
          <button
            key={m.valor}
            type="button"
            onClick={() => setMov(m.valor)}
            aria-pressed={mov === m.valor}
            className={`rounded px-3 py-1.5 text-sm transition-colors ${
              mov === m.valor
                ? 'bg-azul font-medium text-fundo'
                : 'border border-borda text-suave hover:bg-borda hover:text-texto'
            }`}
          >
            {m.texto}
          </button>
        ))}
      </div>
      <p className="text-xs text-suave">{ajuda}</p>

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor="dquem">
            {mov === 'emprestei' ? 'Por quem' : mov === 'recebi' ? 'Quem pagou' : mov === 'pagouPorMim' ? 'Quem pagou por você' : 'Para quem'}
          </label>
          <select
            id="dquem" className={campo} value={quem}
            onChange={(e) => setQuem(e.target.value)}
            name={quem === OUTRA ? undefined : 'pessoaId'}
          >
            {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            <option value={OUTRA}>Outra pessoa</option>
          </select>
        </div>
        {quem === OUTRA && (
          <div className="sm:col-span-2">
            <label className={rotulo} htmlFor="dnome">Nome</label>
            <input
              id="dnome" name="pessoa" list="divida-pessoas" autoComplete="off"
              className={campo} value={nome} onChange={(e) => setNome(e.target.value)}
            />
            <datalist id="divida-pessoas">
              {todasAsPessoas.map((p) => <option key={p} value={p} />)}
            </datalist>
            {limpo && !jaExiste && (
              <p className="mt-1 text-xs text-amarelo">
                Pessoa nova. Se já existe com outra grafia, escolha na lista.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="ddata">Data</label>
          <input id="ddata" name="data" type="date" defaultValue={hoje} className={campo} />
        </div>
        <div>
          <label className={rotulo} htmlFor="dvalor">Valor</label>
          <input
            id="dvalor" name="valor" inputMode="decimal" placeholder="0,00"
            className={campo} autoComplete="off"
          />
        </div>
        <div>
          {mov === 'pagouPorMim' ? (
            <>
              <label className={rotulo} htmlFor="dcategoria">Categoria do gasto</label>
              <select id="dcategoria" name="categoria" defaultValue="Sup" className={campo}>
                {gastos.map((c) => <option key={c.codigo} value={c.codigo}>{c.nome}</option>)}
              </select>
            </>
          ) : (
            <>
              <label className={rotulo} htmlFor="dforma">
                {mov === 'recebi' ? 'Entrou em' : 'Saiu de'}
              </label>
              {/* key: a lista muda com o movimento, e o valor escolhido
                  numa pode nao existir na outra. */}
              <select key={mov} id="dforma" name="forma" defaultValue="Int" className={campo}>
                {origens.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
              </select>
            </>
          )}
        </div>
        <div>
          <label className={rotulo} htmlFor="ddescricao">Descrição</label>
          <input id="ddescricao" name="descricao" className={campo} autoComplete="off" placeholder="Opcional" />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Enviar />
        {(estado.erro || estado.ok) && (
          <p className={`text-sm ${estado.erro ? 'text-vermelho' : 'text-verde'}`}>
            {estado.erro ?? estado.ok}
          </p>
        )}
      </div>
    </form>
  );
}
