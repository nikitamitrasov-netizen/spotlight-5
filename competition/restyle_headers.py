# -*- coding: utf-8 -*-
"""Убирает тёмно-синюю заливку у заголовков таблиц в Excel-отчётах.

Шапки становятся светло-серыми (F2F2F2) с чёрным текстом; жирность сохраняется.
"""
import os
import sys

import openpyxl
from openpyxl.styles import Font, PatternFill

sys.stdout.reconfigure(encoding='utf-8')

BASE = os.path.dirname(os.path.abspath(__file__))
FILES = [
    os.path.join(BASE, 'aprobacija_29', 'Прогресс_29_сводка.xlsx'),
    os.path.join(BASE, 'aprobacija_29', 'Прогресс_29_подробно.xlsx'),
    os.path.join(BASE, 'Data_template_5G_2026.xlsx'),
]

NEW_FILL = 'F2F2F2'
NEW_FONT = '000000'


def rgb_of(color):
    try:
        v = color.rgb
    except Exception:
        return None
    if not isinstance(v, str):
        return None
    return v[-6:].upper()


def is_dark_blue(hex6):
    if not hex6 or len(hex6) != 6:
        return False
    try:
        r, g, b = (int(hex6[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return False
    return b > r and b > g and (0.299 * r + 0.587 * g + 0.114 * b) < 140


def restyle(path):
    wb = openpyxl.load_workbook(path)
    changed = 0
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                if cell.fill is None or cell.fill.fill_type != 'solid':
                    continue
                hex6 = rgb_of(cell.fill.start_color)
                if not is_dark_blue(hex6):
                    continue
                bold = bool(cell.font.bold)
                size = cell.font.sz
                cell.fill = PatternFill('solid', fgColor=NEW_FILL)
                cell.font = Font(bold=bold, size=size, color=NEW_FONT, name=cell.font.name)
                changed += 1
    wb.save(path)
    return changed


if __name__ == '__main__':
    targets = sys.argv[1:] or FILES
    for path in targets:
        n = restyle(path)
        print('%-40s перекрашено ячеек: %d' % (os.path.basename(path), n))
