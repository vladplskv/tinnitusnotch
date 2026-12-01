import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import solid from '@solidjs/vite-plugin';
import { build } from 'vite';

const projectRoot = resolve(import.meta.dirname, '../..');

test.describe('ui-sdk workspace components', () => {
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
    const beforeFreq = Number(await freqSlider.inputValue());
    await freqSlider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(freqSlider).toHaveValue(String(beforeFreq + 1));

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
    await soundGroup.getByRole('radio', { name: /CR-тоны/ }).click();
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
    await page.keyboard.press('Escape');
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

  test('presets dialog, field validation, delete alert dialog, and focus restoration', async ({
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
    await expect(presetsDialog).toBeVisible();

    const nameInput = presetsDialog.getByLabel('Название нового пресета');
    await nameInput.fill('Вечер');
    await presetsDialog
      .getByRole('button', { name: 'Сохранить пресет' })
      .click();

    await expect(presetsDialog).toBeHidden();
    await presetsTrigger.click();
    await expect(presetsDialog).toBeVisible();

    await expect(
      presetsDialog.getByLabel('Название пресета «Вечер»'),
    ).toHaveValue('Вечер');

    const nextNameInput = presetsDialog.getByLabel('Название нового пресета');
    await nextNameInput.fill('Вечер');
    await expect(nextNameInput).toHaveAttribute('aria-invalid', 'true');
    await expect(
      presetsDialog.getByText('Пресет с таким названием уже есть.'),
    ).toBeVisible();

    await presetsDialog.getByRole('button', { name: 'Удалить' }).click();
    const deleteDialog = page.getByRole('alertdialog', {
      name: 'Удалить пресет?',
    });
    await expect(deleteDialog).toBeVisible();

    await deleteDialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(
      presetsDialog.getByLabel('Название пресета «Вечер»'),
    ).toBeVisible();

    await presetsDialog.getByRole('button', { name: 'Удалить' }).click();
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Удалить пресет' }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(
      presetsDialog.getByLabel('Название пресета «Вечер»'),
    ).toHaveCount(0);

    await presetsDialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(presetsDialog).toBeHidden();
    await expect(presetsTrigger).toBeFocused();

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

  test('mobile viewport renders bottom tabs and presets sheet cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const tablist = page.getByRole('tablist', { name: 'Разделы' });
    await expect(tablist).toBeVisible();
    const box = await tablist.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeGreaterThan(750);

    await page.getByRole('tab', { name: 'Тренер' }).click();
    await expect(
      page.getByRole('heading', { name: 'На что похож ваш шум в ушах?' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Пресеты' }).click();
    const dialog = page.getByRole('dialog', { name: 'Пресеты' });
    await expect(dialog).toBeVisible();
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox).not.toBeNull();
    expect(dialogBox!.width).toBeGreaterThanOrEqual(380);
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
          if (!filePath.startsWith(`${outputDirectory}/`)) {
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
