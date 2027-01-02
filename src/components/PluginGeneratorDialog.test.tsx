// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { tr } from '../core/i18n';
import { PluginGeneratorDialog } from './PluginGeneratorDialog';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

function setup(overrides: Partial<Parameters<typeof PluginGeneratorDialog>[0]> = {}) {
  const onClose = overrides.onClose ?? vi.fn();
  const props = { open: true, onClose, ...overrides };
  return { onClose, ...render(<PluginGeneratorDialog {...props} />) };
}

describe('PluginGeneratorDialog', () => {
  it('does not render when closed', () => {
    const { container } = render(
      <PluginGeneratorDialog open={false} onClose={vi.fn()} />,
    );
    expect(container.querySelector('.plugin-gen')).toBeNull();
  });

  it('generates a deterministic draft with validation and preview', async () => {
    const { container } = setup();
    const desc = container.querySelector('.plugin-gen__input') as HTMLTextAreaElement;
    const generateBtn = container.querySelector('.settings__row .btn--primary') as HTMLButtonElement;
    expect(generateBtn).toBeTruthy();
    expect(generateBtn.disabled).toBe(true);
    expect(generateBtn.textContent?.trim()).toBe(tr("Сгенерировать"));

    fireEvent.input(desc, { target: { value: 'word counter' } });
    await waitFor(() => expect(generateBtn.disabled).toBe(false));
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(container.querySelector('.plugin-gen__ok')?.textContent).toContain(tr("Плагин валиден"));
    });
    expect(container.querySelector('iframe.plugin-gen__preview')).toBeTruthy();
    expect(container.querySelector('iframe.plugin-gen__preview')?.getAttribute('title')).toBe(
      tr("Предпросмотр плагина"),
    );

    const manifestTab = Array.from(container.querySelectorAll('button[role="tab"]')).find(
      (b) => b.textContent?.trim() === 'manifest.json',
    ) as HTMLButtonElement;
    fireEvent.click(manifestTab);
    expect(container.querySelector('.plugin-gen__code')?.textContent).toContain('"id"');

    const mainTab = Array.from(container.querySelectorAll('button[role="tab"]')).find(
      (b) => b.textContent?.trim() === 'main.js',
    ) as HTMLButtonElement;
    fireEvent.click(mainTab);
    expect(container.querySelector('.plugin-gen__code')?.textContent).toContain('api.');
  });

  it('disables the AI checkbox when AI is not configured', () => {
    const { container } = setup();
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox).toBeTruthy();
    expect(checkbox.disabled).toBe(true);
    expect(container.textContent).toContain(
      tr("ИИ не настроен — будет использован детерминированный генератор."),
    );
  });

  it('closes from the close buttons and Escape', () => {
    const { container, onClose } = setup();
    const closeBtn = container.querySelector(
      `button[aria-label="${tr("Закрыть")}"]`,
    ) as HTMLElement;
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
