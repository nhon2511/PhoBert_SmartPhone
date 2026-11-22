import json
import re
import unicodedata
from pathlib import Path

import joblib


_URL_OR_CONTACT = re.compile(r"(https?://|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{9,11}\b)")
_HARD_SPAM_TERMS = (
    "casino",
    "ca cuoc",
    "lo de",
    "vay tien nhanh",
    "kiem tien online",
)
_PROMOTION_TERMS = (
    "mua ngay",
    "dat hang",
    "khuyen mai",
    "giam gia",
    "inbox",
    "lien he",
)


def light_normalize(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text).lower()
    return " ".join(normalized.split())


def rule_based_spam_check(text: str) -> bool:
    normalized = light_normalize(text)
    unaccented = unicodedata.normalize("NFD", normalized)
    unaccented = "".join(char for char in unaccented if unicodedata.category(char) != "Mn")

    if any(term in unaccented for term in _HARD_SPAM_TERMS):
        return True
    has_contact = _URL_OR_CONTACT.search(normalized) is not None
    has_promotion = any(term in unaccented for term in _PROMOTION_TERMS)
    return has_contact and has_promotion


class SpamFilter:
    def __init__(self, model_path: Path | str):
        model_path = Path(model_path)
        config_path = model_path.with_name("spam_config.json")

        with config_path.open(encoding="utf-8") as config_file:
            config = json.load(config_file)

        self.threshold = float(config["threshold"])
        self.model = joblib.load(model_path)
        classes = list(self.model.classes_)
        spam_classes = [
            index for index, label in enumerate(classes)
            if str(label).strip().lower() in {"spam", "1", "true"}
        ]
        if len(spam_classes) != 1:
            raise ValueError(f"Không xác định được nhãn spam trong classes_: {classes}")
        self.spam_class_index = spam_classes[0]

    def is_spam(self, text: str) -> bool:
        if rule_based_spam_check(text):
            return True

        normalized = light_normalize(text)
        spam_probability = self.model.predict_proba([normalized])[0][self.spam_class_index]
        return float(spam_probability) >= self.threshold
