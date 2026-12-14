'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { buscarNoBanco } from '@/app/acoes-fila';
import type { Resultado } from '@/app/acoes';
import { botao } from '@/components/ui';

const INICIAL: Resultado = {};

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={botao}>
      {pending ? 'Buscando' : 'Buscar no banco'}
    </button>
  );
}

export function BuscarNoBanco() {
  const [estado, acao] = useFormState(buscarNoBanco, INICIAL);
  return (
    <form action={acao} className="flex flex-wrap items-center gap-3">
      <Enviar />
      {(estado.erro || estado.ok) && (
        <p className={`text-sm ${estado.erro ? 'text-vermelho' : 'text-verde'}`}>
          {estado.erro ?? estado.ok}
        </p>
      )}
    </form>
  );
}
