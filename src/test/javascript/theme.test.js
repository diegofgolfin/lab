const fs = require('fs');
const path = require('path');
const { loadApp, THEME_KEY, STATIC_DIR, APP_PATH } = require('./setup/loadApp');

const CSS = fs.readFileSync(path.join(STATIC_DIR, 'style.css'), 'utf8');
const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function theme(document) {
  return document.documentElement.getAttribute('data-theme');
}

function toggle(document) {
  return document.getElementById('theme-toggle');
}

function block(selectorPattern) {
  const match = CSS.match(new RegExp(selectorPattern + '\\s*\\{([^}]*)\\}'));
  return match ? match[1] : null;
}

function customProperties(body) {
  return (body.match(/--[\w-]+(?=\s*:)/g) || []).sort();
}

describe('AC-1: theme toggle in the header', () => {
  test('the toggle button sits inside the header', async () => {
    const { document } = await loadApp();
    const button = toggle(document);
    expect(button).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    expect(document.getElementById('app-header').contains(button)).toBe(true);
  });

  test('clicking switches dark -> light -> dark and the label names the theme you will get', async () => {
    const { document } = await loadApp();
    const button = toggle(document);
    expect(theme(document)).toBe('dark');
    expect(button.textContent).toBe('Light theme');
    expect(button.getAttribute('aria-label')).toBe('Switch to light theme');

    button.click();
    expect(theme(document)).toBe('light');
    expect(button.textContent).toBe('Dark theme');
    expect(button.getAttribute('aria-label')).toBe('Switch to dark theme');

    button.click();
    expect(theme(document)).toBe('dark');
    expect(button.textContent).toBe('Light theme');
  });
});

describe('AC-2: themed through CSS variables only', () => {
  test('app.js contains no colour values', () => {
    const source = fs.readFileSync(APP_PATH, 'utf8');
    expect(source).not.toMatch(COLOUR_LITERAL);
  });

  test('colours appear in style.css only inside the light and dark variable blocks', () => {
    const outside = CSS
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/:root\s*\{[^}]*\}/, '')
      .replace(/:root\[data-theme="dark"\]\s*\{[^}]*\}/, '');
    expect(outside).not.toMatch(COLOUR_LITERAL);
  });

  test('the dark theme redefines every variable the light theme defines', () => {
    const light = block(':root');
    const dark = block(':root\\[data-theme="dark"\\]');
    expect(light).not.toBeNull();
    expect(dark).not.toBeNull();
    expect(customProperties(light).length).toBeGreaterThan(0);
    expect(customProperties(dark)).toEqual(customProperties(light));
  });

  test.each([
    ['.chart-svg .bar'],
    ['.chart-svg .bar.warn'],
    ['.chart-svg .bar-label'],
    ['.chart-svg .bar-value']
  ])('chart rule %s fills from a variable', (selector) => {
    const body = block(selector.replace(/\./g, '\\.'));
    expect(body).not.toBeNull();
    expect(body).toMatch(/fill:\s*var\(--/);
  });
});

describe('AC-3: the choice survives a refresh', () => {
  test('clicking stores the chosen theme in localStorage', async () => {
    const { document } = await loadApp();
    toggle(document).click();
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    toggle(document).click();
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  test('a stored light theme is restored on load', async () => {
    const { document } = await loadApp({ storedTheme: 'light' });
    expect(theme(document)).toBe('light');
    expect(toggle(document).textContent).toBe('Dark theme');
  });
});

describe('AC-4: dark by default, OS setting ignored', () => {
  afterEach(() => {
    delete window.matchMedia;
  });

  test('with nothing stored the dashboard starts dark', async () => {
    const { document } = await loadApp();
    expect(theme(document)).toBe('dark');
    expect(toggle(document).textContent).toBe('Light theme');
  });

  test('an OS preference for light is ignored and never asked for', async () => {
    window.matchMedia = jest.fn(() => ({ matches: false, media: '(prefers-color-scheme: dark)' }));
    const { document } = await loadApp();
    expect(theme(document)).toBe('dark');
    expect(window.matchMedia).not.toHaveBeenCalled();
  });

  test('an unknown stored value falls back to dark', async () => {
    const { document } = await loadApp({ storedTheme: 'sepia' });
    expect(theme(document)).toBe('dark');
  });
});

describe('no theme flash before app.js runs', () => {
  const HTML = fs.readFileSync(path.join(STATIC_DIR, 'index.html'), 'utf8');
  const head = HTML.match(/<head>([\s\S]*)<\/head>/)[1];
  const inline = head.match(/<script>([\s\S]*?)<\/script>/);

  function runEarlyScript() {
    // Simulate the page as parsed: <html data-theme="dark">, then the inline head script.
    document.documentElement.setAttribute('data-theme', 'dark');
    new Function(inline[1])();
    return document.documentElement.getAttribute('data-theme');
  }

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('the page starts dark in the <html> tag (AC-4 before any script)', () => {
    expect(HTML).toMatch(/<html[^>]*\sdata-theme="dark"/);
  });

  test('an inline script runs in <head> before the stylesheet', () => {
    expect(inline).not.toBeNull();
    expect(head.indexOf('<script>')).toBeLessThan(head.indexOf('style.css'));
  });

  test('a stored light theme is applied before first paint', () => {
    localStorage.setItem(THEME_KEY, 'light');
    expect(runEarlyScript()).toBe('light');
  });

  test('nothing stored or an unknown value keeps dark', () => {
    expect(runEarlyScript()).toBe('dark');
    localStorage.setItem(THEME_KEY, 'sepia');
    expect(runEarlyScript()).toBe('dark');
  });

  test('blocked storage does not throw and keeps dark', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(runEarlyScript()).toBe('dark');
  });
});

describe('robustness', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('a localStorage that throws still loads the dashboard and toggles', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { document } = await loadApp();
    expect(theme(document)).toBe('dark');
    expect(document.querySelector('#kpi-orders .kpi-value').textContent).toBe('624');
    toggle(document).click();
    expect(theme(document)).toBe('light');
  });

  test('the theme is applied even when the API is unreachable', async () => {
    const { document } = await loadApp({ failing: ['/api/health'], storedTheme: 'light' });
    expect(theme(document)).toBe('light');
    expect(document.getElementById('status-line').classList.contains('error')).toBe(true);
  });
});
