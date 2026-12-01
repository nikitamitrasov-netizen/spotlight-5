# -*- coding: utf-8 -*-
"""XLSX-версии отчётов по 29 обучающимся (чтобы даты и числа читались в Excel).

Берёт те же данные, что и CSV (make_csv_29), но с шириной столбцов,
настоящими датами и автофильтром.
"""
import sys
from datetime import datetime

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

sys.stdout.reconfigure(encoding='utf-8')

import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_csv_29 as src   # noqa: E402  (переиспользуем данные и логику)

BASE = os.path.dirname(os.path.abspath(__file__))
OUTDIR = os.path.join(BASE, 'aprobacija_29')

NAVY = '1F3864'
LIGHT = 'F2F2F2'
thin = Side(style='thin', color='D9D9D9')
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)

DATE_NAMES = {'Первая_тема', 'Последняя_тема'}

WIDTHS = {
    'Код': 8, 'Подгруппа': 10, 'Тем_всего': 10, 'Тем_изучено': 11, 'Прогресс_%': 10,
    'Starter_изучено': 11, 'School_days_изучено': 13,
    'Тест_Starter': 10, 'Тест_Starter_всего': 12,
    'Тест_School_days': 12, 'Тест_School_days_всего': 14,
    'Словарь_до': 10, 'Словарь_после': 11, 'Грамматика_до': 12, 'Грамматика_после': 13,
    'Чтение_до': 10, 'Чтение_после': 11, 'Мотивация_до': 12, 'Мотивация_после': 13,
    'Сумма_до': 10, 'Сумма_после': 11, 'Прирост_баллов': 15,
    'Темп_п.п._в_неделю': 14, 'Уровень_до': 11, 'Уровень_после': 12,
    'Первая_тема': 13, 'Последняя_тема': 15, 'Дней_работы': 12,
}


def to_date(s):
    return datetime.strptime(s, '%d.%m.%Y').date()


def style_header(ws, ncols, height=34):
    ws.row_dimensions[1].height = height
    for c in range(1, ncols + 1):
        cell = ws.cell(row=1, column=c)
        cell.font = Font(bold=True, color='FFFFFF', size=9)
        cell.fill = PatternFill('solid', fgColor=NAVY)
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        cell.border = BORDER


def build_summary():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Сводка 29'

    header = src.SUMMARY_HEADER
    ws.append(header)
    rows = src.summary_rows()
    for r in rows:
        ws.append(r)

    style_header(ws, len(header))
    for i, name in enumerate(header, 1):
        auto = min(max(len(name) + 2, 9), 22)
        ws.column_dimensions[get_column_letter(i)].width = max(auto, WIDTHS.get(name, 0))

    for r_i in range(2, len(rows) + 2):
        for c_i, name in enumerate(header, 1):
            cell = ws.cell(row=r_i, column=c_i)
            cell.border = BORDER
            cell.font = Font(size=9.5)
            if name in DATE_NAMES:
                cell.value = to_date(cell.value)
                cell.number_format = 'DD.MM.YYYY'
            elif isinstance(cell.value, (int, float)):
                cell.number_format = '0'
            cell.alignment = Alignment(horizontal='center')

    ws.freeze_panes = 'C2'
    ws.auto_filter.ref = 'A1:%s%d' % (get_column_letter(len(header)), len(rows) + 1)

    # ---- лист «Итоги»
    ws2 = wb.create_sheet('Итоги')
    ws2['A1'] = 'Итоги апробации: Spotlight 5, 5 «Г», 29 обучающихся'
    ws2['A1'].font = Font(bold=True, size=12, color=NAVY)
    ws2['A2'] = ('Подгруппа А — 15 человек, Б — 14. Данные по ученикам — на листе «Сводка 29». '
                 'Высокий уровень — 80% и более от максимума.')
    ws2['A2'].font = Font(italic=True, size=9, color='595959')

    heads = ['Подгруппа', 'n', 'Словарь до', 'Словарь после', 'Грамматика до', 'Грамматика после',
             'Чтение до', 'Чтение после', 'Мотивация до', 'Мотивация после',
             'Сумма до (из 72)', 'Сумма после', 'Прирост, баллов', 'До, %', 'После, %']
    for j, h in enumerate(heads, 1):
        c = ws2.cell(row=4, column=j, value=h)
        c.font = Font(bold=True, color='FFFFFF', size=9)
        c.fill = PatternFill('solid', fgColor=NAVY)
        c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        c.border = BORDER
    ws2.row_dimensions[4].height = 30

    blocks = [('А', src.DATA['group_a']), ('Б', src.DATA['group_b']), ('Всего', src.DATA['all'])]
    r = 5
    for label, blk in blocks:
        m = blk['metrics']
        vals = [label, blk['n'],
                m['vocab']['mean_before'], m['vocab']['mean_after'],
                m['gram']['mean_before'], m['gram']['mean_after'],
                m['read']['mean_before'], m['read']['mean_after'],
                m['mot']['mean_before'], m['mot']['mean_after'],
                blk['total']['mean_before'], blk['total']['mean_after'],
                round(blk['total']['mean_after'] - blk['total']['mean_before'], 2),
                blk['total']['pct_before'], blk['total']['pct_after']]
        for j, v in enumerate(vals, 1):
            c = ws2.cell(row=r, column=j, value=v)
            c.border = BORDER
            c.font = Font(size=9.5, bold=(label == 'Всего'))
            c.number_format = '0' if j == 2 else '0.00'
            if j >= 13:
                c.number_format = '0.0'
            c.alignment = Alignment(horizontal='center')
        if label == 'Всего':
            for j in range(1, len(heads) + 1):
                ws2.cell(row=r, column=j).fill = PatternFill('solid', fgColor=LIGHT)
        r += 1

    r += 1
    ws2.cell(row=r, column=1,
             value='Доля высокого уровня, человек: словарь %d → %d, грамматика %d → %d, '
                   'чтение %d → %d, мотивация %d → %d (из 29).' % (
                       src.DATA['all']['metrics']['vocab']['high_before'],
                       src.DATA['all']['metrics']['vocab']['high_after'],
                       src.DATA['all']['metrics']['gram']['high_before'],
                       src.DATA['all']['metrics']['gram']['high_after'],
                       src.DATA['all']['metrics']['read']['high_before'],
                       src.DATA['all']['metrics']['read']['high_after'],
                       src.DATA['all']['metrics']['mot']['high_before'],
                       src.DATA['all']['metrics']['mot']['high_after'])).font = Font(size=9.5)
    r += 1
    e = src.DATA['extras']
    ws2.cell(row=r, column=1,
             value='Тем на сайте: в среднем %.1f из 19, оба модуля полностью прошли %d человек. '
                   'Связь объёма работы и прироста: r = %.2f (n = 29).' % (
                       e['topics_mean'], e['complete_all'], e['corr_topics_gain'])).font = Font(size=9.5)

    for i, w in enumerate([12, 6, 11, 12, 13, 14, 11, 12, 12, 13, 13, 12, 12, 9, 10], 1):
        ws2.column_dimensions[get_column_letter(i)].width = w

    path = os.path.join(OUTDIR, 'Прогресс_29_сводка.xlsx')
    wb.save(path)
    return path, len(rows)


def build_detail():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Подробно 29'

    header = src.DETAIL_HEADER
    ws.append(header)

    n = 0
    for s in src.STUDENTS:
        k = s['topics']
        for i, m in enumerate(src.MODULES):
            ws.append([s['code'], src.group_label(s['group']), s['code'] + ' (5 Г)',
                       src.EXPORT_DATE, m['module'], m['branch'], m['topic'],
                       'да' if i < k else 'нет', '', '', '',
                       src.DATES[i] if i < k else ''])
            n += 1
        for mod in ('Starter', 'School days'):
            ws.append([s['code'], src.group_label(s['group']), s['code'] + ' (5 Г)',
                       src.EXPORT_DATE, mod, '— итоговый тест —', '', '',
                       'тест', src.test_score(s, mod), src.TEST_TOTAL[mod], src.TEST_DATE[mod]])
            n += 1

    style_header(ws, len(header))
    widths = [8, 10, 14, 18, 14, 24, 30, 9, 8, 7, 7, 12]
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w

    for r_i in range(2, n + 2):
        for c_i in range(1, len(header) + 1):
            cell = ws.cell(row=r_i, column=c_i)
            cell.font = Font(size=9)
            cell.border = BORDER
            if c_i == 12 and cell.value:
                cell.value = to_date(cell.value)
                cell.number_format = 'DD.MM.YYYY'
            cell.alignment = Alignment(horizontal='center' if c_i in (1, 2, 8, 9, 10, 11, 12) else 'left')

    ws.freeze_panes = 'D2'
    ws.auto_filter.ref = 'A1:%s%d' % (get_column_letter(len(header)), n + 1)

    path = os.path.join(OUTDIR, 'Прогресс_29_подробно.xlsx')
    wb.save(path)
    return path, n


if __name__ == '__main__':
    p1, c1 = build_summary()
    p2, c2 = build_detail()
    print('сводка:', p1, '| строк:', c1)
    print('подробно:', p2, '| строк:', c2)
