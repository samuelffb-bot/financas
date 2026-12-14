/**
 * Dinheiro e INTEIRO EM CENTAVOS no app inteiro. Float so aparece na borda:
 * quando o usuario digita, e quando a tela mostra.
 */

/** 1234567 -> "R$ 12.345,67" */
export function formatarDinheiro(centavos: number, comSimbolo = true): string {
  const negativo = centavos < 0;
  const abs = Math.abs(Math.round(centavos));
  const inteiro = Math.floor(abs / 100).toLocaleString('pt-BR');
  const cents = String(abs % 100).padStart(2, '0');
  const corpo = `${inteiro},${cents}`;
  return `${negativo ? '-' : ''}${comSimbolo ? 'R$ ' : ''}${corpo}`;
}

/**
 * "12.345,67", "12345.67", "1234,5" -> centavos.
 * Devolve null para o que nao e numero, INCLUSIVE a string vazia: `Number('')`
 * e 0, e sem essa guarda apagar o campo gravaria zero em silencio.
 */
export function lerDinheiro(texto: string): number | null {
  const limpo = texto.trim();
  if (limpo === '') return null;
  // pt-BR: ponto e milhar, virgula e decimal. Se nao ha virgula, o ponto e decimal.
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo;
  const n = Number(normalizado);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/** 90 -> "1h30"; 60 -> "1h"; 30 -> "30min" */
export function formatarTempo(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h${String(m).padStart(2, '0')}`;
}

/** "1", "1,5", "1.5" (horas) -> minutos. Null no que nao e numero. */
export function lerHoras(texto: string): number | null {
  const limpo = texto.trim();
  if (limpo === '') return null;
  const n = Number(limpo.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 60);
}

/** Valor por hora, derivado. Null quando o tempo e zero. */
export function valorPorHora(valorCentavos: number, tempoMin: number): number | null {
  if (tempoMin <= 0) return null;
  return Math.round((valorCentavos * 60) / tempoMin);
}

/** Concordancia de numero. Zero e PLURAL em pt-BR, por isso `n === 1`. */
export function plural(n: number, singular: string, plural: string): string {
  return n === 1 ? singular : plural;
}
