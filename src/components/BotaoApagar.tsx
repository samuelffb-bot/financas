'use client';

import { useState, useTransition } from 'react';

/**
 * Apagar pede confirmacao em DUAS etapas, no proprio botao, em vez de um
 * `confirm()`: no celular o dialogo do navegador rouba a tela inteira, e aqui
 * a linha que vai sumir continua a vista enquanto se confirma.
 */
export function BotaoApagar({
  acao,
  aviso,
}: {
  acao: () => Promise<void>;
  aviso?: string;
}) {
  const [armado, setArmado] = useState(false);
  const [rodando, iniciar] = useTransition();

  if (!armado) {
    return (
      <button
        type="button"
        onClick={() => setArmado(true)}
        className="rounded px-2 py-1 text-xs text-suave hover:bg-borda hover:text-vermelho"
        aria-label="Apagar"
      >
        ×
      </button>
    );
  }

  return (
    <span className="flex items-center gap-1 whitespace-nowrap">
      {aviso && <span className="text-[11px] text-amarelo">{aviso}</span>}
      <button
        type="button"
        disabled={rodando}
        onClick={() => iniciar(() => acao().then(() => setArmado(false)))}
        className="rounded bg-vermelho px-2 py-1 text-xs font-medium text-fundo disabled:opacity-50"
      >
        {rodando ? 'Apagando' : 'Apagar'}
      </button>
      <button
        type="button"
        onClick={() => setArmado(false)}
        className="rounded px-2 py-1 text-xs text-suave hover:bg-borda"
      >
        Não
      </button>
    </span>
  );
}
