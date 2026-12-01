from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

OUT = r"spotlight5\competition\Data_template_5G_2026.xlsx"

NAVY = "1F3864"
LIGHT = "F2F5FA"
WHITE = "FFFFFF"
BORDER = Border(
    left=Side(style="thin", color="B7C3D9"),
    right=Side(style="thin", color="B7C3D9"),
    top=Side(style="thin", color="B7C3D9"),
    bottom=Side(style="thin", color="B7C3D9"),
)

wb = Workbook()

# ---------------------------------------------------------------- data sheet
ws = wb.active
ws.title = "Данные"
ws.sheet_properties.tabColor = NAVY

headers = [
    "Код ученика",
    "Словарь до\n(0–20)",
    "Словарь после\n(0–20)",
    "Грамматика до\n(0–12)",
    "Грамматика после\n(0–12)",
    "Чтение до\n(0–10)",
    "Чтение после\n(0–10)",
    "Мотивация до\n(0–30)",
    "Мотивация после\n(0–30)",
]
widths = [16, 12, 12, 13, 13, 11, 11, 13, 13]
for i, (h, w) in enumerate(zip(headers, widths), start=1):
    cell = ws.cell(row=1, column=i, value=h)
    cell.font = Font(name="Calibri", size=10, bold=True, color=WHITE)
    cell.fill = PatternFill("solid", fgColor=NAVY)
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = BORDER
    ws.column_dimensions[get_column_letter(i)].width = w
ws.row_dimensions[1].height = 42

for r in range(2, 32):
    ws.cell(row=r, column=1, value=f"У{r-1:02d}")
    ws.cell(row=r, column=1).font = Font(name="Calibri", size=10)
    ws.cell(row=r, column=1).alignment = Alignment(horizontal="center")
    ws.cell(row=r, column=1).border = BORDER
    ws.cell(row=r, column=1).fill = PatternFill("solid", fgColor=LIGHT)
    for c in range(2, 10):
        cell = ws.cell(row=r, column=c)
        cell.border = BORDER
        cell.alignment = Alignment(horizontal="center")
        cell.font = Font(name="Calibri", size=10)

# validations
ranges = {"B": (0, 20), "C": (0, 20), "D": (0, 12), "E": (0, 12),
          "F": (0, 10), "G": (0, 10), "H": (0, 30), "I": (0, 30)}
for col, (lo, hi) in ranges.items():
    dv = DataValidation(type="whole", operator="between", formula1=str(lo), formula2=str(hi),
                        allow_blank=True, showErrorMessage=True,
                        errorTitle="Проверьте балл", error=f"Допустимо от {lo} до {hi}.")
    ws.add_data_validation(dv)
    dv.add(f"{col}2:{col}31")

ws.freeze_panes = "B2"
ws.auto_filter.ref = "A1:I31"

# ---------------------------------------------------------------- summary
sm = wb.create_sheet("Сводка")
sm.sheet_properties.tabColor = "2E5496"
sm["A1"] = "Сводка по данным класса 5 Г, 2026 год"
sm["A1"].font = Font(name="Calibri", size=14, bold=True, color=NAVY)
sm.merge_cells("A1:H1")
sm["A2"] = "Период: месяц, 8 уроков. Заполните лист «Данные» — сводка пересчитается автоматически."
sm["A2"].font = Font(name="Calibri", size=10, italic=True, color="595959")
sm.merge_cells("A2:H2")

head = ["Показатель", "До, среднее", "После, среднее", "Δ", "SD до", "SD после", "n", "Комментарий"]
for i, h in enumerate(head, start=1):
    cell = sm.cell(row=4, column=i, value=h)
    cell.font = Font(name="Calibri", size=10, bold=True, color=WHITE)
    cell.fill = PatternFill("solid", fgColor=NAVY)
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = BORDER
sm.row_dimensions[4].height = 32
for i, w in enumerate([20, 15, 15, 10, 11, 11, 7, 38], start=1):
    sm.column_dimensions[get_column_letter(i)].width = w

rows = [
    ("Словарь (20)", "B", "C", 20),
    ("Грамматика (12)", "D", "E", 12),
    ("Чтение (10)", "F", "G", 10),
    ("Мотивация (30)", "H", "I", 30),
]
for idx, (label, before, after, mx) in enumerate(rows, start=5):
    sm.cell(row=idx, column=1, value=label).font = Font(name="Calibri", size=10, bold=True)
    sm.cell(row=idx, column=2, value=f'=IFERROR(AVERAGE(Данные!{before}2:{before}31),"")')
    sm.cell(row=idx, column=3, value=f'=IFERROR(AVERAGE(Данные!{after}2:{after}31),"")')
    sm.cell(row=idx, column=4, value=f'=IFERROR(C{idx}-B{idx},"")')
    sm.cell(row=idx, column=5, value=f'=IFERROR(STDEV(Данные!{before}2:{before}31),"")')
    sm.cell(row=idx, column=6, value=f'=IFERROR(STDEV(Данные!{after}2:{after}31),"")')
    sm.cell(row=idx, column=7, value=f'=IFERROR(COUNT(Данные!{before}2:{before}31),"")')
    sm.cell(row=idx, column=8, value=f"Максимум: {mx}")
    for c in range(1, 9):
        cell = sm.cell(row=idx, column=c)
        cell.border = BORDER
        cell.alignment = Alignment(horizontal="center" if c > 1 else "left", vertical="center")
        if c in (2, 3, 4, 5, 6):
            cell.number_format = "0.0"
        else:
            cell.font = Font(name="Calibri", size=10, bold=(c == 1))

sm["A10"] = "Примечание: если в классе одна группа, это пилотная апробация; для сравнения нужна вторая группа."
sm["A10"].font = Font(name="Calibri", size=9, italic=True, color="595959")
sm.merge_cells("A10:H10")

# ---------------------------------------------------------------- qualitative
q = wb.create_sheet("Качественные")
q.sheet_properties.tabColor = "43A047"
q["A1"] = "Качественные наблюдения"
q["A1"].font = Font(name="Calibri", size=14, bold=True, color=NAVY)
q.merge_cells("A1:C1")
q["A2"] = "Заполните конкретными фактами: на каком этапе, что именно изменилось, сколько учеников, примеры."
q["A2"].font = Font(name="Calibri", size=10, italic=True, color="595959")
q.merge_cells("A2:C2")
for i, h in enumerate(["Критерий", "Что наблюдалось", "Подтверждение (факт, цитата, пример)"], start=1):
    cell = q.cell(row=4, column=i, value=h)
    cell.font = Font(name="Calibri", size=10, bold=True, color=WHITE)
    cell.fill = PatternFill("solid", fgColor=NAVY)
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = BORDER
for i, w in enumerate([28, 65, 55], start=1):
    q.column_dimensions[get_column_letter(i)].width = w
items = [
    "Вовлечённость",
    "Самостоятельность",
    "Понимание структуры курса",
    "Речевая активность",
    "Удобство для учителя",
    "Что было трудно",
    "Обратная связь учеников",
    "Вывод",
]
for r, label in enumerate(items, start=5):
    q.cell(row=r, column=1, value=label).font = Font(name="Calibri", size=10, bold=True)
    for c in range(1, 4):
        cell = q.cell(row=r, column=c)
        cell.border = BORDER
        cell.alignment = Alignment(vertical="top", wrap_text=True)
        if c == 1:
            cell.fill = PatternFill("solid", fgColor=LIGHT)
    q.row_dimensions[r].height = 48

# ---------------------------------------------------------------- instructions
ins = wb.create_sheet("Инструкция")
ins.sheet_properties.tabColor = "FFB300"
ins.column_dimensions["A"].width = 110
lines = [
    ("Как заполнить данные для конкурсной таблицы", 14, True, NAVY),
    ("", 10, False, "000000"),
    ("1. Не указывайте фамилии и имена. Используйте коды: У01, У02 и т. д.", 11, False, "000000"),
    ("2. Заполняйте только жёлтые/белые ячейки на листе «Данные».", 11, False, "000000"),
    ("3. Диагностика до и после должна быть одинаковой по содержанию и сложности.", 11, False, "000000"),
    ("4. Диапазоны: словарь 0–20, грамматика 0–12, чтение 0–10, мотивация 0–30.", 11, False, "000000"),
    ("5. Мотивация — сумма 10 утверждений по шкале 0–3 (максимум 30).", 11, False, "000000"),
    ("6. Класс: 5 Г. Год: 2026. Период: месяц, 8 уроков.", 11, True, "000000"),
    ("7. Заполните лист «Качественные»: наблюдения, цитаты, трудности.", 11, False, "000000"),
    ("8. Пришлите файл целиком; данные обезличены.", 11, False, "000000"),
    ("", 10, False, "000000"),
    ("Если данных по отдельным ученикам нет, пришлите хотя бы:", 11, True, NAVY),
    ("— количество обучающихся;", 11, False, "000000"),
    ("— средние баллы до и после по четырём показателям;", 11, False, "000000"),
    ("— стандартные отклонения (если есть);", 11, False, "000000"),
    ("— краткие наблюдения и 2–3 цитаты.", 11, False, "000000"),
    ("", 10, False, "000000"),
    ("Без входного среза заполнить динамику невозможно: нужны баллы «до» и «после».", 11, True, "C00000"),
]
for i, (text, size, bold, color) in enumerate(lines, start=1):
    cell = ins.cell(row=i, column=1, value=text)
    cell.font = Font(name="Calibri", size=size, bold=bold, color=color)
    cell.alignment = Alignment(vertical="center", wrap_text=True)
    if i == 1:
        ins.row_dimensions[i].height = 26

# ---------------------------------------------------------------- save
for sheet in wb.worksheets:
    sheet.sheet_view.showGridLines = False
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.sheet_properties.pageSetUpPr.fitToPage = True

wb.properties.title = "Шаблон данных апробации 5 Г, 2026"
wb.properties.creator = "Spotlight 5"
wb.save(OUT)
print(OUT)
