"""Provision configured offline Argos translation pairs on the server at startup."""
from __future__ import annotations
import os
import sys

def main() -> int:
    raw=os.getenv("SYNTRIX_ARGOS_PAIRS","hi->en,ta->en,kn->en,ml->en,te->en,bn->en,gu->en,pa->en,or->en,ar->en")
    pairs=[]
    for value in raw.split(","):
        value=value.strip()
        if "->" in value:
            source,target=value.split("->",1)
            if source.strip() and target.strip():
                pairs.append((source.strip(),target.strip()))
    if not pairs:
        print("Argos model provisioning skipped: no language pairs configured.")
        return 0
    try:
        import argostranslate.package
        import argostranslate.translate
        argostranslate.package.update_package_index()
        available=argostranslate.package.get_available_packages()
        installed=argostranslate.translate.get_installed_languages()
        for source,target in pairs:
            src=next((x for x in installed if x.code==source),None)
            dst=next((x for x in installed if x.code==target),None)
            if src and dst and src.get_translation(dst):
                print(f"Argos {source}->{target}: already installed.")
                continue
            package=next((x for x in available if x.from_code==source and x.to_code==target),None)
            if package is None:
                print(f"Argos {source}->{target}: no direct model in current package index; skipped.")
                continue
            try:
                path=package.download()
                argostranslate.package.install_from_path(path)
                installed=argostranslate.translate.get_installed_languages()
                print(f"Argos {source}->{target}: installed.")
            except Exception as exc:
                print(f"Argos {source}->{target}: installation skipped ({exc}).")
    except Exception as exc:
        print(f"Argos provisioning unavailable; SYNTRIX will still start: {exc}")
    return 0

if __name__=="__main__":
    sys.exit(main())
