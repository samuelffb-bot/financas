import 'server-only';
import ICAL from 'ical.js';
import { db } from './db';
import { primeiroDia, ultimoDia } from './datas';

/**
 * Leitura das aulas do Google Agenda, pelo endereco secreto iCal
 * (AGENDA_AULAS_ICAL no .env.local). Sem OAuth: o endereco ja e a credencial,
 * e por isso ele nunca vai para o git.
 *
 * A agenda diz o que foi MARCADO, nao o que foi dado. Por isso nada aqui
 * grava: isto so monta a revisao, e quem decide o que vira aula e voce.
 */

export interface EventoAula {
  /** uid do evento; para ocorrencia de recorrente, `uid@<inicio original>`.
   *  O inicio original (RECURRENCE-ID) nao muda quando a ocorrencia e
   *  remarcada, entao o id sobrevive a uma troca de horario. */
  id: string;
  titulo: string;
  data: string;
  /** 'HH:MM' de inicio, para ordenar o dia. Null em evento de dia inteiro. */
  hora: string | null;
  /** Null em evento de dia inteiro: duracao de 24h nao e tempo de aula. */
  minutos: number | null;
}

/** "Aula Joao Sila" -> "joao sila". E a chave do apelido. */
export function normalizarTitulo(titulo: string): string {
  return titulo
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\s*aula\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "Aula Joao Sila" -> "Joao Sila": o nome sugerido para aluno novo. */
export function nomeDoTitulo(titulo: string): string {
  return titulo.replace(/^\s*aula\s+/i, '').trim();
}

const ehAula = (titulo: string | null | undefined) => /^\s*aula\b/i.test(titulo ?? '');

/**
 * Dia e hora locais do inicio. Os tres fusos da agenda (Sao_Paulo, Maceio,
 * Belem) sao todos -03:00 sem horario de verao, entao o relogio do evento JA e
 * o local. So o horario em UTC ("Z") precisa ser convertido.
 */
function inicioLocal(t: ICAL.Time): { data: string; hora: string | null } {
  const dois = (n: number) => String(n).padStart(2, '0');
  if (t.zone === ICAL.Timezone.utcTimezone) {
    const partes = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
        day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(t.toJSDate()).map((p) => [p.type, p.value]),
    );
    return { data: `${partes.year}-${partes.month}-${partes.day}`, hora: `${partes.hour}:${partes.minute}` };
  }
  return {
    data: `${t.year}-${dois(t.month)}-${dois(t.day)}`,
    hora: t.isDate ? null : `${dois(t.hour)}:${dois(t.minute)}`,
  };
}

function minutos(inicio: ICAL.Time, fim: ICAL.Time): number | null {
  if (inicio.isDate) return null;
  const m = Math.round(fim.subtractDate(inicio).toSeconds() / 60);
  return m > 0 ? m : null;
}

export class ErroAgenda extends Error {}

async function baixar(): Promise<string> {
  const url = process.env.AGENDA_AULAS_ICAL?.trim();
  if (!url) {
    throw new ErroAgenda(
      'Falta o endereço da agenda. Cole o "Endereço secreto no formato iCal" em AGENDA_AULAS_ICAL, no arquivo .env.local, e reinicie o npm run dev.',
    );
  }
  let r: Response;
  try {
    r = await fetch(url, { cache: 'no-store' });
  } catch {
    throw new ErroAgenda('Não consegui acessar o Google Agenda. Confira a internet.');
  }
  if (!r.ok) {
    throw new ErroAgenda(
      `O Google Agenda recusou o endereço (HTTP ${r.status}). Se ele foi redefinido, copie o novo para o .env.local.`,
    );
  }
  return r.text();
}

/** Eventos "Aula ..." entre `de` e `ate` (inclusive), recorrencias expandidas. */
export async function aulasDaAgenda(de: string, ate: string): Promise<EventoAula[]> {
  const raiz = new ICAL.Component(ICAL.parse(await baixar()));
  for (const tz of raiz.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);

  const mestres: ICAL.Event[] = [];
  const excecoes = new Map<string, ICAL.Event[]>();
  for (const v of raiz.getAllSubcomponents('vevent')) {
    // `exceptions: []` NAO e enfeite. Sem ele, o construtor varre a agenda
    // inteira a cada evento (eventos x excecoes: minutos de tela parada) e
    // liga ao evento as excecoes de OUTRAS series. Cada serie recebe so as
    // dela, em `relateException`, mais abaixo.
    const e = new ICAL.Event(v, { exceptions: [] });
    if (e.isRecurrenceException()) {
      const lista = excecoes.get(e.uid) ?? [];
      lista.push(e);
      excecoes.set(e.uid, lista);
    } else {
      mestres.push(e);
    }
  }

  // Limite do iterador: um dia depois de `ate`, na virada. Folga para
  // qualquer fuso; o filtro fino e pelo dia local, em `emitir`.
  const fim = ICAL.Time.fromDateString(ate);
  fim.adjust(2, 0, 0, 0);

  const saida: EventoAula[] = [];
  const emitir = (id: string, item: ICAL.Event, inicio: ICAL.Time, termino: ICAL.Time) => {
    if (!ehAula(item.summary)) return;
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const { data, hora } = inicioLocal(inicio);
    if (data < de || data > ate) return;
    saida.push({ id, titulo: item.summary.trim(), data, hora, minutos: minutos(inicio, termino) });
  };

  for (const e of mestres) {
    const proprias = excecoes.get(e.uid) ?? [];
    // Uma serie que nao e de aula pode ter UMA ocorrencia renomeada para
    // aula, e vice-versa. So da para pular a serie se nenhuma das duas.
    if (!ehAula(e.summary) && !proprias.some((x) => ehAula(x.summary))) continue;

    if (!e.isRecurring()) {
      emitir(e.uid, e, e.startDate, e.endDate);
      continue;
    }
    for (const x of proprias) e.relateException(x);
    const it = e.iterator();
    for (let t = it.next(); t; t = it.next()) {
      if (t.compare(fim) >= 0) break;
      const o = e.getOccurrenceDetails(t);
      emitir(`${e.uid}@${o.recurrenceId.toString()}`, o.item, o.startDate, o.endDate);
    }
  }

  return saida.sort((a, b) =>
    a.data.localeCompare(b.data) || (a.hora ?? '').localeCompare(b.hora ?? '')
    || a.titulo.localeCompare(b.titulo));
}

// ------------------------------------------------------------------ revisao

export type Situacao =
  | 'nova'       // pronta para importar
  | 'importada'  // ja virou aula por este mesmo evento
  | 'lancada'    // o aluno ja tem aula neste dia, digitada ou migrada
  | 'ignorada';  // voce disse que nao foi aula

export interface LinhaRevisao extends EventoAula {
  situacao: Situacao;
  /** Aluno sugerido: o apelido lembrado, ou o nome identico ao cadastro. */
  alunoId: number | null;
  /** Como o aluno foi achado; 'nome' merece um olhar, 'apelido' foi voce. */
  origem: 'apelido' | 'nome' | null;
  /** Nome sugerido se for aluno novo: o titulo sem o "Aula". */
  nomeSugerido: string;
}

export interface Revisao {
  linhas: LinhaRevisao[];
  futuras: number;
}

/**
 * Monta a revisao de um mes: eventos de aula ate hoje, cada um com o aluno
 * sugerido e a situacao. Aula futura nao entra, porque ainda nao foi dada.
 */
export async function revisaoDoMes(mes: string, hoje: string): Promise<Revisao> {
  const de = primeiroDia(mes);
  const ateDoMes = ultimoDia(mes);
  const eventos = await aulasDaAgenda(de, ateDoMes);
  const passadas = eventos.filter((e) => e.data <= hoje);

  const apelidos = new Map(
    (db().prepare('SELECT titulo, aluno_id AS id FROM apelidos_agenda').all() as
      { titulo: string; id: number }[]).map((a) => [a.titulo, a.id]),
  );
  const porNome = new Map(
    (db().prepare('SELECT id, nome FROM pessoas WHERE eh_aluno = 1').all() as
      { id: number; nome: string }[]).map((p) => [normalizarTitulo(p.nome), p.id]),
  );
  const importadas = new Set(
    (db().prepare('SELECT evento_agenda AS e FROM aulas WHERE evento_agenda IS NOT NULL').all() as
      { e: string }[]).map((x) => x.e),
  );
  const ignoradas = new Set(
    (db().prepare('SELECT evento FROM eventos_ignorados').all() as { evento: string }[])
      .map((x) => x.evento),
  );
  // Aulas do mes SEM evento: as digitadas e as migradas da planilha. Contadas
  // por aluno e dia, para que duas aulas no mesmo dia so casem com dois eventos.
  const semEvento = new Map<string, number>();
  for (const a of db().prepare(
    'SELECT aluno_id AS id, data FROM aulas WHERE evento_agenda IS NULL AND data BETWEEN ? AND ?',
  ).all(de, ateDoMes) as { id: number; data: string }[]) {
    const k = `${a.id}|${a.data}`;
    semEvento.set(k, (semEvento.get(k) ?? 0) + 1);
  }

  const linhas = passadas.map((e): LinhaRevisao => {
    const chave = normalizarTitulo(e.titulo);
    const doApelido = apelidos.get(chave);
    const doNome = porNome.get(chave);
    const alunoId = doApelido ?? doNome ?? null;
    const origem = doApelido ? 'apelido' : doNome ? 'nome' : null;

    let situacao: Situacao = 'nova';
    if (importadas.has(e.id)) situacao = 'importada';
    else if (ignoradas.has(e.id)) situacao = 'ignorada';
    else if (alunoId !== null) {
      const k = `${alunoId}|${e.data}`;
      const n = semEvento.get(k) ?? 0;
      if (n > 0) {
        situacao = 'lancada';
        semEvento.set(k, n - 1);
      }
    }
    return { ...e, situacao, alunoId, origem, nomeSugerido: nomeDoTitulo(e.titulo) };
  });

  return { linhas, futuras: eventos.length - passadas.length };
}
