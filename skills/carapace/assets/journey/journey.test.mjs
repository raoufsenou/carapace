import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { deflateSync } from 'node:zlib';
import { buildJourney, minifyCss, minifyJs, validateJourney } from './builder.mjs';
import { computePngLqip, inspectImage, readImageDimensions, sha256Buffer } from './image.mjs';
import { defineJourney, layoutJourney } from './layout.mjs';

const execFileAsync = promisify(execFile);
const JOURNEY_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(JOURNEY_DIR, 'cli.mjs');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function makePng(width, height, rgb = [48, 120, 210]) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      raw[rowStart + 1 + x * 3] = rgb[0];
      raw[rowStart + 2 + x * 3] = rgb[1];
      raw[rowStart + 3 + x * 3] = rgb[2];
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function defaultProvenance() {
  return {
    sourceRevision: 'abc1234',
    device: 'Desktop 1280x800',
    runtime: 'Playwright Chromium',
    locale: 'en-US',
    captureDate: '2026-12-18T00:00:00Z',
    fixture: false,
  };
}

async function withTempDir(prefix, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function runBuiltViewerInSandbox({ dataJs, runtimeJs, initialStorageTheme = null }) {
  class FakeNode {
    constructor(tag = '#text') {
      this.tagName = tag;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.dataset = {};
      this.style = {
        props: new Map(),
        setProperty(k, v) { this.props.set(k, v); },
        removeProperty(k) { this.props.delete(k); },
      };
      this._classList = new Set();
      this.classList = {
        add: (...names) => names.forEach(n => this._classList.add(n)),
        remove: (...names) => names.forEach(n => this._classList.delete(n)),
        contains: name => this._classList.has(name),
        toggle: (name, force) => {
          const on = force === undefined ? !this._classList.has(name) : Boolean(force);
          if (on) this._classList.add(name);
          else this._classList.delete(name);
          return on;
        },
      };
      this.textContent = '';
      this.complete = true;
      this.naturalWidth = 800;
      this.naturalHeight = 500;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === document.documentElement || cur === document.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    set className(val) {
      this._classList = new Set(String(val).split(/\s+/).filter(Boolean));
    }
    get className() {
      return [...this._classList].join(' ');
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'src') this.src = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    append(...nodes) {
      for (const n of nodes) {
        if (n == null) continue;
        const child = n instanceof FakeNode ? n : new FakeNode('#text');
        if (!(n instanceof FakeNode)) child.textContent = String(n);
        child.parentNode = this;
        this.children.push(child);
      }
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
      this.parentNode = null;
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter(item => item !== fn));
    }
    dispatchClick() {
      for (const fn of this.listeners.get('click') || []) {
        fn({ currentTarget: this, target: this, preventDefault() {}, stopPropagation() {} });
      }
    }
    getRootNode() { return document; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }; }
    getContext() {
      return {
        setTransform() {}, clearRect() {}, fillRect() {}, strokeRect() {},
        beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, save() {}, restore() {},
      };
    }
    focus() {}
    scrollIntoView() {}
    querySelectorAll(selector) {
      const results = [];
      const matches = el => {
        if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
        return el.tagName.toLowerCase() === selector.toLowerCase();
      };
      const walk = node => {
        for (const c of node.children) {
          if (matches(c)) results.push(c);
          walk(c);
        }
      };
      walk(this);
      return results;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  const documentElement = new FakeNode('html');
  const body = new FakeNode('body');
  const root = new FakeNode('main');
  root.id = 'journey';
  body.append(root);
  documentElement.append(body);

  const storage = new Map();
  if (initialStorageTheme) storage.set('journey-theme', initialStorageTheme);

  const document = {
    documentElement,
    body,
    title: '',
    activeElement: null,
    createElement: tag => new FakeNode(tag),
    createElementNS: (_ns, tag) => new FakeNode(tag),
    createTextNode: text => {
      const n = new FakeNode('#text');
      n.textContent = text;
      return n;
    },
    getElementById: id => (id === 'journey' ? root : null),
    addEventListener() {},
    removeEventListener() {},
  };

  const sandbox = {
    Node: FakeNode,
    document,
    CSS: { supports: () => false },
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    performance: { now: () => 0 },
    location: { search: '', hash: '', href: 'file:///journey/index.html', pathname: '/journey/index.html' },
    history: { replaceState() {}, pushState() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    Image: class { set src(_v) {} },
    AbortController,
    URLSearchParams,
    URL,
    console,
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  sandbox.innerWidth = 1280;
  sandbox.innerHeight = 800;
  sandbox.devicePixelRatio = 1;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(dataJs, ctx);
  vm.runInContext(runtimeJs, ctx);
  return { document, root, storage };
}

describe('image.mjs: zero-dependency raster inspection and Oklab LQIP', () => {
  test('parses PNG, JPEG, WebP (VP8X/VP8L/VP8), computes SHA-256 and 20-bit PNG LQIP', async () => {
    const png = makePng(640, 400, [30, 144, 255]);
    assert.deepEqual(readImageDimensions(png), { width: 640, height: 400, format: 'png' });
    const lqip = computePngLqip(png);
    assert.equal(Number.isInteger(lqip), true);
    assert.ok(lqip >= -524288 && lqip <= 524287);

    // JPEG SOF0 (width=320, height=240)
    const jpeg = Buffer.from([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x11, 0x08,
      0x00, 0xf0,
      0x01, 0x40,
      0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
      0xff, 0xd9,
    ]);
    assert.deepEqual(readImageDimensions(jpeg), { width: 320, height: 240, format: 'jpeg' });
    assert.equal(computePngLqip(jpeg), null);

    // WebP VP8X (width=800, height=600)
    const vp8x = Buffer.alloc(30);
    vp8x.write('RIFF', 0, 'ascii');
    vp8x.write('WEBP', 8, 'ascii');
    vp8x.write('VP8X', 12, 'ascii');
    vp8x[24] = 799 & 0xff; vp8x[25] = (799 >> 8) & 0xff; vp8x[26] = (799 >> 16) & 0xff;
    vp8x[27] = 599 & 0xff; vp8x[28] = (599 >> 8) & 0xff; vp8x[29] = (599 >> 16) & 0xff;
    assert.deepEqual(readImageDimensions(vp8x), { width: 800, height: 600, format: 'webp' });

    // WebP VP8L (width=300, height=200)
    const vp8l = Buffer.alloc(25);
    vp8l.write('RIFF', 0, 'ascii');
    vp8l.write('WEBP', 8, 'ascii');
    vp8l.write('VP8L', 12, 'ascii');
    vp8l[20] = 0x2f;
    vp8l.writeUInt32LE((299 & 0x3fff) | ((199 & 0x3fff) << 14), 21);
    assert.deepEqual(readImageDimensions(vp8l), { width: 300, height: 200, format: 'webp' });

    // WebP VP8 (width=400, height=300)
    const vp8 = Buffer.alloc(30);
    vp8.write('RIFF', 0, 'ascii');
    vp8.write('WEBP', 8, 'ascii');
    vp8.write('VP8 ', 12, 'ascii');
    vp8.writeUInt16LE(400, 26);
    vp8.writeUInt16LE(300, 28);
    assert.deepEqual(readImageDimensions(vp8), { width: 400, height: 300, format: 'webp' });

    assert.throws(() => readImageDimensions(Buffer.from('not-an-image')), /Unrecognized raster image format/);
    assert.throws(() => readImageDimensions(Buffer.from('short')), /Unsupported or truncated/);

    await withTempDir('carapace-img-', async dir => {
      const file = path.join(dir, 'sample.png');
      await writeFile(file, png);
      const info = await inspectImage(file);
      assert.deepEqual(info, {
        width: 640,
        height: 400,
        format: 'png',
        bytes: png.length,
        sha256: sha256Buffer(png),
      });
    });
  });
});

describe('layout.mjs & builder.mjs: single-theme, dual-theme, branches, and fail-closed validation', () => {
  test('auto-layouts concise specs with non-overlapping collapsible branches for light-only, dark-only, and dual-theme', async () => {
    await withTempDir('carapace-journey-themes-', async dir => {
      const assetsDir = path.join(dir, 'assets');
      await mkdir(assetsDir, { recursive: true });
      const lightPng = makePng(1280, 800, [245, 248, 252]);
      const darkPng = makePng(1280, 800, [18, 24, 34]);
      const branchPng = makePng(1280, 800, [220, 230, 240]);
      await writeFile(path.join(assetsDir, 'home-light.png'), lightPng);
      await writeFile(path.join(assetsDir, 'home-dark.png'), darkPng);
      await writeFile(path.join(assetsDir, 'error-light.png'), branchPng);
      await writeFile(path.join(assetsDir, 'error-dark.png'), darkPng);

      const makeSpec = (id, variantsHome, variantsErr) => defineJourney({
        id,
        title: `Journey <${id}>`,
        subtitle: 'Automated visual review',
        platform: 'desktop-web',
        defaultProvenance: defaultProvenance(),
        screens: {
          home: { title: 'Home', variants: variantsHome },
          err: { title: 'Error state', variants: variantsErr },
        },
        nodes: [
          { id: 'home', kind: 'screen', screen: 'home', title: 'Home', state: 'Initial view', nextLabel: 'Submit' },
          { id: 'check', kind: 'decision', title: 'Valid?' },
          { id: 'done', kind: 'text', title: 'Complete', state: 'Saved' },
        ],
        branches: [
          {
            id: 'b-error',
            from: 'home',
            title: 'Validation failure',
            action: 'Invalid input',
            nodes: [
              { id: 'err-view', kind: 'screen', screen: 'err', title: 'Error', state: 'Inline error', nextLabel: 'Retry' },
              { id: 'err-help', kind: 'text', title: 'Help link', state: 'Support contact' },
            ],
          },
          {
            id: 'b-empty',
            from: 'home',
            title: 'Empty state',
            action: 'No records',
            nodes: [
              { id: 'empty-view', kind: 'text', title: 'Empty', state: 'Create first item' },
            ],
          },
        ],
      });

      const cases = [
        {
          id: 'light-only',
          variantsHome: { light: { src: 'assets/home-light.png' } },
          variantsErr: { light: { src: 'assets/error-light.png' } },
          expectedScreenshots: 2,
          expectedTheme: 'light',
          dualTheme: false,
        },
        {
          id: 'dark-only',
          variantsHome: { dark: { src: 'assets/home-dark.png' } },
          variantsErr: { dark: { src: 'assets/error-dark.png' } },
          expectedScreenshots: 2,
          expectedTheme: 'dark',
          dualTheme: false,
        },
        {
          id: 'dual-theme',
          variantsHome: { light: { src: 'assets/home-light.png' }, dark: { src: 'assets/home-dark.png' } },
          variantsErr: { light: { src: 'assets/error-light.png' }, dark: { src: 'assets/error-dark.png' } },
          expectedScreenshots: 4,
          expectedTheme: 'light',
          dualTheme: true,
        },
      ];

      const geometries = new Map();
      for (const tc of cases) {
        const journey = await layoutJourney(makeSpec(tc.id, tc.variantsHome, tc.variantsErr), { baseDir: dir });
        assert.equal(journey.schemaVersion, 2);
        assert.deepEqual(Object.keys(journey.screens.home.variants), Object.keys(tc.variantsHome));
        assert.deepEqual(Object.keys(journey.screens.err.variants), Object.keys(tc.variantsErr));
        assert.equal(journey.branches.length, 2);
        // Branches must not overlap horizontally.
        const [b1, b2] = journey.branches;
        assert.ok(b1.bounds.x + b1.bounds.width < b2.bounds.x, `${tc.id}: sibling branches must not overlap`);
        // Spine nodes must be ordered left-to-right without overlap.
        const [n0, n1, n2] = journey.graph.nodes;
        assert.ok(n0.x + n0.width < n1.x && n1.x + n1.width < n2.x, `${tc.id}: spine nodes must not overlap`);
        geometries.set(tc.id, { width: journey.graph.width, height: journey.graph.height, b1: b1.bounds });

        const outDir = path.join(dir, `site-${tc.id}`);
        const built = await buildJourney({ input: journey, output: outDir, baseDir: dir });
        assert.equal(built.screenshots, tc.expectedScreenshots);

        for (const f of ['index.html', 'journey-data.js', 'journey.js', 'journey.css', 'mona-sans.woff2', 'build-manifest.json']) {
          assert.equal((await stat(path.join(outDir, f))).isFile(), true, `${tc.id}: missing ${f}`);
        }
        const manifest = JSON.parse(await readFile(path.join(outDir, 'build-manifest.json'), 'utf-8'));
        assert.equal(manifest.journey, tc.id);
        assert.equal(manifest.screenshots, tc.expectedScreenshots);
        assert.ok(manifest.frameworkSHA256['builder.mjs']);
        assert.ok(manifest.frameworkSHA256['runtime.js']);
        assert.ok(manifest.frameworkSHA256['viewer.css']);
        assert.ok(manifest.frameworkSHA256['mona-sans.woff2']);

        const html = await readFile(built.indexPath, 'utf-8');
        const dataJs = await readFile(path.join(outDir, 'journey-data.js'), 'utf-8');
        const runtimeJs = await readFile(path.join(outDir, 'journey.js'), 'utf-8');
        const css = await readFile(path.join(outDir, 'journey.css'), 'utf-8');

        // XSS title escaping and offline font preload
        assert.match(html, new RegExp(`Journey &lt;${tc.id}&gt;`));
        assert.match(html, /mona-sans\.woff2\?v=/);
        assert.doesNotMatch(html, /fonts\.googleapis\.com/);
        assert.match(css, /mona-sans\.woff2\?v=/);

        // Runtime data strips provenance and sha256, keeps LQIP, and never fabricates missing themes.
        assert.doesNotMatch(dataJs, /"provenance"/);
        assert.doesNotMatch(dataJs, /"sha256"/);
        assert.match(dataJs, /"lqip":-?\d+/);
        if (!tc.dualTheme) {
          const absentTheme = tc.expectedTheme === 'light' ? 'dark' : 'light';
          assert.doesNotMatch(dataJs, new RegExp(`"${absentTheme}":\\{`), `${tc.id} must not fabricate ${absentTheme}`);
          assert.match(html, new RegExp(`dataset\\.theme='${tc.expectedTheme}'`));
          assert.match(html, new RegExp(`href="assets/home-${tc.expectedTheme}\\.png\\?v=`));
        } else {
          assert.match(html, /localStorage\.getItem\('journey-theme'\)/);
          assert.match(html, /href="assets\/home-light\.png\?v=/);
          assert.match(html, /assets\/home-dark\.png\?v=/);
        }

        // Emitted minified JS must parse cleanly and mount in our lightweight DOM sandbox.
        new vm.Script(runtimeJs);
        const { document, root } = runBuiltViewerInSandbox({
          dataJs,
          runtimeJs,
          initialStorageTheme: tc.expectedTheme === 'dark' ? 'light' : 'dark',
        });
        const themeSwitchEl = root.querySelector('.theme-switch');
        if (tc.dualTheme) {
          assert.ok(themeSwitchEl, 'dual-theme journey must render .theme-switch');
          assert.equal(document.documentElement.dataset.theme, 'dark');
          const buttons = themeSwitchEl.querySelectorAll('.theme-option');
          assert.equal(buttons.length, 2);
          buttons[0].dispatchClick();
          assert.equal(document.documentElement.dataset.theme, 'light');
        } else {
          assert.equal(themeSwitchEl, null, `${tc.id} must hide .theme-switch`);
          assert.equal(document.documentElement.dataset.theme, tc.expectedTheme);
          const img = root.querySelector('img');
          assert.ok(img && img.src.includes(`home-${tc.expectedTheme}.png`), `${tc.id} must render ${tc.expectedTheme} capture`);
        }
      }

      // Single-theme dark-only and light-only with identical dimensions compute identical canvas geometry.
      assert.deepEqual(geometries.get('dark-only'), geometries.get('light-only'));
    });
  });

  test('fails closed on missing files, path traversal, symlinks, SHA-256 mismatch, empty/unknown variants, and provenance.theme mismatch', async () => {
    await withTempDir('carapace-journey-fail-', async dir => {
      const outside = path.join(dir, 'outside');
      const proj = path.join(dir, 'proj');
      await mkdir(outside, { recursive: true });
      await mkdir(path.join(proj, 'assets'), { recursive: true });

      const png = makePng(320, 200, [100, 120, 140]);
      const goodFile = path.join(proj, 'assets', 'good.png');
      const outsideFile = path.join(outside, 'secret.png');
      await writeFile(goodFile, png);
      await writeFile(outsideFile, png);
      await symlink(outsideFile, path.join(proj, 'assets', 'escape.png'));

      const valid = await layoutJourney({
        id: 'valid-single',
        title: 'Valid Single',
        defaultProvenance: defaultProvenance(),
        screens: { s1: { title: 'S1', variants: { light: { src: 'assets/good.png' } } } },
        nodes: [{ id: 'n1', kind: 'screen', screen: 's1', title: 'S1' }],
      }, { baseDir: proj });

      // Sanity: valid passes
      const verified = await validateJourney(valid, { baseDir: proj, checkFiles: true });
      assert.equal(verified.size, 1);

      // Empty variants rejected in both layoutJourney and validateJourney
      await assert.rejects(
        () => layoutJourney({ id: 'e', title: 'E', screens: { s1: { title: 'S1', variants: {} } }, nodes: [{ id: 'n1', kind: 'screen', screen: 's1', title: 'S1' }] }, { baseDir: proj }),
        /at least one theme variant/,
      );
      const emptyVar = structuredClone(valid);
      emptyVar.screens.s1.variants = {};
      await assert.rejects(() => validateJourney(emptyVar, { baseDir: proj }), /at least one theme capture/);

      // Unknown theme key rejected
      await assert.rejects(
        () => layoutJourney({ id: 'u', title: 'U', screens: { s1: { title: 'S1', variants: { sepia: { src: 'assets/good.png' } } } }, nodes: [{ id: 'n1', kind: 'screen', screen: 's1', title: 'S1' }] }, { baseDir: proj }),
        /unknown theme variant "sepia"/,
      );
      const badTheme = structuredClone(valid);
      badTheme.screens.s1.variants.sepia = structuredClone(valid.screens.s1.variants.light);
      await assert.rejects(() => validateJourney(badTheme, { baseDir: proj }), /unknown theme variant "sepia"/);

      // Mismatched provenance.theme rejected in both layoutJourney and validateJourney
      await assert.rejects(
        () => layoutJourney({
          id: 'pm',
          title: 'PM',
          defaultProvenance: defaultProvenance(),
          screens: { s1: { title: 'S1', variants: { light: { src: 'assets/good.png', provenance: { theme: 'dark' } } } } },
          nodes: [{ id: 'n1', kind: 'screen', screen: 's1', title: 'S1' }],
        }, { baseDir: proj }),
        /provenance\.theme mismatch/,
      );
      const mismatchProv = structuredClone(valid);
      mismatchProv.screens.s1.variants.light.provenance.theme = 'dark';
      await assert.rejects(() => validateJourney(mismatchProv, { baseDir: proj }), /declare fixture and theme/);

      const missingProvTheme = structuredClone(valid);
      delete missingProvTheme.screens.s1.variants.light.provenance.theme;
      await assert.rejects(() => validateJourney(missingProvTheme, { baseDir: proj }), /declare fixture and theme/);

      // SHA-256 checksum mismatch
      const badSha = structuredClone(valid);
      badSha.screens.s1.variants.light.sha256 = '0'.repeat(64);
      await assert.rejects(() => validateJourney(badSha, { baseDir: proj }), /checksum mismatch/);

      // Path traversal, absolute path, external URL
      for (const badSrc of ['../outside/secret.png', 'assets/../outside/secret.png', '/tmp/secret.png', 'https://example.com/a.png']) {
        const bad = structuredClone(valid);
        bad.screens.s1.variants.light.src = badSrc;
        await assert.rejects(() => validateJourney(bad, { baseDir: proj }), /capture path must be inside assets\//);
      }

      // Missing file
      const missingFile = structuredClone(valid);
      missingFile.screens.s1.variants.light.src = 'assets/does-not-exist.png';
      await assert.rejects(() => validateJourney(missingFile, { baseDir: proj }), /missing or external capture/);

      // Symlink escaping baseDir
      const escapedLink = structuredClone(valid);
      escapedLink.screens.s1.variants.light.src = 'assets/escape.png';
      await assert.rejects(() => validateJourney(escapedLink, { baseDir: proj }), /missing or external capture/);

      // Export inside framework source directory rejected
      await assert.rejects(
        () => buildJourney({ input: valid, output: path.join(JOURNEY_DIR, 'unsafe-export'), baseDir: proj }),
        /Export outside the framework source directory/,
      );
    });
  });

  test('minifyCss and minifyJs strip comments cleanly while preserving strings and regex literals', () => {
    const css = minifyCss('/* banner */\n  .a { color: red; }\n\n  .b { background: url("x.woff2"); }\n');
    assert.equal(css, '.a { color: red; }\n.b { background: url("x.woff2"); }\n');

    const js = minifyJs('// comment\nconst url = "https://example.com//x";\nconst re = /https:\\/\\/\\S+/;\n/* block */\nconst ok = true;\n');
    assert.match(js, /"https:\/\/example\.com\/\/x"/);
    assert.match(js, /\/https:\\\/\\\/\\S\+\//);
    assert.doesNotMatch(js, /block/);
    new vm.Script(js);
  });
});

describe('cli.mjs: trimmed command surface (layout, --inspect, validate, build)', () => {
  test('supports --help, layout --inspect, layout --build, validate, build, and rejects removed/unknown commands', async () => {
    const help = await execFileAsync(process.execPath, [CLI, '--help']);
    assert.match(help.stdout, /layout <spec\.json>/);
    assert.match(help.stdout, /layout --inspect/);
    assert.match(help.stdout, /validate <journey\.json>/);
    assert.match(help.stdout, /build <journey\.json> --output <dir>/);
    assert.doesNotMatch(help.stdout, /\bpreview\b|\binit\b|\binstall-skill\b/);

    for (const removed of ['init', 'install-skill', 'preview', 'bogus']) {
      await assert.rejects(
        () => execFileAsync(process.execPath, [CLI, removed]),
        err => err.code === 1 && /Unknown command/.test(err.stderr),
        `CLI must reject removed/unknown command "${removed}"`,
      );
    }

    await withTempDir('carapace-journey-cli-', async dir => {
      await mkdir(path.join(dir, 'assets'), { recursive: true });
      const imgPath = path.join(dir, 'assets', 'screen-dark.png');
      await writeFile(imgPath, makePng(400, 300, [16, 20, 28]));

      const inspectRes = await execFileAsync(process.execPath, [CLI, 'layout', '--inspect', imgPath]);
      const inspected = JSON.parse(inspectRes.stdout);
      assert.equal(inspected.format, 'png');
      assert.equal(inspected.width, 400);
      assert.equal(inspected.height, 300);
      assert.equal(inspected.sha256.length, 64);

      const spec = {
        id: 'cli-dark-only',
        title: 'CLI Dark-Only Flow',
        defaultProvenance: defaultProvenance(),
        screens: {
          main: { title: 'Main', variants: { dark: { src: 'assets/screen-dark.png' } } },
        },
        nodes: [{ id: 'main', kind: 'screen', screen: 'main', title: 'Main' }],
      };
      const specPath = path.join(dir, 'spec.json');
      const journeyPath = path.join(dir, 'journey.json');
      const site1 = path.join(dir, 'site-from-layout');
      const site2 = path.join(dir, 'site-from-build');
      await writeFile(specPath, JSON.stringify(spec), 'utf-8');

      const layoutOut = await execFileAsync(process.execPath, [
        CLI, 'layout', specPath, '-o', journeyPath, '--build', site1, '--spine-gap', '120', '--max-branch-cols', '2',
      ]);
      assert.match(layoutOut.stdout, /Wrote/);
      assert.match(layoutOut.stdout, /Built cli-dark-only: 1 verified captures/);
      assert.equal((await stat(path.join(site1, 'index.html'))).isFile(), true);

      const validateOut = await execFileAsync(process.execPath, [CLI, 'validate', journeyPath]);
      assert.match(validateOut.stdout, /Valid cli-dark-only: 1 verified captures/);

      const buildOut = await execFileAsync(process.execPath, [CLI, 'build', journeyPath, '--output', site2]);
      assert.match(buildOut.stdout, /Built cli-dark-only: 1 verified captures/);
      assert.equal((await stat(path.join(site2, 'build-manifest.json'))).isFile(), true);
    });
  });
});
