import { formatarDataCurta, formatarMes, diaDaSemana } from './datas';
import { formatarDinheiro, formatarTempo, plural } from './dinheiro';

/**
 * Texto do extrato de aulas para o WhatsApp. Sem 'server-only': a tela monta
 * a mensagem e deixa editar antes de mandar.
 *
 * Os numeros vem prontos de `extratoDoAluno`; aqui so se escreve. Negrito do
 * WhatsApp e *assim*.
 */
export interface DadosMensagem {
  aluno: string;
  responsavel: string | null;
  mes: string;
  aulas: { data: string; tempoMin: number; centavos: number }[];
  dadoCentavos: number;
  minutos: number;
  anteriorCentavos: number;
  pagoNoMesCentavos: number;
  saldoCentavos: number;
  chavePix: string | null;
}

const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0];

export function mensagemExtrato(d: DadosMensagem): string {
  const mes = formatarMes(d.mes).split(' ')[0].toLowerCase();
  const n = d.aulas.length;
  const linhas: string[] = [];

  linhas.push(`Olá, ${primeiroNome(d.responsavel || d.aluno)}! Tudo bem?`);
  linhas.push('');
  if (n === 0) {
    linhas.push(d.responsavel
      ? `Em ${mes} não teve aula de ${primeiroNome(d.aluno)}.`
      : `Em ${mes} não tivemos aula.`);
  } else {
    linhas.push(d.responsavel
      ? `Segue o resumo das aulas de ${primeiroNome(d.aluno)} em ${mes}:`
      : `Segue o resumo das nossas aulas em ${mes}:`);
    linhas.push('');
    for (const a of d.aulas) {
      linhas.push(`• ${formatarDataCurta(a.data)} (${diaDaSemana(a.data)}): ${formatarTempo(a.tempoMin)}, ${formatarDinheiro(a.centavos)}`);
    }
    linhas.push('');
    linhas.push(`Total do mês: ${n} ${plural(n, 'aula', 'aulas')}, ${formatarTempo(d.minutos)}, ${formatarDinheiro(d.dadoCentavos)}`);
  }

  if (d.anteriorCentavos > 0) linhas.push(`Saldo anterior: ${formatarDinheiro(d.anteriorCentavos)}`);
  if (d.anteriorCentavos < 0) linhas.push(`Crédito anterior: ${formatarDinheiro(-d.anteriorCentavos)}`);
  if (d.pagoNoMesCentavos > 0) linhas.push(`Pagamento recebido: ${formatarDinheiro(d.pagoNoMesCentavos)}`);

  linhas.push('');
  if (d.saldoCentavos > 0) {
    linhas.push(`*Valor a pagar: ${formatarDinheiro(d.saldoCentavos)}*`);
    if (d.chavePix) linhas.push(`Chave PIX: ${d.chavePix}`);
  } else if (d.saldoCentavos < 0) {
    linhas.push(`Fica um crédito de ${formatarDinheiro(-d.saldoCentavos)} para as próximas aulas.`);
  } else {
    linhas.push('Está tudo pago.');
  }
  linhas.push('');
  linhas.push('Qualquer dúvida, é só chamar.');
  return linhas.join('\n');
}

/**
 * Telefone para o link do WhatsApp: so digitos, com o 55 do Brasil. Aceita o
 * que se digita na pratica ("(31) 99999-8888", "31999998888", "+55 31 ...").
 * Null quando nao da um numero brasileiro plausivel (DDD + 8 ou 9 digitos).
 */
export function telefoneWhatsApp(texto: string): string | null {
  let d = texto.replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return /^55\d{10,11}$/.test(d) ? d : null;
}
