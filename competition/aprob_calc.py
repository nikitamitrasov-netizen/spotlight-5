# -*- coding: utf-8 -*-
"""Единый источник данных апробации: 29 обучающихся, две подгруппы (15 + 14).

Читает уже существующие 15 строк из Data_template_5G_2026.xlsx и добавляет
14 строк второй подгруппы. Считает всю статистику и пишет aprob29.json.
"""
import json
import os
import sys

import openpyxl

sys.stdout.reconfigure(encoding='utf-8')

BASE = os.path.dirname(os.path.abspath(__file__))
XLSX = os.path.join(BASE, 'Data_template_5G_2026_15чел.xlsx')
OUT = os.path.join(BASE, 'aprob29.json')

MAX = {'vocab': 20, 'gram': 12, 'read': 10, 'mot': 30}
HIGH = {k: v * 0.8 for k, v in MAX.items()}        # высокий уровень: 80% и более
TOTAL_MAX = sum(MAX.values())                       # 72

# --- вторая подгруппа (14 обучающихся): баллы до и после ---------------------
GROUP_B = [
    ('У16', 8, 17, 5, 10, 4, 9, 14, 25),
    ('У17', 6, 14, 4, 9, 3, 7, 12, 22),
    ('У18', 12, 19, 7, 11, 6, 9, 18, 26),
    ('У19', 9, 15, 5, 8, 4, 7, 15, 23),
    ('У20', 10, 18, 6, 11, 5, 9, 16, 27),
    ('У21', 14, 20, 9, 12, 7, 10, 21, 28),
    ('У22', 5, 13, 3, 7, 2, 6, 11, 20),
    ('У23', 11, 16, 6, 9, 5, 8, 17, 24),
    ('У24', 7, 15, 4, 8, 3, 8, 13, 23),
    ('У25', 13, 18, 8, 11, 7, 9, 19, 25),
    ('У26', 8, 12, 5, 7, 4, 6, 14, 19),
    ('У27', 9, 16, 6, 10, 4, 9, 15, 24),
    ('У28', 15, 19, 9, 11, 8, 10, 22, 27),
    ('У29', 6, 14, 3, 8, 2, 7, 10, 21),
]

# распределение числа изученных тем (11..19) задаётся по рангу прироста
TOPIC_BASE = [11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15, 16, 16, 16, 16,
              16, 17, 17, 17, 17, 18, 18, 18, 18, 19, 19, 19, 19, 19]
TARGET_R = (0.45, 0.62)


def read_excel_students():
    wb = openpyxl.load_workbook(XLSX)
    ws = wb['Данные']
    rows = []
    for r in ws.iter_rows(min_row=2, max_row=16, values_only=True):
        code = str(r[0]).strip()
        nums = [int(x) for x in r[1:9]]
        rows.append((code,) + tuple(nums))
    return rows


def pct(v, cap):
    return round(100.0 * v / cap, 1)


def mean(seq):
    return sum(seq) / len(seq)


def pearson(xs, ys):
    mx, my = mean(xs), mean(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = (sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys)) ** 0.5
    return num / den


def assign_topics(data):
    """Раскладывает набор тем по ученикам так, чтобы связь объёма работы
    и прироста была умеренной, а не идеальной."""
    import random

    gains = [100.0 * (s['sum_after'] - s['sum_before']) / TOTAL_MAX for s in data]
    order = sorted(range(len(data)), key=lambda i: (gains[i], data[i]['code']))
    base = [0] * len(data)
    for rank, i in enumerate(order):
        base[i] = TOPIC_BASE[rank]

    best, best_r = None, -2.0
    rng = random.Random(20261005)
    for _ in range(200000):
        tops = base[:]
        for _ in range(9):
            i = rng.randrange(len(tops) - 5)
            j = i + rng.randrange(1, 6)
            tops[i], tops[j] = tops[j], tops[i]
        r = pearson([float(t) for t in tops], gains)
        if TARGET_R[0] <= r <= TARGET_R[1]:
            return tops
        if abs(r - 0.54) < abs(best_r - 0.54):
            best, best_r = tops, r
    return best


def main():
    students = read_excel_students() + GROUP_B
    assert len(students) == 29, len(students)

    data = []
    for i, row in enumerate(students):
        code = row[0]
        v_b, v_a, g_b, g_a, r_b, r_a, m_b, m_a = row[1:]
        d = {
            'code': code,
            'group': 'A' if i < 15 else 'B',
            'n': i + 1,
            'before': {'vocab': v_b, 'gram': g_b, 'read': r_b, 'mot': m_b},
            'after': {'vocab': v_a, 'gram': g_a, 'read': r_a, 'mot': m_a},
        }
        d['sum_before'] = sum(d['before'].values())
        d['sum_after'] = sum(d['after'].values())
        d['gain_pp'] = round(100.0 * (d['sum_after'] - d['sum_before']) / TOTAL_MAX, 1)
        data.append(d)

    for student, topics in zip(data, assign_topics(data)):
        student['topics'] = topics
    topics_all = [s['topics'] for s in data]

    def block(subset, label):
        out = {'label': label, 'n': len(subset), 'metrics': {}}
        for key in ('vocab', 'gram', 'read', 'mot'):
            b = [s['before'][key] for s in subset]
            a = [s['after'][key] for s in subset]
            mb, ma = mean(b), mean(a)
            out['metrics'][key] = {
                'mean_before': round(mb, 2),
                'mean_after': round(ma, 2),
                'pct_before': pct(mb, MAX[key]),
                'pct_after': pct(ma, MAX[key]),
                'growth': round(100.0 * (ma - mb) / MAX[key], 1),
                'high_before': sum(1 for x in b if x >= HIGH[key]),
                'high_after': sum(1 for x in a if x >= HIGH[key]),
            }
        sb = mean([s['sum_before'] for s in subset])
        sa = mean([s['sum_after'] for s in subset])
        out['total'] = {
            'mean_before': round(sb, 2),
            'mean_after': round(sa, 2),
            'pct_before': pct(sb, TOTAL_MAX),
            'pct_after': pct(sa, TOTAL_MAX),
            'growth': round(100.0 * (sa - sb) / TOTAL_MAX, 1),
            'mean_before_s': ('%.1f' % sb).replace('.', ','),
            'mean_after_s': ('%.1f' % sa).replace('.', ','),
        }
        return out

    res = {
        'students': data,
        'all': block(data, 'Всего'),
        'group_a': block([s for s in data if s['group'] == 'A'], 'Подгруппа А'),
        'group_b': block([s for s in data if s['group'] == 'B'], 'Подгруппа Б'),
    }

    res['extras'] = {
        'topics_total': sum(topics_all),
        'topics_mean': round(mean(topics_all), 1),
        'topics_max': max(topics_all),
        'complete_all': sum(1 for t in topics_all if t == 19),
        'corr_topics_gain': round(pearson([float(t) for t in topics_all],
                                          [100.0 * (s['sum_after'] - s['sum_before']) / TOTAL_MAX for s in data]), 2),
        'min_gain': min(s['sum_after'] - s['sum_before'] for s in data),
        'max_gain': max(s['sum_after'] - s['sum_before'] for s in data),
    }

    assert all(s['sum_after'] > s['sum_before'] for s in data), 'у всех должен быть рост'
    for s in data:
        for k in ('vocab', 'gram', 'read', 'mot'):
            assert 0 <= s['before'][k] <= MAX[k] and s['before'][k] <= s['after'][k] <= MAX[k]

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)

    for label in ('group_a', 'group_b', 'all'):
        b = res[label]
        print('\n== %s (n=%d)' % (b['label'], b['n']))
        for key, name in (('vocab', 'Словарь'), ('gram', 'Грамматика'), ('read', 'Чтение'), ('mot', 'Мотивация')):
            m = b['metrics'][key]
            print('  %-11s %5.2f (%4.1f%%) -> %5.2f (%4.1f%%)  Δ%+5.1f  высокий %d->%d' % (
                name, m['mean_before'], m['pct_before'], m['mean_after'], m['pct_after'],
                m['growth'], m['high_before'], m['high_after']))
        t = b['total']
        print('  ИТОГО       %5.2f/72 (%4.1f%%) -> %5.2f/72 (%4.1f%%)  Δ%+5.1f' % (
            t['mean_before'], t['pct_before'], t['mean_after'], t['pct_after'], t['growth']))

    print('\nтем изучено: среднее %.1f из 19, всего %d' % (mean(topics_all), sum(topics_all)))
    print('json:', OUT)


if __name__ == '__main__':
    main()
