'use client';

import { useRef, useEffect } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { criarAula, type Resultado } from '@/app/acoes';
import { campo, rotulo, botao } from '@/components/ui';

const INICIAL: Resultado = {};

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? 'Salvando' : 'Registrar aula'}
    </button>
  );
}

export function FormularioAula({
  alunos,
  hoje,
}: {
  alunos: string[];
  hoje: string;
}) {
  const [estado, acao] = useFormState(criarAula, INICIAL);
  const form = useRef<HTMLFormElement>(null);

  // Limpa aluno e observacao, e mantem data, tempo e valor: um dia de aulas e
  // uma sequencia de linhas quase iguais, e so o nome muda de verdade.
  useEffect(() => {
    if (!estado.ok || !form.current) return;
    for (const nome of ['aluno', 'observacao']) {
      const el = form.current.elements.namedItem(nome) as HTMLInputElement | null;
      if (el) el.value = '';
    }
  }, [estado]);

  return (
    <form ref={form} action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="adata">Data</label>
          <input id="adata" name="data" type="date" defaultValue={hoje} className={campo} />
        </div>
        <div className="sm:col-span-2">
          <label className={rotulo} htmlFor="aluno">Aluno</label>
          <input
            id="aluno" name="aluno" list="lista-alunos" className={campo}
            autoComplete="off"
          />
          <datalist id="lista-alunos">
            {alunos.map((a) => <option key={a} value={a} />)}
          </datalist>
        </div>
        <div>
          <label className={rotulo} htmlFor="horas">Tempo (horas)</label>
          <input
            id="horas" name="horas" inputMode="decimal" defaultValue="1"
            placeholder="1, 1,5" className={campo} autoComplete="off"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <label className={rotulo} htmlFor="avalor">Valor da aula</label>
          <input id="avalor" name="valor" inputMode="decimal" placeholder="0,00" className={campo} autoComplete="off" />
        </div>
        <div>
          <label className={rotulo} htmlFor="ano">Ano escolar</label>
          <input id="ano" name="ano" inputMode="numeric" className={campo} autoComplete="off" placeholder="Opcional" />
        </div>
        <div>
          <label className={rotulo} htmlFor="escola">Escola</label>
          <input id="escola" name="escola" className={campo} autoComplete="off" placeholder="Opcional" />
        </div>
        <div>
          <label className={rotulo} htmlFor="observacao">Observação</label>
          <input id="observacao" name="observacao" className={campo} autoComplete="off" placeholder="Opcional" />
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

      <p className="text-xs text-suave">
        Ano e escola ficam guardados no aluno, não na aula. Preencha uma vez e as
        próximas aulas dele já vêm com eles.
      </p>
    </form>
  );
}
