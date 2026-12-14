# -*- coding: utf-8 -*-
"""
Le "Controle 2026.xlsm" e cospe um JSON fiel em dados/planilha-2026.json.

Este script NAO decide nada: ele so transcreve. Toda regra (o que e conta,
o que quita fatura, quem e aluno) mora no importador, em JS, junto do app.
Duas pontas decidindo a mesma coisa em linguagens diferentes e a receita do
esquecimento silencioso.

Uso:
    python scripts/exportar_planilha.py "caminho/da/planilha.xlsm"
"""
import io
import json
import sys
import datetime
import os

try:
    import openpyxl
except ImportError:
    sys.exit('Falta o openpyxl. Rode: pip install openpyxl')


def iso(v):
    """Data da planilha -> 'YYYY-MM-DD'. None no que nao e data."""
    if isinstance(v, datetime.datetime):
        return v.date().isoformat()
    if isinstance(v, datetime.date):
        return v.isoformat()
    return None


def texto(v):
    if v is None:
        return ''
    if isinstance(v, (datetime.datetime, datetime.date, datetime.time)):
        return ''
    return str(v).strip()


def numero(v):
    return float(v) if isinstance(v, (int, float)) else None


def linhas(ws, primeira, colunas):
    """Le da linha `primeira` ate a primeira linha sem a coluna-chave."""
    fora = []
    col_min = min(colunas.values())
    col_max = max(colunas.values())
    for row in ws.iter_rows(min_row=primeira, min_col=col_min, max_col=col_max):
        celulas = {nome: row[c - col_min].value for nome, c in colunas.items()}
        fora.append(celulas)
    return fora


def main():
    caminho = sys.argv[1] if len(sys.argv) > 1 else 'Controle 2026.xlsm'
    if not os.path.exists(caminho):
        sys.exit(f'Nao achei a planilha em {caminho}')

    wb = openpyxl.load_workbook(caminho, data_only=True)
    saida = {'origem': os.path.basename(caminho)}

    # ---- Lancamentos (aba Listas, tabela Lança: B4 para baixo) ----
    ws = wb['Listas']
    lancamentos = []
    for c in linhas(ws, 4, dict(tipo=2, data=3, pessoa=4, descricao=5,
                                valor=6, forma=7, categoria=8)):
        if not texto(c['tipo']):
            continue
        lancamentos.append({
            'tipo': texto(c['tipo']),
            'data': iso(c['data']),
            'pessoa': texto(c['pessoa']),
            'descricao': texto(c['descricao']),
            'valor': numero(c['valor']),
            'forma': texto(c['forma']),
            'categoria': texto(c['categoria']),
        })
    saida['lancamentos'] = lancamentos

    # ---- Aulas (aba Aulas: B4 para baixo) ----
    ws = wb['Aulas']
    aulas = []
    for c in linhas(ws, 4, dict(data=2, aluno=3, ano=4, escola=5,
                                tempo=6, valor=7)):
        if not iso(c['data']) or not texto(c['aluno']):
            continue
        aulas.append({
            'data': iso(c['data']),
            'aluno': texto(c['aluno']),
            'ano': numero(c['ano']),
            'escola': texto(c['escola']),
            'tempo_horas': numero(c['tempo']),
            'valor': numero(c['valor']),
        })
    saida['aulas'] = aulas

    # ---- Metas (aba Metas: B4:B15) ----
    ws = wb['Metas']
    metas = []
    for c in linhas(ws, 4, dict(mes=2, gastos=3, contas=4, aluguel=5, previsao=6)):
        if not texto(c['mes']):
            continue
        metas.append({
            'mes': texto(c['mes']),
            'orcamento_gastos': numero(c['gastos']),
            'contas_fixas': numero(c['contas']),
            'aluguel': numero(c['aluguel']),
            'previsao_receita': numero(c['previsao']),
        })
    saida['metas'] = metas

    # ---- Listas de apoio (aba Dados), so para marcar quem e aluno/devedor ----
    ws = wb['Dados']
    def coluna(letra_col, primeira=2):
        fora = []
        for row in ws.iter_rows(min_row=primeira, min_col=letra_col, max_col=letra_col):
            v = texto(row[0].value)
            if v:
                fora.append(v)
        return fora
    saida['alunos'] = coluna(14)     # N
    saida['devedores'] = coluna(10)  # J

    # ---- Conferencia: os totais que o app tem que reproduzir ----
    ctrl = wb['Controle']
    saida['conferencia'] = {
        'mes_da_planilha': texto(ctrl['C2'].value),
        'caixa_total': numero(ctrl['C13'].value),
        'devedores': numero(ctrl['C15'].value),
        'aulas_a_receber': numero(ctrl['C16'].value),
        'fatura_cartao': numero(ctrl['J12'].value),
        'cartao_conjunto': numero(ctrl['J13'].value),
        'saldos': {texto(ctrl.cell(r, 2).value): numero(ctrl.cell(r, 3).value)
                   for r in range(6, 13)},
    }

    destino = os.path.join('dados', 'planilha-2026.json')
    os.makedirs('dados', exist_ok=True)
    with io.open(destino, 'w', encoding='utf-8') as f:
        json.dump(saida, f, ensure_ascii=False, indent=1)

    print(f'{destino}')
    print(f'  lancamentos: {len(lancamentos)}')
    print(f'  aulas:       {len(aulas)}')
    print(f'  metas:       {len(metas)}')
    print(f'  alunos:      {len(saida["alunos"])}')


if __name__ == '__main__':
    main()
