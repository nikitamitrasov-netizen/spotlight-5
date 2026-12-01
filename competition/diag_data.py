# -*- coding: utf-8 -*-
"""Reusable diagnostic content for the Spotlight 5 appendix."""

VOCAB_A = [
    ("pen", "ручка", "G"), ("pencil", "карандаш", "O"), ("ruler", "линейка", "C"),
    ("eraser", "ластик", "J"), ("notebook", "тетрадь", "A"), ("textbook", "учебник", "M"),
    ("pencil case", "пенал", "E"), ("school bag", "рюкзак", "L"), ("desk", "письменный стол", "R"),
    ("chair", "стул", "I"), ("Maths", "математика", "D"), ("Russian", "русский язык", "T"),
    ("English", "английский язык", "K"), ("History", "история", "F"),
    ("Art", "изобразительное искусство", "N"), ("PE", "физическая культура", "Q"),
    ("Monday", "понедельник", "H"), ("Tuesday", "вторник", "S"),
    ("Wednesday", "среда", "B"), ("Thursday", "четверг", "P"),
]
VOCAB_B = [
    ("felt-tip pen", "фломастер", "A"), ("sharpener", "точилка", "H"), ("book", "книга", "M"),
    ("dictionary", "словарь", "E"), ("glue", "клей", "Q"), ("school", "школа", "C"),
    ("lesson", "урок", "G"), ("timetable", "расписание", "L"), ("classroom", "класс", "I"),
    ("board", "доска", "B"), ("Science", "естествознание", "R"),
    ("Geography", "география", "D"), ("Music", "музыка", "J"),
    ("IT", "информатика", "N"), ("French", "французский язык", "O"),
    ("Friday", "пятница", "F"), ("Saturday", "суббота", "P"),
    ("Sunday", "воскресенье", "K"), ("week", "неделя", "S"), ("subject", "предмет", "T"),
]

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
