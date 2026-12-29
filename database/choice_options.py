"""Keep the option IDs in JSON authoritative for both flat and structured imports."""
import json
from fastapi import HTTPException

KEYS = tuple("abcde")


def choices(row):
    options = row.get("options_json")
    if isinstance(options, str):
        options = json.loads(options)
    return options or [{"id": k, "text": row["option_"+k]} for k in KEYS if row.get("option_"+k)]


def validate_choices(row, index):
    def reject(message):
        raise HTTPException(400, f"Question #{index}: {message}")

    raw = row.get("options_json")
    if raw is not None and not isinstance(raw, list):
        reject("options_json must be an array of options.")
    options = choices(row)
    if not 2 <= len(options) <= 5:
        reject("Provide 2 to 5 options with IDs starting at A.")
    ids = []
    for option in options:
        if not isinstance(option, dict):
            reject("Each option needs an id and text, HTML or image.")
        key = str(option.get("id") or "").strip().lower()
        if key not in KEYS or key in ids:
            reject("Option IDs must be unique letters A through E.")
        if not any(str(option.get(field) or "").strip() for field in ("text","html","image")):
            reject(f"Option {key.upper()} is empty.")
        option["id"] = key
        ids.append(key)
    if set(ids) != set(KEYS[:len(ids)]):
        reject("Use consecutive option IDs starting at A.")
    answer = str(row.get("correct_answer") or "").strip().lower()
    if answer not in ids:
        reject(f"correct_answer must match one of {', '.join(ids).upper()}.")
    row["correct_answer"] = answer
    row["options_json"] = options
    return row


def compatible(existing, incoming):
    def by_id(row):
        return {o['id']: tuple(str(o.get(field) or '').strip() for field in ('text','html','image'))
                for o in choices(row)}
    return existing['correct_answer']==incoming['correct_answer'] and by_id(existing)==by_id(incoming)
