"""Offline language identification and optional Argos Translate integration."""
from functools import lru_cache
import re

SCRIPT_PROFILES = [
    ("ta", re.compile(r"[\u0B80-\u0BFF]")),
    ("kn", re.compile(r"[\u0C80-\u0CFF]")),
    ("te", re.compile(r"[\u0C00-\u0C7F]")),
    ("ml", re.compile(r"[\u0D00-\u0D7F]")),
    ("hi", re.compile(r"[\u0900-\u097F]")),
    ("bn", re.compile(r"[\u0980-\u09FF]")),
    ("pa", re.compile(r"[\u0A00-\u0A7F]")),
    ("gu", re.compile(r"[\u0A80-\u0AFF]")),
    ("or", re.compile(r"[\u0B00-\u0B7F]")),
    ("ar", re.compile(r"[\u0600-\u06FF]")),
    ("ru", re.compile(r"[\u0400-\u04FF]")),
    ("zh", re.compile(r"[\u4E00-\u9FFF]")),
    ("ja", re.compile(r"[\u3040-\u30FF]")),
    ("ko", re.compile(r"[\uAC00-\uD7AF]")),
    ("th", re.compile(r"[\u0E00-\u0E7F]")),
    ("el", re.compile(r"[\u0370-\u03FF]")),
    ("he", re.compile(r"[\u0590-\u05FF]")),
]
LANGUAGE_NAMES = {
    "en":"English","ta":"Tamil","kn":"Kannada","te":"Telugu","ml":"Malayalam",
    "hi":"Hindi","bn":"Bengali","pa":"Punjabi","gu":"Gujarati","or":"Odia",
    "ar":"Arabic","ru":"Russian","zh":"Chinese","ja":"Japanese","ko":"Korean",
    "th":"Thai","el":"Greek","he":"Hebrew","fr":"French","de":"German",
    "es":"Spanish","it":"Italian","pt":"Portuguese","nl":"Dutch","pl":"Polish",
    "tr":"Turkish","id":"Indonesian","vi":"Vietnamese","ur":"Urdu"
}

@lru_cache(maxsize=1)
def _lingua_detector():
    try:
        from lingua import Language, LanguageDetectorBuilder
        languages = [getattr(Language, code.upper()) for code in LANGUAGE_NAMES if hasattr(Language, code.upper())]
        return LanguageDetectorBuilder.from_languages(*languages).with_preloaded_language_models().build()
    except Exception:
        return None

def detect_language(text: str):
    sample = (text or "").strip()
    if not sample:
        return {"code":"und","name":"Undetermined","confidence":0.0,"method":"empty"}
    for code, pattern in SCRIPT_PROFILES:
        if pattern.search(sample):
            detector = _lingua_detector()
            if detector:
                try:
                    values = detector.compute_language_confidence_values(sample[:12000])
                    if values:
                        best = values[0]
                        return {"code":best.language.iso_code_639_1.name.lower(),
                                "name":LANGUAGE_NAMES.get(best.language.iso_code_639_1.name.lower(),str(best.language)),
                                "confidence":round(float(best.value),4),"method":"lingua"}
                except Exception:
                    pass
            return {"code":code,"name":LANGUAGE_NAMES.get(code,code),"confidence":0.98,"method":"unicode_script"}
    detector = _lingua_detector()
    if detector:
        try:
            values = detector.compute_language_confidence_values(sample[:12000])
            if values:
                best = values[0]
                code = best.language.iso_code_639_1.name.lower()
                return {"code":code,"name":LANGUAGE_NAMES.get(code,str(best.language)),
                        "confidence":round(float(best.value),4),"method":"lingua"}
        except Exception:
            pass
    words = re.findall(r"[A-Za-zÀ-ÿ]+",sample.lower())
    profiles = {
      "en":{"the","and","is","of","to","for","with","from","this","that","loan","amount"},
      "fr":{"le","la","les","des","et","est","pour","avec","dans","une"},
      "de":{"der","die","das","und","ist","für","mit","eine","nicht","von"},
      "es":{"el","la","los","las","y","es","para","con","una","del"},
      "it":{"il","lo","la","gli","e","è","per","con","una","del"},
      "pt":{"o","a","os","as","e","é","para","com","uma","dos"},
      "nl":{"de","het","een","en","van","voor","met","is","op"},
      "pl":{"i","w","na","do","jest","oraz","dla","z","nie"},
      "tr":{"ve","bir","için","ile","bu","olarak","de","da"},
      "id":{"dan","yang","untuk","dengan","adalah","dari","ini"}
    }
    scores={code:sum(1 for word in words if word in terms) for code,terms in profiles.items()}
    if words and max(scores.values(),default=0)>=2:
        code=max(scores,key=scores.get)
        return {"code":code,"name":LANGUAGE_NAMES.get(code,code),"confidence":round(scores[code]/len(words),4),"method":"lexical_fallback"}
    if re.search(r"[A-Za-z]",sample):
        return {"code":"en","name":"English / Latin-script text","confidence":0.25,"method":"latin_script_fallback"}
    return {"code":"und","name":"Undetermined","confidence":0.0,"method":"fallback"}

def translate_local(text: str, source: str, target: str):
    if source == target:
        return text
    try:
        import argostranslate.translate
    except ImportError:
        raise RuntimeError("Optional offline translation is not installed. Install backend/requirements-language.txt and download the required Argos language pair.")
    installed = argostranslate.translate.get_installed_languages()
    source_lang = next((x for x in installed if x.code == source),None)
    target_lang = next((x for x in installed if x.code == target),None)
    if not source_lang or not target_lang:
        raise RuntimeError(f"Offline translation pair {source}->{target} is not installed. Install its Argos model package locally.")
    translation = source_lang.get_translation(target_lang)
    if translation is None:
        raise RuntimeError(f"Argos model pair {source}->{target} is not installed. Install that model pair locally.")
    return translation.translate(text)
