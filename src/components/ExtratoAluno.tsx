'use client';

import { useState } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useFormState, useFormStatus } from 'react-dom';
import { salvarContato, type Resultado } from '@/app/acoes';
import { campo, rotulo, botao } from '@/components/ui';

/** Troca o aluno pela URL (`?aluno=12`), como o SeletorMes troca o mes. */
export function SeletorAluno({
  alunos,
  alunoId,
}: {
  alunos: { id: number; nome: string }[];
  alunoId: number | null;
}) {
  const router = useRouter();
  const caminho = usePathname();
  const busca = useSearchParams();
  const ordenados = [...alunos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  return (
    <select
      aria-label="Aluno" className={`${campo} sm:max-w-xs`}
      value={alunoId ?? ''}
      onChange={(e) => {
        const params = new URLSearchParams(busca.toString());
        params.set('aluno', e.target.value);
        router.push(`${caminho}?${params.toString()}`);
      }}
    >
      <option value="" disabled>Escolha o aluno</option>
      {ordenados.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
    </select>
  );
}

/**
 * A mensagem nasce pronta e continua editavel: o que vai no link do WhatsApp
 * e o que esta na caixa, nao o texto original.
 */
export function MensagemWhatsApp({
  texto,
  telefone,
}: {
  texto: string;
  telefone: string | null;
}) {
  const [msg, setMsg] = useState(texto);
  const [copiado, setCopiado] = useState(false);
  const link = `https://wa.me/${telefone ?? ''}?text=${encodeURIComponent(msg)}`;

  return (
    <div className="space-y-3">
      <textarea
        value={msg} onChange={(e) => { setMsg(e.target.value); setCopiado(false); }}
        rows={Math.min(22, msg.split('\n').length + 1)} aria-label="Mensagem"
        className={`${campo} font-mono text-[13px] leading-relaxed`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <a href={link} target="_blank" rel="noreferrer" className={botao}>
          Abrir no WhatsApp
        </a>
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(msg).then(() => setCopiado(true))}
          className="rounded border border-borda px-3 py-1.5 text-sm text-suave hover:bg-borda hover:text-texto"
        >
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
        {msg !== texto && (
          <button
            type="button" onClick={() => { setMsg(texto); setCopiado(false); }}
            className="rounded px-2 py-1.5 text-xs text-suave hover:bg-borda hover:text-texto"
          >
            Desfazer edição
          </button>
        )}
      </div>
      {!telefone && (
        <p className="text-xs text-suave">
          Sem telefone cadastrado, o WhatsApp abre para você escolher a conversa.
          Cadastre abaixo para abrir direto na conversa certa.
        </p>
      )}
    </div>
  );
}

function Salvar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? 'Salvando' : 'Salvar contato'}
    </button>
  );
}

export function FormularioContato({
  alunoId,
  telefone,
  responsavel,
}: {
  alunoId: number;
  telefone: string | null;
  responsavel: string | null;
}) {
  const [estado, acao] = useFormState(salvarContato, {} as Resultado);

  return (
    <form action={acao} className="space-y-3">
      <input type="hidden" name="alunoId" value={alunoId} />
      <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="telefone">WhatsApp</label>
          <input
            id="telefone" name="telefone" inputMode="tel" autoComplete="off"
            defaultValue={telefone ?? ''} placeholder="(31) 99999-8888" className={campo}
          />
        </div>
        <div>
          <label className={rotulo} htmlFor="responsavel">Responsável</label>
          <input
            id="responsavel" name="responsavel" autoComplete="off"
            defaultValue={responsavel ?? ''} placeholder="Se a mensagem vai para o pai ou a mãe"
            className={campo}
          />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Salvar />
        {(estado.erro || estado.ok) && (
          <p className={`text-sm ${estado.erro ? 'text-vermelho' : 'text-verde'}`}>
            {estado.erro ?? estado.ok}
          </p>
        )}
      </div>
      <p className="text-xs text-suave">
        Com responsável, a mensagem cumprimenta o responsável e fala das aulas do aluno. Sem, fala direto com o aluno.
      </p>
    </form>
  );
}
