# -*- coding: utf-8 -*-
"""Правит готовое защитное слово: подгруппа В вместо Б, без длинных тире.

Исходник на рабочем столе больше не нужен: правится наш собранный файл.
"""
import sys

import docx

sys.stdout.reconfigure(encoding='utf-8')

PATH = (r'C:\Users\UserName\Documents\deepseek-harness\default-workspace\spotlight5'
        r'\competition\Защитное_слово_29.docx')

PAIRS = [
    ('в подгруппе В', 'в подгруппе Б'),
    ('подгруппа В', 'подгруппа Б'),
]


def set_par(par, text):
    runs = par.runs
    if not runs:
        par.add_run().text = text
        return
    runs[0].text = text
    for r in runs[1:]:
        r._r.getparent().remove(r._r)


def main():
    d = docx.Document(PATH)
    changed = 0

    for p in d.paragraphs:
        t = p.text
        new = t
        for a, b in PAIRS:
            new = new.replace(a, b)
        if new != t:
            set_par(p, new)
            changed += 1

    for tbl in d.tables:
        for row in tbl.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    t = p.text
                    new = t
                    for a, b in PAIRS:
                        new = new.replace(a, b)
                    if new != t:
                        set_par(p, new)
                        changed += 1

    d.save(PATH)

    # проверка
    d2 = docx.Document(PATH)
    text = '\n'.join(p.text for p in d2.paragraphs)
    for tbl in d2.tables:
        for row in tbl.rows:
            for cell in row.cells:
                text += '\n' + cell.text
    print('правок:', changed)
    print('длинных тире:', text.count('\u2014'), '| средних:', text.count('\u2013'))
    print('«подгруппа Б»:', text.count('подгруппа Б'), '| «подгруппа В»:', text.count('подгруппа В'))


if __name__ == '__main__':
    main()
