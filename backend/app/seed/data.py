"""Демо-данные: те же персоны, что во фронтенде (frontend/src/mocks/data/personas.ts).
ID фиксированы — фронт в гибридном режиме использует те же идентификаторы компаний."""

import uuid

COMPANIES = [
    {
        "id": "d38625fb-37ac-5bda-891e-27fba669438b",
        "inn": "771345678963",
        "ogrn": "321774600123456",
        "name": "ИП Смирнова А. С.",
        "legal_form": "ИП",
        "okved": "56.10",
        "okved_name": "Деятельность ресторанов и кафе",
        "segment": "micro",
        "region": "Москва",
    },
    {
        "id": "4ea66ea6-8c0a-5673-8d67-fa7a61e6652f",
        "inn": "7705123452",
        "ogrn": "1197746123450",
        "name": "ООО «Вектор Логистик»",
        "legal_form": "ООО",
        "okved": "49.41",
        "okved_name": "Деятельность автомобильного грузового транспорта",
        "segment": "small",
        "region": "Москва",
    },
    {
        "id": "2a97b351-3e2f-571b-8714-57be523c0d62",
        "inn": "5007112231",
        "ogrn": "1265000012345",
        "name": "ООО «Старт Маркет»",
        "legal_form": "ООО",
        "okved": "47.91",
        "okved_name": "Торговля розничная через интернет",
        "segment": "micro",
        "region": "Московская область",
    },
    {
        "id": "58f8451b-0bad-562a-b789-0085b868de3f",
        "inn": "5048129876",
        "ogrn": "1175048001234",
        "name": "ООО «Ромашка»",
        "legal_form": "ООО",
        "okved": "10.71",
        "okved_name": "Производство хлеба и хлебобулочных изделий",
        "segment": "micro",
        "region": "Московская область",
    },
    {
        "id": "58eb5fc7-3f1c-5e80-9b1f-825afc405d4a",
        "inn": "6623014563",
        "ogrn": "1166623001234",
        "name": "ООО «СтанкоПром»",
        "legal_form": "ООО",
        "okved": "25.62",
        "okved_name": "Обработка металлических изделий механическая",
        "segment": "small",
        "region": "Свердловская область",
    },
    {
        "id": "8c82c2df-1f36-5445-8ebd-d5ad0516b762",
        "inn": "6623987650",
        "ogrn": "1206600012345",
        "name": "ООО «СтанкоПром Сервис»",
        "legal_form": "ООО",
        "okved": "33.12",
        "okved_name": "Ремонт машин и оборудования",
        "segment": "micro",
        "region": "Свердловская область",
    },
    {
        "id": "4fb4d7da-5cb5-590d-a93b-af567ed88f0b",
        "inn": "7812345675",
        "ogrn": "1157847012345",
        "name": "ООО «ГрадСтрой»",
        "legal_form": "ООО",
        "okved": "41.20",
        "okved_name": "Строительство жилых и нежилых зданий",
        "segment": "small",
        "region": "Санкт-Петербург",
    },
    {
        "id": "e163f745-5449-5349-a7bb-fe8456b3c2a0",
        "inn": "502412345682",
        "ogrn": "318502400012345",
        "name": "ИП Кузнецов Р. А.",
        "legal_form": "ИП",
        "okved": "45.20",
        "okved_name": "Техническое обслуживание и ремонт автотранспортных средств",
        "segment": "micro",
        "region": "Московская область",
    },
]

_C = {c["inn"]: c["id"] for c in COMPANIES}

USERS = [
    {
        "id": "c08113d1-2814-5a43-b051-582c920962cd",
        "email": "coffee@demo.ru",
        "full_name": "Анна Смирнова",
        "role": "client",
        "members": [(_C["771345678963"], "Индивидуальный предприниматель")],
    },
    {
        "id": "bbd98a67-c690-5754-aa65-f68055b86cd9",
        "email": "vector@demo.ru",
        "full_name": "Дмитрий Ковалёв",
        "role": "client",
        "members": [(_C["7705123452"], "Генеральный директор")],
    },
    {
        "id": "251a26b0-32eb-5b06-a2a7-fd6eddc24f45",
        "email": "start@demo.ru",
        "full_name": "Мария Белова",
        "role": "client",
        "members": [(_C["5007112231"], "Финансовый директор")],
    },
    {
        "id": "4c84a299-d11e-5258-bcd9-2d515c71fc55",
        "email": "romashka@demo.ru",
        "full_name": "Олег Петров",
        "role": "client",
        "members": [(_C["5048129876"], "Генеральный директор")],
    },
    {
        "id": "48daae7f-af23-5074-b3c0-ab837a32feb5",
        "email": "factory@demo.ru",
        "full_name": "Иван Иванов",
        "role": "client",
        "members": [(_C["6623014563"], "Собственник"), (_C["6623987650"], "Собственник")],
    },
    {
        "id": "c33a5ef4-0171-5834-8b31-9d7dca917d60",
        "email": "analyst@demo.ru",
        "full_name": "Елена Соколова",
        "role": "analyst",
        "title": "Кредитный аналитик, МСБ",
        "members": [],
    },
]


def as_uuid(v: str) -> uuid.UUID:
    return uuid.UUID(v)
