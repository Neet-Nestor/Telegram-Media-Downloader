const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openPage, media, webKViewer } = require('./helpers.cjs');
let browser;
let page;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });
afterEach(async () => { await page?.close(); });

async function checkDownload(selector, expectedUrl) {
  const button = page.locator(selector);
  assert.equal(await button.count(), 1);
  await button.click();
  await page.waitForFunction(() => saved.length === 1);
  assert.deepEqual(await page.evaluate(() => requests.map(request => request.url)), [expectedUrl]);
}

test('WebK toolbar downloads the open image and follows a slide change at click time', async () => {
  page = await openPage(browser, webKViewer(`
    <div class="media-viewer-mover-wrapper">
      <div class="media-viewer-mover"><video src="https://test.invalid/video.mp4"></video></div>
    </div>
    <div class="media-viewer-mover-wrapper is-open">
      <div class="media-viewer-mover"><img class="thumbnail" src="https://test.invalid/photo.jpg"></div>
    </div>`));
  await checkDownload('.media-viewer-buttons .tel-download', 'https://test.invalid/photo.jpg');
  await page.locator('.media-viewer-buttons .tel-download').evaluate(button => {
    const [video, photo] = document.querySelectorAll('.media-viewer-mover-wrapper');
    photo.classList.remove('is-open');
    video.classList.add('is-open');
    button.click();
  });
  await page.waitForFunction(() => saved.length === 2);
  assert.deepEqual(await page.evaluate(() => requests.map(request => request.url)),
    ['https://test.invalid/photo.jpg', 'https://test.invalid/video.mp4']);
});

test('WebK skips the outgoing slide while both wrappers are still open', async () => {
  page = await openPage(browser, webKViewer(`
    <div class="media-viewer-mover-wrapper is-open">
      <div class="media-viewer-mover moving"><img class="thumbnail" src="https://test.invalid/first.jpg"></div>
    </div>
    <div class="media-viewer-mover-wrapper is-open">
      <div class="media-viewer-mover center"><video src="https://test.invalid/next.mp4"></video></div>
    </div>`));
  await checkDownload('.media-viewer-buttons .tel-download', 'https://test.invalid/next.mp4');
});

test('WebK toolbar downloads a video from a standalone mover', async () => {
  page = await openPage(browser, webKViewer(
    '<div class="media-viewer-mover"><video src="https://test.invalid/video.mp4"></video></div>'
  ));
  await checkDownload('.media-viewer-buttons .tel-download', 'https://test.invalid/video.mp4');
});

test('WebK adds a player download button alongside the native quality menu', async () => {
  const menu = '<button class="btn-icon quality-download-options-button-menu btn-menu-toggle" aria-haspopup="menu"></button>';
  page = await openPage(browser, webKViewer(`
    <div class="media-viewer-mover-wrapper is-open">
      <div class="media-viewer-mover center">
        <canvas class="canvas-thumbnail thumbnail media-photo"></canvas>
        <div class="ckin__player default show-controls">
          <video class="ckin__video" src="https://test.invalid/player.mp4"></video>
          <div class="default__gradient-bottom ckin__controls"></div>
          <div class="default__controls ckin__controls">
            <div class="bottom-controls"><div class="right-controls"></div></div>
          </div>
        </div>
      </div>
    </div>`, menu));
  await page.evaluate(() => refresh());
  assert.equal(await page.locator('.quality-download-options-button-menu').isVisible(), true);
  assert.equal(await page.locator('.media-viewer-buttons .tel-download').count(), 0);
  await checkDownload('.right-controls .tel-download', 'https://test.invalid/player.mp4');
});

test('WebK toolbar follows a replacement media node', async () => {
  page = await openPage(browser, media('<img class="thumbnail" src="https://test.invalid/first.jpg">'));
  const result = await page.evaluate(async () => {
    refresh();
    const replacement = document.createElement('div');
    replacement.className = 'media-viewer-aspecter';
    replacement.innerHTML = '<img class="thumbnail" src="https://test.invalid/second.jpg">';
    document.querySelector('.media-viewer-aspecter').replaceWith(replacement);
    refresh();
    document.querySelector('.media-viewer-buttons .tel-download').click();
    await settle();
    return requests[0]?.url;
  });
  assert.equal(result, 'https://test.invalid/second.jpg');
});

test('WebK toolbar follows an image-to-video transition', async () => {
  page = await openPage(browser, media('<img class="thumbnail" src="https://test.invalid/first.jpg">'));
  const result = await page.evaluate(async () => {
    refresh();
    document.querySelector('.media-viewer-aspecter').innerHTML = '<video src="https://test.invalid/second.mp4"></video>';
    refresh();
    document.querySelector('.media-viewer-buttons .tel-download').click();
    await settle();
    return { url: requests[0]?.url, errors };
  });
  assert.equal(result.url, 'https://test.invalid/second.mp4');
  assert.deepEqual(result.errors, []);
});

test('pinned audio recovers when its new source loads later', async () => {
  page = await openPage(browser, '<div class="pinned-audio" data-mid="1"><div class="pinned-container-wrapper-utils"></div></div><div class="bubble"><audio-element data-mid="1"></audio-element></div>');
  const result = await page.evaluate(async () => {
    const element = document.querySelector('audio-element');
    element.audio = document.createElement('audio');
    element.audio.src = 'https://test.invalid/first.ogg';
    refresh();
    document.querySelector('.pinned-audio').setAttribute('data-mid', '2');
    element.setAttribute('data-mid', '2');
    element.audio.removeAttribute('src');
    refresh();
    const button = document.querySelector('._tel_download_button_pinned_container');
    const loadingDisabled = button.disabled;
    element.audio.src = 'https://test.invalid/second.ogg';
    refresh();
    fetch = async url => { requests.push(url); return response('audio/ogg', 'bytes 0-2/3'); };
    button.click();
    await settle();
    return { loadingDisabled, readyDisabled: button.disabled, requests, errors };
  });
  assert.equal(result.loadingDisabled, true);
  assert.equal(result.readyDisabled, false);
  assert.deepEqual(result.requests, ['https://test.invalid/second.ogg']);
  assert.deepEqual(result.errors, []);
});

test('unavailable native buttons supply icons without replacing the fallback', async () => {
  for (const attribute of ['disabled', 'aria-disabled="true"', 'hidden']) {
    page = await openPage(browser, media('<img class="thumbnail" src="https://test.invalid/photo.jpg">'));
    const result = await page.evaluate(attribute => {
      document.querySelector('.media-viewer-buttons').innerHTML = `<button class="btn-icon" aria-label="Download" ${attribute}><span class="tgico">&#xe973;</span></button>`;
      refresh();
      const fallback = document.querySelector('.media-viewer-buttons .tel-download');
      const glyph = fallback?.textContent;
      const native = document.querySelector('.media-viewer-buttons button:not(.tel-download)');
      native.removeAttribute('disabled');
      native.removeAttribute('aria-disabled');
      native.removeAttribute('hidden');
      refresh();
      return { glyph, remaining: document.querySelectorAll('.media-viewer-buttons .tel-download').length };
    }, attribute);
    assert.equal(result.glyph, '\ue973');
    assert.equal(result.remaining, 0);
    await page.close();
  }
});

test('WebK icons fall back to SVG and follow native code point changes', async () => {
  page = await openPage(browser, '<div id="stories-viewer"><div class="_ViewerStoryHeaderRight_test"></div></div>');
  const result = await page.evaluate(() => {
    refresh();
    const fallback = !!document.querySelector('.tel-download-icon svg');
    document.body.insertAdjacentHTML('beforeend', '<button class="quality-download-options-button-menu" aria-label="下载"><span class="tgico">&#xe973;</span></button>');
    refresh();
    const initial = document.querySelector('.tel-download-icon').textContent;
    document.querySelector('.quality-download-options-button-menu .tgico').textContent = '\uea55';
    refresh();
    return { fallback, initial, updated: document.querySelector('.tel-download-icon').textContent };
  });
  assert.deepEqual(result, { fallback: true, initial: '\ue973', updated: '\uea55' });
});

test('restoring downloads does not expose unrelated hidden actions', async () => {
  page = await openPage(browser, media('<img class="thumbnail" src="https://test.invalid/photo.jpg">'));
  const result = await page.evaluate(() => {
    document.querySelector('.media-viewer-buttons').innerHTML = '<button class="btn-icon hide" aria-label="Delete"></button><button class="btn-icon hide" aria-label="Download"></button>';
    refresh();
    return {
      deleteHidden: document.querySelector('[aria-label="Delete"]').classList.contains('hide'),
      downloadHidden: document.querySelector('[aria-label="Download"]').classList.contains('hide'),
    };
  });
  assert.deepEqual(result, { deleteHidden: true, downloadHidden: false });
});

test('WebA toolbar downloads the photo in the active slide', async () => {
  page = await openPage(browser, `
    <div id="MediaViewer">
      <div class="MediaViewerActions"></div>
      <div class="MediaViewerSlide--active">
        <div class="MediaViewerContent"><div><img src="https://test.invalid/photo.jpg"></div></div>
      </div>
    </div>`, '/a/');
  await checkDownload('.MediaViewerActions .tel-download', 'https://test.invalid/photo.jpg');
});

test('WebA renders separate toolbar and player buttons and follows media changes', async () => {
  page = await openPage(browser, '<div id="MediaViewer"><div class="MediaViewerActions"></div><div class="MediaViewerSlide--active"><div class="MediaViewerContent"><div class="VideoPlayer"><video src="https://test.invalid/first.mp4"></video><div class="VideoPlayerControls"><div class="buttons"><div class="spacer"></div></div></div></div></div></div></div>', '/a/');
  const result = await page.evaluate(async () => {
    refresh();
    const count = document.querySelectorAll('#MediaViewer .tel-download').length;
    document.querySelector('video').src = 'https://test.invalid/second.mp4';
    document.querySelector('.MediaViewerActions .tel-download').click();
    await settle();
    return { count, timers: ticks.length, url: requests[0]?.url, errors };
  });
  assert.deepEqual(result, { count: 2, timers: 1, url: 'https://test.invalid/second.mp4', errors: [] });
});

test('partially mounted story and player controls do not throw', async () => {
  page = await openPage(browser, '<div id="StoryViewer"></div><div id="MediaViewer"><div class="MediaViewerActions"></div><div class="MediaViewerSlide--active"><div class="MediaViewerContent"><div class="VideoPlayer"><div class="VideoPlayerControls"></div></div></div></div></div>', '/a/');
  const result = await page.evaluate(() => { refresh(); return errors; });
  assert.deepEqual(result, []);
});

test('media mounted later is detected without polling', async () => {
  page = await openPage(browser);
  await page.evaluate(html => { document.body.insertAdjacentHTML('beforeend', html); }, media('<img class="thumbnail" src="https://test.invalid/photo.jpg">'));
  await page.waitForSelector('.media-viewer-buttons .tel-download');
  assert.equal(await page.locator('.media-viewer-buttons .tel-download').count(), 1);
  assert.equal(await page.evaluate(() => ticks.length), 1);
});
