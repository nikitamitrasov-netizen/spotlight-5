# -*- coding: utf-8 -*-
"""Добавляет приложение в отредактированную пользователем записку с новой страницы.

Текст записки не меняется: приложение дописывается в конец документа
после разрыва страницы.
"""
import os
import sys

import docx

sys.stdout.reconfigure(encoding='utf-8')

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

import make_analitic as ma  # noqa: E402

SRC = os.path.join(BASE, 'Аналитическая_записка_ред.docx')
OUT = os.path.join(BASE, 'Аналитическая_записка.docx')


SUBGROUPS = [
    ('в подгруппе В', 'в подгруппе Б'),
    ('подгруппа В', 'подгруппа Б'),
    ('подгруппы В', 'подгруппы Б'),
    ('Подгруппа В', 'Подгруппа Б'),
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
    doc = docx.Document(SRC)
    before = len(doc.paragraphs)

    fixed = 0
    for p in doc.paragraphs:
        t = p.text
        new_t = t
        for a, b in SUBGROUPS:
            new_t = new_t.replace(a, b)
        if new_t != t:
            set_par(p, new_t)
            fixed += 1

    doc.add_page_break()
    ma.add_appendix_content(doc)

    doc.save(OUT)
    print('абзацев было:', before, 'стало:', len(docx.Document(OUT).paragraphs), '| подгрупп исправлено:', fixed)
    print('файл:', OUT)


if __name__ == '__main__':
    main()
