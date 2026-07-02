import argparse
import json
import os
import re
from collections import Counter
from datetime import datetime
from pathlib import Path

import openpyxl


PROJECT_ID = "hot70"
PROJECT_NAME = "HOT70"


def clean(value):
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def option_from_header(header):
    match = re.search(r"\(([^()]+)\)\s*$", header)
    return clean(match.group(1)) if match else ""


def find_file_on_desktop(filename):
    desktop = Path.home() / "Desktop"
    for root, _, files in os.walk(desktop):
        if filename in files:
            return Path(root) / filename
    return None


def first_index(headers, predicate):
    for index, header in enumerate(headers):
        if predicate(header):
            return index
    return None


def value(row, index):
    if index is None or index >= len(row):
        return ""
    return clean(row[index])


def collect_multi(row, headers, prefix):
    values = []
    base_index = first_index(headers, lambda h: h.startswith(prefix) and h.count("(") <= 1)
    if base_index is not None:
        base_value = value(row, base_index)
        if base_value and base_value.lower() not in {"true", "false"}:
            values.extend([clean(item) for item in base_value.split(",") if clean(item)])

    for index, header in enumerate(headers):
        if not header.startswith(prefix) or index == base_index:
            continue
        cell = value(row, index).lower()
        if cell == "true":
            option = option_from_header(header)
            if option:
                values.append(option)
    return sorted(set(values))


def count_distribution(items, getter, limit=12):
    counter = Counter()
    for item in items:
        values = getter(item)
        if not isinstance(values, list):
            values = [values]
        for entry in values:
            if entry:
                counter[entry] += 1
    total = len(items) or 1
    return [
        {"label": label, "count": count, "percent": round(count / total, 3)}
        for label, count in counter.most_common(limit)
    ]


def infer_segments(person):
    tags = []
    joined_priorities = " ".join(person["benefit_priorities"] + person["pain_points"]).lower()
    budget = person["next_budget_band"].lower()
    reaction_up = person["price_reaction_30_up"].lower()
    if any(term in budget for term in ["less", "50,000", "55,000", "60,000"]) or any(
        term in reaction_up for term in ["not", "wait", "delay", "too expensive", "cannot"]
    ):
        tags.append("price_sensitive")
    if any(term in joined_priorities for term in ["camera", "photo", "video"]):
        tags.append("camera_content")
    if any(term in joined_priorities for term in ["battery", "charging", "fast charging"]):
        tags.append("battery_fast_charge")
    if any(term in joined_priorities for term in ["processor", "performance", "ram", "rom", "stable"]):
        tags.append("performance_storage")
    if any(term in joined_priorities for term in ["5g", "signal"]):
        tags.append("connectivity_5g")
    if any(term in " ".join(person["purchase_channels"]).lower() for term in ["family", "friend", "review", "kol", "blogger"]):
        tags.append("trust_and_review_led")
    if any(term in " ".join(person["purchase_triggers"]).lower() for term in ["new functions", "trends", "new models"]):
        tags.append("novelty_trend")
    return sorted(set(tags or ["general_smartphone_buyer"]))


def build_population(workbook_path):
    workbook = openpyxl.load_workbook(workbook_path, read_only=True, data_only=True)
    sheet = workbook["Complete"]
    rows = list(sheet.iter_rows(values_only=True))
    headers = [clean(item) for item in rows[0]]

    idx = {
        "submission": first_index(headers, lambda h: h == "Submission ID"),
        "respondent": first_index(headers, lambda h: h == "Respondent ID"),
        "submitted_at": first_index(headers, lambda h: h == "Submitted at"),
        "decision_role": first_index(headers, lambda h: h.startswith("S1.")),
        "age": first_index(headers, lambda h: h.startswith("S2. May we know")),
        "age_bracket": first_index(headers, lambda h: h == "S2a. Age bracket"),
        "current_brand": first_index(headers, lambda h: h.startswith("S3.")),
        "current_model": first_index(headers, lambda h: h.startswith("S4.")),
        "current_price": first_index(headers, lambda h: h.startswith("What was the price of your main phone")),
        "bought_when": first_index(headers, lambda h: h.startswith("When did you buy")),
        "next_budget": first_index(headers, lambda h: h.startswith("What will be your budget")),
        "previous_brand": first_index(headers, lambda h: h.startswith("What was the brand of your previous")),
        "replacement_frequency": first_index(headers, lambda h: h.startswith("In average, how often")),
        "factor_ranking": first_index(headers, lambda h: h.startswith("How do you generally decide")),
        "nps": first_index(headers, lambda h: h.startswith("How likely are you to recommend")),
        "ideal_features": first_index(headers, lambda h: h.startswith("F1a.")),
        "price_up": first_index(headers, lambda h: h.startswith("Imagine a phone")),
        "price_down": first_index(headers, lambda h: h.startswith("The same phone")),
        "fair_price": first_index(headers, lambda h: h.startswith("What do you believe is a fair market price")),
        "gender": first_index(headers, lambda h: h.startswith("D1.")),
        "education": first_index(headers, lambda h: h.startswith("D2.")),
        "job_state": first_index(headers, lambda h: h.startswith("D3.")),
        "household_income": first_index(headers, lambda h: h.startswith("D4.")),
    }

    population = []
    for number, row in enumerate(rows[1:], start=1):
        if not any(clean(cell) for cell in row):
            continue
        person = {
            "survey_user_id": f"hot70_survey_{number:03d}",
            "project_id": PROJECT_ID,
            "source": "questionnaire_complete_sheet",
            "submission_id": value(row, idx["submission"]),
            "respondent_hash": value(row, idx["respondent"]),
            "submitted_at": value(row, idx["submitted_at"]),
            "decision_role": value(row, idx["decision_role"]),
            "age": value(row, idx["age"]),
            "age_bracket": value(row, idx["age_bracket"]),
            "gender": value(row, idx["gender"]),
            "education": value(row, idx["education"]),
            "job_state": value(row, idx["job_state"]),
            "household_income": value(row, idx["household_income"]),
            "current_brand": value(row, idx["current_brand"]),
            "current_model": value(row, idx["current_model"]),
            "current_price_band": value(row, idx["current_price"]),
            "current_phone_age": value(row, idx["bought_when"]),
            "next_budget_band": value(row, idx["next_budget"]),
            "previous_brand": value(row, idx["previous_brand"]),
            "replacement_frequency": value(row, idx["replacement_frequency"]),
            "considered_brands": collect_multi(row, headers, "S8. What brands would you consider"),
            "purchase_channels": collect_multi(row, headers, "Where did you learn and get knowledge"),
            "non_celebrity_ad_platforms": collect_multi(row, headers, "Could you specify Non-celebrity"),
            "celebrity_ad_platforms": collect_multi(row, headers, "Could you specify Celebrity"),
            "review_sources": collect_multi(row, headers, "Could you specify the online media/websites"),
            "purchase_triggers": collect_multi(row, headers, "Why did you consider buying your current phone"),
            "benefit_priorities": collect_multi(row, headers, "What product benefits are important"),
            "pain_points": collect_multi(row, headers, "What are the things you are most unhappy"),
            "top_features_now": collect_multi(row, headers, "F1. If you're buying a new phone now"),
            "decision_factor_ranking": value(row, idx["factor_ranking"]),
            "ideal_features_text": value(row, idx["ideal_features"]),
            "nps": value(row, idx["nps"]),
            "price_reaction_30_up": value(row, idx["price_up"]),
            "price_reaction_30_down": value(row, idx["price_down"]),
            "fair_market_price_pkr": value(row, idx["fair_price"]),
        }
        person["segment_tags"] = infer_segments(person)
        population.append(person)
    return population


def build_summary(population, source_file):
    return {
        "source_file": str(source_file),
        "source_sheet": "Complete",
        "project_id": PROJECT_ID,
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "survey_user_count": len(population),
        "privacy_note": "Name, Mobile Number, and interviewer fields are intentionally excluded.",
        "distributions": {
            "current_brand": count_distribution(population, lambda item: item["current_brand"]),
            "current_price_band": count_distribution(population, lambda item: item["current_price_band"]),
            "next_budget_band": count_distribution(population, lambda item: item["next_budget_band"]),
            "age_bracket": count_distribution(population, lambda item: item["age_bracket"]),
            "gender": count_distribution(population, lambda item: item["gender"]),
            "job_state": count_distribution(population, lambda item: item["job_state"]),
            "considered_brands": count_distribution(population, lambda item: item["considered_brands"]),
            "purchase_channels": count_distribution(population, lambda item: item["purchase_channels"]),
            "purchase_triggers": count_distribution(population, lambda item: item["purchase_triggers"]),
            "benefit_priorities": count_distribution(population, lambda item: item["benefit_priorities"]),
            "pain_points": count_distribution(population, lambda item: item["pain_points"]),
            "top_features_now": count_distribution(population, lambda item: item["top_features_now"]),
            "segment_tags": count_distribution(population, lambda item: item["segment_tags"]),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--survey", default="")
    parser.add_argument("--out", default="data/processed")
    args = parser.parse_args()

    survey_path = Path(args.survey) if args.survey else find_file_on_desktop("MKT Research - Questionnaire sent 11062026.xlsx")
    if not survey_path or not survey_path.exists():
        raise FileNotFoundError("Survey workbook not found.")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    population = build_population(survey_path)
    summary = build_summary(population, survey_path)
    projects = [
        {
            "project_id": PROJECT_ID,
            "project_name": PROJECT_NAME,
            "created_at": "2026-06-08",
            "description": "Default HOT70 research project with 8 qualitative interview agents and the questionnaire population layer.",
            "qualitative_user_count": 8,
            "quantitative_user_count": len(population),
            "status": "active",
        }
    ]

    (out_dir / "survey_population.json").write_text(json.dumps(population, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "survey_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "research_projects.json").write_text(json.dumps(projects, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"survey_users": len(population), "out": str(out_dir)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
