from solventmap import chemicals as c


def test_cas_formats():
    assert c.identify(cas="79-01-6") == c.TCE
    assert c.identify(cas="000079016") == c.TCE
    assert c.identify(cas="127184") == c.PCE


def test_names_across_sources():
    assert c.identify("TRICHLOROETHENE") == c.TCE
    assert c.identify("Trichloroethylene") == c.TCE
    assert c.identify("tetrachloroethene") == c.PCE
    assert c.identify("Perchloroethylene") == c.PCE


def test_lookalikes_are_not_matched():
    # Related solvents and breakdown products are different chemicals.
    for name in ["1,1,1-TRICHLOROETHANE", "TRICHLOROETHANE (MIXED ISOMERS)", "CIS-1,2-DICHLOROETHENE",
                 "1,1,2,2-TETRACHLOROETHANE", "CHLOROETHENE (VINYL CHLORIDE)", "PERCHLORATE"]:
        assert c.identify(name) is None, name
    assert c.identify("1,2-Dichloroethylene", cas="540-59-0") is None


def test_cas_wins_over_name():
    assert c.identify("something else", cas="79-01-6") == c.TCE
