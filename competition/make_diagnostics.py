# -*- coding: utf-8 -*-
"""Build parallel diagnostic forms A/B and teacher keys for 5G, 2026."""

import os
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

BASE = os.path.dirname(os.path.abspath(__file__))
FORMS = os.path.join(BASE, "Diagnostika_5G_2026_formy.docx")
KEYS = os.path.join(BASE, "Diagnostika_5G_2026_klyuchi.docx")

NAVY = RGBColor(0x1F, 0x38, 0x64)
BLUE = RGBColor(0x2E, 0x54, 0x96)
GREY = RGBColor(0x55, 0x55, 0x55)
HEAD = "1F3864"
LIGHT = "F2F5FA"
WHITE = RGBColor(0xFF, 0xFF, 0xFF)


def base_doc():
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(1.6)
    sec.bottom_margin = Cm(1.6)
    sec.left_margin = Cm(1.7)
    sec.right_margin = Cm(1.5)
    st = doc.styles["Normal"]
    st.font.name = "Times New Roman"
    st.font.size = Pt(11.5)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    st.paragraph_format.line_spacing = 1.2
    st.paragraph_format.space_after = Pt(3)
    for name, size, color in [("Heading 1", 14, NAVY), ("Heading 2", 12, BLUE)]:
        h = doc.styles[name]
        h.font.name = "Times New Roman"
        h.font.size = Pt(size)
        h.font.bold = True
        h.font.color.rgb = color
        h.paragraph_format.space_before = Pt(8)
        h.paragraph_format.space_after = Pt(4)
        h.paragraph_format.keep_with_next = True
    # footer page number
    footer = sec.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = footer.add_run("— ")
    run.font.name = "Times New Roman"
    run.font.size = Pt(9)
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), " PAGE ")
    r = OxmlElement("w:r")
    t = OxmlElement("w:t")
    t.text = "1"
    r.append(t)
    fld.append(r)
    run._r.addnext(fld)
    run = footer.add_run(" —")
    run.font.name = "Times New Roman"
    run.font.size = Pt(9)
    return doc


def p(doc, text="", size=11.5, bold=False, italic=False, align=WD_ALIGN_PARAGRAPH.JUSTIFY,
      first=1.0, after=3, before=0, color=None, line=1.2):
    par = doc.add_paragraph()
    pf = par.paragraph_format
    pf.alignment = align
    pf.first_line_indent = Cm(first) if first else Cm(0)
    pf.space_after = Pt(after)
    pf.space_before = Pt(before)
    pf.line_spacing = line
    run = par.add_run(text)
    run.font.name = "Times New Roman"
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    run.font.color.rgb = color or RGBColor(0, 0, 0)
    return par


def shade(cell, color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), color)
    shd.set(qn("w:val"), "clear")
    tcPr.append(shd)


def cell(cell, text, size=10.5, bold=False, align=WD_ALIGN_PARAGRAPH.LEFT, color=None):
    cell.text = ""
    cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
    par = cell.paragraphs[0]
    par.alignment = align
    par.paragraph_format.space_after = Pt(0)
    par.paragraph_format.space_before = Pt(0)
    par.paragraph_format.line_spacing = 1.0
    run = par.add_run(str(text))
    run.font.name = "Times New Roman"
    run.font.size = Pt(size)
    run.bold = bold
    run.font.color.rgb = color or RGBColor(0, 0, 0)


def table(doc, headers, rows, widths, size=10.5, header_size=10, align_center=True):
    tbl = doc.add_table(rows=1, cols=len(headers))
    tbl.style = "Table Grid"
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    for i, w in enumerate(widths):
        tbl.columns[i].width = Cm(w)
    for i, h in enumerate(headers):
        c = tbl.rows[0].cells[i]
        c.width = Cm(widths[i])
        cell(c, h, header_size, True, WD_ALIGN_PARAGRAPH.CENTER, WHITE)
        shade(c, HEAD)
    trPr = tbl.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trPr.append(th)
    for r_i, row in enumerate(rows):
        cells = tbl.add_row().cells
        for c_i, val in enumerate(row):
            cells[c_i].width = Cm(widths[c_i])
            cell(cells[c_i], val, size, False,
                 WD_ALIGN_PARAGRAPH.CENTER if align_center and c_i > 0 else WD_ALIGN_PARAGRAPH.LEFT)
            if r_i % 2 == 1:
                shade(cells[c_i], LIGHT)
        trPr = tbl.rows[-1]._tr.get_or_add_trPr()
        cant = OxmlElement("w:cantSplit")
        cant.set(qn("w:val"), "true")
        trPr.append(cant)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return tbl


def textbox(doc, text):
    tbl = doc.add_table(rows=1, cols=1)
    tbl.style = "Table Grid"
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    c = tbl.cell(0, 0)
    c.text = ""
    par = c.paragraphs[0]
    par.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    par.paragraph_format.line_spacing = 1.3
    run = par.add_run(text)
    run.font.name = "Times New Roman"
    run.font.size = Pt(11.5)
    shade(c, "FBFBF7")
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def page_break(doc):
    doc.add_page_break()


# ------------------------------------------------------------------ content
# Vocabulary: (English, Russian, translation letter)
VOCAB_A = [
    ("pen", "ручка", "G"),
    ("pencil", "карандаш", "O"),
    ("ruler", "линейка", "C"),
    ("eraser", "ластик", "J"),
    ("notebook", "тетрадь", "A"),
    ("textbook", "учебник", "M"),
    ("pencil case", "пенал", "E"),
    ("school bag", "рюкзак", "L"),
    ("desk", "письменный стол", "R"),
    ("chair", "стул", "I"),
    ("Maths", "математика", "D"),
    ("Russian", "русский язык", "T"),
    ("English", "английский язык", "K"),
    ("History", "история", "F"),
    ("Art", "изобразительное искусство", "N"),
    ("PE", "физическая культура", "Q"),
    ("Monday", "понедельник", "H"),
    ("Tuesday", "вторник", "S"),
    ("Wednesday", "среда", "B"),
    ("Thursday", "четверг", "P"),
]
VOCAB_B = [
    ("felt-tip pen", "фломастер", "A"),
    ("sharpener", "точилка", "H"),
    ("book", "книга", "M"),
    ("dictionary", "словарь", "E"),
    ("glue", "клей", "Q"),
    ("school", "школа", "C"),
    ("lesson", "урок", "G"),
    ("timetable", "расписание", "L"),
    ("classroom", "класс", "I"),
    ("board", "доска", "B"),
    ("Science", "естествознание", "R"),
    ("Geography", "география", "D"),
    ("Music", "музыка", "J"),
    ("IT", "информатика", "N"),
    ("French", "французский язык", "O"),
    ("Friday", "пятница", "F"),
    ("Saturday", "суббота", "P"),
    ("Sunday", "воскресенье", "K"),
    ("week", "неделя", "S"),
    ("subject", "предмет", "T"),
]

# Grammar: (sentence with ___, options, answer)
GRAM_A = [
    ("I ___ a pupil.", "am / is / are", "am"),
    ("She ___ at school.", "am / is / are", "is"),
    ("They ___ my friends.", "am / is / are", "are"),
    ("This is ___ eraser.", "a / an", "an"),
    ("It is ___ ruler.", "a / an", "a"),
    ("___ am from Russia.", "I / He / They", "I"),
    ("___ is my friend.", "He / We / They", "He"),
    ("___ are pupils.", "I / He / We", "We"),
    ("Is this ___ pen?", "your / you / yours", "your"),
    ("___ name is Dima.", "His / Her / Their", "His"),
    ("This is ___ apple.", "a / an", "an"),
    ("That is ___ book.", "a / an", "a"),
]
GRAM_B = [
    ("You ___ my friend.", "am / is / are", "are"),
    ("He ___ at home.", "am / is / are", "is"),
    ("We ___ pupils.", "am / is / are", "are"),
    ("This is ___ apple.", "a / an", "an"),
    ("It is ___ book.", "a / an", "a"),
    ("___ am a pupil.", "I / She / They", "I"),
    ("___ is my sister.", "She / We / They", "She"),
    ("___ are my friends.", "I / He / They", "They"),
    ("Is this ___ bag?", "your / you / yours", "your"),
    ("___ name is Nina.", "Her / His / Their", "Her"),
    ("This is ___ orange.", "a / an", "an"),
    ("That is ___ desk.", "a / an", "a"),
]

READ_A = "Hi! I'm Nina. I am eleven. I am a pupil at School No. 5. My school is big. On Monday I have five lessons: Maths, Russian, English, Art and PE. My favourite subject is English. Our classroom is nice. My English teacher is Mrs Brown. She is kind. My pencil case is green. My friend Dima is funny. His school bag is big. After school I go home and do my homework. In the evening I read or play with my cat. I like my school!"
TF_A = [
    ("Nina is ten.", False),
    ("Nina is a pupil.", True),
    ("Nina has five lessons on Monday.", True),
    ("Her favourite subject is Art.", False),
    ("Nina's pencil case is green.", True),
]
MC_A = [
    ("What is Nina's favourite subject?", ["Maths", "English", "Art"], 1),
    ("How many lessons does Nina have on Monday?", ["four", "five", "six"], 1),
    ("What colour is Nina's pencil case?", ["green", "blue", "red"], 0),
    ("Who is funny?", ["Nina", "Dima", "Mrs Brown"], 1),
    ("What does Nina do in the evening?", ["read or play", "go to school", "cook"], 0),
]
READ_B = "Hi! I'm Alex. I am eleven. I am a pupil at School No. 7. My school is not very big. On Tuesday I have six lessons: Science, Russian, English, History, Art and PE. My favourite subject is History. Our classroom is bright. My English teacher is Mr Green. He is funny. My school bag is blue. My friend Vera is nice. Her pencil case is red. After school I go home and do my homework. In the evening I play chess with my dad. I like my school!"
TF_B = [
    ("Alex is twelve.", False),
    ("Alex is a pupil.", True),
    ("Alex has six lessons on Tuesday.", True),
    ("His favourite subject is English.", False),
    ("Alex's school bag is blue.", True),
]
MC_B = [
    ("What is Alex's favourite subject?", ["Science", "History", "Art"], 1),
    ("How many lessons does Alex have on Tuesday?", ["five", "six", "seven"], 1),
    ("What colour is Alex's school bag?", ["red", "blue", "green"], 1),
    ("Who is nice?", ["Alex", "Vera", "Mr Green"], 1),
    ("What does Alex do in the evening?", ["play chess", "read", "cook"], 0),
]

MOTIVATION = [
    "Мне интересно учить английский язык.",
    "Я сам(а) делаю домашнюю работу по английскому.",
    "Я откладываю задания по английскому до последнего.",
    "Мне нравится работать с картой и карточками.",
    "Я боюсь отвечать на уроке.",
    "Я понимаю, что мы учим в каждом модуле.",
    "Я могу проверить себя без учителя.",
    "Мне нравится читать тексты на английском.",
    "Я быстро забываю новые слова.",
    "Я хочу продолжать заниматься английским.",
]

# ------------------------------------------------------------------ forms doc
doc = base_doc()

p(doc, "ДИАГНОСТИЧЕСКАЯ РАБОТА ПО АНГЛИЙСКОМУ ЯЗЫКУ", 15, True, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=2, color=NAVY)
p(doc, "5 класс · 5 Г · 2026 год", 12, True, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=10, color=BLUE)
p(doc, "Два параллельных варианта: A — входной срез, B — итоговый срез. Содержание: Starter + Module 1 «School days».", 11, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=10, color=GREY)

p(doc, "Инструкция для учителя", 13, True, first=0, after=5, color=NAVY)
for text in [
    "Диагностика проводится до первого урока с ресурсом (вариант A) и после 8 уроков (вариант B).",
    "Работа выполняется самостоятельно, без словаря, телефона и подсказок. Учитель не комментирует задания.",
    "Время: 35–40 минут. Можно разделить на два этапа: словарь и грамматика — 20 минут; чтение и анкета — 20 минут.",
    "Фамилии не нужны. Каждый ученик получает код У01, У02 и т. д.; код записывается на работе и в таблице.",
    "Перед началом объясните: это не оценка, а проверка, чтобы понять, что уже получается и что нужно повторить.",
    "Соберите работы, проверьте по ключам и внесите баллы в Data_template_5G_2026.xlsx.",
    "Если ученик отсутствовал на входном или итоговом срезе, оставьте ячейку пустой; не ставьте 0.",
]:
    p(doc, "• " + text, 10.8, first=0.35, after=2)

p(doc, "Структура: словарь — 20 баллов, грамматика — 12, чтение — 10, мотивация — 30. Максимум — 72 балла.", 10.8, True, first=0, after=8, color=NAVY)
p(doc, "Важно: не используйте случайные тесты сайта как входной и итоговый срез. Для сравнения нужны фиксированные варианты A и B.", 10.5, italic=True, first=0, after=4, color=GREY)

page_break(doc)


def form(doc, letter, vocab, grammar, reading, tf, mc):
    p(doc, f"ВАРИАНТ {letter}", 16, True, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=3, color=NAVY)
    p(doc, "Английский язык · 5 класс · 5 Г · 2026", 11, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8, color=GREY)
    p(doc, "Код ученика: ______________     Класс: 5 Г     Дата: ______________", 11, first=0, after=8)

    p(doc, "1. Словарь (20 баллов)", 12.5, True, first=0, after=3, color=NAVY)
    p(doc, "Соедини английское слово с русским переводом. Впиши букву перевода в последнюю колонку.", 10.8, first=0, after=4)
    rows = [[str(i + 1), w, ""] for i, (w, ru, letter) in enumerate(vocab)]
    table(doc, ["№", "Английское слово", "Ответ"], rows, [1.2, 7.6, 4.0], 10.5)

    translations = sorted([(letter, ru) for (w, ru, letter) in vocab], key=lambda x: x[0])
    trans_rows = []
    for i in range(10):
        left = translations[i]
        right = translations[i + 10]
        trans_rows.append([left[0], left[1], right[0], right[1]])
    table(doc, ["Буква", "Перевод", "Буква", "Перевод"], trans_rows, [1.7, 6.1, 1.7, 6.1], 10.2)

    page_break(doc)
    p(doc, "2. Грамматика (12 баллов)", 12.5, True, first=0, after=3, color=NAVY)
    p(doc, "Вставь правильную форму. Запиши ответ в последнюю колонку.", 10.8, first=0, after=4)
    grows = [[str(i + 1), s.replace("___", "[ ______ ]") + "  (" + opt + ")", ""] for i, (s, opt, ans) in enumerate(grammar)]
    table(doc, ["№", "Задание", "Ответ"], grows, [1.2, 12.2, 3.4], 10.5)

    page_break(doc)
    p(doc, "3. Чтение (10 баллов)", 12.5, True, first=0, after=3, color=NAVY)
    p(doc, "Прочитай текст и выполни задания.", 10.8, first=0, after=4)
    textbox(doc, reading)

    p(doc, "3.1. Верно или неверно? Поставь V в нужной колонке.", 10.8, True, first=0, after=3, before=4)
    tf_rows = [[str(i + 1), st, "", ""] for i, (st, val) in enumerate(tf)]
    table(doc, ["№", "Утверждение", "Верно", "Неверно"], tf_rows, [1.2, 11.4, 2.1, 2.1], 10.2)

    p(doc, "3.2. Выбери правильный ответ и запиши букву.", 10.8, True, first=0, after=3, before=4)
    for i, (q, opts, ans) in enumerate(mc, start=1):
        p(doc, f"{i}. {q}  A) {opts[0]}  B) {opts[1]}  C) {opts[2]}   Ответ: ______", 10.5, first=0, after=2)

    page_break(doc)
    p(doc, "4. Мотивация (30 баллов)", 12.5, True, first=0, after=3, color=NAVY)
    p(doc, "Оцени, насколько ты согласен с утверждением: 0 — не согласен, 3 — полностью согласен. Обведи одну цифру.", 10.8, first=0, after=4)
    mrows = [[str(i + 1), s, "0", "1", "2", "3"] for i, s in enumerate(MOTIVATION)]
    table(doc, ["№", "Утверждение", "0", "1", "2", "3"], mrows, [1.2, 10.4, 1.1, 1.1, 1.1, 1.1], 10.2, 9.5)
    p(doc, "Здесь нет правильных или неправильных ответов. Отвечай честно: это нужно, чтобы сделать занятия полезнее.", 9.8, italic=True, first=0, after=3, color=GREY)


form(doc, "A", VOCAB_A, GRAM_A, READ_A, TF_A, MC_A)
page_break(doc)
form(doc, "B", VOCAB_B, GRAM_B, READ_B, TF_B, MC_B)

doc.core_properties.title = "Диагностика 5 Г, 2026: варианты A и B"
doc.core_properties.author = "Spotlight 5"
doc.save(FORMS)

# ------------------------------------------------------------------ keys doc
k = base_doc()
p(k, "КЛЮЧИ И КРИТЕРИИ ОЦЕНИВАНИЯ", 15, True, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=2, color=NAVY)
p(k, "Диагностика по английскому языку · 5 Г · 2026", 11.5, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8, color=GREY)
p(k, "Только для учителя. Не выдавайте этот файл обучающимся.", 11, True, align=WD_ALIGN_PARAGRAPH.CENTER, first=0, after=10, color=RGBColor(0xC0, 0, 0))

p(k, "Как считать", 13, True, first=0, after=4, color=NAVY)
for text in [
    "Словарь: 1 верная буква = 1 балл, максимум 20.",
    "Грамматика: 1 верный ответ = 1 балл, максимум 12.",
    "Чтение: 1 верный ответ = 1 балл, максимум 10.",
    "Мотивация: 10 утверждений по 0–3, максимум 30; обратные утверждения 3, 5, 9 считаются наоборот.",
    "Итого: 20 + 12 + 10 + 30 = 72 балла. В таблицу вносятся четыре отдельных показателя, а не только сумма.",
]:
    p(k, "• " + text, 10.8, first=0.35, after=2)

p(k, "Ключи. Словарь", 12.5, True, first=0, after=3, before=8, color=NAVY)
vrows = []
for i in range(20):
    vrows.append([str(i + 1), VOCAB_A[i][2], VOCAB_B[i][2]])
table(k, ["№", "Вариант A", "Вариант B"], vrows, [1.5, 5.0, 5.0], 10)

p(k, "Ключи. Грамматика", 12.5, True, first=0, after=3, before=8, color=NAVY)
grows = []
for i in range(12):
    grows.append([str(i + 1), GRAM_A[i][2], GRAM_B[i][2]])
table(k, ["№", "Вариант A", "Вариант B"], grows, [1.5, 5.0, 5.0], 10)

page_break(k)
p(k, "Ключи. Чтение", 12.5, True, first=0, after=3, before=0, color=NAVY)
rrows = []
for i in range(5):
    rrows.append([str(i + 1), "Верно" if TF_A[i][1] else "Неверно", "Верно" if TF_B[i][1] else "Неверно"])
for i in range(5):
    rrows.append([str(i + 6), "ABC"[MC_A[i][2]], "ABC"[MC_B[i][2]]])
table(k, ["№", "Вариант A", "Вариант B"], rrows, [1.5, 5.0, 5.0], 10)
p(k, "1–5 — верно/неверно; 6–10 — буква выбранного варианта.", 9.8, italic=True, first=0, after=3, color=GREY)

p(k, "Мотивация: обработка", 12.5, True, first=0, after=3, before=8, color=NAVY)
p(k, "Прямые утверждения: 1, 2, 4, 6, 7, 8, 10 — балл 0–3 как обведён.", 10.8, first=0, after=2)
p(k, "Обратные утверждения: 3, 5, 9 — 0 → 3, 1 → 2, 2 → 1, 3 → 0.", 10.8, first=0, after=2)
p(k, "Сумма по 10 утверждениям — от 0 до 30. Чем выше, тем благоприятнее отношение и самостоятельность.", 10.8, first=0, after=4)
p(k, "Если ученик пропустил утверждение, не ставьте 0: отметьте пропуск и при подсчёте укажите фактическое число ответов.", 10.2, italic=True, first=0, after=4, color=GREY)

p(k, "Ориентиры по уровням (не школьные оценки)", 12.5, True, first=0, after=3, before=8, color=NAVY)
lrows = [
    ["Словарь (20)", "16–20", "12–15", "0–11"],
    ["Грамматика (12)", "10–12", "7–9", "0–6"],
    ["Чтение (10)", "8–10", "6–7", "0–5"],
    ["Мотивация (30)", "24–30", "18–23", "0–17"],
]
table(k, ["Показатель", "Высокий", "Средний", "Низкий"], lrows, [5.0, 4.0, 4.0, 4.0], 10)
p(k, "Это ориентиры для описания динамики, а не отметки в журнал.", 9.8, italic=True, first=0, after=4, color=GREY)

p(k, "Что делать с данными", 12.5, True, first=0, after=3, before=8, color=NAVY)
for text in [
    "Внесите баллы по каждому ученику в Data_template_5G_2026.xlsx: словарь, грамматика, чтение, мотивация — до и после.",
    "Проверьте, что варианты A и B выполнялись в одинаковых условиях: без словаря, без подсказок, одинаковое время.",
    "Если ученик отсутствовал на одном из срезов, не подставляйте 0; исключите его из парного сравнения и укажите фактическое n.",
    "При одной группе корректно говорить о пилотной апробации; для сравнения нужна вторая группа.",
    "Средние, динамику и SD посчитает шаблон; при необходимости можно дополнительно обсудить значимость.",
]:
    p(k, "• " + text, 10.8, first=0.35, after=2)

p(k, "Максимальный балл: 72. Для таблицы 5 в конкурсной работе нужны четыре отдельных показателя, а не только сумма.", 11, True, first=0, after=4, before=6, color=NAVY)

k.core_properties.title = "Ключи диагностики 5 Г, 2026"
k.core_properties.author = "Spotlight 5"
k.save(KEYS)

print(FORMS)
print(KEYS)
