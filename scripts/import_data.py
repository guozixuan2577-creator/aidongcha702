import argparse
import datetime as dt
import hashlib
import html
import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}

BRANDS = [
    "Infinix",
    "TECNO",
    "Samsung",
    "Vivo",
    "OPPO",
    "Xiaomi",
    "Redmi",
    "Realme",
    "Honor",
    "Itel",
    "Apple",
    "iPhone",
]

FEATURE_KEYWORDS = {
    "battery": ["battery", "charging", "charge", "power", "mah", "电池", "快充"],
    "camera": ["camera", "photo", "photography", "video", "selfie", "拍照", "相机"],
    "price": ["price", "budget", "expensive", "cheap", "afford", "pkr", "rs", "cost", "价格", "预算"],
    "performance": ["lag", "hang", "processor", "chip", "smooth", "gaming", "game", "卡", "性能"],
    "storage": ["storage", "memory", "ram", "rom", "space", "内存", "存储"],
    "display": ["display", "screen", "refresh", "brightness", "屏幕"],
    "design": ["design", "look", "style", "color", "beautiful", "外观", "颜值"],
    "durability": ["durable", "reliable", "quality", "damage", "耐用", "质量"],
    "service": ["warranty", "repair", "service", "售后"],
}

USAGE_KEYWORDS = {
    "社交": ["whatsapp", "facebook", "instagram", "tiktok", "snapchat", "social"],
    "学习": ["study", "class", "university", "college", "school", "exam", "assignment"],
    "工作": ["work", "job", "office", "business", "customer", "client", "internship"],
    "拍照": ["camera", "photo", "photography", "selfie", "video"],
    "视频": ["youtube", "video", "movie", "reels"],
    "游戏": ["game", "gaming", "pubg", "free fire"],
    "直播/内容创作": ["content", "creator", "vlog", "reel", "photographer"],
    "导航": ["map", "navigation", "location"],
    "支付": ["payment", "bank", "easypaisa", "jazzcash"],
    "通话": ["call", "calling"],
    "家庭沟通": ["family", "parents", "siblings", "wife", "husband"],
}


def cell_ref_to_col(ref):
    letters = "".join(ch for ch in ref if ch.isalpha())
    value = 0
    for ch in letters:
        value = value * 26 + ord(ch.upper()) - 64
    return value


def clean_text(value):
    if value is None:
        return ""
    text = str(value)
    text = text.replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n+", "\n", text)
    text = text.replace("每", "-")
    text = text.replace("℅", "x")
    return text.strip()


def short_text(value, limit=280):
    value = clean_text(value)
    if len(value) <= limit:
        return value
    return value[: limit - 1].rstrip() + "..."


def slugify(value):
    value = value.lower()
    value = re.sub(r"[^a-z0-9]+", "_", value)
    value = re.sub(r"_+", "_", value).strip("_")
    return value or "unknown"


def read_shared_strings(zf):
    if "xl/sharedStrings.xml" not in zf.namelist():
        return []
    raw = zf.read("xl/sharedStrings.xml").decode("utf-8", errors="ignore")
    items = re.findall(r"<si>(.*?)</si>", raw, flags=re.S)
    strings = []
    for item in items:
        parts = re.findall(r"<t[^>]*>(.*?)</t>", item, flags=re.S)
        strings.append(html.unescape("".join(parts)))
    return strings


def workbook_sheet_map(zf):
    workbook = ET.fromstring(zf.read("xl/workbook.xml"))
    rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    rel_map = {}
    for rel in rels.findall("rel:Relationship", NS):
        target = rel.attrib.get("Target", "")
        if target.startswith("/"):
            target = target.lstrip("/")
        elif not target.startswith("xl/"):
            target = "xl/" + target
        rel_map[rel.attrib["Id"]] = target

    sheets = {}
    for sheet in workbook.findall("main:sheets/main:sheet", NS):
        name = sheet.attrib["name"].strip()
        rel_id = sheet.attrib.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        if rel_id and rel_id in rel_map:
            sheets[name] = rel_map[rel_id]
    return sheets


def read_sheet_rows(zf, sheet_path, shared_strings):
    root = ET.fromstring(zf.read(sheet_path))
    rows = []
    for row in root.findall("main:sheetData/main:row", NS):
        row_number = int(row.attrib.get("r", "0") or 0)
        values = {}
        for cell in row.findall("main:c", NS):
            col = cell_ref_to_col(cell.attrib.get("r", ""))
            value_node = cell.find("main:v", NS)
            inline_node = cell.find("main:is/main:t", NS)
            value = ""
            if value_node is not None and value_node.text is not None:
                value = value_node.text
                if cell.attrib.get("t") == "s" and value.isdigit():
                    idx = int(value)
                    value = shared_strings[idx] if idx < len(shared_strings) else value
            elif inline_node is not None and inline_node.text is not None:
                value = inline_node.text
            values[col] = clean_text(value)
        rows.append({"row": row_number, "values": values})
    return rows


def detect_phone(header):
    models = re.findall(
        r"(?:Hot|HOT|Galaxy|Glaxy|Vivo|Infinix|Samsung|A\d+|V\d+|Note|Spark)[A-Za-z0-9 +_-]*",
        header,
    )
    if models:
        return clean_text(models[-1])
    return ""


def infer_life_stage(text):
    low = text.lower()
    if any(k in low for k in ["student", "university", "college", "grade", "bs ", "mba", "exam"]):
        return "学生"
    if any(k in low for k in ["married", "wife", "husband"]):
        return "已婚职场"
    if any(k in low for k in ["internship", "intern"]):
        return "初入职场"
    if any(k in low for k in ["sales", "business", "customer", "order taking"]):
        return "个体/销售"
    if any(k in low for k in ["photography", "designer", "creator"]):
        return "创作者"
    return ""


def infer_city(text):
    cities = ["Lahore", "Islamabad", "Rawalpindi", "Karachi", "Punjab"]
    found = [city for city in cities if re.search(r"\b" + re.escape(city) + r"\b", text, re.I)]
    return ", ".join(found)


def infer_occupation(text):
    low = text.lower()
    patterns = [
        ("MBA student / marketing intern", ["mba", "internship"]),
        ("student", ["student", "grade", "university", "college"]),
        ("designer", ["designer", "fashion designing"]),
        ("sales worker", ["sales"]),
        ("order taking / business customer work", ["order taking", "customers"]),
        ("teacher", ["teacher", "invigilation"]),
        ("photographer / social media work", ["photography", "social media"]),
        ("CA trainee / student", ["chartered accountant", "ca"]),
    ]
    for label, keys in patterns:
        if any(key in low for key in keys):
            return label
    return ""


def classify_question_module(module, question):
    text = f"{module} {question}".lower()
    if any(k in text for k in ["introduction", "self-introduction", "occupation", "future", "role model"]):
        return "warm-up"
    if any(k in text for k in ["routine", "daily", "life", "family", "friends"]):
        return "daily life"
    if any(k in text for k in ["phone usage", "use your phone", "apps", "scenario"]):
        return "phone usage"
    if any(k in text for k in ["buy", "purchase", "shop", "channel", "budget", "price"]):
        return "purchase journey"
    if any(k in text for k in ["brand", "infinix", "tecno", "samsung", "vivo", "oppo"]):
        return "brand perception"
    if any(k in text for k in ["camera", "battery", "charging", "processor", "display", "storage"]):
        return "product features"
    return clean_text(module).lower() or "uncategorized"


def extract_list_by_keywords(text, mapping):
    low = text.lower()
    found = []
    for label, keys in mapping.items():
        if any(key.lower() in low for key in keys):
            found.append(label)
    return found


def extract_brands(text):
    return sorted({brand for brand in BRANDS if re.search(r"\b" + re.escape(brand) + r"\b", text, re.I)})


def extract_models(text):
    patterns = [
        r"\b(?:HOT|Hot)\s*\d+[A-Za-z ]*",
        r"\b(?:Galaxy|Glaxy)\s*A?\d+[A-Za-z ]*",
        r"\bA\d{2}\b",
        r"\bV\d+\s*Lite\b",
        r"\bSmart\s*\d+[A-Za-z ]*",
        r"\bCamon\s*\d+[A-Za-z ]*",
    ]
    models = []
    for pattern in patterns:
        models.extend(re.findall(pattern, text, flags=re.I))
    return sorted({clean_text(model) for model in models if clean_text(model)})


def sentiment_for_brand(text, brand):
    low = text.lower()
    brand_low = brand.lower()
    if brand_low not in low:
        return None
    window = low[max(0, low.find(brand_low) - 90) : low.find(brand_low) + 160]
    positive = ["good", "better", "best", "like", "trust", "reliable", "satisfied", "impressed"]
    negative = ["bad", "poor", "issue", "problem", "expensive", "hang", "lag", "not"]
    pos = any(k in window for k in positive)
    neg = any(k in window for k in negative)
    if pos and neg:
        value = "mixed"
    elif pos:
        value = "positive"
    elif neg:
        value = "negative"
    else:
        value = "neutral"
    return {"brand": brand, "sentiment": value, "reason": short_text(text, 140)}


def evidence_strength(answer, module):
    length = len(answer)
    if length > 180 and module != "uncategorized":
        return "strong", 0.86
    if length > 70:
        return "medium", 0.68
    return "weak", 0.45


def evidence_type(question, answer):
    text = f"{question} {answer}".lower()
    if any(k in text for k in ["i prefer", "i like", "important", "priority", "goal", "want"]):
        return "preference_statement"
    if any(k in text for k in ["usually", "daily", "wake", "work", "use", "go"]):
        return "behavioral_example"
    if answer:
        return "explicit_statement"
    return "inferred_from_context"


def build_evidence(import_batch_id, source_file, source_sheet, row, col, header, module, question, answer, sequence):
    respondent_id = slugify(header)
    clean_answer = clean_text(answer)
    clean_question = clean_text(question)
    interview_module = classify_question_module(module, question)
    strength, confidence = evidence_strength(clean_answer, interview_module)
    brands = extract_brands(clean_answer + " " + clean_question)
    brand_sentiment = [s for brand in brands if (s := sentiment_for_brand(clean_answer, brand))]
    usage = extract_list_by_keywords(clean_answer + " " + clean_question, USAGE_KEYWORDS)
    feature_tags = extract_list_by_keywords(clean_answer + " " + clean_question, FEATURE_KEYWORDS)
    keywords_en = sorted(set([*feature_tags, *[b.lower() for b in brands], *[u.lower() for u in usage]]))
    keywords_cn = sorted(set([*usage, *feature_tags]))
    is_invalid = not bool(clean_answer)
    evidence_id = f"IDI_{slugify(header).upper()[:18]}_{sequence:04d}"
    quote = short_text(clean_answer, 360)
    source_trace = f"{source_file} > {source_sheet} > row {row} > col {col} ({header})"

    return {
        "evidence_id": evidence_id,
        "import_batch_id": import_batch_id,
        "source_file": source_file,
        "source_sheet": source_sheet,
        "source_row": row,
        "source_column": col,
        "respondent_id": respondent_id,
        "respondent_name_raw": header,
        "current_phone_raw": detect_phone(header),
        "interview_module": interview_module,
        "question_id": f"{slugify(interview_module).upper()}_{sequence:04d}",
        "question_text_raw": clean_question,
        "answer_text_raw": answer if answer is not None else "",
        "answer_text_clean": clean_answer,
        "answer_language": "English",
        "segment_type": "unclear" if is_invalid else "direct_answer",
        "segment_granularity": "full_answer",
        "claim_summary_cn": short_text(clean_answer, 120) if clean_answer else "",
        "claim_summary_en": short_text(clean_answer, 160) if clean_answer else "",
        "is_empty_or_invalid": is_invalid,
        "cleaning_notes": "Whitespace and line breaks normalized; original answer preserved in answer_text_raw.",
        "life_stage": infer_life_stage(clean_answer),
        "occupation_or_role": infer_occupation(clean_answer),
        "city_or_area": infer_city(clean_answer),
        "family_context": short_text(clean_answer, 180) if re.search(r"family|parents|siblings|married|wife|husband", clean_answer, re.I) else "",
        "income_budget_signal": short_text(clean_answer, 180) if re.search(r"income|salary|paid|budget|pkr|rs\.?|afford|price", clean_answer, re.I) else "",
        "future_goal": short_text(clean_answer, 220) if re.search(r"future|goal|next 5 years|want to|dream|plan", clean_answer, re.I) else "",
        "daily_routine": short_text(clean_answer, 220) if re.search(r"wake|daily|routine|usually|morning|evening|workday", clean_answer, re.I) else "",
        "social_context": short_text(clean_answer, 180) if re.search(r"friends|family|brother|sister|parents|colleagues|class", clean_answer, re.I) else "",
        "phone_usage_scenario": usage,
        "usage_frequency_signal": short_text(clean_answer, 160) if re.search(r"daily|usually|always|often|frequently", clean_answer, re.I) else "",
        "key_apps_or_platforms": sorted({app for app in ["WhatsApp", "Facebook", "Instagram", "TikTok", "Snapchat", "YouTube", "PUBG", "Free Fire", "JazzCash", "Easypaisa"] if re.search(r"\b" + re.escape(app) + r"\b", clean_answer, re.I)}),
        "pain_points": [tag for tag in feature_tags if tag in ["battery", "performance", "storage", "display", "service"]],
        "valued_features": feature_tags,
        "purchase_trigger": short_text(clean_answer, 180) if re.search(r"buy|purchase|change|replace|upgrade", clean_answer, re.I) else "",
        "purchase_barrier": short_text(clean_answer, 180) if re.search(r"expensive|budget|afford|price|cost|issue|problem", clean_answer, re.I) else "",
        "decision_influencers": sorted({label for label, keys in {"friends": ["friend"], "family": ["family", "parents", "brother", "sister"], "shopkeeper": ["shopkeeper", "dealer", "retailer"], "social media": ["facebook", "youtube", "tiktok", "instagram"]}.items() if any(k in clean_answer.lower() for k in keys)}),
        "channel_signal": short_text(clean_answer, 180) if re.search(r"shop|online|market|dealer|retailer|daraz|store", clean_answer, re.I) else "",
        "mentioned_brands": brands,
        "mentioned_models": extract_models(clean_answer + " " + header),
        "brand_sentiment": brand_sentiment,
        "current_phone_satisfaction": "unclear",
        "infinix_signal": short_text(clean_answer, 180) if re.search(r"infinix", clean_answer, re.I) else "",
        "tecno_signal": short_text(clean_answer, 180) if re.search(r"tecno", clean_answer, re.I) else "",
        "samsung_signal": short_text(clean_answer, 180) if re.search(r"samsung|galaxy|glaxy", clean_answer, re.I) else "",
        "vivo_oppo_signal": short_text(clean_answer, 180) if re.search(r"vivo|oppo", clean_answer, re.I) else "",
        "price_sensitivity": "high" if re.search(r"budget|afford|expensive|price|cost|pkr|rs\.?", clean_answer, re.I) else "unclear",
        "feature_sensitivity": feature_tags,
        "status_signal": short_text(clean_answer, 180) if re.search(r"style|look|status|impress|beautiful|premium", clean_answer, re.I) else "",
        "beliefs": [],
        "motivations": [short_text(clean_answer, 180)] if re.search(r"important|priority|goal|want|dream|plan", clean_answer, re.I) else [],
        "tradeoff_logic": "",
        "risk_aversion": "",
        "aspiration_signal": short_text(clean_answer, 180) if re.search(r"goal|future|dream|growth|independent|career", clean_answer, re.I) else "",
        "trust_sources": sorted({label for label, keys in {"family": ["family", "parents"], "friends": ["friend"], "own experience": ["i used", "my experience"], "shopkeeper": ["shopkeeper", "dealer"]}.items() if any(k in clean_answer.lower() for k in keys)}),
        "likely_response_pattern": "",
        "do_not_infer_beyond": "Only answer from this respondent's interview evidence; do not assume unmentioned usage scenarios or brand attitudes.",
        "evidence_strength": strength,
        "evidence_type": evidence_type(clean_question, clean_answer),
        "supporting_quote": quote,
        "supporting_quote_ids": [evidence_id] if clean_answer else [],
        "contradiction_ids": [],
        "confidence_score": confidence if clean_answer else 0.0,
        "review_status": "auto_extracted",
        "review_notes": "",
        "keywords_cn": keywords_cn,
        "keywords_en": keywords_en,
        "tags": sorted(set([interview_module, *keywords_en, *[slugify(b) for b in brands], *[slugify(u) for u in usage]])),
        "embedding_text": " | ".join([header, interview_module, clean_question, short_text(clean_answer, 420), " ".join(keywords_en)]),
        "quote_display_text": quote,
        "citation_label": f"{header} / {interview_module} / Row {row}",
        "source_trace": source_trace,
    }


def find_interview_sheet(zf, sheets, shared_strings):
    candidates = []
    paths = sorted({*sheets.values(), *[n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")]})
    reverse_names = {v: k for k, v in sheets.items()}
    for sheet_path in paths:
        rows = read_sheet_rows(zf, sheet_path, shared_strings)
        header_row = next((r for r in rows if r["row"] == 3), None)
        if not header_row:
            continue
        headers = header_row["values"]
        respondent_cols = [col for col in sorted(headers) if col >= 3 and clean_text(headers[col])]
        question_rows = len([r for r in rows if r["row"] > 3 and clean_text(r["values"].get(2, ""))])
        candidates.append(
            {
                "sheet_path": sheet_path,
                "sheet_name": reverse_names.get(sheet_path, Path(sheet_path).stem),
                "rows": rows,
                "header_row": header_row,
                "respondent_cols": respondent_cols,
                "question_rows": question_rows,
            }
        )
    candidates.sort(key=lambda x: (len(x["respondent_cols"]), x["question_rows"]), reverse=True)
    if not candidates or not candidates[0]["respondent_cols"]:
        raise RuntimeError("Could not find a sheet with respondent answer columns.")
    return candidates[0]


def parse_interview_workbook(path, import_batch_id):
    with zipfile.ZipFile(path) as zf:
        shared_strings = read_shared_strings(zf)
        sheets = workbook_sheet_map(zf)
        selected_sheet = find_interview_sheet(zf, sheets, shared_strings)
        rows = selected_sheet["rows"]

    header_row = selected_sheet["header_row"]

    headers = header_row["values"]
    respondent_cols = selected_sheet["respondent_cols"]
    respondent_headers = {col: clean_text(headers[col]) for col in respondent_cols}

    evidence = []
    empty_answers = 0
    anomalous_rows = []
    seq_by_respondent = {col: 1 for col in respondent_cols}

    current_module = ""
    for row in rows:
        row_no = row["row"]
        if row_no <= 3:
            continue
        values = row["values"]
        module = clean_text(values.get(1, ""))
        question = clean_text(values.get(2, ""))
        if module:
            current_module = module
        if not question:
            anomalous_rows.append({"row": row_no, "issue": "missing_question"})
            continue
        for col in respondent_cols:
            answer = values.get(col, "")
            if not clean_text(answer):
                empty_answers += 1
            evidence.append(
                build_evidence(
                    import_batch_id=import_batch_id,
                    source_file=Path(path).name,
                    source_sheet=selected_sheet["sheet_name"],
                    row=row_no,
                    col=col,
                    header=respondent_headers[col],
                    module=current_module,
                    question=question,
                    answer=answer,
                    sequence=seq_by_respondent[col],
                )
            )
            seq_by_respondent[col] += 1

    return evidence, {
        "source_file": str(path),
        "source_sheet": selected_sheet["sheet_name"],
        "source_sheet_path": selected_sheet["sheet_path"],
        "import_batch_id": import_batch_id,
        "imported_at": dt.datetime.now().isoformat(timespec="seconds"),
        "respondent_count": len(respondent_cols),
        "respondents": list(respondent_headers.values()),
        "question_rows": len([r for r in rows if r["row"] > 3 and clean_text(r["values"].get(2, ""))]),
        "evidence_count": len(evidence),
        "empty_answers": empty_answers,
        "anomalous_rows": anomalous_rows[:200],
    }


def summarize_values(evidence, field):
    values = []
    quote_ids = []
    for item in evidence:
        value = item.get(field)
        if isinstance(value, list):
            for entry in value:
                if entry and entry not in values:
                    values.append(entry)
                    quote_ids.append(item["evidence_id"])
        elif value and value not in values:
            values.append(value)
            quote_ids.append(item["evidence_id"])
    return values[:12], quote_ids[:12]


def choose_first(evidence, field):
    for item in evidence:
        value = item.get(field)
        if value:
            return value, item["evidence_id"]
    return "", ""


def build_residents(evidence):
    grouped = {}
    for item in evidence:
        if item["is_empty_or_invalid"]:
            continue
        grouped.setdefault(item["respondent_id"], []).append(item)

    residents = []
    for respondent_id, items in grouped.items():
        first = items[0]
        life_stage, life_id = choose_first(items, "life_stage")
        occupation, occupation_id = choose_first(items, "occupation_or_role")
        city, city_id = choose_first(items, "city_or_area")
        family, family_id = choose_first(items, "family_context")
        future_goal, future_id = choose_first(items, "future_goal")
        daily_routine, routine_id = choose_first(items, "daily_routine")
        scenarios, scenario_ids = summarize_values(items, "phone_usage_scenario")
        pains, pain_ids = summarize_values(items, "pain_points")
        features, feature_ids = summarize_values(items, "valued_features")
        brands, brand_ids = summarize_values(items, "mentioned_brands")
        trust, trust_ids = summarize_values(items, "trust_sources")
        motivations, motivation_ids = summarize_values(items, "motivations")
        price_evidence = [x for x in items if x["price_sensitivity"] != "unclear"]
        price_sensitivity = "high" if price_evidence else "unclear"

        representative = sorted(items, key=lambda x: (x["evidence_strength"] == "strong", len(x["answer_text_clean"])), reverse=True)[:6]
        residents.append(
            {
                "respondent_id": respondent_id,
                "display_name": first["respondent_name_raw"],
                "name_raw": first["respondent_name_raw"],
                "current_phone_raw": first["current_phone_raw"],
                "evidence_count": len(items),
                "profile": {
                    "life_stage": life_stage,
                    "occupation_or_role": occupation,
                    "city_or_area": city,
                    "family_context": family,
                    "future_goal": future_goal,
                    "daily_routine": daily_routine,
                    "phone_usage_scenario": scenarios,
                    "pain_points": pains,
                    "valued_features": features,
                    "mentioned_brands": brands,
                    "price_sensitivity": price_sensitivity,
                    "trust_sources": trust,
                },
                "psychological_model": {
                    "beliefs": [],
                    "motivations": motivations,
                    "tradeoff_logic": "",
                    "risk_aversion": "",
                    "aspiration_signal": future_goal,
                    "trust_sources": trust,
                    "likely_response_pattern": "Evidence-first: answer with personal examples when available; say uncertain when interview evidence is missing.",
                    "do_not_infer_beyond": "Do not assume unmentioned apps, gaming habits, purchase channels, income, or brand opinions.",
                    "supporting_quote_ids": sorted(set([life_id, occupation_id, city_id, family_id, future_id, routine_id, *scenario_ids, *pain_ids, *feature_ids, *brand_ids, *trust_ids, *motivation_ids]) - {""}),
                },
                "evidence_coverage": {
                    "life_stage": bool(life_stage),
                    "occupation_or_role": bool(occupation),
                    "city_or_area": bool(city),
                    "family_context": bool(family),
                    "future_goal": bool(future_goal),
                    "daily_routine": bool(daily_routine),
                    "phone_usage_scenario": bool(scenarios),
                    "brand_attitude": bool(brands),
                    "price_sensitivity": price_sensitivity != "unclear",
                },
                "representative_quotes": [
                    {
                        "evidence_id": item["evidence_id"],
                        "module": item["interview_module"],
                        "quote": item["quote_display_text"],
                        "citation_label": item["citation_label"],
                    }
                    for item in representative
                ],
            }
        )
    return sorted(residents, key=lambda x: x["display_name"])


def market_context_for_resident(resident, market):
    profile = resident.get("profile", {})
    valued = set(profile.get("valued_features") or [])
    scenarios = set(profile.get("phone_usage_scenario") or [])
    brands = {slugify(b) for b in profile.get("mentioned_brands") or []}
    price_sensitive = profile.get("price_sensitivity") == "high"

    dimensions = [
        {
            "dimension": "purchasing_power",
            "reason": "This resident has price or budget sensitivity signals." if price_sensitive else "General Pakistan purchasing-power context.",
            "keywords": ["price", "pkr", "budget", "salary", "income", "20-30k", "50k-150k"],
        },
        {
            "dimension": "currency_inflation",
            "reason": "Phone retail prices are affected by PKR depreciation and import-cost pressure.",
            "keywords": ["pkr", "usd", "cost", "inflation", "price"],
        },
        {
            "dimension": "regulation",
            "reason": "PTA/SKD/FBR shape phone availability, legality, and retail pricing.",
            "keywords": ["pta", "skd", "fbr", "tax", "registration"],
        },
        {
            "dimension": "seasonality",
            "reason": "Eid and school/work cycles can affect buying timing.",
            "keywords": ["eid", "season", "h1", "h2", "school"],
        },
        {
            "dimension": "channel_reality",
            "reason": "Trust sources and buying channels influence final decisions.",
            "keywords": ["channel", "retail", "shop", "dealer", "friends", "family"],
        },
        {
            "dimension": "brand_market_context",
            "reason": "The resident mentioned or uses brands that compete in Pakistan.",
            "keywords": sorted(brands | {"infinix", "tecno", "samsung", "vivo", "oppo", "xiaomi"}),
        },
        {
            "dimension": "youth_life_pressure",
            "reason": "Student, young professional, family, and career goals shape phone value judgment.",
            "keywords": ["student", "young", "career", "family", "income", "budget"],
        },
        {
            "dimension": "usage_environment",
            "reason": "Daily usage scenarios shape which phone features matter.",
            "keywords": sorted(valued | scenarios | {"battery", "camera", "storage", "performance"}),
        },
    ]

    overlays = []
    for dimension in dimensions:
        tokens = [str(x).lower() for x in dimension["keywords"]]
        scored = []
        for item in market:
            text = f"{item.get('title','')} {item.get('text','')} {' '.join(item.get('tags') or [])}".lower()
            score = sum(1 for token in tokens if token and token in text)
            if score:
                scored.append((score, item))
        scored.sort(key=lambda x: x[0], reverse=True)
        overlays.append(
            {
                "dimension": dimension["dimension"],
                "reason": dimension["reason"],
                "market_refs": [
                    {
                        "market_id": item["market_id"],
                        "citation_label": item["citation_label"],
                        "quote_display_text": item["quote_display_text"],
                    }
                    for _, item in scored[:3]
                ],
            }
        )
    return overlays


def create_resident_profile_files(residents, evidence, market):
    evidence_by_resident = {}
    for item in evidence:
        if not item.get("is_empty_or_invalid"):
            evidence_by_resident.setdefault(item["respondent_id"], []).append(item)

    detailed_profiles = []
    for resident in residents:
        rid = resident["respondent_id"]
        profile = resident.get("profile", {})
        psych = resident.get("psychological_model", {})
        resident_evidence = evidence_by_resident.get(rid, [])
        strong_ids = [item["evidence_id"] for item in resident_evidence if item.get("evidence_strength") == "strong"][:20]
        all_ids = [item["evidence_id"] for item in resident_evidence[:80]]
        support_ids = sorted(set(strong_ids + psych.get("supporting_quote_ids", []) + all_ids[:12]))

        detailed_profiles.append(
            {
                "respondent_id": rid,
                "display_name": resident["display_name"],
                "current_phone_raw": resident.get("current_phone_raw", ""),
                "base_profile": {
                    "source": "interview_extraction",
                    "life_stage": profile.get("life_stage", ""),
                    "occupation_or_role": profile.get("occupation_or_role", ""),
                    "city_or_area": profile.get("city_or_area", ""),
                    "family_context": profile.get("family_context", ""),
                    "future_goal": profile.get("future_goal", ""),
                    "evidence_ids": support_ids,
                },
                "life_context": {
                    "daily_routine": profile.get("daily_routine", ""),
                    "social_context": profile.get("trust_sources", []),
                    "phone_usage_scenario": profile.get("phone_usage_scenario", []),
                    "income_budget_signal": "price_sensitive" if profile.get("price_sensitivity") == "high" else "unclear",
                    "evidence_ids": support_ids,
                },
                "mobile_decision_model": {
                    "valued_features": profile.get("valued_features", []),
                    "pain_points": profile.get("pain_points", []),
                    "mentioned_brands": profile.get("mentioned_brands", []),
                    "price_sensitivity": profile.get("price_sensitivity", "unclear"),
                    "trust_sources": profile.get("trust_sources", []),
                    "motivations": psych.get("motivations", []),
                    "tradeoff_logic": psych.get("tradeoff_logic", ""),
                    "risk_aversion": psych.get("risk_aversion", ""),
                    "do_not_infer_beyond": psych.get("do_not_infer_beyond", ""),
                    "evidence_ids": support_ids,
                },
                "pakistan_context_overlay": market_context_for_resident(resident, market),
                "evidence_boundary": {
                    "direct_interview_evidence_ids": all_ids,
                    "strong_evidence_ids": strong_ids,
                    "inference_rule": "Use Pakistan context as living conditions and decision pressure; never invent personal experiences not found in interview evidence.",
                },
                "representative_quotes": resident.get("representative_quotes", []),
                "evidence_coverage": resident.get("evidence_coverage", {}),
            }
        )
    return detailed_profiles


def read_market_zip(path, import_batch_id):
    docs = []
    if not path or not Path(path).exists():
        return docs
    with zipfile.ZipFile(path) as zf:
        for name in zf.namelist():
            if not name.startswith("pk-product-brain/knowledge/") or not name.endswith(".md"):
                continue
            text = zf.read(name).decode("utf-8", errors="ignore")
            title = ""
            for line in text.splitlines():
                if line.startswith("#"):
                    title = line.lstrip("#").strip()
                    break
            chunks = []
            current = []
            for line in text.splitlines():
                if line.startswith("## ") and current:
                    chunks.append("\n".join(current).strip())
                    current = [line]
                else:
                    current.append(line)
            if current:
                chunks.append("\n".join(current).strip())
            for idx, chunk in enumerate(chunks):
                if not chunk:
                    continue
                digest = hashlib.md5((name + str(idx)).encode("utf-8")).hexdigest()[:8]
                docs.append(
                    {
                        "market_id": f"MKT_{digest}",
                        "import_batch_id": import_batch_id,
                        "source_file": Path(path).name,
                        "source_path": name,
                        "title": title or name,
                        "chunk_index": idx,
                        "text": chunk,
                        "quote_display_text": short_text(chunk, 420),
                        "citation_label": f"{Path(name).name} / chunk {idx + 1}",
                        "tags": extract_list_by_keywords(chunk, FEATURE_KEYWORDS) + [slugify(b) for b in extract_brands(chunk)],
                        "embedding_text": f"{title}\n{name}\n{chunk}",
                    }
                )
    return docs


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--interview", required=True)
    parser.add_argument("--market-zip", default="")
    parser.add_argument("--out", default="data/processed")
    args = parser.parse_args()

    out_dir = Path(args.out)
    import_batch_id = "batch_" + dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    market = read_market_zip(Path(args.market_zip), import_batch_id) if args.market_zip else []
    evidence, report = parse_interview_workbook(Path(args.interview), import_batch_id)
    residents = build_residents(evidence)
    detailed_profiles = create_resident_profile_files(residents, evidence, market)
    report["resident_profile_count"] = len(residents)
    report["market_chunk_count"] = len(market)
    report["generated_files"] = [
        "interview_evidence.json",
        "residents.json",
        "residents/*.json",
        "market_knowledge.json",
        "raw_import_report.json",
    ]

    write_json(out_dir / "interview_evidence.json", evidence)
    write_json(out_dir / "residents.json", residents)
    for profile in detailed_profiles:
        write_json(out_dir / "residents" / f"{profile['respondent_id']}.json", profile)
    write_json(out_dir / "market_knowledge.json", market)
    write_json(out_dir / "raw_import_report.json", report)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
