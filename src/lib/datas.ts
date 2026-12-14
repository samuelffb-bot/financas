/**
 * Data e STRING 'YYYY-MM-DD' no banco e no app.
 *
 * Nada de `new Date('2026-09-17')`: isso e parseado como UTC e vira o dia
 * ANTERIOR no Brasil. Com string, a comparacao e lexicografica e nao depende
 * de fuso nenhum.
 */

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

/** Hoje no fuso local, como 'YYYY-MM-DD'. */
export function hoje(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** '2026-09' do mes corrente. */
export function mesDeHoje(): string {
  return hoje().slice(0, 7);
}

/** '2026-09-17' -> '17/09/2026' */
export function formatarData(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

/** '2026-09-17' -> '17/09' */
export function formatarDataCurta(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

/** '2026-09' -> 'Setembro de 2026' */
export function formatarMes(mes: string): string {
  const [a, m] = mes.split('-');
  return `${MESES[Number(m) - 1]} de ${a}`;
}

/** '2026-09' -> '2026-09-01' */
export function primeiroDia(mes: string): string {
  return `${mes}-01`;
}

/** '2026-09' -> '2026-09-30'. O dia 0 do mes seguinte e o ultimo deste. */
export function ultimoDia(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  const dias = new Date(a, m, 0).getDate();
  return `${mes}-${String(dias).padStart(2, '0')}`;
}

/** Desloca um mes 'YYYY-MM' por n meses, para tras ou para frente. */
export function deslocarMes(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  const ano = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${ano}-${String(mm).padStart(2, '0')}`;
}

/**
 * A semana de uma data, de segunda a domingo. Conta em UTC, como em
 * `diaDaSemana`, para o fuso local não empurrar o dia.
 */
export function semanaDe(iso: string): { inicio: string; fim: string } {
  const [a, m, d] = iso.split('-').map(Number);
  const desdeSegunda = (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7;
  const dia = (n: number) => new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
  return { inicio: dia(-desdeSegunda), fim: dia(6 - desdeSegunda) };
}

/** Desloca um dia 'YYYY-MM-DD' por n dias. Em UTC, como `semanaDe`. */
export function deslocarDia(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/**
 * '2026-09-15' -> 'ter'. Pelo calendario em UTC de proposito: a data e so um
 * dia, sem hora, e ler em UTC nao deixa o fuso local empurrar para a vespera.
 */
export function diaDaSemana(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}
