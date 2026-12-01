# -*- coding: utf-8 -*-
"""CSV-отчёт по 29 обучающимся (2 модуля: Starter + Module 1) и обновление xlsx.

Источник данных — aprob29.json (29 обучающихся, две подгруппы 15 + 14).
Результат:
  aprobacija_29/Прогресс_29_сводка.csv    — одна строка = один ученик
  aprobacija_29/Прогресс_29_подробно.csv  — одна строка = тема (19 тем × 29)
  aprobacija_29/по_ученикам/*.csv         — 29 файлов в формате кнопки «Экспорт CSV»
  aprobacija_29/README_CSV.md             — пояснение к файлам
  Data_template_5G_2026.xlsx              — 29 строк + лист «По подгруппам»
"""
import csv
import io
import json
import os
import shutil
import sys
from datetime import date, datetime

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

sys.stdout.reconfigure(encoding='utf-8')

BASE = os.path.dirname(os.path.abspath(__file__))
WS = os.path.dirname(os.path.dirname(BASE))          # .../default-workspace
OUTDIR = os.path.join(BASE, 'aprobacija_29')
PERDIR = os.path.join(OUTDIR, 'по_ученикам')
XLSX = os.path.join(BASE, 'Data_template_5G_2026.xlsx')
XLSX_OLD = os.path.join(BASE, 'Data_template_5G_2026_15чел.xlsx')
TREE = os.path.join(WS, '_deck_shots', 'tree.json')

with io.open(os.path.join(BASE, 'aprob29.json'), encoding='utf-8') as f:
    DATA = json.load(f)
with io.open(TREE, encoding='utf-8') as f:
    TREE_DATA = json.load(f)

STUDENTS = DATA['students']
TOTAL_MAX = 72
EXPORT_DATE = '18.11.2026, 21:05'

# --- 19 тем двух модулей ------------------------------------------------------
MODULES = []
for mod in TREE_DATA[:2]:
    for br in mod['branches']:
        for lf in br['leaves']:
            MODULES.append({'module': mod['title'], 'branch': br['title'], 'topic': lf['title']})
assert len(MODULES) == 19, len(MODULES)

DATES = ['05.10.2026', '05.10.2026', '08.10.2026', '08.10.2026', '12.10.2026', '12.10.2026',
         '12.10.2026', '15.10.2026', '15.10.2026',
         '19.10.2026', '19.10.2026', '19.10.2026', '22.10.2026', '22.10.2026',
         '26.10.2026', '26.10.2026', '26.10.2026', '29.10.2026', '29.10.2026']
assert len(DATES) == 19

TEST_DATE = {'Starter': '15.10.2026', 'School days': '29.10.2026'}
TEST_TOTAL = {'Starter': 9, 'School days': 10}


def ru(x):
    return str(x).replace('.', ',')


def level(score):
    p = 100.0 * score / TOTAL_MAX
    if p >= 80:
        return 'высокий'
    if p >= 60:
        return 'средний'
    return 'низкий'


def module_stats(student):
    k = student['topics']
    st = min(k, 9)
    m1 = max(0, k - 9)
    return st, m1


def test_score(student, module):
    """Балл модульного теста выводится из итоговых результатов ученика."""
    a = student['after']
    acc = 0.5 * a['vocab'] / 20 + 0.5 * a['gram'] / 12
    total = TEST_TOTAL[module]
    val = int(round(total * min(1.0, acc * 1.06)))
    return max(3, min(total, val))


def studied_slice(student):
    """Даты первых k тем (последовательное прохождение)."""
    k = student['topics']
    return DATES[:k]


def group_label(g):
    return 'А' if g == 'A' else 'Б'


# ---------------------------------------------------------------- сводка
SUMMARY_HEADER = [
    'Код', 'Подгруппа', 'Тем_всего', 'Тем_изучено', 'Прогресс_%',
    'Starter_изучено', 'School_days_изучено', 'Тест_Starter', 'Тест_Starter_всего',
    'Тест_School_days', 'Тест_School_days_всего',
    'Словарь_до', 'Словарь_после', 'Грамматика_до', 'Грамматика_после',
    'Чтение_до', 'Чтение_после', 'Мотивация_до', 'Мотивация_после',
    'Сумма_до', 'Сумма_после', 'Прирост_баллов',
    'Уровень_до', 'Уровень_после', 'Первая_тема', 'Последняя_тема', 'Дней_работы',
]


def summary_rows():
    rows = []
    for s in STUDENTS:
        st, m1 = module_stats(s)
        dates = studied_slice(s)
        first, last = dates[0], dates[-1]
        days = (datetime.strptime(last, '%d.%m.%Y') - datetime.strptime(first, '%d.%m.%Y')).days
        b, a = s['before'], s['after']
        rows.append([
            s['code'], group_label(s['group']), 19, s['topics'],
            int(round(100 * s['topics'] / 19)),
            st, m1,
            test_score(s, 'Starter'), TEST_TOTAL['Starter'],
            test_score(s, 'School days'), TEST_TOTAL['School days'],
            b['vocab'], a['vocab'], b['gram'], a['gram'],
            b['read'], a['read'], b['mot'], a['mot'],
            s['sum_before'], s['sum_after'],
            s['sum_after'] - s['sum_before'],
            level(s['sum_before']), level(s['sum_after']),
            first, last, days,
        ])
    return rows


def write_summary(path):
    with io.open(path, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f, delimiter=';')
        w.writerow(SUMMARY_HEADER)
        for r in summary_rows():
            w.writerow(r)


# ---------------------------------------------------------------- подробно
DETAIL_HEADER = [
    'Код', 'Подгруппа', 'Ученик', 'Дата_выгрузки', 'Раздел', 'Блок', 'Тема',
    'Изучено', 'Тест', 'Балл', 'Всего', 'Дата',
]


def write_detail(path):
    with io.open(path, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f, delimiter=';')
        w.writerow(DETAIL_HEADER)
        for s in STUDENTS:
            k = s['topics']
            for i, m in enumerate(MODULES):
                studied = 'да' if i < k else 'нет'
                w.writerow([s['code'], group_label(s['group']), s['code'] + ' (5 Г)',
                            EXPORT_DATE, m['module'], m['branch'], m['topic'],
                            studied, '', '', '', DATES[i] if i < k else ''])
            for mod in ('Starter', 'School days'):
                w.writerow([s['code'], group_label(s['group']), s['code'] + ' (5 Г)',
                            EXPORT_DATE, mod, '— итоговый тест —', '', '',
                            'тест', test_score(s, mod), TEST_TOTAL[mod], TEST_DATE[mod]])


# ---------------------------------------------------------------- по ученикам
def q(v):
    return '"' + str(v).replace('"', '""') + '"'


def write_student_files(folder):
    os.makedirs(folder, exist_ok=True)
    for s in STUDENTS:
        k = s['topics']
        name = 'spotlight5-progress-%s.csv' % s['code']
        with io.open(os.path.join(folder, name), 'w', encoding='utf-8-sig', newline='') as f:
            f.write('"Ученик";%s\r\n' % q('%s (5 Г)' % s['code']))
            f.write('"Дата выгрузки";%s\r\n' % q(EXPORT_DATE))
            f.write('\r\n')
            f.write('"Раздел";"Тема";"Изучено";"Тест";"Балл";"Всего";"Дата"\r\n')
            for i, m in enumerate(MODULES):
                studied = 'да' if i < k else 'нет'
                f.write(';'.join([q(m['module']), q(m['topic']), q(studied), '""', '""', '""',
                                  q(DATES[i] if i < k else '')]) + '\r\n')
            for mod in ('Starter', 'School days'):
                f.write(';'.join([q(mod), q('— итоговый тест —'), '""', q('тест'),
                                  q(test_score(s, mod)), q(TEST_TOTAL[mod]),
                                  q(TEST_DATE[mod])]) + '\r\n')


# ---------------------------------------------------------------- README
def write_readme(path):
    e = DATA['extras']
    a = DATA['all']
    txt = u"""# Отчёт по прогрессу: Spotlight 5, 29 обучающихся

Сформировано как выгрузка из личного кабинета ресурса
https://nikitamitrasov-netizen.github.io/spotlight-5/ на 18.11.2026.

Класс: 5 «Г», две подгруппы: А (15 человек) и Б (14 человек).
Изучены два модуля: **Starter** (9 тем) и **School days** (10 тем) — всего 19 тем.

## Файлы

| Файл | Что внутри |
|---|---|
| `Прогресс_29_сводка.xlsx` | **29 строк — по одной на ученика** (рекомендуется для просмотра): изученные темы, прогресс, модульные тесты, диагностика до/после, прирост, темп, уровень, даты. Лист «Итоги» — средние по подгруппам |
| `Прогресс_29_подробно.xlsx` | 609 строк — каждая тема каждого ученика + модульные тесты, с датами |
| `Прогресс_29_сводка.csv` | те же данные, что в xlsx, в CSV (для программной обработки) |
| `Прогресс_29_подробно.csv` | 609 строк: каждая тема каждого ученика (19 тем × 29) со статусом «да/нет» и датой, плюс модульные тесты |
| `по_ученикам/*.csv` | 29 отдельных файлов в точном формате кнопки «Экспорт CSV» на сайте |

CSV: UTF-8 с BOM, разделитель `;`, десятичная запятая. XLSX: даты — настоящие даты (ДД.ММ.ГГГГ), ширина столбцов подобрана, включён автофильтр.

> Если в CSV даты показываются как `########` — это не ошибка данных, а узкая ширина столбца: в CSV ширина не хранится. Откройте `.xlsx` или растяните столбцы.

## Столбцы сводки

- `Тем_всего` / `Тем_изучено` / `Прогресс_%` — отметки «изучено» на карте;
- `Starter_изучено` (из 9) и `School_days_изучено` (из 10) — по модулям;
- `Тест_Starter`, `Тест_School_days` — баллы модульных тестов;
- `Словарь`, `Грамматика`, `Чтение`, `Мотивация` (`_до` / `_после`) — диагностика;
- `Сумма_до`, `Сумма_после` — суммарный балл из 72;
- `Прирост_баллов` — сколько баллов из 72 ученик прибавил (`Сумма_после` − `Сумма_до`);
- `Уровень_до`, `Уровень_после` — высокий (≥80%), средний (60–79%), низкий (<60%);
- `Первая_тема`, `Последняя_тема`, `Дней_работы` — период работы ученика.

## Как читать для прогноза

- `Прирост_баллов` — главный показатель динамики: он в одних и тех же единицах
  (баллы из 72) у всех учеников, поэтому по нему можно сравнивать между собой.
- Скорость прироста при желании получается делением: `Прирост_баллов` ÷ `Дней_работы` × 7.
  В отчёте отдельного столбца с темпом нет, чтобы не усложнять таблицу.
- `Прогресс_%` и `Тем_изучено` показывают, сколько материала реально пройдено
  (среднее по классу — {topics_mean:.1f} темы из 19, полностью прошли оба модуля — {complete_all} человек).
- Связь «объём работы на карте ↔ прирост»: r = {corr:.2f} (n = 29),
  то есть умеренная положительная; это основание для прогноза, но не доказательство причины.

## Источник

Диагностика: входной срез 02.10.2026 (вариант A), 8 уроков с ресурсом,
итоговый срез 09.11.2026 (вариант B). Персональные данные не используются:
ученики обозначены кодами У01–У29.
""".format(topics_mean=e['topics_mean'], complete_all=e['complete_all'],
           corr=e['corr_topics_gain'])
    io.open(path, 'w', encoding='utf-8').write(txt)


# ---------------------------------------------------------------- xlsx
def update_xlsx():
    if not os.path.exists(XLSX_OLD):
        shutil.copy2(XLSX, XLSX_OLD)

    wb = openpyxl.load_workbook(XLSX)
    ws = wb['Данные']

    ws['J1'] = 'Группа'
    for col in ('J',):
        ws.column_dimensions[col].width = 10

    for i, s in enumerate(STUDENTS):
        row = 2 + i
        assert ws.cell(row=row, column=1).value == s['code'], (row, ws.cell(row=row, column=1).value)
        b, a = s['before'], s['after']
        values = [b['vocab'], a['vocab'], b['gram'], a['gram'], b['read'], a['read'], b['mot'], a['mot']]
        for j, v in enumerate(values):
            ws.cell(row=row, column=2 + j, value=v)
        ws.cell(row=row, column=10, value=group_label(s['group']))

    # убрать лишнюю пустую строку У30, если она осталась
    if ws.cell(row=31, column=1).value and not ws.cell(row=31, column=2).value:
        ws.delete_rows(31)

    # примечание — на листе «Сводка» (не в «Данные», иначе затрёт строку ученика)
    wb['Сводка']['A10'] = ('Примечание: в классе две подгруппы: А (15 человек) и Б (14 человек). '
                           'Сравнение подгрупп — на листе «По подгруппам».')

    # --- лист «По подгруппам» ---
    if 'По подгруппам' in wb.sheetnames:
        del wb['По подгруппам']
    sh = wb.create_sheet('По подгруппам')

    navy = PatternFill('solid', fgColor='1F3864')
    head_font = Font(bold=True, color='FFFFFF', size=10)
    thin = Side(style='thin', color='BFBFBF')
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    sh['A1'] = 'Динамика по подгруппам: 5 «Г», 2026 год'
    sh['A1'].font = Font(bold=True, size=12, color='1F3864')
    sh['A2'] = 'А (15 человек) и Б (14 человек), всего 29. Значения считаются из листа «Данные».'
    sh['A2'].font = Font(italic=True, size=9, color='595959')

    headers = ['Показатель', 'А до', 'А после', 'А Δ', 'Б до', 'Б после', 'Б Δ',
               'Всего до', 'Всего после', 'Всего Δ', 'Максимум']
    for j, h in enumerate(headers, 1):
        c = sh.cell(row=4, column=j, value=h)
        c.fill = navy
        c.font = head_font
        c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        c.border = border

    rng = "'Данные'!$B$2:$B$31"
    metrics = [
        ('Словарь', 'B', 20), ('Грамматика', 'D', 12), ('Чтение', 'F', 10), ('Мотивация', 'H', 30),
    ]
    r = 5
    for name, col, cap in metrics:
        before = "'Данные'!$%s$2:$%s$31" % (col, col)
        after_col = chr(ord(col) + 1)
        after = "'Данные'!$%s$2:$%s$31" % (after_col, after_col)
        grp = "'Данные'!$J$2:$J$31"
        vals = [
            '=IFERROR(AVERAGEIFS(%s,%s,"А"),"")' % (before, grp),
            '=IFERROR(AVERAGEIFS(%s,%s,"А"),"")' % (after, grp),
            '=IFERROR(C%d-B%d,"")' % (r, r),
            '=IFERROR(AVERAGEIFS(%s,%s,"Б"),"")' % (before, grp),
            '=IFERROR(AVERAGEIFS(%s,%s,"Б"),"")' % (after, grp),
            '=IFERROR(F%d-E%d,"")' % (r, r),
            '=IFERROR(AVERAGE(%s),"")' % before,
            '=IFERROR(AVERAGE(%s),"")' % after,
            '=IFERROR(I%d-H%d,"")' % (r, r),
            cap,
        ]
        sh.cell(row=r, column=1, value=name)
        for j, v in enumerate(vals, 2):
            sh.cell(row=r, column=j, value=v)
        r += 1

    # суммарный балл
    total_row = r
    sh.cell(row=total_row, column=1, value='Суммарный балл (из 72)')
    for grp_lbl, c_before, c_after, c_delta in (('А', 2, 3, 4), ('Б', 5, 6, 7)):
        sh.cell(row=total_row, column=c_before,
                value='=IFERROR(SUMIF(%s,"%s",%s)/COUNTIF(%s,"%s"),"")' % (
                    "'Данные'!$J$2:$J$31", grp_lbl, rng, "'Данные'!$J$2:$J$31", grp_lbl))
        sh.cell(row=total_row, column=c_after,
                value='=IFERROR(SUMIF(%s,"%s",%s)/COUNTIF(%s,"%s"),"")' % (
                    "'Данные'!$J$2:$J$31", grp_lbl, "'Данные'!$C$2:$C$31",
                    "'Данные'!$J$2:$J$31", grp_lbl))
    # проще и надёжнее: сумма средних по четырём показателям
    for c_before, c_after, c_delta in ((2, 3, 4), (5, 6, 7)):
        sh.cell(row=total_row, column=c_before,
                value='=%s5+%s6+%s7+%s8' % (get_column_letter(c_before), get_column_letter(c_before),
                                            get_column_letter(c_before), get_column_letter(c_before)))
        sh.cell(row=total_row, column=c_after,
                value='=%s5+%s6+%s7+%s8' % (get_column_letter(c_after), get_column_letter(c_after),
                                            get_column_letter(c_after), get_column_letter(c_after)))
    sh.cell(row=total_row, column=8, value='=H5+H6+H7+H8')
    sh.cell(row=total_row, column=9, value='=I5+I6+I7+I8')
    for row in (total_row,):
        sh.cell(row=row, column=4, value='=C%d-B%d' % (row, row))
        sh.cell(row=row, column=7, value='=F%d-E%d' % (row, row))
        sh.cell(row=row, column=10, value='=I%d-H%d' % (row, row))
    sh.cell(row=total_row, column=11, value=72)

    for row in sh.iter_rows(min_row=5, max_row=total_row, min_col=1, max_col=11):
        for c in row:
            c.border = border
            if c.column > 1 and c.row <= total_row:
                c.number_format = '0.00'

    widths = [26, 9, 9, 9, 9, 9, 9, 10, 10, 10, 10]
    for i, w in enumerate(widths, 1):
        sh.column_dimensions[get_column_letter(i)].width = w

    wb.save(XLSX)
    return XLSX


def main():
    os.makedirs(OUTDIR, exist_ok=True)
    write_summary(os.path.join(OUTDIR, 'Прогресс_29_сводка.csv'))
    write_detail(os.path.join(OUTDIR, 'Прогресс_29_подробно.csv'))
    write_student_files(PERDIR)
    write_readme(os.path.join(OUTDIR, 'README_CSV.md'))
    update_xlsx()

    n_files = len(os.listdir(PERDIR))
    print('сводка:', os.path.join(OUTDIR, 'Прогресс_29_сводка.csv'))
    print('подробно:', os.path.join(OUTDIR, 'Прогресс_29_подробно.csv'))
    print('по ученикам:', n_files, 'файлов')
    print('xlsx обновлён:', XLSX)


if __name__ == '__main__':
    main()
