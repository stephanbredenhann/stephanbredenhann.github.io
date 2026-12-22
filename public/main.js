const THEME_KEY = 'sb-theme';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const themeBtn = document.querySelector('[data-theme-toggle]');
const root = document.documentElement;

function getStoredTheme() {
    try {
        return localStorage.getItem(THEME_KEY);
    } catch {
        return null;
    }
}

function applyTheme(theme) {
    const isDark = theme === 'dark';
    const value = isDark ? 'dark' : 'light';
    root.setAttribute('data-theme', value);
    root.style.colorScheme = isDark ? 'dark' : 'light';

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = isDark ? '#0E1621' : '#F7F9FC';

    if (themeBtn) {
        themeBtn.setAttribute('aria-pressed', String(isDark));
        themeBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
        themeBtn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    }
}

function resolveTheme() {
    const stored = getStoredTheme();
    if (stored === 'light' || stored === 'dark') return stored;
    return 'dark';
}

function initTheme() {
    applyTheme(resolveTheme());
}

themeBtn?.addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try {
        localStorage.setItem(THEME_KEY, next);
    } catch {}
    applyTheme(next);
});

initTheme();

const siteNav = document.getElementById('site-nav');
const navToggle = document.querySelector('[data-nav-toggle]');
const navMenu = document.querySelector('[data-nav-menu]');
const navBackdrop = document.querySelector('[data-nav-backdrop]');

function setNavOpen(open) {
    if (!siteNav || !navToggle) return;
    navToggle.setAttribute('aria-expanded', String(open));
    siteNav.classList.toggle('is-open', open);
    document.body.classList.toggle('nav-open', open);
    if (navBackdrop) {
        navBackdrop.classList.toggle('is-visible', open);
        navBackdrop.hidden = !open;
    }
}

navToggle?.addEventListener('click', () => {
    const isOpen = navToggle.getAttribute('aria-expanded') === 'true';
    setNavOpen(!isOpen);
});

navBackdrop?.addEventListener('click', () => setNavOpen(false));

navMenu?.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (link) setNavOpen(false);
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setNavOpen(false);
});

const mqNav = window.matchMedia('(min-width: 768px)');
mqNav.addEventListener('change', (e) => {
    if (e.matches) setNavOpen(false);
});

for (const el of document.querySelectorAll('[data-year]')) {
    el.textContent = String(new Date().getFullYear());
}

const nameEl = document.querySelector('[data-name-reveal]');
if (nameEl && !reducedMotion.matches) {
    const parts = [...nameEl.querySelectorAll('.hero__given, .hero__family')];
    let delayIndex = 0;

    const wrapChars = (container, text) => {
        container.textContent = '';
        for (const char of text) {
            const span = document.createElement('span');
            span.className = 'char';
            span.textContent = char;
            span.style.animationDelay = `${delayIndex * 55}ms`;
            container.appendChild(span);
            delayIndex += 1;
        }
    };

    if (parts.length) {
        for (const part of parts) {
            wrapChars(part, part.textContent.trim());
            delayIndex += 1;
        }
    } else {
        const text = nameEl.textContent.trim();
        nameEl.textContent = '';
        wrapChars(nameEl, text);
    }
}

function remPx(rem) {
    return rem * parseFloat(getComputedStyle(document.documentElement).fontSize);
}

function updateTimelineProgress(timeline) {
    const line = timeline.querySelector('.timeline__line');
    if (!line) return;

    const entries = [...timeline.querySelectorAll('.timeline__entry')];
    const visibleEntries = entries.filter((el) => el.classList.contains('is-visible'));
    const lastVisible = visibleEntries.at(-1);
    if (!lastVisible) {
        line.style.height = '0';
        return;
    }

    const lineTop = line.offsetTop;
    const bottomInset = remPx(0.3);

    if (visibleEntries.length === entries.length) {
        line.style.height = `${Math.max(0, timeline.offsetHeight - lineTop - bottomInset)}px`;
        return;
    }

    const dot = lastVisible.querySelector('.timeline__dot');
    if (!dot) return;

    const dotCenter = lastVisible.offsetTop + dot.offsetTop + dot.offsetHeight / 2;
    line.style.height = `${Math.max(0, dotCenter - lineTop)}px`;
}

function refreshVisibleTimelines() {
    for (const timeline of document.querySelectorAll('.timeline')) {
        if (timeline.querySelector('.timeline__entry.is-visible')) {
            updateTimelineProgress(timeline);
        }
    }
}

const revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
        if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            const timeline = entry.target.closest('.timeline');
            if (timeline) {
                updateTimelineProgress(timeline);
                entry.target.addEventListener(
                    'transitionend',
                    (e) => {
                        if (e.propertyName === 'transform') updateTimelineProgress(timeline);
                    },
                    { once: true }
                );
            }
            revealObserver.unobserve(entry.target);
        }
    }
}, { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });

for (const el of document.querySelectorAll('[data-reveal]')) {
    revealObserver.observe(el);
}

window.addEventListener('resize', refreshVisibleTimelines);

const titleObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
        if (entry.isIntersecting) {
            entry.target.classList.add('is-drawn');
            titleObserver.unobserve(entry.target);
        }
    }
}, { threshold: 0.5 });

for (const el of document.querySelectorAll('.section-title')) {
    titleObserver.observe(el);
}

const navLinks = document.querySelectorAll('.site-nav__list a');
const sectionObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
        if (entry.isIntersecting) {
            const id = entry.target.getAttribute('id');
            for (const link of navLinks) {
                if (link.getAttribute('href') === '#' + id) {
                    link.classList.add('active');
                } else {
                    link.classList.remove('active');
                }
            }
        }
    }
}, { threshold: 0.3, rootMargin: '-20% 0px -70% 0px' });

for (const el of document.querySelectorAll('section[id]')) {
    sectionObserver.observe(el);
}

/* Hero acts as a title card: the first downward gesture made while resting at
   the top skips straight to the content.

   Unlike the previous version this never calls preventDefault() and never
   intercepts upward gestures. Both listeners are passive, so the browser's own
   scrolling, momentum and trackpad behaviour are untouched — we only add a
   smooth scroll on top of a gesture the browser is already free to handle. */
const heroSection = document.getElementById('landing');
const firstContentSection = document.getElementById('experience');

if (heroSection && firstContentSection) {
    const TOP_THRESHOLD = 24;
    const SWIPE_THRESHOLD = 40;
    let skipLock = false;

    function canSkip() {
        return !skipLock && !reducedMotion.matches && !document.body.classList.contains('nav-open');
    }

    function skipHero() {
        if (!canSkip()) return;
        skipLock = true;
        firstContentSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.setTimeout(() => {
            skipLock = false;
        }, 900);
    }

    window.addEventListener(
        'wheel',
        (e) => {
            if (e.deltaY > 0 && window.scrollY < TOP_THRESHOLD) skipHero();
        },
        { passive: true }
    );

    let touchStartY = 0;
    let touchStartedAtTop = false;

    window.addEventListener(
        'touchstart',
        (e) => {
            touchStartY = e.touches[0]?.clientY ?? 0;
            // Captured on touchstart because by touchend the page has already moved.
            touchStartedAtTop = window.scrollY < TOP_THRESHOLD;
        },
        { passive: true }
    );

    window.addEventListener(
        'touchend',
        (e) => {
            if (!touchStartedAtTop) return;
            const touchEndY = e.changedTouches[0]?.clientY ?? 0;
            if (touchStartY - touchEndY > SWIPE_THRESHOLD) skipHero();
        },
        { passive: true }
    );
}
