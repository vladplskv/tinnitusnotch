import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import solid from '@solidjs/vite-plugin';
import { build } from 'vite';

const projectRoot = resolve(import.meta.dirname, '../..');

test.describe('ui-sdk workspace components', () => {
  test('@smoke legacy bookmark opens the workspace with its query and fragment', async ({
    page,
  }) => {
    await page.goto('/white-noise?from=bookmark#settings');
    await expect(page).toHaveURL('/?from=bookmark#settings');
    await expect(
      page.getByRole('slider', { name: 'Частота шума в ушах' }),
    ).toBeVisible();
  });

  test('console controls, sliders, toggles, and segmented controls work with pointer and keyboard', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto('/');

    const consoleTab = page.getByRole('tab', { name: 'Пульт' });
    const coachTab = page.getByRole('tab', { name: 'Тренер' });
    await expect(consoleTab).toHaveAttribute('aria-selected', 'true');
    await expect(coachTab).toHaveAttribute('aria-selected', 'false');

    const freqSlider = page.getByRole('slider', {
      name: 'Частота шума в ушах',
    });
    await freqSlider.focus();
    await page.keyboard.press('Home');
    await expect(freqSlider).toHaveValue('0');
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '20\u00a0Гц');

    await page.keyboard.down('ArrowRight');
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '21\u00a0Гц');
    await expect(freqSlider).toHaveValue('7');
    await page.keyboard.down('ArrowRight');
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '22\u00a0Гц');
    await expect(freqSlider).toHaveValue('14');
    await page.keyboard.down('ArrowLeft');
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '21\u00a0Гц');
    await expect(freqSlider).toHaveValue('7');
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('ArrowRight');
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '21\u00a0Гц');

    await page.reload();
    const reloadedFreqSlider = page.getByRole('slider', {
      name: 'Частота шума в ушах',
    });
    await expect(reloadedFreqSlider).toHaveAttribute(
      'aria-valuetext',
      '21\u00a0Гц',
    );

    await reloadedFreqSlider.focus();
    await page.keyboard.press('Home');
    await expect(reloadedFreqSlider).toHaveAttribute(
      'aria-valuetext',
      '20\u00a0Гц',
    );
    await reloadedFreqSlider.evaluate(el => {
      const input = el as HTMLInputElement;
      input.value = '1';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(reloadedFreqSlider).toHaveAttribute(
      'aria-valuetext',
      '21\u00a0Гц',
    );
    await page.reload();
    await expect(
      page.getByRole('slider', { name: 'Частота шума в ушах' }),
    ).toHaveAttribute('aria-valuetext', '21\u00a0Гц');

    const notchSlider = page.getByRole('slider', { name: 'Ширина выреза' });
    await notchSlider.focus();
    await page.keyboard.press('End');
    await expect(notchSlider).toHaveValue('100');
    await page.keyboard.press('ArrowLeft');
    await expect
      .poll(async () => Number(await notchSlider.inputValue()))
      .toBeLessThan(100);
    const afterFirstNarrow = Number(await notchSlider.inputValue());
    await page.keyboard.press('ArrowLeft');
    await expect
      .poll(async () => Number(await notchSlider.inputValue()))
      .toBeLessThan(afterFirstNarrow);

    const soundTypeGroup = page.getByRole('radiogroup', {
      name: 'Характер шума',
    });
    const toneRadio = soundTypeGroup.getByRole('radio', { name: /Тон/ });
    const noiseRadio = soundTypeGroup.getByRole('radio', { name: /Шум/ });
    await expect(toneRadio).toHaveAttribute('aria-checked', 'true');
    await toneRadio.focus();
    await page.keyboard.press('ArrowRight');
    await expect(noiseRadio).toHaveAttribute('aria-checked', 'true');
    await expect(noiseRadio).toBeFocused();

    const volumeSlider = page.getByRole('slider', {
      name: 'Громкость приложения',
    });
    await expect(page.locator('.fw-player__gain-control')).toHaveScreenshot(
      'volume-slider.png',
    );
    const muteToggle = page.getByRole('button', { name: 'Без звука' });
    await expect(muteToggle).toHaveAttribute('aria-pressed', 'false');
    await muteToggle.focus();
    await page.keyboard.press('Space');
    await expect(muteToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(volumeSlider).toHaveValue('0');

    await page.keyboard.press('Space');
    await expect(muteToggle).toHaveAttribute('aria-pressed', 'false');
    expect(Number(await volumeSlider.inputValue())).toBeGreaterThan(0);

    const soundGroup = page.getByRole('radiogroup', { name: 'Звук терапии' });
    const whiteNoiseRadio = soundGroup.getByRole('radio', {
      name: /Белый шум/,
    });
    const crRadio = soundGroup.getByRole('radio', { name: /CR-тоны/ });
    await whiteNoiseRadio.focus();
    await page.keyboard.press('ArrowUp');
    await expect(crRadio).toHaveAttribute('aria-checked', 'true');
    await expect(crRadio).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(whiteNoiseRadio).toHaveAttribute('aria-checked', 'true');
    await expect(whiteNoiseRadio).toBeFocused();

    await crRadio.click();
    const crNoiseGroup = page.getByRole('radiogroup', {
      name: 'Белый шум под тонами',
    });
    await crNoiseGroup.getByRole('radio', { name: /Тоны \+ шум/ }).click();
    await expect(
      page.getByRole('slider', { name: 'Громкость шума относительно тонов' }),
    ).toBeVisible();

    await soundGroup.getByRole('radio', { name: /АМ-терапия/ }).click();
    const amAlert = page.getByRole('alertdialog', {
      name: 'Подтвердите рабочую полосу',
    });
    await expect(amAlert).toBeVisible();
    await page
      .locator('[data-slot="alert-dialog-backdrop"]')
      .click({ position: { x: 2, y: 2 } });
    await expect(amAlert).toBeHidden();

    await page.getByRole('button', { name: 'Подтвердить полосу' }).click();
    await expect(amAlert).toBeVisible();
    await amAlert.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(amAlert).toBeHidden();

    const correctionToggle = page.getByRole('button', { name: /Слабая/ });
    await expect(correctionToggle).toHaveAttribute('aria-pressed', 'false');
    await correctionToggle.click();
    await expect(correctionToggle).toHaveAttribute('aria-pressed', 'true');

    expect(errors).toEqual([]);
  });

  test('frequency fader reports exact resting frequency and ListenKey scrub commits on release', async ({
    page,
  }) => {
    await page.goto('/');
    const freqSlider = page.getByRole('slider', {
      name: 'Частота шума в ушах',
    });

    await page.getByRole('button', { name: 'Октавой ниже' }).click();
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '1,5\u00a0кГц');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
          return raw
            ? JSON.parse(raw).session?.tinnitusMatch?.frequencyHz
            : null;
        }),
      )
      .toBe(1500);

    await page.evaluate(() => {
      const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
      if (!raw) throw new Error('Expected persisted workspace document');
      const doc = JSON.parse(raw);
      doc.session.tinnitusMatch.frequencyHz = 500;
      localStorage.setItem('tinnitusnotch.workspace.v1', JSON.stringify(doc));
    });
    await page.reload();
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '500\u00a0Гц');

    const freqTrack = page.locator('.fw-freq .fw-fader__track');
    await freqTrack.evaluate(el =>
      el.scrollIntoView({ block: 'center', inline: 'center' }),
    );
    const trackBox = await freqTrack.boundingBox();
    expect(trackBox).not.toBeNull();
    const startRaw = Number(await freqSlider.inputValue());
    const trackY = trackBox!.y + trackBox!.height / 2;
    const startThumbX = trackBox!.x + (trackBox!.width * startRaw) / 1000;

    await page.mouse.move(startThumbX, trackY);
    await page.mouse.down();
    await page.mouse.move(startThumbX + 50, trackY, { steps: 4 });
    await page.waitForTimeout(50);
    await page.mouse.move(startThumbX, trackY, { steps: 4 });
    await page.mouse.up();
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '500\u00a0Гц');

    const soundGroup = page.getByRole('radiogroup', { name: 'Звук терапии' });
    await soundGroup.getByRole('radio', { name: /АМ-терапия/ }).click();
    const amAlert = page.getByRole('alertdialog', {
      name: 'Подтвердите рабочую полосу',
    });
    await expect(amAlert).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(amAlert).toBeHidden();

    const amTrackBox = await freqTrack.boundingBox();
    expect(amTrackBox).not.toBeNull();
    const amTrackY = amTrackBox!.y + amTrackBox!.height / 2;
    const amStartX = amTrackBox!.x + (amTrackBox!.width * startRaw) / 1000;
    await page.mouse.move(amStartX, amTrackY);
    await page.mouse.down();
    await page.mouse.move(amStartX + 50, amTrackY, { steps: 4 });
    await expect(freqSlider).not.toHaveAttribute(
      'aria-valuetext',
      '500\u00a0Гц',
    );
    await page.keyboard.press('ArrowRight');
    await expect(amAlert).toBeHidden();
    await page.mouse.move(amStartX, amTrackY, { steps: 4 });
    await page.mouse.up();
    await expect(freqSlider).toHaveAttribute('aria-valuetext', '500\u00a0Гц');
    await expect(amAlert).toBeHidden();
    await soundGroup.getByRole('radio', { name: /Белый шум/ }).click();

    await page.mouse.move(startThumbX, trackY);
    await page.mouse.down();
    await page.mouse.move(startThumbX + 45, trackY, { steps: 3 });
    await page.mouse.up();
    const draggedText = await freqSlider.getAttribute('aria-valuetext');
    expect(draggedText).not.toBe('500\u00a0Гц');
    await page.reload();
    await expect(freqSlider).toHaveAttribute('aria-valuetext', draggedText!);

    const listenButton = page.getByRole('button', { name: /Слушать/ });
    await listenButton.evaluate(el =>
      el.scrollIntoView({ block: 'center', inline: 'center' }),
    );
    const box = await listenButton.boundingBox();
    expect(box).not.toBeNull();
    const startX = box!.x + box!.width / 2;
    const startY = box!.y + box!.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await expect(listenButton).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(startX + 70, startY, { steps: 6 });
    await page.mouse.up();
    await expect(listenButton).toHaveAttribute('aria-pressed', 'false');

    const committedText = await freqSlider.getAttribute('aria-valuetext');
    expect(committedText).not.toBe(draggedText);

    await page.reload();
    await expect(freqSlider).toHaveAttribute('aria-valuetext', committedText!);
  });

  test('presets dialog, field validation, draft retention, safe focus on destructive alert, and focus restoration', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto('/');

    const presetsTrigger = page.getByRole('button', { name: 'Пресеты' });
    await presetsTrigger.click();

    const presetsDialog = page.getByRole('dialog', { name: 'Пресеты' });
    await expect(presetsDialog).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(presetsDialog).toBeHidden();
    await expect(presetsTrigger).toBeFocused();

    await presetsTrigger.click();
    await presetsDialog.getByLabel('Название нового пресета').fill('Вечер');
    await presetsDialog
      .getByRole('button', { name: 'Сохранить пресет' })
      .click();
    await expect(presetsDialog).toBeHidden();

    await presetsTrigger.click();
    await presetsDialog.getByLabel('Название нового пресета').fill('Утро');
    await presetsDialog
      .getByRole('button', { name: 'Сохранить пресет' })
      .click();
    await expect(presetsDialog).toBeHidden();

    await presetsTrigger.click();
    await expect(presetsDialog).toBeVisible();

    const eveningInput = presetsDialog.getByLabel('Название пресета «Вечер»');
    await expect(eveningInput).toHaveValue('Вечер');

    const nextNameInput = presetsDialog.getByLabel('Название нового пресета');
    await nextNameInput.fill('Вечер');
    await expect(nextNameInput).toHaveAttribute('aria-invalid', 'true');
    await expect(
      presetsDialog.getByText('Пресет с таким названием уже есть.'),
    ).toBeVisible();

    await eveningInput.fill('Вечер черновик');

    const morningCard = presetsDialog.locator('article.fw-preset', {
      has: page.getByLabel('Название пресета «Утро»'),
    });
    const morningDeleteButton = morningCard.getByRole('button', {
      name: 'Удалить',
    });
    await morningDeleteButton.focus();
    await page.keyboard.press('Enter');

    const deleteDialog = page.getByRole('alertdialog', {
      name: 'Удалить пресет?',
    });
    await expect(deleteDialog).toBeVisible();
    await expect(
      deleteDialog.getByRole('button', { name: 'Отмена' }),
    ).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(deleteDialog).toBeHidden();
    await expect(morningDeleteButton).toBeFocused();
    await expect(eveningInput).toHaveValue('Вечер черновик');

    await morningDeleteButton.click();
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Удалить пресет' }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(
      presetsDialog.getByLabel('Название пресета «Утро»'),
    ).toHaveCount(0);
    await expect(eveningInput).toHaveValue('Вечер черновик');

    const focusedInsideDialog = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return dialog !== null && dialog.contains(document.activeElement);
    });
    expect(focusedInsideDialog).toBe(true);

    await presetsDialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(presetsDialog).toBeHidden();
    await expect(presetsTrigger).toBeFocused();

    await page.evaluate(() => {
      const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
      if (!raw) throw new Error('Expected persisted workspace document');
      const doc = JSON.parse(raw);
      const validPreset = doc.presets[0];
      doc.presets = [
        {
          id: validPreset.id,
          name: 'Будущий пресет 1',
          schemaVersion: 99,
          filterId: 'future-filter',
        },
        {
          id: validPreset.id,
          name: 'Будущий пресет 2',
          schemaVersion: 99,
          filterId: 'future-filter',
        },
        {
          id: `${validPreset.id}#1`,
          name: 'Будущий пресет с суффиксом',
          schemaVersion: 99,
          filterId: 'future-filter',
        },
        validPreset,
      ];
      localStorage.setItem('tinnitusnotch.workspace.v1', JSON.stringify(doc));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Пресеты' }).click();
    const collidedDialog = page.getByRole('dialog', { name: 'Пресеты' });
    await expect(collidedDialog.getByText('Будущий пресет 1')).toBeVisible();
    await expect(collidedDialog.getByText('Будущий пресет 2')).toBeVisible();
    await expect(
      collidedDialog.getByText('Будущий пресет с суффиксом'),
    ).toBeVisible();
    await expect(
      collidedDialog.getByLabel('Название пресета «Вечер»'),
    ).toBeVisible();
    await collidedDialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(collidedDialog).toBeHidden();

    const otherTab = await page.context().newPage();
    try {
      await otherTab.goto('/');

      const soundGroup = page.getByRole('radiogroup', { name: 'Звук терапии' });
      const whiteNoiseRadio = soundGroup.getByRole('radio', {
        name: /Белый шум/,
      });
      await whiteNoiseRadio.focus();
      await page.keyboard.press('ArrowDown');
      const amAlert = page.getByRole('alertdialog', {
        name: 'Подтвердите рабочую полосу',
      });
      await expect(amAlert).toBeVisible();

      await otherTab.evaluate(() => {
        const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
        if (!raw) throw new Error('Expected persisted workspace document');
        const doc = JSON.parse(raw);
        doc.revision = (doc.revision ?? 0) + 1;
        doc.session.tinnitusMatch.frequencyHz = 6_000;
        localStorage.setItem('tinnitusnotch.workspace.v1', JSON.stringify(doc));
      });
      const conflictAlert = page.getByRole('alertdialog', {
        name: 'Настройки изменились в другой вкладке',
      });
      await expect(conflictAlert).toBeVisible();
      await expect(
        conflictAlert.getByRole('button', { name: 'Отмена' }),
      ).toBeFocused();
    } finally {
      await otherTab.close();
    }

    expect(errors).toEqual([]);
  });

  test('tabs keyboard navigation, coach progress bar, and axe accessibility', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto('/');

    const consoleAxe = await new AxeBuilder({ page }).analyze();
    expect(consoleAxe.violations).toEqual([]);

    const consoleTab = page.getByRole('tab', { name: 'Пульт' });
    const coachTab = page.getByRole('tab', { name: 'Тренер' });
    await consoleTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(coachTab).toHaveAttribute('aria-selected', 'true');

    const progress = page.getByRole('progressbar', {
      name: 'Прогресс тренера',
    });
    await expect(progress).toHaveAttribute('aria-valuenow', '1');

    const coachAxe = await new AxeBuilder({ page }).analyze();
    expect(coachAxe.violations).toEqual([]);

    await page.getByRole('button', { name: /Писк или звон/ }).click();
    await expect(progress).toHaveAttribute('aria-valuenow', '2');
    await page.getByRole('button', { name: 'Назад' }).click();
    await expect(progress).toHaveAttribute('aria-valuenow', '1');

    await coachTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(consoleTab).toHaveAttribute('aria-selected', 'true');

    expect(errors).toEqual([]);
  });

  test('touch device vertical swipe scrolls page without moving fader, and horizontal drag commits frequency', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();

    try {
      await page.goto(baseURL!);

      const tablist = page.getByRole('tablist', { name: 'Разделы' });
      await expect(tablist).toBeVisible();
      const tabBox = await tablist.boundingBox();
      expect(tabBox).not.toBeNull();
      expect(tabBox!.y + tabBox!.height).toBeGreaterThan(750);

      const freqSlider = page.getByRole('slider', {
        name: 'Частота шума в ушах',
      });
      const faderControl = page.locator('.fw-freq .fw-fader__control');
      expect(
        await faderControl.evaluate(el => getComputedStyle(el).touchAction),
      ).toBe('pan-y');
      const controlBox = await faderControl.boundingBox();
      expect(controlBox).not.toBeNull();

      const beforeValue = await freqSlider.inputValue();
      const beforeScrollY = await page.evaluate(() => window.scrollY);

      const cdp = await context.newCDPSession(page);
      const startX = Math.round(controlBox!.x + controlBox!.width * 0.25);
      const startY = Math.round(controlBox!.y + controlBox!.height / 2);

      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: startX, y: startY, id: 1 }],
      });
      for (let step = 1; step <= 8; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: startX, y: startY - step * 25, id: 1 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });

      await expect(freqSlider).toHaveValue(beforeValue);
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(beforeScrollY);

      await faderControl.scrollIntoViewIfNeeded();
      const boxAfterScroll = await faderControl.boundingBox();
      expect(boxAfterScroll).not.toBeNull();
      const dragY = Math.round(boxAfterScroll!.y + boxAfterScroll!.height / 2);
      const dragStartX = Math.round(
        boxAfterScroll!.x + boxAfterScroll!.width * 0.25,
      );
      const dragEndX = Math.round(
        boxAfterScroll!.x + boxAfterScroll!.width * 0.55,
      );

      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: dragStartX, y: dragY, id: 2 }],
      });
      for (let step = 1; step <= 8; step += 1) {
        const x = Math.round(dragStartX + ((dragEndX - dragStartX) * step) / 8);
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: dragY, id: 2 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });

      await expect(freqSlider).not.toHaveValue(beforeValue);
      await expect(freqSlider).toBeFocused();
      const draggedText = await freqSlider.getAttribute('aria-valuetext');
      expect(draggedText).not.toBe('3\u00a0кГц');

      await page.reload();
      await expect(
        page.getByRole('slider', { name: 'Частота шума в ушах' }),
      ).toHaveAttribute('aria-valuetext', draggedText!);

      await page.evaluate(() => {
        const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
        if (!raw) throw new Error('Expected persisted workspace document');
        const doc = JSON.parse(raw);
        doc.session.tinnitusMatch.frequencyHz = 500;
        localStorage.setItem('tinnitusnotch.workspace.v1', JSON.stringify(doc));
      });
      await page.reload();
      const reloadedSlider = page.getByRole('slider', {
        name: 'Частота шума в ушах',
      });
      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '500\u00a0Гц',
      );
      const soundGroup = page.getByRole('radiogroup', { name: 'Звук терапии' });
      await soundGroup.getByRole('radio', { name: /АМ-терапия/ }).click();
      const amAlert = page.getByRole('alertdialog', {
        name: 'Подтвердите рабочую полосу',
      });
      await expect(amAlert).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(amAlert).toBeHidden();

      const reloadedThumb = page.locator('.fw-freq .fw-fader__thumb');
      await reloadedThumb.evaluate(el =>
        el.scrollIntoView({ block: 'center', inline: 'center' }),
      );
      const thumbBox = await reloadedThumb.boundingBox();
      expect(thumbBox).not.toBeNull();
      const touchBackY = thumbBox!.y + thumbBox!.height / 2;
      const touchStartX = thumbBox!.x + thumbBox!.width / 2 + 8;
      const touchAwayX = touchStartX + 40;

      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: touchStartX, y: touchBackY, id: 3 }],
      });
      for (let step = 1; step <= 4; step += 1) {
        const x = touchStartX + ((touchAwayX - touchStartX) * step) / 4;
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: touchBackY, id: 3 }],
        });
      }
      await expect(reloadedSlider).not.toHaveAttribute(
        'aria-valuetext',
        '500\u00a0Гц',
      );
      for (let step = 1; step <= 4; step += 1) {
        const x = touchAwayX + ((touchStartX - touchAwayX) * step) / 4;
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: touchBackY, id: 3 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });

      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '500\u00a0Гц',
      );
      await expect(amAlert).toBeHidden();

      const reloadedTrackBox = await page
        .locator('.fw-freq .fw-fader__track')
        .boundingBox();
      expect(reloadedTrackBox).not.toBeNull();
      const rightPastX = reloadedTrackBox!.x + reloadedTrackBox!.width + 24;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: touchStartX, y: touchBackY, id: 4 }],
      });
      for (let step = 1; step <= 6; step += 1) {
        const x = touchStartX + ((rightPastX - touchStartX) * step) / 6;
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: touchBackY, id: 4 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      await expect(reloadedSlider).toHaveValue('1000');
      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '22\u00a0кГц',
      );
      if (await amAlert.isVisible()) {
        await page.keyboard.press('Escape');
        await expect(amAlert).toBeHidden();
      }

      const maxThumbBox = await reloadedThumb.boundingBox();
      expect(maxThumbBox).not.toBeNull();
      const leftGrabX = maxThumbBox!.x + maxThumbBox!.width / 2 - 8;
      const leftPastX = reloadedTrackBox!.x - 24;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: leftGrabX, y: touchBackY, id: 5 }],
      });
      for (let step = 1; step <= 6; step += 1) {
        const x = leftGrabX + ((leftPastX - leftGrabX) * step) / 6;
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: touchBackY, id: 5 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      await expect(reloadedSlider).toHaveValue('0');
      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '20\u00a0Гц',
      );
      if (await amAlert.isVisible()) {
        await page.keyboard.press('Escape');
        await expect(amAlert).toBeHidden();
      }

      await expect
        .poll(() =>
          page.evaluate(() => {
            const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
            return raw
              ? JSON.parse(raw).session?.tinnitusMatch?.frequencyHz
              : null;
          }),
        )
        .toBe(20);
      await reloadedSlider.focus();
      await page.keyboard.down('ArrowRight');
      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '21\u00a0Гц',
      );
      await expect(amAlert).toBeHidden();

      const keyTouchStartX =
        reloadedTrackBox!.x + reloadedTrackBox!.width * 0.2;
      const keyTouchEndX = reloadedTrackBox!.x + reloadedTrackBox!.width * 0.7;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: keyTouchStartX, y: touchBackY, id: 6 }],
      });
      for (let step = 1; step <= 6; step += 1) {
        const x = keyTouchStartX + ((keyTouchEndX - keyTouchStartX) * step) / 6;
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: touchBackY, id: 6 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });

      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '21\u00a0Гц',
      );
      await expect(amAlert).toBeHidden();
      expect(
        await page.evaluate(() => {
          const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
          return raw
            ? JSON.parse(raw).session?.tinnitusMatch?.frequencyHz
            : null;
        }),
      ).toBe(20);

      await page.keyboard.up('ArrowRight');
      await expect(reloadedSlider).toHaveAttribute(
        'aria-valuetext',
        '21\u00a0Гц',
      );
      await expect
        .poll(() =>
          page.evaluate(() => {
            const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
            return raw
              ? JSON.parse(raw).session?.tinnitusMatch?.frequencyHz
              : null;
          }),
        )
        .toBe(21);
      if (await amAlert.isVisible()) {
        await page.keyboard.press('Escape');
        await expect(amAlert).toBeHidden();
      }

      const touchFirstThumbBox = await reloadedThumb.boundingBox();
      expect(touchFirstThumbBox).not.toBeNull();
      const touchFirstX = touchFirstThumbBox!.x + touchFirstThumbBox!.width / 2;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: touchFirstX, y: touchBackY, id: 7 }],
      });
      await reloadedSlider.focus();
      await page.keyboard.press('End');
      await expect(reloadedSlider).toHaveValue('1000');
      await expect
        .poll(() =>
          page.evaluate(() => {
            const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
            return raw
              ? JSON.parse(raw).session?.tinnitusMatch?.frequencyHz
              : null;
          }),
        )
        .toBe(22_000);
      if (await amAlert.isVisible()) {
        await page.keyboard.press('Escape');
        await expect(amAlert).toBeHidden();
      }
      for (let step = 1; step <= 4; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: touchFirstX + step * 20, y: touchBackY, id: 7 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      await expect(reloadedSlider).toHaveValue('1000');
      expect(
        await page.evaluate(() => {
          const raw = localStorage.getItem('tinnitusnotch.workspace.v1');
          return raw
            ? JSON.parse(raw).session?.tinnitusMatch?.frequencyHz
            : null;
        }),
      ).toBe(22_000);

      await page.getByRole('button', { name: 'Пресеты' }).click();
      const dialog = page.getByRole('dialog', { name: 'Пресеты' });
      await expect(dialog).toBeVisible();
      const dialogBox = await dialog.boundingBox();
      expect(dialogBox).not.toBeNull();
      expect(dialogBox!.width).toBeGreaterThanOrEqual(380);
    } finally {
      await context.close();
    }
  });

  test('ui-sdk agent bridge discovers and operates workspace controls', async ({
    page,
  }) => {
    const cacheRoot = join(projectRoot, 'node_modules/.cache');
    await mkdir(cacheRoot, { recursive: true });
    const temporaryRoot = await mkdtemp(
      join(cacheRoot, 'tinnitusnotch-agent-'),
    );
    const outputDirectory = join(temporaryRoot, 'dist');
    let server: Server | undefined;

    try {
      await writeFile(
        join(temporaryRoot, 'index.html'),
        '<div id="app"></div><script type="module" src="./main.tsx"></script>',
      );
      await writeFile(
        join(temporaryRoot, 'main.tsx'),
        `import { render } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { createAgent } from '@ui-sdk/solid/agent';
import { createFrequencyWorkspace } from ${JSON.stringify(resolve(projectRoot, 'src/features/frequency-workspace/index.ts'))};
import { FrequencyWorkspaceView } from ${JSON.stringify(resolve(projectRoot, 'src/features/frequency-workspace/ui/frequency-workspace-view.tsx'))};
import { MemoryWorkspaceDocumentStore } from ${JSON.stringify(resolve(projectRoot, 'src/features/frequency-workspace/test-support/memory-workspace-document-store.ts'))};
import { FakeTherapyPlayback } from ${JSON.stringify(resolve(projectRoot, 'src/features/frequency-workspace/test-support/fake-therapy-playback.ts'))};

let approveConfirm = false;
const agent = createAgent({
  allow: step => !step.confirm || approveConfirm,
});

const workspace = createFrequencyWorkspace({
  store: new MemoryWorkspaceDocumentStore(),
  playback: new FakeTherapyPlayback(),
});

function Harness() {
  const [snapshot, setSnapshot] = createSignal(workspace.getSnapshot());
  workspace.subscribe(() => setSnapshot(workspace.getSnapshot()));
  return (
    <FrequencyWorkspaceView
      snapshot={snapshot()}
      dispatch={workspace.dispatch}
      readSpectrum={workspace.readSpectrum}
    />
  );
}

render(() => <Harness />, document.getElementById('app')!);

Object.assign(window, {
  __agent: agent,
  __snapshot: () => workspace.getSnapshot(),
  __setApprove: (next: boolean) => {
    approveConfirm = next;
  },
});
`,
      );

      await build({
        configFile: false,
        root: temporaryRoot,
        logLevel: 'silent',
        plugins: [solid({ extensions: ['.tsx'] })],
        resolve: {
          alias: {
            '@': resolve(projectRoot, 'src'),
          },
        },
        build: {
          emptyOutDir: true,
          outDir: outputDirectory,
          rollupOptions: {
            input: join(temporaryRoot, 'index.html'),
          },
        },
      });

      server = createServer(async (request, response) => {
        try {
          const url = new URL(request.url ?? '/', 'http://127.0.0.1');
          const requestedPath =
            url.pathname === '/' ? '/index.html' : url.pathname;
          const filePath = resolve(outputDirectory, `.${requestedPath}`);
          if (!filePath.startsWith(`${outputDirectory}${sep}`)) {
            response.writeHead(403).end();
            return;
          }
          const content = await readFile(filePath);
          const ext = extname(filePath);
          const contentType =
            ext === '.js'
              ? 'text/javascript'
              : ext === '.css'
                ? 'text/css'
                : 'text/html';
          response.writeHead(200, { 'content-type': contentType }).end(content);
        } catch {
          response.writeHead(404).end();
        }
      });

      await new Promise<void>((resolveListen, reject) => {
        server!.once('error', reject);
        server!.listen(0, '127.0.0.1', () => resolveListen());
      });
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to start agent harness server');
      }

      await page.goto(`http://127.0.0.1:${address.port}`);
      await expect(page.getByRole('tab', { name: 'Пульт' })).toBeVisible();

      const snapshot = await page.evaluate(() =>
        (
          window as unknown as {
            __agent: {
              snapshot: () => Array<{
                component: string;
                ref: string;
                label?: string;
                offPage?: boolean;
              }>;
            };
          }
        ).__agent.snapshot(),
      );

      const visible = snapshot.filter(
        entry =>
          !entry.offPage &&
          entry.component !== 'more' &&
          entry.component !== 'closed',
      );
      for (const entry of visible) {
        expect(
          entry.label,
          `${entry.component} ${entry.ref} has no name`,
        ).toBeTruthy();
      }

      const labels = visible.map(entry => entry.label);
      for (const expected of [
        'Разделы',
        'Пресеты',
        'Частота шума в ушах',
        'Характер шума',
        'Звук терапии',
        'Ширина выреза',
        'Без звука',
        'Громкость приложения',
      ]) {
        expect(labels, `${expected} is missing from agent snapshot`).toContain(
          expected,
        );
      }

      const actResult = await page.evaluate(async () => {
        const win = window as unknown as {
          __agent: {
            snapshot: () => Array<{
              label?: string;
              items?: Array<string | { label?: string }>;
            }>;
            act: (input: {
              steps: Array<{
                ref: string;
                action: string;
                args?: unknown[];
              }>;
            }) => Promise<{ ok: boolean; error?: { message: string } }>;
          };
          __setApprove: (next: boolean) => void;
        };
        const soundType = win.__agent
          .snapshot()
          .find(entry => entry.label === 'Характер шума');
        const itemLabels = (soundType?.items ?? []).map(item =>
          typeof item === 'string' ? item : (item.label ?? ''),
        );
        const noiseItem = itemLabels.find(label => label.startsWith('Шум'));
        return win.__agent.act({
          steps: [
            { ref: 'Частота шума в ушах', action: 'setValue', args: [500] },
            { ref: 'Характер шума', action: 'setValue', args: [noiseItem] },
            { ref: 'Громкость приложения', action: 'setValue', args: [40] },
            { ref: 'Разделы', action: 'setValue', args: ['Тренер'] },
            { ref: 'Разделы', action: 'setValue', args: ['Пульт'] },
          ],
        });
      });

      expect(actResult.ok, actResult.error?.message).toBe(true);
      await expect(page.getByRole('radio', { name: /Шум/ })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(
        page.getByRole('slider', { name: 'Громкость приложения' }),
      ).toHaveValue('40');
      const agentWorkspace = await page.evaluate(() =>
        (
          window as unknown as {
            __snapshot: () => {
              previewFrequencyHz: number | null;
              session: { tinnitusMatch: { frequencyHz: number } } | null;
            };
          }
        ).__snapshot(),
      );
      expect(agentWorkspace.previewFrequencyHz).toBeNull();
      expect(agentWorkspace.session?.tinnitusMatch.frequencyHz).toBe(663);
    } finally {
      if (server) {
        await new Promise<void>(resolveClose =>
          server!.close(() => resolveClose()),
        );
      }
      await rm(temporaryRoot, { force: true, recursive: true });
    }
  });
});
