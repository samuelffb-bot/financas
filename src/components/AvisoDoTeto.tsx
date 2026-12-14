'use client';

import { useEffect, useRef, useState } from 'react';
import { formatarDinheiro } from '@/lib/dinheiro';

interface Aviso {
  titulo: string;
  texto: string;
  /** Teto gasto: fica na tela ate ser fechado. */
  alerta: boolean;
}

/**
 * O aviso do teto semanal do supermercado (`gasto` e so o dessa categoria).
 * Mora no layout, e por isso vale em qualquer tela e para qualquer jeito de
 * lancar: toda Server Action que grava redesenha o
 * layout com o gasto novo, e a mudanca e que dispara o aviso.
 *
 * Aparece em dois momentos: ao abrir o app com o teto ja gasto, e sempre que o
 * gasto da semana (ou o teto) muda com o app aberto.
 */
export function AvisoDoTeto({ teto, gasto }: { teto: number | null; gasto: number }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const anterior = useRef<{ teto: number | null; gasto: number } | null>(null);

  useEffect(() => {
    const antes = anterior.current;
    anterior.current = { teto, gasto };

    if (teto === null) {
      setAviso(null);
      return;
    }
    const saldo = teto - gasto;
    if (antes === null) {
      if (saldo > 0) return;
    } else if (antes.teto === teto && antes.gasto === gasto) {
      return;
    }

    const de = `de ${formatarDinheiro(teto)}`;
    setAviso({
      alerta: saldo <= 0,
      titulo: saldo > 0 ? 'Supermercado na semana' : saldo === 0 ? 'Teto do supermercado gasto' : 'Teto do supermercado estourado',
      texto: saldo > 0
        ? `Você ainda pode gastar ${formatarDinheiro(saldo)} ${de}.`
        : saldo === 0
          ? `Você já gastou os ${formatarDinheiro(teto)} do teto do supermercado.`
          : `Você passou ${formatarDinheiro(-saldo)} do teto ${de}.`,
    });
  }, [teto, gasto]);

  useEffect(() => {
    if (!aviso || aviso.alerta) return;
    const relogio = setTimeout(() => setAviso(null), 8000);
    return () => clearTimeout(relogio);
  }, [aviso]);

  if (!aviso) return null;

  return (
    <div
      role={aviso.alerta ? 'alert' : 'status'}
      className={`fixed bottom-4 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg border bg-painel p-4 shadow-xl ${
        aviso.alerta ? 'border-vermelho' : 'border-azul'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className={`text-sm font-semibold ${aviso.alerta ? 'text-vermelho' : ''}`}>{aviso.titulo}</p>
        <button
          type="button"
          onClick={() => setAviso(null)}
          className="text-xs text-suave hover:text-texto"
        >
          Fechar
        </button>
      </div>
      <p className="mt-1 text-sm">{aviso.texto}</p>
    </div>
  );
}
