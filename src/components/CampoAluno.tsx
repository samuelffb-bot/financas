'use client';

import { useState, useEffect, useId, useRef } from 'react';
import { campo } from '@/components/ui';

export interface OpcaoAluno {
  id: number;
  nome: string;
  /** Texto a direita na lista ("deve R$ 750,00"). */
  detalhe?: string;
  /** Cor do detalhe: quem deve aparece em destaque. */
  destaque?: boolean;
}

/** Sem acento e minusculo: "jose" acha "José", "luisa" acha "Luísa". */
const chave = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/**
 * Campo de aluno com autopreenchimento: digita, a lista filtra, escolhe.
 *
 * O que vai para o servidor e o ID, num input escondido, e NAO o texto. Texto
 * digitado sem escolher da lista nao vale como aluno: foi assim que um
 * pagamento da "Ana Luisa" caiu numa "Ana Luiza" nova na planilha. A unica
 * concessao e o nome identico (sem contar acento e maiuscula) a UM aluno, que
 * e escolhido sozinho ao sair do campo.
 *
 * Para limpar depois de um envio, o pai troca a `key` do componente.
 *
 * Tambem escolhe a pessoa de uma divida (fila A confirmar). Ali `criacao`
 * poe no fim da lista a opcao de cadastrar o nome digitado: criar e sempre um
 * clique nela, nunca o texto solto.
 */
export function CampoAluno({
  id,
  nome,
  opcoes,
  valor,
  onEscolher,
  quem = 'aluno',
  criacao,
}: {
  id: string;
  /** Nome do input escondido que leva o ID no formulario. */
  nome: string;
  /** Na ordem em que devem aparecer com o campo vazio. */
  opcoes: OpcaoAluno[];
  /** ID escolhido, ou ''. */
  valor: string;
  onEscolher: (id: string) => void;
  /** So o substantivo das mensagens. */
  quem?: 'aluno' | 'pessoa';
  /** `nome`: a pessoa nova ja escolhida, ou ''. */
  criacao?: { nome: string; onCriar: (nome: string) => void };
}) {
  const escolhido = opcoes.find((o) => String(o.id) === valor);
  const novo = criacao?.nome ?? '';
  const [texto, setTexto] = useState(escolhido?.nome ?? novo);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const [focado, setFocado] = useState(false);
  const lista = useRef<HTMLUListElement>(null);
  const idLista = useId();

  // Escolha feita por fora (ou lista recarregada do servidor): o texto
  // acompanha o nome do aluno escolhido.
  const nomeEscolhido = escolhido?.nome;
  useEffect(() => {
    if (nomeEscolhido) setTexto(nomeEscolhido);
  }, [nomeEscolhido]);

  const q = chave(texto);
  const filtradas = !q || escolhido ? opcoes : opcoes
    .filter((o) => chave(o.nome).includes(q))
    // Quem COMECA com o que foi digitado vem antes de quem so contem.
    .sort((a, b) => Number(!chave(a.nome).startsWith(q)) - Number(!chave(b.nome).startsWith(q)));

  // So oferece criar se nao ha ninguem com o mesmo nome.
  const podeCriar = !!criacao && q !== '' && !escolhido && !opcoes.some((o) => chave(o.nome) === q);
  const total = filtradas.length + (podeCriar ? 1 : 0);

  // A opcao ativa sempre visivel quando se navega pelo teclado.
  useEffect(() => {
    if (!aberto) return;
    lista.current?.children[ativo]?.scrollIntoView({ block: 'nearest' });
  }, [ativo, aberto]);

  function escolher(o: OpcaoAluno) {
    setTexto(o.nome);
    setAberto(false);
    onEscolher(String(o.id));
  }

  function criar() {
    setAberto(false);
    criacao?.onCriar(texto.trim());
  }

  function digitar(v: string) {
    setTexto(v);
    setAberto(true);
    setAtivo(0);
    if (valor || novo) onEscolher('');
  }

  function teclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!aberto) { setAberto(true); return; }
      if (total) setAtivo((i) => (i + (e.key === 'ArrowDown' ? 1 : total - 1)) % total);
    } else if (e.key === 'Enter' && aberto) {
      // Com a lista aberta, Enter escolhe; nao envia o formulario.
      e.preventDefault();
      if (filtradas[ativo]) escolher(filtradas[ativo]);
      else if (podeCriar && ativo === filtradas.length) criar();
    } else if (e.key === 'Escape') {
      setAberto(false);
    }
  }

  function sair() {
    setFocado(false);
    setAberto(false);
    if (escolhido || novo || !q) return;
    const iguais = opcoes.filter((o) => chave(o.nome) === q);
    if (iguais.length === 1) escolher(iguais[0]);
  }

  const semEscolha = !focado && q !== '' && !escolhido && !novo;

  return (
    <div className="relative">
      <input type="hidden" name={nome} value={valor} />
      <input
        id={id} value={texto} autoComplete="off" placeholder="Digite o nome"
        role="combobox" aria-autocomplete="list" aria-expanded={aberto}
        aria-controls={idLista}
        aria-activedescendant={aberto && filtradas[ativo] ? `${idLista}-${filtradas[ativo].id}` : undefined}
        className={`${campo} ${semEscolha ? 'border-vermelho' : ''}`}
        onChange={(e) => digitar(e.target.value)}
        onFocus={() => { setFocado(true); setAberto(true); }}
        onClick={() => setAberto(true)}
        onBlur={sair}
        onKeyDown={teclar}
      />
      {semEscolha && (
        <p className="mt-1 text-xs text-vermelho">
          {quem === 'aluno' ? 'Escolha um aluno da lista.' : 'Escolha uma pessoa da lista.'}
        </p>
      )}
      {novo && !aberto && (
        <p className="mt-1 text-xs text-amarelo">Pessoa nova, cadastrada ao confirmar.</p>
      )}
      {aberto && (
        <ul
          ref={lista} id={idLista} role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded border border-borda bg-painel py-1 text-sm shadow-lg"
        >
          {total === 0 && (
            <li className="px-2.5 py-1.5 text-suave">
              {quem === 'aluno' ? 'Nenhum aluno com esse nome.' : 'Nenhuma pessoa com esse nome.'}
            </li>
          )}
          {filtradas.map((o, i) => (
            <li
              key={o.id} id={`${idLista}-${o.id}`} role="option"
              aria-selected={String(o.id) === valor}
              // mousedown, e nao click: o click chega depois do blur, e o blur
              // ja teria fechado a lista.
              onMouseDown={(e) => { e.preventDefault(); escolher(o); }}
              onMouseEnter={() => setAtivo(i)}
              className={`flex cursor-pointer items-baseline justify-between gap-3 px-2.5 py-1.5 ${
                i === ativo ? 'bg-borda' : ''
              }`}
            >
              <span className="min-w-0 truncate">{o.nome}</span>
              {o.detalhe && (
                <span className={`shrink-0 text-xs ${o.destaque ? 'text-amarelo' : 'text-suave'}`}>
                  {o.detalhe}
                </span>
              )}
            </li>
          ))}
          {podeCriar && (
            <li
              role="option" aria-selected={false}
              onMouseDown={(e) => { e.preventDefault(); criar(); }}
              onMouseEnter={() => setAtivo(filtradas.length)}
              className={`cursor-pointer border-t border-borda px-2.5 py-1.5 text-amarelo ${
                ativo === filtradas.length ? 'bg-borda' : ''
              }`}
            >
              Cadastrar “{texto.trim()}” como pessoa nova
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
