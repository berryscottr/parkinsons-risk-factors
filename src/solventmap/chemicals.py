"""The two solvents this project tracks, and the names each source uses for them."""

TCE = "TCE"
PCE = "PCE"

CAS = {TCE: "79-01-6", PCE: "127-18-4"}

LABELS = {TCE: "Trichloroethylene (TCE)", PCE: "Tetrachloroethylene (PCE)"}

# Names seen in the sources, upper-cased. Superfund uses IUPAC "-ethene" names;
# TRI uses "-ethylene"; state data adds "perchloroethylene" and abbreviations.
_NAMES = {
    TCE: {"TRICHLOROETHENE", "TRICHLOROETHYLENE", "TCE"},
    PCE: {
        "TETRACHLOROETHENE",
        "TETRACHLOROETHYLENE",
        "PERCHLOROETHYLENE",
        "PERCHLOROETHENE",
        "PCE",
        "PERC",
    },
}
_BY_CAS = {v: k for k, v in CAS.items()}


def _norm_cas(cas: str) -> str:
    """'000079016', '79016' and '79-01-6' all become '79-01-6'."""
    digits = "".join(ch for ch in str(cas) if ch.isdigit()).lstrip("0")
    if len(digits) < 5:
        return ""
    return f"{digits[:-3]}-{digits[-3:-1]}-{digits[-1]}"


def identify(name: str | None = None, cas: str | None = None) -> str | None:
    """Return TCE, PCE, or None. CAS wins when present."""
    if cas:
        hit = _BY_CAS.get(_norm_cas(cas))
        if hit:
            return hit
    if name:
        key = " ".join(str(name).upper().replace("(", " ").replace(")", " ").split())
        for chem, names in _NAMES.items():
            if key in names:
                return chem
    return None
