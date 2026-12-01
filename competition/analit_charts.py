# -*- coding: utf-8 -*-
"""Диаграммы для приложения к аналитической записке (Pillow, Times New Roman)."""
import io
import json
import os

from PIL import Image, ImageDraw, ImageFont

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, 'analitic_img')
os.makedirs(OUT, exist_ok=True)

TNR = 'C:/Windows/Fonts/times.ttf'
TNR_B = 'C:/Windows/Fonts/timesbd.ttf'

INK = (16, 27, 45)
MUTED = (91, 105, 128)
GRID = (230, 234, 242)
BASE_LINE = (205, 213, 226)
GREY = (199, 210, 228)
BLUE = (43, 79, 216)
TEAL = (14, 160, 146)

W, H = 2000, 1120


def font(size, bold=False):
    return ImageFont.truetype(TNR_B if bold else TNR, size)


def grouped_bars(path, title, categories, series, ymax, step, value_fmt='{:.0f}',
                 legend=True, bar_gap=0.24, label_size=31):
    img = Image.new('RGB', (W, H), 'white')
    d = ImageDraw.Draw(img)

    f_title = font(45, True)
    f_val = font(30, True)
    f_cat = font(31)
    f_axis = font(29)
    f_leg = font(29)

    # заголовок
    tw = d.textlength(title, font=f_title)
    d.text(((W - tw) / 2, 40), title, font=f_title, fill=INK)

    left, right = 165, W - 55
    top = 185 if legend else 165
    bottom = H - 135
    plot_w, plot_h = right - left, bottom - top

    # сетка и подписи оси значений
    for k in range(0, ymax + 1, step):
        y = bottom - plot_h * k / ymax
        d.line([(left, y), (right, y)], fill=GRID if k else BASE_LINE, width=2 if k else 3)
        s = str(k)
        d.text((left - 22 - d.textlength(s, font=f_axis), y - 18), s, font=f_axis, fill=MUTED)

    # легенда
    if legend:
        items = [(name, color) for name, color, _ in series]
        total_w = 0
        widths = []
        for name, _ in items:
            w = d.textlength(name, font=f_leg) + 58
            widths.append(w)
            total_w += w + 40
        x = (W - (total_w - 40)) / 2
        for (name, color), w in zip(items, widths):
            d.rectangle([x, 112, x + 34, 140], fill=color)
            d.text((x + 44, 106), name, font=f_leg, fill=INK)
            x += w + 40

    n_cat = len(categories)
    slot = plot_w / n_cat
    group_w = slot * (1 - bar_gap)
    n_ser = len(series)
    bar_w = group_w / n_ser * 0.86
    inner = group_w / n_ser

    for i, cat in enumerate(categories):
        gx = left + slot * i + (slot - group_w) / 2
        for j, (name, color, values) in enumerate(series):
            v = values[i]
            bh = plot_h * v / ymax
            x0 = gx + inner * j + (inner - bar_w) / 2
            d.rectangle([x0, bottom - bh, x0 + bar_w, bottom], fill=color)
            label = value_fmt.format(v).replace('.', ',')
            lw = d.textlength(label, font=f_val)
            d.text((x0 + bar_w / 2 - lw / 2, bottom - bh - 40), label, font=f_val, fill=INK)
        # подпись категории (возможно, в две строки)
        lines = cat.split('\n')
        cy = bottom + 16
        for line in lines:
            lw = d.textlength(line, font=f_cat)
            d.text((left + slot * i + (slot - lw) / 2, cy), line, font=f_cat, fill=INK)
            cy += 40

    img.save(path, dpi=(220, 220))
    return path


def main():
    with io.open(os.path.join(BASE, 'aprob29.json'), encoding='utf-8') as f:
        ap = json.load(f)

    m = ap['all']['metrics']
    paths = []

    # 1. результаты по четырём показателям
    paths.append(grouped_bars(
        os.path.join(OUT, 'd1_pokazateli.png'),
        'Результаты входного и итогового срезов, % от максимума',
        ['Словарь\n20 слов', 'Грамматика\n12 заданий', 'Чтение\n10 вопросов', 'Мотивация\n10 утверждений'],
        [('До', GREY, [m['vocab']['pct_before'], m['gram']['pct_before'],
                       m['read']['pct_before'], m['mot']['pct_before']]),
         ('После', BLUE, [m['vocab']['pct_after'], m['gram']['pct_after'],
                          m['read']['pct_after'], m['mot']['pct_after']])],
        ymax=100, step=20, value_fmt='{:.1f}'))

    # 2. суммарный балл по подгруппам
    paths.append(grouped_bars(
        os.path.join(OUT, 'd2_podgruppy.png'),
        'Суммарный балл по подгруппам, % от 72 баллов',
        ['Подгруппа А\n15 человек', 'Подгруппа Б\n14 человек', 'Все обучающиеся\n29 человек'],
        [('До', GREY, [ap['group_a']['total']['pct_before'], ap['group_b']['total']['pct_before'],
                       ap['all']['total']['pct_before']]),
         ('После', BLUE, [ap['group_a']['total']['pct_after'], ap['group_b']['total']['pct_after'],
                          ap['all']['total']['pct_after']])],
        ymax=100, step=20, value_fmt='{:.1f}'))

    # 3. распределение по уровням (по суммарному баллу из 72)
    def level(score):
        p = 100.0 * score / 72
        return 'high' if p >= 80 else ('mid' if p >= 60 else 'low')

    cnt = {'before': {'low': 0, 'mid': 0, 'high': 0}, 'after': {'low': 0, 'mid': 0, 'high': 0}}
    for s in ap['students']:
        cnt['before'][level(s['sum_before'])] += 1
        cnt['after'][level(s['sum_after'])] += 1

    paths.append(grouped_bars(
        os.path.join(OUT, 'd3_urovni.png'),
        'Распределение обучающихся по уровням, человек',
        ['Низкий\n(менее 60%)', 'Средний\n(60–79%)', 'Высокий\n(80% и более)'],
        [('До', GREY, [cnt['before']['low'], cnt['before']['mid'], cnt['before']['high']]),
         ('После', BLUE, [cnt['after']['low'], cnt['after']['mid'], cnt['after']['high']])],
        ymax=30, step=5, value_fmt='{:.0f}'))

    # 4. сколько тем изучено на карте
    buckets = [('11-13', 11, 13), ('14-15', 14, 15), ('16-17', 16, 17), ('18 тем', 18, 18), ('19 тем', 19, 19)]
    counts = [sum(1 for s in ap['students'] if lo <= s['topics'] <= hi) for _, lo, hi in buckets]
    paths.append(grouped_bars(
        os.path.join(OUT, 'd4_temy.png'),
        'Сколько тем двух модулей отмечено на карте, человек',
        [name if name.endswith('тем') else name + ' тем' for name, _, _ in buckets],
        [('Обучающиеся', TEAL, counts)],
        ymax=12, step=2, value_fmt='{:.0f}', legend=False, bar_gap=0.42))

    for p in paths:
        print(p, os.path.getsize(p))
    print('уровни до:', cnt['before'], '| после:', cnt['after'])


if __name__ == '__main__':
    main()
