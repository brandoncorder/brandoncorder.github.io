#!/usr/bin/env python3
"""Verify that every site's global sidebar links and contact details match.

Run locally: python scripts/check_navigation.py
Requires only the Python standard library.
"""
from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urldefrag

ROOT = Path(__file__).resolve().parents[1]
PAGES = [
    "index.html",
    "aboutme.html",
    "research.html",
    "teaching.html",
    "publications.html",
    "science-communication.html",
    "awards.html",
    "service.html",
    "fieldwork.html",
    "collections.html",
    "gallery.html",
]
EXPECTED = [
    ("index.html", "Home"),
    ("aboutme.html", "About Me"),
    ("research.html", "Research and Publications"),
    ("teaching.html", "Teaching and Mentoring"),
    ("science-communication.html", "Science Communication"),
    ("collections.html", "Collections and Fieldwork"),
    ("service.html", "Service and Outreach"),
    ("gallery.html", "Gallery"),
]
CONTACTS = ("mailto:bdcorder@ncsu.edu",)


class LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[tuple[str, str]] = []
        self.current_href: str | None = None
        self.label: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "a":
            self.current_href = dict(attrs).get("href")
            self.label = []

    def handle_data(self, data: str) -> None:
        if self.current_href is not None:
            self.label.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "a" and self.current_href is not None:
            self.links.append((self.current_href, "".join(self.label).strip()))
            self.current_href = None
            self.label = []


def audit() -> list[str]:
    failures: list[str] = []
    for path in PAGES:
        page_path = ROOT / path
        if not page_path.is_file():
            failures.append(f"{path}: missing page")
            continue
        html = page_path.read_text(encoding="utf-8")
        menu = re.search(
            r'<nav\b[^>]*\bid="menu"[^>]*>(.*?)</nav>',
            html,
            re.IGNORECASE | re.DOTALL,
        )
        if not menu:
            failures.append(f"{path}: no global sidebar menu")
            continue

        parser = LinkParser()
        parser.feed(menu.group(1))
        if parser.links != EXPECTED:
            failures.append(f"{path}: sidebar does not match canonical menu")
            print(f"  {path}: actual menu: {parser.links}")

        sidebar = html[html.find('<div id="sidebar">'):]
        for contact in CONTACTS:
            if contact not in sidebar:
                failures.append(f"{path}: missing contact link {contact}")
        if "mailto:brandoncorder95@gmail.com" in sidebar:
            failures.append(f"{path}: personal Gmail remains in sidebar")

        for href, label in parser.links:
            target, fragment = urldefrag(href)
            target_path = ROOT / target
            if not target_path.is_file():
                failures.append(f"{path}: {label} points to missing file {target}")
                continue
            if fragment:
                target_html = target_path.read_text(encoding="utf-8")
                anchor = r'\bid\s*=\s*["\']' + re.escape(fragment) + r'["\']'
                if not re.search(anchor, target_html):
                    failures.append(f"{path}: {label} points to missing anchor #{fragment}")
    # Catch regressions in page consolidation and home page deep links.
    research = (ROOT / "research.html").read_text(encoding="utf-8")
    homepage = (ROOT / "index.html").read_text(encoding="utf-8")
    teaching = (ROOT / "teaching.html").read_text(encoding="utf-8")
    science = (ROOT / "science-communication.html").read_text(encoding="utf-8")
    legacy = (ROOT / "publications.html").read_text(encoding="utf-8")

    if 'id="publication-list"' not in research or 'assets/js/publications.js' not in research:
        failures.append("Research must contain the automatic publication list and renderer")
    if 'href="research.html" class="button">My Research</a>' not in homepage:
        failures.append("Homepage My Research button missing")
    if research.index('id="publications"') > research.index('id="orchid-fungal-relationships"'):
        failures.append("Publications should appear above the orchid-fungal research section")
    if research.count('<h1 class="page-title">Publications</h1>') != 1:
        failures.append("Publications heading tier changed")
    for label, target in [
        ("Teaching", 'href="teaching.html"'),
        ("Mentoring", 'href="teaching.html#mentoring"'),
    ]:
        if target not in homepage:
            failures.append(f"Homepage missing {label} button")
    if 'id="mentoring"' not in teaching:
        failures.append("Teaching page is missing the Mentoring anchor")
    if 'id="science-communication"' not in homepage or 'id="science-communication"' not in science:
        failures.append("Science Communication must be present on both homepage and dedicated page")
    if 'url=research.html#publications' not in legacy:
        failures.append("Legacy publications.html redirect missing")
    about = (ROOT / "aboutme.html").read_text(encoding="utf-8")
    awards = (ROOT / "awards.html").read_text(encoding="utf-8")
    service = (ROOT / "service.html").read_text(encoding="utf-8")
    for name, content in [("About Me", about), ("Awards redirect", awards)]:
        if "aboutme.html#awards" not in content and 'id="awards"' not in content:
            failures.append(f"{name} missing awards destination")
    if 'url=aboutme.html#awards' not in awards:
        failures.append("Legacy awards.html redirect missing")
    if '<section id="awards">' in homepage or '<section id="service">' in homepage:
        failures.append("Homepage must not contain Awards or Service sections")
    if "View iNaturalist" not in homepage or 'href="aboutme.html" class="button big">More About Me</a>' not in homepage:
        failures.append("Homepage More About Me button missing")
    for label in ("NC State Faculty Page", "My Research", "My Sci Com", "My Teaching", "My Mentoring"):
        if f">{label}</a>" not in homepage:
            failures.append(f"Homepage button label missing: {label}")
    if "www.instagram.com/brandoncorder/" not in homepage or "www.instagram.com/brandoncorder/" not in science:
        failures.append("Instagram feature missing in Science Communication")
    for file in PAGES:
        page = (ROOT / file).read_text(encoding="utf-8")
        if "<title>" not in page or "Brandon D. Corder</title>" not in page:
            failures.append(f"{file} missing updated Brandon D. Corder title")

    # The November 2026 refinements must survive future page edits.
    collections = (ROOT / "collections.html").read_text(encoding="utf-8")
    stylesheet = ROOT / "assets/css/site-overrides.css"
    dataset = ROOT / "assets/data/publications.json"
    publications_js = ROOT / "assets/js/publications.js"
    if not stylesheet.is_file():
        failures.append("Shared site-overrides.css stylesheet missing")
    for page_name in PAGES:
        page = (ROOT / page_name).read_text(encoding="utf-8")
        if 'assets/css/site-overrides.css' not in page:
            failures.append(f"{page_name}: missing shared heading and spacing styles")
    if 'href="collections.html" class="button"' not in homepage:
        failures.append("Homepage missing standalone Collections button")
    if ('<h2>Collections and Fieldwork</h2>' not in homepage
            or '<h1 class="page-title">Collections and Fieldwork</h1>' not in collections
            or "You can explore my public collections and biodiversity data in maps at the link below." not in homepage):
        failures.append("Combined Collections and Fieldwork title or blurb missing")
    if '<section id="fieldwork">' in homepage:
        failures.append("Separate Fieldwork homepage section remains")
    collection_home = homepage[homepage.index('<section id="collections">'):]
    for entry in range(1, 5):
        if (f'href="collections.html#entry{entry}"' not in collection_home
                or f'id="entry{entry}"' not in collections):
            failures.append(f"Fieldwork photo link/anchor {entry} missing")
    if collection_home.index('href="collections.html" class="button"') > collection_home.index('class="fieldwork-grid"'):
        failures.append("Fieldwork photos must follow Collections button")
    if '/test/' in collections or (ROOT / "test/index.html").exists() or (ROOT / "test/specimen-maps.js").exists():
        failures.append("Retired experimental map page or link remains")
    if 'body:not(.home-page) #main #header' not in stylesheet.read_text(encoding="utf-8") or '--desktop-copy-size: calc(var(--desktop-copy-base) - 1px)' not in stylesheet.read_text(encoding="utf-8"):
        failures.append("Desktop typography or subpage masthead safeguard missing")
    legacy_fieldwork = (ROOT / "fieldwork.html").read_text(encoding="utf-8")
    if 'window.location.replace' not in legacy_fieldwork or 'collections.html#fieldwork' not in legacy_fieldwork:
        failures.append("Legacy Fieldwork redirect missing")
    if ('id="collections"' not in collections or 'id="collections-inat-map"' not in collections
            or 'id="collections-sym-map"' not in collections or 'assets/js/collections-maps.js' not in collections):
        failures.append("Collections page incomplete")
    maps_js = ROOT / "assets/js/collections-maps.js"
    if not maps_js.is_file() or "scrollWheelZoom: true" not in maps_js.read_text(encoding="utf-8"):
        failures.append("Collections interactive maps or scroll-wheel zoom missing")
    for portal in ("bryo", "seinet", "lichen"):
        if f'type="checkbox" id="collections-sym-{portal}"' not in collections:
            failures.append(f"Collections portal checkbox missing: {portal}")
    if ('id="collections-inat-hint"' in collections or 'collections-maps.js?v=20261203d' not in collections
            or '<option value="points" selected>' not in collections):
        failures.append("iNaturalist point default, removed hint, or script cache version incorrect")
    if '<u>NOTE:</u>' not in collections or 'Check below the map' not in collections:
        failures.append("Collections retrieval status note missing")
    if 'html[data-theme="dark"] .collections-portal-controls .collections-legend label' not in collections:
        failures.append("Dark mode portal label contrast missing")
    if maps_js.is_file():
        maps_source = maps_js.read_text(encoding="utf-8")
        for required in ("addFullscreenControl(map)", "requestFullscreen", "exitFullscreen", "bindPopup(()=>specimenDetails(records)", "publicObservationPoint", "api.inaturalist.org/v1/observations?", "family:text(r.family)", "county:text(r.county)", "isPhysicalSpecimen"):
            if required not in maps_source:
                failures.append(f"Collections map feature missing: {required}")
    if '<h1 class="page-title">Service and Outreach</h1>' not in service:
        failures.append("Service and Outreach page title not updated")
    if '<h1 class="page-title">About Me</h1>' not in about:
        failures.append("About Me must use consistent page-title styling")
    if "[Content coming soon]" in about or "I earned my PhD in Botany" not in about:
        failures.append("About Me introduction missing")
    for label, content in [("homepage", homepage), ("science page", science)]:
        if "friendslakeshorepreserve.com/people--events/an-introduction" in content:
            failures.append(f"{label}: retired moss-walk hyperlink remains")
        if "I also share botanical photography, field observations" in content:
            failures.append(f"{label}: removed Instagram introduction sentence remains")
    if "This website brings together my teaching" in homepage:
        failures.append("Homepage intro sentence was reintroduced")
    if "Sydney Berkeley (2024–2025)" not in teaching:
        failures.append("Sydney Berkeley dates missing")
    if teaching.index("<h3>Students Mentored</h3>") < teaching.index("<h3>Mentoring Development</h3>"):
        failures.append("Students Mentored must appear after Mentoring Development")
    if "Read more about Wisconsin’s peatlands project" not in teaching:
        failures.append("Peatland read-more link missing")
    if "Advisor: Kenneth M. Cameron" not in research or "publication-advisor" not in publications_js.read_text(encoding="utf-8"):
        failures.append("Dissertation advisor not visible in static and dynamic lists")
    if '"advisor": "Kenneth M. Cameron"' not in dataset.read_text(encoding="utf-8"):
        failures.append("Dissertation advisor missing from publication data")
    # Ensure the homepage photo cannot overlap its call-to-action buttons,
    # and every page offers the same accessible, persistent theme switch.
    theme_css = stylesheet.read_text(encoding="utf-8")
    theme_js_path = ROOT / "assets/js/theme.js"
    if not theme_js_path.is_file():
        failures.append("Theme script assets/js/theme.js missing")
    else:
        theme_js = theme_js_path.read_text(encoding="utf-8")
        for required in ["localStorage", "data-theme", "aria-pressed", "DOMContentLoaded", "matchMedia", "prefers-color-scheme: dark", "restoreSystem", "data-theme-source"]:
            if required not in theme_js:
                failures.append(f"Theme script missing {required}")
    for required in [
        'body.home-page #banner',
        'grid-template-areas: "intro portrait"',
        'body.home-page #banner .content > ul.actions',
        'flex-wrap: wrap',
        'html[data-theme="dark"]',
        '.theme-toggle:focus-visible',
        '#main .inner ul.actions',
        'flex-wrap: wrap',
        '#fieldwork .fieldwork-title',
        '#main > .inner > .mobile-theme-controls',
    ]:
        if required not in theme_css:
            failures.append(f"Theme stylesheet missing {required}")
    for page_name in PAGES:
        page = (ROOT / page_name).read_text(encoding="utf-8")
        if '<script src="assets/js/theme.js?v=20261111b"></script>' not in page:
            failures.append(f"{page_name}: theme script not loaded in the head")
        if 'class="theme-switcher"' not in page:
            failures.append(f"{page_name}: missing sidebar theme switcher")
        if 'class="mobile-theme-controls"' not in page:
            failures.append(f"{page_name}: missing mobile-only appearance row")
        if page.count('data-theme-toggle') != 2:
            failures.append(f"{page_name}: unexpected count of theme switches")
        if page.count('data-theme-system') != 2:
            failures.append(f"{page_name}: missing system preference reset button")
        expected_version = 'v=20261203c'
        if f'assets/css/site-overrides.css?{expected_version}' not in page:
            failures.append(f"{page_name}: stylesheet cache version not updated")
    if 'theme-toggle-compact' in homepage:
        failures.append("Homepage still has a desktop header theme switch")
    if '<h3>PB 495 — Plant Geography</h3>' not in teaching or "Exploring plant biogeography" not in teaching:
        failures.append("Fall 2027 Plant Geography title or biogeography description missing")
    if '<h3>PB 495 — Plant Symbioses</h3>' not in teaching or teaching.count("Fall 2027") < 2:
        failures.append("Fall 2027 Plant Symbioses course missing")
    if "One of my favorite things about botany is how it changes the way we see the world around us." not in homepage:
        failures.append("Homepage teaching introduction missing")
    if "Some of my main research projects include the evolution of mycoheterotrophy" not in homepage or "You can find more about my research, teaching, and fieldwork in the pages below." not in homepage:
        failures.append("Shortened homepage introduction missing")
    if "Science communication has been something I've cared about since I was a student" in science:
        failures.append("Science Communication page should not repeat homepage intro")
    if "I am interested in the broad diversity of plant life" not in research or "alternative modes of carbon acquisition" not in research:
        failures.append("Research overview paragraphs missing")
    order = [homepage.index(f'<section id="{section}">') for section in
             ("teaching", "research", "publications", "science-communication", "collections")]
    if order != sorted(order):
        failures.append("Homepage sections out of requested order")
    research_home = homepage[homepage.index('<section id="research">'):
                            homepage.index('<section id="publications">')]
    publications_home = homepage[homepage.index('<section id="publications">'):
                                homepage.index('<section id="science-communication">')]
    if research_home.count('>My Research</a>') != 1 or '>My Research</a>' in publications_home:
        failures.append("My Research button must be in the Research introduction")
    if homepage.count('class="research-tile-image"') != 6:
        failures.append("Research tiles should use image elements")
    if ('src="images/IMG_4454.JPEG"' not in research_home or 'href="research.html#paleobotany"' not in research_home
            or 'id="paleobotany"' not in research or not (ROOT / "images/IMG_4454.JPEG").is_file()):
        failures.append("Homepage paleobotany tile or destination missing")
    for page_name in ("teaching.html", "science-communication.html", "service.html", "fieldwork.html", "collections.html", "gallery.html"):
        if '<header id="header">' in (ROOT / page_name).read_text(encoding="utf-8"):
            failures.append(f"{page_name}: redundant page masthead remains")
    if 'href="research.html#fungal-metabarcoding"' in research_home:
        failures.append("Fungal metabarcoding should remain in Research, not as a homepage tile")
    research_topics = ("orchid-fungal-relationships", "plastome-evolution", "bryophytes", "alpine-ecology", "peatland-ecology", "paleobotany", "floristics-collections")
    topic_menu = re.search(r'<nav class="research-topic-grid"[^>]*>(.*?)</nav>', research, re.DOTALL)
    if not topic_menu or tuple(re.findall(r'href="#([^"]+)"', topic_menu.group(1))) != research_topics:
        failures.append("Research Areas buttons missing or out of order")
    if tuple(re.findall(r'<section id="([^"]+)" class="research-topic">', research)) != research_topics:
        failures.append("Research topic sections missing or out of order")
    topic_photos = {
        "orchid-fungal-relationships": "images/triphora1.JPEG",
        "plastome-evolution": "images/Vanilla1.JPEG",
        "bryophytes": "images/liverworts.JPEG",
        "alpine-ecology": "images/gallery/Dryas ajanensis (Rosaceae) - Yukon-Koyukuk Borough, Alaska, USA - July 2022.JPEG",
        "peatland-ecology": "images/peatmoss.JPEG",
        "paleobotany": "images/IMG_4454.JPEG",
    }
    research_photo_overrides = {
        "plastome-evolution": "images/gallery/Triphora trianthophoros forma rossii (Orchidaceae) - Dane County, Wisconsin - August 2025.JPG",
        "bryophytes": "images/gallery/Diphyscium foliosum (Diphysciaceae) - Sevier County, Tennessee - April 2022.JPEG",
    }
    for topic_id, image_path in topic_photos.items():
        tile = re.search(r'<a href="research.html#' + re.escape(topic_id) + r'" class="research-entry">(.*?)</a>', research_home, re.DOTALL)
        section = re.search(r'<section id="' + re.escape(topic_id) + r'" class="research-topic">(.*?)</section>', research, re.DOTALL)
        research_image = research_photo_overrides.get(topic_id, image_path)
        if (not tile or f'src="{image_path}"' not in tile.group(1)
                or not section or f'src="{research_image}"' not in section.group(1)
                or not (ROOT / image_path).is_file() or not (ROOT / research_image).is_file()):
            failures.append(f"Missing research tile, photo or section: {topic_id}")
    if research.count('class="research-topic-figure"') != 6:
        failures.append("Research photograph layout missing")
    floristics = re.search(r'<section id="floristics-collections" class="research-topic">(.*?)</section>', research, re.DOTALL)
    if not floristics or '<img' in floristics.group(1):
        failures.append("Floristics must remain the final text-only research area")
    for phrase in ("Students and Water in Wisconsin’s Peatland Plant Communities", "Mary Ann Feist (UW–Madison)", "Keir Wefferling (UW–Green Bay)", "water quality", "bryophytes, sedges, and woody plants"):
        if phrase not in research:
            failures.append(f"Peatland research detail missing: {phrase}")
    if not (ROOT / "images/roots-display.jpg").is_file():
        failures.append("Converted research image missing")
    elif (ROOT / "images/roots-display.jpg").read_bytes()[:3] != bytes.fromhex("ffd8ff"):
        failures.append("Converted research image must be a real JPEG")
    if "Orchid–Fungal Relationships and Nutrition" in homepage or "Orchid–Fungal Relationships and Nutrition" in research:
        failures.append("Old orchid-fungal heading remains")
    science_home = homepage[homepage.index('<section id="science-communication">'):
                            homepage.index('<!-- Collections Section -->')]
    if science_home.count('<ul class="actions">') != 1 or '>My Sci Com</a>' not in science_home or 'View Instagram (@brandoncorder)' not in science_home:
        failures.append("Homepage science communication buttons should share one action row")
    if "<h3>" in science_home or "I love to share more about all kinds of topics" not in science_home:
        failures.append("Homepage Science Communication lists or blurb incorrect")
    if "<h3>Talks and Webinars</h3>" not in science or "View Instagram (@brandoncorder)" not in science:
        failures.append("Science Communication dedicated lists/button missing")
    if 'site-overrides.css?v=20261203c' not in homepage:
        failures.append("Homepage CSS not cache refreshed")
    mobile_header = re.search(r'/\* Compact homepage header only[\s\S]*?</style>', homepage)
    if not mobile_header or not all(rule in mobile_header.group(0) for rule in (
        '@media screen and (max-width: 736px)',
        'padding-top: 1.25em;',
        'body.home-page #header .icons { display: none; }',
        'body.home-page #header .identity-separator { display: none; }',
    )):
        failures.append("Mobile-only compact homepage header missing")
    if 'class="identity-position"' not in homepage or not all(icon in homepage for icon in (
        'fa-instagram', 'fa-linkedin', 'fa-github',
    )):
        failures.append("Homepage title or desktop social icons missing")
    if "Featured by NC State" in teaching or "Read more about my appointment in NC State's faculty introduction" not in teaching:
        failures.append("NC State faculty introduction must be an inline link, not a feature card")

    # Gallery is now a fully static page with a real HTML fallback for
    # existing photos, plus a JavaScript fetch of the public GitHub folder.
    # No Jekyll processing or Pages rebuild is needed for future uploads.
    gallery_html = (ROOT / "gallery.html").read_text(encoding="utf-8")
    gallery_js = ROOT / "assets/js/gallery.js"
    gallery_test = ROOT / "scripts/test_gallery.js"
    if gallery_html.startswith("---") or "site.static_files" in gallery_html:
        failures.append("Gallery still depends on a Jekyll build")
    if 'id="gallery-grid"' not in gallery_html:
        failures.append("Gallery photo grid missing")
    if 'id="gallery-status"' in gallery_html or "Botanical photographs uploaded to the Gallery folder" in gallery_html:
        failures.append("Gallery introduction or photograph counter reappeared")
    if '<script src="assets/js/gallery.js?v=20261129a" defer></script>' not in gallery_html:
        failures.append("Gallery must load live photo updater")
    if gallery_html.count('class="gallery-item"') < 13:
        failures.append("Gallery is missing the saved photo fallback")
    if gallery_html.count("<figcaption><em>") < 12:
        failures.append("Static Gallery scientific names are not italicized")
    if "<em>Triphora trianthophoros</em> forma <em>rossii</em>" not in gallery_html:
        failures.append("Gallery infraspecific name formatting missing")
    for legacy in ("images/alaska1.JPEG", "images/isleroyale1.JPEG",
                   "images/mountwash1.JPEG", "images/liverworts.JPEG"):
        if legacy in gallery_html:
            failures.append(f"Old hard-coded photograph still on Gallery: {legacy}")
    if not (ROOT / "images/gallery/README.md").is_file():
        failures.append("Gallery upload folder missing")
    if not gallery_js.is_file() or not gallery_test.is_file():
        failures.append("Live Gallery script or behavior tests missing")
    else:
        script = gallery_js.read_text(encoding="utf-8")
        for term in ("api.github.com/repos/brandoncorder", "images/gallery?ref=main",
                     "raw.githubusercontent.com", "file.name", "replaceChildren",
                     "encodeURIComponent", "textContent", "appendBotanicalCaption",
                     'document.createElement("em")', "document.createTextNode"):
            if term not in script:
                failures.append(f"Live Gallery script missing: {term}")
    if '<li><a href="gallery.html">Gallery</a></li>' not in gallery_html:
        failures.append("Gallery page missing its navigation link")

    # Preserve the main iNaturalist CTA while removing the broken FA5 leaf icon.
    if 'icon brands fa-leaf' in homepage:
        failures.append("Blank iNaturalist social icon is still present")
    if 'View iNaturalist</a>' not in homepage:
        failures.append("Main iNaturalist profile button was removed")

    # Awards keep the preliminary About Me placeholder, but display recognition
    # in ordered, accessible groups with clearer dates and smaller titles.
    for section_id in ("teaching-awards", "research-awards", "fellowships-grants"):
        if f'id="{section_id}"' not in about:
            failures.append(f"Awards group missing: {section_id}")
    if about.count('class="award-row"') < 12:
        failures.append("Awards timeline appears incomplete")
    for selector in ('.award-row', '.award-year', '.botanical-gallery', '.gallery-item'):
        if selector not in theme_css:
            failures.append(f"Missing gallery/awards CSS selector {selector}")

    # Check current professional organization, peer-review and outreach entries.
    if "[Content coming soon]" in service:
        failures.append("Old Service and Outreach placeholder remains")
    for detail in ("Native Orchid Conference", "2025–present",
                   "Botanical Club of Wisconsin", "2024–present",
                   "Diversity, Equity, and Inclusion Committee",
                   "American Journal of Botany",
                   "Phytotaxa", "iNaturalist"):
        if detail not in service:
            failures.append(f"Service page missing: {detail}")
    if "<h2>University and Departmental Service</h2>" in service:
        failures.append("University and Departmental Service section should be removed")
    if not service.count("In addition to university and departmental service,"):
        failures.append("Service introduction should acknowledge university service")


    # Browser-sized assets are generated from the user-uploaded source. Make
    # sure both the actual ICO and optimized PNGs have been committed.
    favicon = ROOT / "images/favicon.png"
    if not favicon.is_file() or favicon.read_bytes()[:8] != bytes.fromhex("89504e470d0a1a0a"):
        failures.append("Original images/favicon.png PNG missing or invalid")
    ico = ROOT / "favicon.ico"
    if not ico.is_file() or ico.read_bytes()[:4] != bytes.fromhex("00000100"):
        failures.append("Root favicon.ico missing or invalid")
    for icon in ("images/favicon-32.png", "images/apple-touch-icon.png"):
        path = ROOT / icon
        if not path.is_file() or path.read_bytes()[:8] != bytes.fromhex("89504e470d0a1a0a"):
            failures.append(f"Browser favicon image missing or invalid: {icon}")
    required_icons = (
        '<link rel="icon" type="image/x-icon" href="/favicon.ico?v=20261111-3" sizes="any" />',
        '<link rel="icon" type="image/png" sizes="32x32" href="/images/favicon-32.png?v=20261111-3" />',
        '<link rel="shortcut icon" href="/favicon.ico?v=20261111-3" />',
        '<link rel="apple-touch-icon" sizes="180x180" href="/images/apple-touch-icon.png?v=20261111-3" />',
    )
    for page_name in PAGES:
        page = (ROOT / page_name).read_text(encoding="utf-8")
        for icon_ref in required_icons:
            if page.count(icon_ref) != 1:
                failures.append(f"{page_name}: favicon link missing or duplicated: {icon_ref}")
        if 'favicon.png?v=20261111-2' in page:
            failures.append(f"{page_name}: stale favicon reference remains")

    # The optimization source and workflow must stay in sync. The generated
    # icon files are checked after the build workflow has produced them.
    if not (ROOT / "scripts/build_favicons.py").is_file():
        failures.append("Favicon optimization script missing")
    if not (ROOT / ".github/workflows/build-favicons.yml").is_file():
        failures.append("Favicon generation workflow missing")

    return failures


if __name__ == "__main__":
    errors = audit()
    if errors:
        for error in errors:
            print("FAIL:", error, file=sys.stderr)
        raise SystemExit(1)
    print(f"PASS: {len(PAGES)} pages use the same {len(EXPECTED)}-link sidebar; all links, anchors and contacts are valid.")
